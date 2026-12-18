/**
 * Which callables REQUIRE an App Check token, decided by configuration.
 *
 *   APP_CHECK_ENFORCE=""                         nothing is enforced (the default)
 *   APP_CHECK_ENFORCE="admin"                    every role-gated callable
 *   APP_CHECK_ENFORCE="admin,createCheckoutSession"   plus a named one
 *
 * Set it in `functions/.env.<project>` and redeploy functions. To roll back, set
 * it to empty and redeploy. There is deliberately no "all": public and guest
 * endpoints have to be moved by name, one at a time.
 *
 * 🛑 DO NOT SET THIS YET. The production site sends no App Check tokens, so any
 * value locks out every real user of the named callables. The four blockers and
 * the stage-by-stage order are in docs/security/SECURITY-HARDENING.md.
 *
 * Never enforced, whatever the setting says:
 *   - callables marked `appCheck: "exempt"` (boot, crash and public paths);
 *   - the emulator, so tests and local development need no token;
 *   - webhooks, scheduled jobs and triggers, which do not pass through
 *     `validated()` at all.
 */
import type { AppCheckMode } from "./validated";

export const ADMIN_TIER = "admin";

export function parseEnforceList(raw: string | undefined): ReadonlySet<string> {
    return new Set((raw ?? "").split(",").map((s) => s.trim()).filter(Boolean));
}

export function isAppCheckEnforced(
    label: string,
    posture: { mode: AppCheckMode; privileged: boolean },
    env: Record<string, string | undefined> = process.env,
): boolean {
    if (posture.mode === "exempt") return false;
    if (env.FUNCTIONS_EMULATOR === "true") return false;
    const list = parseEnforceList(env.APP_CHECK_ENFORCE);
    return list.has(label) || (posture.privileged && list.has(ADMIN_TIER));
}
