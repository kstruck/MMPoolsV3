/**
 * AI Testing Cloud Functions
 * Backend functions that use Claude for test scenario generation,
 * result validation, and report generation
 */

import { onCall, HttpsError } from "firebase-functions/v2/https";
import { claudeApiKey, generateAIResponse } from "./claude";
import type { JsonSchema } from "./claude";
import { assertCallerRole } from "./lib/assertRole";
import { z } from "zod";
import {
    generateTestScenarioSchema,
    validateTestResultsSchema,
    generateTestReportSchema,
} from "./schemas/aiTesting";

/** runGate-shaped parse: throws invalid-argument, never a raw ZodError. */
function parseAiTestingInput<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
    const r = schema.safeParse(data);
    if (!r.success) {
        const issue = r.error.issues[0];
        const path = issue?.path?.join(".") || "(root)";
        throw new HttpsError("invalid-argument", `Invalid request: ${path} — ${issue?.message ?? "validation failed"}`);
    }
    return r.data;
}

/**
 * These callables run with `timeoutSeconds: 300` and write long answers, so
 * they get a longer timeout than the 45 s default of `generateAIResponse`
 * (that default is sized for the Firestore triggers).
 *
 * The limit that matters is the BROWSER's, not the function's 300 s: the three
 * callers in `src/services/aiTestingService.ts` set no callable timeout, so
 * they stop waiting after the Firebase default of 70 s. A server that worked on
 * past that would finish a paid request nobody is waiting for, and a retry from
 * the screen would pay for it twice (codex r3). So the whole call is held to
 * 60 s, inside the 70 s.
 */
const AI_TESTING_OPTIONS = { timeoutMs: 55_000, deadlineMs: 60_000 };

// ===== SCENARIO GENERATION =====

const SCENARIO_GENERATION_SCHEMA: JsonSchema = {

    type: "object",
    properties: {
        scenarioName: { type: "string" },
        description: { type: "string" },
        poolConfig: {
            type: "object",
            properties: {
                name: { type: "string" },
                type: { type: "string" },
                props: {
                    type: "object",
                    properties: {
                        costPerCard: { type: "number" },
                        isLocked: { type: "boolean" }
                    },
                    required: ["costPerCard", "isLocked"],
                    additionalProperties: false
                },
                maxPlayers: { type: "number" }
            },
            required: ["name", "type", "props", "maxPlayers"],
            additionalProperties: false
        },
        testUsers: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    name: { type: "string" },
                    strategy: { type: "string" },
                    behavior: { type: "string" },
                },
                required: ["name", "strategy", "behavior"],
                additionalProperties: false
            },
        },
        expectedOutcome: {
            type: "object",
            properties: {
                winner: { type: "string" },
                topThree: { type: "array", items: { type: "string" } },
                edgeCases: { type: "array", items: { type: "string" } },
            },
            required: ["winner", "topThree", "edgeCases"],
            additionalProperties: false
        },
        actions: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    actionType: { type: "string", description: "Use 'SCORE_UPDATE' for score changes" },
                    period: { type: "string", description: "Q1, Q2, Q3, FINAL" },
                    homeScore: { type: "number" },
                    awayScore: { type: "number" },
                    description: { type: "string" }
                },
                required: ["actionType", "period", "homeScore", "awayScore"],
                additionalProperties: false
            }
        },
        validationChecks: { type: "array", items: { type: "string" } },
    },
    required: ["scenarioName", "description", "poolConfig", "testUsers", "expectedOutcome", "validationChecks"],
    additionalProperties: false,
};

const buildScenarioPrompt = (poolType: string): string => `
You are a QA testing expert for a sports pool application.

Your task is to generate detailed, realistic test scenarios based on user requests.

Pool Type: ${poolType}

Guidelines:
1. Create realistic pool names (e.g., "Sarah's March Madness 2025" not "TEST_123")
2. Generate diverse test users with varied strategies
3. Define clear expected outcomes
4. List specific validation checks

Provide all configuration needed to run the test.

IMPORTANT: To simulate specific game outcomes, you MUST populate the 'actions' array with 'SCORE_UPDATE' events.
Example: { "actionType": "SCORE_UPDATE", "period": "Q1", "homeScore": 7, "awayScore": 0, "description": "Home TD" }
`;

export const generateTestScenario = onCall(
    { secrets: [claudeApiKey], timeoutSeconds: 300, memory: "1GiB" },
    async (request) => {
        // Test-only tooling that runs expensive AI jobs — SUPER_ADMIN only.
        // Without this, any authenticated user could drain the AI provider quota / bill.
        // CLAIM+DOC (PLAN-AUDIT-BACKEND-RESIDUE 17a): the check used to read the
        // JWT claim alone, so a demoted admin holding an un-expired token still
        // passed. assertCallerRole requires users/{uid}.role to agree — the same
        // edit PLAN-AUDIT-AUTH-HARDENING A1 made to siteAverages/expertProfiles.
        await assertCallerRole(request, "SUPER_ADMIN");
        // Parse BEFORE the try (Phase 2, PLAN-API-TRUST-BOUNDARY): a bad
        // payload is invalid-argument, not a swallowed internal.
        const { poolType, userRequest } = parseAiTestingInput(generateTestScenarioSchema, request.data);
        try {

            const systemPrompt = buildScenarioPrompt(poolType);
            const facts = {
                poolType,
                userRequest,
                timestamp: new Date().toISOString(),
            };

            const result = await generateAIResponse(
                systemPrompt,
                facts,
                { feature: "ai.test.scenario", userId: request.auth?.uid ?? null },
                SCENARIO_GENERATION_SCHEMA,
                AI_TESTING_OPTIONS
            );

            return {
                ...result,
                poolType,
            };
        } catch (error) {
            console.error("Error in generateTestScenario:", error);
            throw new HttpsError("internal", "Failed to generate test scenario");
        }
    });

// ===== RESULT VALIDATION =====

/**
 * The shape the browser reads (`ValidationResult` in
 * `src/services/aiTestingService.ts`). With no schema the model's answer was
 * only ASKED to be JSON, so prose came back as `{ raw_response }` and the
 * callable reported success with none of these fields (codex r5).
 */
const VALIDATION_SCHEMA: JsonSchema = {
    type: "object",
    properties: {
        passed: { type: "boolean" },
        confidence: { type: "number", description: "0 to 100." },
        findings: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    type: { type: "string", enum: ["success", "warning", "error"] },
                    message: { type: "string" },
                    evidence: { type: "string" },
                },
                required: ["type", "message"],
                additionalProperties: false,
            },
        },
        anomalies: { type: "array", items: { type: "string" } },
        recommendations: { type: "array", items: { type: "string" } },
    },
    required: ["passed", "confidence", "findings", "anomalies", "recommendations"],
    additionalProperties: false,
};

const buildValidationPrompt = (poolType: string): string => `
You are a QA expert analyzing test results for a ${poolType} pool.

Your task is to validate test results against expected outcomes.

Guidelines:
1. Check if winners match expected logic
2. Verify scores calculated correctly
3. Ensure payouts distributed properly
4. Check audit trail completeness
5. Identify any anomalies or unexpected results
6. Provide specific recommendations if issues found

Be precise and cite evidence from the test results.
`;

export const validateTestResults = onCall(
    { secrets: [claudeApiKey], timeoutSeconds: 300, memory: "1GiB" },
    async (request) => {
        // Test-only tooling that runs expensive AI jobs — SUPER_ADMIN only.
        // Without this, any authenticated user could drain the AI provider quota / bill.
        // CLAIM+DOC (PLAN-AUDIT-BACKEND-RESIDUE 17a): the check used to read the
        // JWT claim alone, so a demoted admin holding an un-expired token still
        // passed. assertCallerRole requires users/{uid}.role to agree — the same
        // edit PLAN-AUDIT-AUTH-HARDENING A1 made to siteAverages/expertProfiles.
        await assertCallerRole(request, "SUPER_ADMIN");
        // Parse BEFORE the try — same contract as generateTestScenario.
        const { scenario, testResult } = parseAiTestingInput(validateTestResultsSchema, request.data);
        try {
            const systemPrompt = buildValidationPrompt(String(scenario.poolType));
            const facts = {
                scenario,
                testResult,
                timestamp: new Date().toISOString(),
            };

            const result = await generateAIResponse(
                systemPrompt,
                facts,
                { feature: "ai.test.narrative", userId: request.auth?.uid ?? null },
                VALIDATION_SCHEMA,
                AI_TESTING_OPTIONS
            );

            return result;
        } catch (error) {
            console.error("Error in validateTestResults:", error);
            throw new HttpsError("internal", "Failed to validate test results");
        }
    });

// ===== REPORT GENERATION =====

/** The shape the browser reads (`TestReport` in `src/services/aiTestingService.ts`). */
const REPORT_SCHEMA: JsonSchema = {
    type: "object",
    properties: {
        executiveSummary: { type: "string" },
        testCoverage: { type: "array", items: { type: "string" } },
        keyFindings: { type: "array", items: { type: "string" } },
        detailedResults: { type: "string", description: "Markdown." },
        recommendations: { type: "array", items: { type: "string" } },
        nextSteps: { type: "array", items: { type: "string" } },
    },
    required: ["executiveSummary", "testCoverage", "keyFindings", "detailedResults", "recommendations", "nextSteps"],
    additionalProperties: false,
};

const buildReportPrompt = (): string => `
You are a QA report writer creating comprehensive test reports.

Your task is to create markdown-formatted reports with:
1. Executive Summary (2-3 sentences)
2. Test Coverage (what was tested)
3. Key Findings (successes and issues)
4. Detailed Results
5. Recommendations (if any issues)
6. Next Steps

Use emojis for visual clarity (✅ ❌ ⚠️).
Be concise but thorough.
Provide actionable recommendations.
`;

export const generateTestReport = onCall(
    { secrets: [claudeApiKey], timeoutSeconds: 300, memory: "1GiB" },
    async (request) => {
        // Test-only tooling that runs expensive AI jobs — SUPER_ADMIN only.
        // Without this, any authenticated user could drain the AI provider quota / bill.
        // CLAIM+DOC (PLAN-AUDIT-BACKEND-RESIDUE 17a): the check used to read the
        // JWT claim alone, so a demoted admin holding an un-expired token still
        // passed. assertCallerRole requires users/{uid}.role to agree — the same
        // edit PLAN-AUDIT-AUTH-HARDENING A1 made to siteAverages/expertProfiles.
        await assertCallerRole(request, "SUPER_ADMIN");
        // Parse BEFORE the try — same contract as generateTestScenario.
        const { scenario, testResult, validation } = parseAiTestingInput(generateTestReportSchema, request.data);
        try {

            const systemPrompt = buildReportPrompt();
            const facts = {
                scenario,
                testResult,
                validation,
                timestamp: new Date().toISOString(),
            };

            const result = await generateAIResponse(
                systemPrompt,
                facts,
                { feature: "ai.test.analysis", userId: request.auth?.uid ?? null },
                REPORT_SCHEMA,
                AI_TESTING_OPTIONS
            );

            return result;
        } catch (error) {
            console.error("Error in generateTestReport:", error);
            throw new HttpsError("internal", "Failed to generate test report");
        }
    });
