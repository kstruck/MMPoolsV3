/**
 * The file that Cloud Functions loads (`main` in package.json).
 *
 * WHY IT EXISTS. Every function's server used to load `index.ts`, so a pick save
 * on a sleeping server first loaded Stripe, the Anthropic SDK, Sentry and every
 * other function. Measured in production, 2026-12-23 to 2026-12-31: such a save
 * took 8.0 s at the median, and 5.4 s of it was the server starting.
 *
 * Google sets FUNCTION_TARGET to the one function that a server runs. For a
 * function listed here, only its own module is loaded. In every other case, and
 * when `firebase deploy` lists the functions (no FUNCTION_TARGET), `index.ts` is
 * loaded as before, and it stays the only list of what is deployed.
 *
 * `require`, not `import`: the choice has to be made before anything loads, and
 * the exports have to be there as soon as this file has run.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
const DIRECT: Record<string, () => Record<string, unknown>> = {
    submitNFLPicks: () => require("./nflPools"),
};

function load(target: string | undefined): Record<string, unknown> {
    if (!target || !Object.prototype.hasOwnProperty.call(DIRECT, target)) return require("./index");
    // The same two steps that index.ts does before it loads a function module.
    require("./lib/globalOptions");
    const admin = require("firebase-admin");
    if (!admin.apps.length) admin.initializeApp();
    return { [target]: DIRECT[target]()[target] };
}

module.exports = load(process.env.FUNCTION_TARGET);
