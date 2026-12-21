import { defineSecret } from "firebase-functions/params";
import { maskPhone } from "../lib/maskPii";
import { redactFreeText } from "../shared/piiRedaction";
import type { DeliveryOutcome } from "../lib/deliveryTally";
import { isMemberSmsEnabled, type SmsAudience } from "../lib/costControls";
import { recordUsageEvent } from "../lib/usageEvents";

export const courierAuthToken = defineSecret("COURIER_AUTH_TOKEN");

/**
 * Normalize a phone number to E.164 format.
 * Strips non-digit chars, prepends +1 for US numbers if missing.
 */
function normalizePhone(phone: string): string {
    const digits = phone.replace(/\D/g, "");
    if (digits.startsWith("1") && digits.length === 11) {
        return `+${digits}`;
    }
    if (digits.length === 10) {
        return `+1${digits}`;
    }
    // Already has country code or international
    return `+${digits}`;
}

/**
 * Returns a `DeliveryOutcome` rather than a boolean so callers can tell a
 * CONFIGURATION state from a FAULT.
 *
 * `'skipped'` means Courier is not configured — a deployment choice, not a
 * failure. It used to return the same `false` as a provider refusal, and
 * counting that as a delivery failure would mark every reminder pass unhealthy
 * forever on a project that simply does not send SMS. That is the crying-wolf
 * mode `lib/heartbeatVerdicts.ts` exists to avoid, and the exact shape of a
 * codex finding this repo has rejected before ("marking a job unhealthy forever
 * over a config choice").
 *
 * `'failed'` means the send was attempted and did not get through.
 *
 * `audience` is REQUIRED and carries the cost-control kill-switch (PLAN-COST-
 * CONTROLS Phase 0.5.3). Only `'member'` sends are gated: Kevin's D4 turns
 * member-facing SMS off while keeping his own security alerts and the
 * SUPER_ADMIN test endpoint working, and both of those flow through THIS
 * function — so a blanket check at the top would take them down with the
 * member sends. It is a required parameter rather than an optional one because
 * a defaulted audience makes a new call site silently member-or-not; the type
 * error is the point.
 *
 * Ops paging is NOT here: `lib/opsAlertDispatcher.ts` `sendOpsSMS` is its own
 * Courier path (deliberately, per its own header) and is exempt per D4.
 */
/**
 * Attribution context (PLAN-COST-CONTROLS Phase 1.3). REQUIRED, and `{}` is a
 * legitimate value — a security alert is not pool-scoped. Requiring the
 * parameter rather than defaulting it forces each call site to state what it
 * knows: the daily rollup is keyed per pool, so a member blast that omits
 * poolId collapses every pool's SMS into ONE aggregate document, which loses
 * per-pool spend AND creates 1-write/sec contention on that single doc during a
 * reminder run (codex round 2, finding 1).
 */
export interface SmsUsageContext {
    poolId?: string | null;
    userId?: string | null;
    /**
     * WHICH member send this is, when one audience has more than one: the
     * event's feature becomes `sms.<audience>.<kind>`. `audience` decides the
     * kill-switch; it does not say what the message was for. Without this the
     * payment reminder and the lock reminder both recorded as `sms.member`,
     * and on a day when both ran for one pool they summed into one aggregate
     * document (codex round 4 on the Claude re-cut).
     */
    kind?: string;
}

export async function sendCourierSMS(
    phoneNumber: string,
    message: string,
    audience: SmsAudience,
    context: SmsUsageContext
): Promise<DeliveryOutcome> {
    // Phase 1.3 attribution. NOTE: the phone number is deliberately absent from
    // every usage event below — telemetry records shape and cost, never
    // recipients (plan 1.4).
    const startedAt = Date.now();
    const feature = context.kind ? `sms.${audience}.${context.kind}` : `sms.${audience}`;

    if (audience === 'member' && !(await isMemberSmsEnabled())) {
        // Same 'skipped' semantics as an unconfigured Courier: a deployment
        // choice, not a fault. Returning 'failed' here would mark every
        // reminder pass unhealthy forever — the crying-wolf mode this file's
        // header exists to avoid.
        console.warn("[costControls] member SMS disabled by kill-switch; not sent.");
        // Recorded so a silently-off feature is visible in the rollup rather
        // than looking like nobody ever tried to send.
        await recordUsageEvent({
            provider: "courier", feature, outcome: "skipped",
            latencyMs: Date.now() - startedAt, messageCount: 0,
            errorCode: "killswitch_disabled",
            poolId: context.poolId ?? null, userId: context.userId ?? null,
        });
        return 'skipped';
    }

    const token = courierAuthToken.value();
    if (!token) {
        console.warn("Courier Auth Token not configured. SMS not sent.");
        await recordUsageEvent({
            provider: "courier", feature, outcome: "skipped",
            latencyMs: Date.now() - startedAt, messageCount: 0,
            errorCode: "not_configured",
            poolId: context.poolId ?? null, userId: context.userId ?? null,
        });
        return 'skipped';
    }

    const e164Phone = normalizePhone(phoneNumber);
    console.log(`Sending SMS to ${maskPhone(e164Phone)}`);

    try {
        const response = await fetch("https://api.courier.com/send", {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${token}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                message: {
                    to: {
                        phone_number: e164Phone
                    },
                    content: {
                        title: "March Melee Pools",
                        body: message
                    },
                    routing: {
                        method: "single",
                        channels: ["sms"]
                    }
                }
            })
        });

        const responseBody = await response.text();
        if (!response.ok) {
            // The provider echoes the request, phone number included.
            console.error(`Courier API error (${response.status}):`, redactFreeText(responseBody).slice(0, 500));
            await recordUsageEvent({
                provider: "courier", feature, outcome: "error",
                latencyMs: Date.now() - startedAt, messageCount: 1,
                errorCode: `http_${response.status}`,
                poolId: context.poolId ?? null, userId: context.userId ?? null,
            });
            return 'failed';
        }

        console.log(`Courier SMS accepted for ${maskPhone(e164Phone)}`);
        await recordUsageEvent({
            provider: "courier", feature, outcome: "success",
            latencyMs: Date.now() - startedAt, messageCount: 1,
            poolId: context.poolId ?? null, userId: context.userId ?? null,
        });
        return 'queued';
    } catch (error) {
        console.error("Failed to send Courier SMS:", error);
        await recordUsageEvent({
            provider: "courier", feature, outcome: "error",
            latencyMs: Date.now() - startedAt, messageCount: 1,
            errorCode: "request_failed",
            poolId: context.poolId ?? null, userId: context.userId ?? null,
        });
        return 'failed';
    }
}
