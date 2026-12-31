/**
 * The deployed entry file loads one function's code on that function's server,
 * and everything otherwise. Run in a child process on a real build: what counts
 * is which files Node loads, and mocks or the test runner would change that.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import * as ts from "typescript";

const root = resolve(__dirname, "../..");
let out: string;

/** Loads the built entry file and reports its exports and the packages it pulled in. */
function loadAs(target?: string): { names: string[]; heavy: string[]; callable: boolean } {
    const env: NodeJS.ProcessEnv = { ...process.env, GCLOUD_PROJECT: "demo-mmp", FIREBASE_CONFIG: '{"projectId":"demo-mmp"}' };
    delete env.FUNCTION_TARGET;
    if (target) env.FUNCTION_TARGET = target;
    const script = `
        const e = require(${JSON.stringify(join(out, "entry.js"))});
        const files = Object.keys(require.cache).map(f => f.replace(/\\\\/g, "/"));
        const heavy = ["stripe", "@anthropic-ai/sdk", "@sentry/node"].filter(p => files.some(f => f.includes("/node_modules/" + p + "/")));
        console.log("RESULT" + JSON.stringify({ names: Object.keys(e), heavy, callable: typeof e.submitNFLPicks === "function" && !!e.submitNFLPicks.__endpoint?.callableTrigger }));
        process.exit(0);`;
    const text = execFileSync(process.execPath, ["-e", script], { cwd: root, env, encoding: "utf8" });
    return JSON.parse(text.slice(text.indexOf("RESULT") + 6));
}

describe("functions entry file", () => {
    beforeAll(() => {
        // Inside functions/, so that the build finds node_modules.
        out = mkdtempSync(join(root, "node_modules", ".entry-test-"));
        const files = ts.sys.readDirectory(join(root, "src"), [".ts"], ["**/__tests__/**"]);
        for (const file of files) {
            const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
                compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, esModuleInterop: true },
            });
            ts.sys.writeFile(join(out, file.slice(join(root, "src").length + 1).replace(/\.ts$/, ".js")), outputText);
        }
    }, 120_000);
    afterAll(() => { if (out) rmSync(out, { recursive: true, force: true }); });

    it("is the file that package.json deploys", () => {
        expect(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).main).toBe("lib/entry.js");
    });

    it("loads only the pick save on the pick save's server", () => {
        expect(loadAs("submitNFLPicks")).toEqual({ names: ["submitNFLPicks"], heavy: [], callable: true });
    }, 60_000);

    it.each([undefined, "scoreNFLWeek"])("loads every function when the target is %s", (target) => {
        const all = loadAs(target);
        expect(all.names.length).toBeGreaterThan(150);
        expect(all.names).toEqual(expect.arrayContaining(["submitNFLPicks", "scoreNFLWeek", "joinNFLPool"]));
        expect(all.heavy).toEqual(["stripe", "@anthropic-ai/sdk", "@sentry/node"]);
    }, 60_000);
});
