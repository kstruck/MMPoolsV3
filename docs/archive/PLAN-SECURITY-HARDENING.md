# PLAN — security hardening: server-side validation, abuse limits, CSP

> **STATUS: SHIPPED.** Merged 2026-12-16 as PR #888 (`8bb11da5`). Functions, `www`
> and Firestore rules were deployed on 2026-12-18.
> The full record (findings, evidence, deploy order, rollback) is
> [`docs/security/SECURITY-HARDENING.md`](../security/SECURITY-HARDENING.md).
> Review log: `PLAN-SECURITY-HARDENING-REVIEW-LOG.md`.
> Sweeps: `PLAN-SECURITY-HARDENING-SWEEPS.md`.

Kevin, 2026-12-15, asked for a complete hardening pass after a frontend audit
scored 3/6, implemented and tested, with no deploy and no production change.

**Classification (`mmp-change-control` §1): PLAN-GATED — authorization and
money.** `firestore.rules` changes what a client may write; checkout, coupons
and the Survivor rebuy change when money moves. The rebuy path writes fields
the LIVE NFL scorer reads (`lastRebuyWeek`).

## Decisions

| # | Decision | Why |
|---|---|---|
| D1 | Profile writes stay direct Firestore writes, validated in the rules | The document is written at every sign-in. Moving it behind a callable would change sign-in for everyone |
| D2 | Rules check only CHANGED values | Old profiles and pools hold values the new limits refuse. They must stay editable |
| D3 | One list of cases drives the form validator and the rules | Two validators that disagree show a member an unexplained error |
| D4 | The ban check lives in `validated()` | About forty callables did not have the line |
| D5 | App Check enforcement is an environment value, empty by default, with no "all" | The 2026-07-30 outage. Nothing may be enforced until the blockers are fixed |
| D6 | The bracket password is checked in `createBracketEntry` | That is the call the site makes; `joinBracketPool` has no caller |
| D7 | The rebuy week is checked against the NFL schedule | The browser chose it, and the deadline and the strike-free weeks both depend on it |
| D8 | The stricter CSP ships as report-only | Cloudflare adds inline scripts to our pages. Enforcing now would break them |
| D9 | `redeemCoupon` only validates | It counted a use at each call although checkout reserves the real one |

## Risks

- An old open tab that saves an `http://` or bare-domain social link gets an
  error after the rules deploy. A reload fixes it.
- A bracket pool that already has a password starts to ask for it.

## Out of scope

Moving waitlist addresses off the public pool document (needs a data
migration), App Check enforcement, and cloud console settings.
