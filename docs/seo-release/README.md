# Prompt 09 · P06–P26 private review

Run `node docs/seo-release/batch.mjs` from an isolated, clean checkout with Node 22+, Chrome and locked dependencies installed at the root and in functions. Use no local environment files. The command rebuilds the demo output, tests the page drafts and eight new routes, checks 21 independent patches against HEAD and exercises a combined build in a temporary directory. It never applies a patch to the checkout or publishes a page. Stop on any error and discard incomplete results.

Open `docs/seo-release/evidence/packet/Review.html` after success. This is an offline review packet with the integrated desktop and phone screenshots. The earlier concept gallery below contains illustrative examples only. It is not the release artifact. Use the packet's plan.json for the exact base, touched paths and patch hashes. Keep demo builds out of the web root.

Each patch is a separate proposal against the same base. Use git apply --check in a clean, current release branch and inspect the diff before use. Rebase and revalidate separately after each merge. Shared metadata and shell files can conflict. Never apply the whole set to a production branch. P06, P25 and P26 are metadata only. No demo listings, pricing fixtures or fake scoreboard results are inserted into existing routes. Do not release competitor or offer claims without a fresh source check.

P01–P05 have shipped. The next eight new routes remain unlisted noindex previews. Do not promote any of them without separate approval. The SEO changes in this directory remain outside the production image.

## Historical concept gallery

Start at [the private review directory](http://127.0.0.1:4187/review/) or open [P03](http://127.0.0.1:4187/review/p03/). If the local server has stopped, run Open-review.cmd from the extracted package on Windows with Node installed. The offline screenshot gallery is in evidence/index.html. Each draft has a light desktop and dark mobile capture. Do not enter real credentials. The preview uses demo configuration, blocks external connections in the page, and accepts only read requests. Following external source links opens external websites. The real header and footer are included. Account submission and live pool actions are outside the review.

## Approval boundaries

The release automation stays outside the application. No public routes, links, jobs or sitemap entries are changed by running it.

Review each row in order. The draft URLs below are relative to /review/. Use the preview's Previous and Next links to move in order. The manifest in dist/review/manifest.json contains search intent, proposed destinations, titles, descriptions, key questions and related pages. Search terms are hypotheses. Verify production canonical destinations before publishing.

| ID | Item | Publication decision |
|---|---|---|
| P03 | Generator | Released. Reuses P02’s actual grid. Test team labels, clear, print, and paper/PDF fit. |
| P04 | Prize calculator | Released. Uses shared payout math, shows unallocated cents. No transfers or winner settlement. Check partial boards, charity and splits. |
| P05 | Odds | Integrate the five checkpoints and CSV into the existing article. Remove unsupported claims only after editorial review. Check both overtime games against the linked game summaries. |
| P06 | Home | Metadata review only. Keep LandingPage, hero, menus, demo, promotions and account flows. Coordinate one title and description across runtime and prerender. |
| P07 | Pricing | Use examples to explain tiers adjacent to live quotes. Never publish fallback rates as current offers. Recheck the live quote and promotion terms first. |
| P08 | Survivor | New route. Review tie, missed pick, strike and reuse examples with current rules. |
| P09 | Pick’em | New route. Verify weekly and per-game locks. Keep deadline changes out of scoring code. |
| P10 | Confidence | New route. Exercise duplicate weights and sample score. |
| P11 | Margin | New route. Reverify missed week penalty and tie ordering against the scorer before publishing. |
| P12 | NFL Playoffs | Retain current route and seasonal availability. Integrate rank simulator beneath existing actions. |
| P13 | Props | New route. Three-question demo only. Never submit demo answers to a pool. |
| P14 | Brackets | Keep wizard, access checks and existing host buttons. Add scoring example to explainer. |
| P15 | Help | Integrate role checklist without changing current query parameters, modal behavior or invitation return links. |
| P16 | Charity | Integrate sample ledger with approved wording. No claims of automatic transfers or eligibility. |
| P17 | Comparison | New route. Recheck all linked sources and offers, units, season, country, pricing and attribution on release day. |
| P18 | RunYourPool | New route. Confirm feature support and final pricing. Preserve existing history when advising on migration. |
| P19 | OfficeFootballPool | New route. Confirm entry basis, multiple entries and separate Squares fee. |
| P20 | About | Verify owner claims. Preserve existing identity, contact information and legal links. |
| P21 | Features | Review role and plan visibility. Keep real app permission checks. |
| P22 | Browse | Integrate empty-state tips only. Keep directory, filters and data source. Never publish the example listings. |
| P23 | Live Scores | Integrate reading tips only. Keep working scoreboard, provider, refresh and sport tabs unchanged. |
| P24 | Contact | Add routing guidance above the real form. Keep submission, privacy and support workflow. |
| P25 | Privacy | Existing text extracted from PrivacyPage.tsx. Metadata review only. No legal changes. |
| P26 | Terms | Existing text extracted from TermsPage.tsx. Metadata review only. No legal changes. |

## Rebuild and verify

Use an isolated checkout containing #867 or later with the locked root and functions dependencies installed, Node 22+ and Chrome. Avoid local production credentials. Use synthetic demo variables only in this shell.

```powershell
$env:VITE_FIREBASE_API_KEY="demo-local-squares"
$env:VITE_FIREBASE_PROJECT_ID="demo-mmp"
$env:VITE_FIREBASE_AUTH_DOMAIN="demo-mmp.firebaseapp.com"
$env:VITE_FIREBASE_APP_ID="1:123456:web:demo"
npm run build:static
node docs/seo-release/build.mjs
node docs/seo-release/rehearse.mjs
node docs/seo-release/verify.mjs
node docs/seo-release/verify.mjs --candidates
node docs/seo-release/gallery.mjs
node docs/seo-release/serve.mjs
```

Stop on any nonzero exit. For a single planned release, append --page=P08 (or the intended new ID) to both rehearse.mjs and verify.mjs --candidates. Use this approach after any earlier new route ships. Only the selected destination is checked for collisions and regenerated. Ignore any older candidate files. Rebuild after promoting P02 to use the public sheet URL. Rehearsal uses an isolated scratch copy of scripts/squares-shell.tsx with only its import paths and route list changed. Compare the existing rendered shell and all anchor destinations after any navigation change. Check the test reports, print PDFs and screenshots in evidence. The optional scores.mjs refresh reads ten public ESPN scoreboards. Review the output against games.json before replacing source data. Each game row links to the ESPN summary in P05. Data are fixed at Super Bowls 50–59. Counts are descriptive.

## One page at a time

1. Refresh from main. Require P02 deployed and verified before P03. Confirm no conflicting route in the app, redirects or sitemap. Never copy the review directory, raw build, demo Firebase bundle or test artifacts to production.
2. For a new page use only candidates/Pxx/public for that one approved page. Its route.txt gives the exact preview path. Include that path in the existing route list in scripts/squares-shell.tsx in the same small PR. The source placeholder needs this step for a working footer. Preserve P01/P02 and all previous preview assets. Keep noindex,nofollow and omit preview URLs from navigation and the sitemap. Existing routes have no drop-in replacement.
3. Run build:static, current regression tests, mobile and desktop checks for the selected page, keyboard, no-JS, navigation, canonical, print and accessibility checks. Verify the production build contains the compiled header module and rendered footer. Confirm other routes and assets remain unchanged. Require review, passing CI, explicit authorization and a safe release window. Do not use admin bypass. Retain the previous www image.
4. Verify the deployed preview read-only. After separate owner approval, promote that page to the verified final path. Update the route list, canonical and sharing tags, index,follow, a relevant incoming link, one sitemap entry and forwarding from the old preview. Confirm actual HTTP responses and robots headers. Never batch publish.
5. Stop on a navigation failure, missing assets, new app errors, regressions in locks or scoring, or abnormal latency. Restore the previous www image and revert only that page’s commit. No database rollback, payment operation, live pool update or user message is involved.
