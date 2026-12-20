# P04 private review calculator

## Boundary
Only the standalone estimator in docs/seo-release may change. No live data, backend, payout engine, hosting path, existing pool or indexing change. This is an offline deliverable. Rollback is to discard the review package.

## Method
At most 100 squares at $10,000 each. Convert validated cent price to integer cents once. Multiply gross cents by the whole charity percentage then divide by 10,000 and floor to whole dollars. Deduct that many dollars in cents. Round each quarter independently to the nearest cent, half up. Report any remainder or overage. Cross-check against the existing shared function and flag any difference to the user. Never use the estimate as a settlement record.

## Adversarial review
- Floating point multiplication before flooring can lose $1 at 29% of $100. All intermediate integers stay below 10,000,000,051, well under the safe integer bound. Check against a BigInt reference for all 5,050,101 previous cases.
- Invalid fields, totals other than 100%, fractions of a cent, and missing inputs must suppress estimates. Include zero, full allocation, overage and reset.
- Avoid hidden divergence from existing pools. Show a warning on difference. Correcting existing pool behavior requires separate authorization, a versioned policy and a plan preserving historical outcomes.
- A publication may expose draft navigation. Keep the review server on loopback with noindex, isolated demo configuration and no external submissions.

## Sweep
Reviewed squaresPot and periodBase in shared/squaresPayouts.ts, the shared prizePot helper, statsTrigger, PoolRoute, StepSquaresPayouts, PayoutsPanel and the docs calculator. Only docs/seo-release/tools.js supplies inputs to this estimator. build.mjs bundles that entry point and prepare.mjs copies the bundle to isolated candidates. No server callers import the estimator. Rebuild both and verify the browser outputs. Keep P03 source and published app untouched.

## Release extension · 2026-12-14
Kevin approved the review build. Extend this plan only to the noindex standalone preview, its static assets, shared shell route registration and browser tests. Ship the reviewed estimate in a dedicated browser bundle with a read-only comparison to the existing shared function. No real pool inputs, settlement, stored records, rule updates or new network requests. Never replace the existing engine. No-JS gets the worked example. Confirm the preview is absent from the sitemap. Rollback restores the preceding www image.

## Review log, round one and final scope

1–2. The suggestion to divide by 100 instead would give cents. We need whole DOLLARS. Percent is an integer 0 through 100, never basis points. Gross cents times percent divided by 100 converts percent, then another 100 converts cents to dollars. Floor once and multiply by 100 for cents. The largest charity numerator is 100,000,000 × 100 = 10,000,000,000. Bound holds.
3. Validate four whole weights from 0 to 100 totaling 100. Round each net cents × weight / 100 half up independently and show the signed difference as surplus or overage. Never settle or redistribute.
4. BigInt reference tested each gross cent 0 through 50,000 inclusive × 101 whole percentages, plus every price-cent conversion and targeted max board, zero, tie and remainder cases. No exhaustive claim beyond these dimensions.
5–7. Local artifact #148 is loopback only. This next change is specifically an unlisted www preview reachable by URL on the only deployment environment. It contains no private content, no access restriction or claim of secrecy. Use the same robots meta directive as P03. No shared nginx or robots.txt changes. Check HTML, sitemap absence, and exclusive static path. Keep app routing, homepage and existing pages unchanged. Shared header auth behavior remains as today.
8–9. No calculator requests or persistence. Test zero extra requests during edits. Bundle the pure reference from shared/squaresPayouts.ts at 7bdcccc6 at build preparation with no services or config. No runtime shared module dependency. Keep keyboard and static fallback usable.
10. Before releasing, record the immediate prior healthy Coolify image and verify the commit range contains this preview only. If unrelated changes intervene, stop. Restore that image only if still isolated, revert the single commit, and verify the preview is unavailable. Use content-hashed assets. Purge only the preview path if stale.

Round two, gpt-5.6-terra, clean. Rechecked public, src, scripts, nginx.conf and sitemap on 7bdcccc6. No route collision. Only the standalone shell route list needs registration. Keep the plan, isolated preview assets and regression checks in this change.
