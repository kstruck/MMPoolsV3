# CONTEXT.md — March Melee Pools Ubiquitous Language

## Glossary

### User
A person with a Firebase Auth account in the system. Stored in the `users/{uid}` Firestore collection. Every User has exactly one Role.

### Role
The authorization tier assigned to a User. Enforced via Firebase custom claim (`request.auth.token.role`) for Firestore rules and mirrored in `users/{uid}.role` for display. The custom claim is authoritative for Firestore rules. The Firestore field is the fallback for server-side checks during the token refresh window and is the source for admin UI queries.

Valid roles (exhaustive):
- `SUPER_ADMIN` — site-wide god mode; no restrictions
- `MODERATOR` — can view all Users and monetization (read-only), trigger password resets, send one-off emails to any User; cannot change billing, Roles, or any pool state
- `COMMISSIONER` — can create and manage their own Pools, email their own Pool members; formerly called `POOL_MANAGER` in code
- `MEMBER` — default; can enter Pools and submit picks; formerly called `PARTICIPANT` in code
- `BANNED` — blocked from entering or interacting with Pools at both UI and server (callable) layers

### Activity Log
A per-User subcollection (`users/{uid}/activity`) of timestamped events recording what a User did on the platform. Written exclusively by Cloud Functions (callable or triggered) — never directly by the client.

Activity event types (exhaustive for v1):

- `LOGIN` — user authenticated (written by `logActivity` callable)
- `LOGOUT` — user signed out (written by `logActivity` callable)
- `POOL_CREATED` — user created a Pool (written server-side in pool creation function)
- `POOL_ENTERED` — user joined a Pool (written server-side in pool join function)
- `PICKS_SUBMITTED` — user submitted picks (written server-side in picks function)
- `EMAIL_SENT` — admin sent a manual email to this User
- `ROLE_CHANGED` — an admin changed this User's Role
- `PASSWORD_RESET_SENT` — a password reset email was triggered for this User

### Admin Audit Log
A top-level `admin_audit` collection keyed by actor UID and timestamp. Records every administrative action (role changes, emails sent, password resets) from the actor's perspective. Enables forensic queries like "what did moderator X do today?" without scanning per-user activity subcollections. Written by the same Cloud Functions that write to the target User's Activity Log.

### Pool
A contest (bracket, squares grid, pick'em, survivor, margin, prop bet) managed by a Commissioner or Super Admin. A Pool has one owner (`ownerId`), optionally a separate manager (`managerUid`), and — on the three NFL types only — up to three named Co-Commissioners (`coManagers`). `ownerId` is canonical; the older `createdByUid` field is a functions-only fallback read ONLY when `ownerId` is absent, never a second owner — when both exist and disagree, the `createdByUid` holder is nobody (`poolOps.isPoolOwnerOrManager`, PLAN-CO-COMMISSIONERS D3; the NFL pick and rename gates follow the same precedence since PLAN-ADMIN-PICK-IMPLICIT-JOIN).

### Commissioner
A User with Role `COMMISSIONER`. Can create Pools and manage their own Pools. Corresponds to the existing `POOL_MANAGER` role value being renamed.

### Co-Commissioner
A Member of an NFL Pool (Pick'em, Survivor, Margin) whom the Pool's owner has named to help run it. Stored as a uid in the SERVER-OWNED `pools/{id}.coManagers` array (max 3), written only by the `setPoolCoCommissioner` callable; a Co-Commissioner must hold a Member Record. Can do the day-to-day work — edit settings, lock, extend a deadline, proxy-pick, score a week, send invites and reminders, mark members paid, record payouts, and see pre-lock pick counts. Cannot cancel, close or delete the Pool, touch Billing, or name other Co-Commissioners. Not a Role — the User keeps `MEMBER`; the grant is per Pool. Non-NFL formats have no Co-Commissioners. See `PLAN-CO-COMMISSIONERS.md` §3.

### Member
A User with Role `MEMBER`. The default role assigned on registration. Formerly called `Participant` in code.

### User Management
The admin feature set enabling SUPER_ADMIN and MODERATOR users to view all Users, change Roles (SUPER_ADMIN only), view Activity Logs, send one-off emails, and trigger password resets.

### Entry Fee
The amount a Member pays the Commissioner to enter a Pool. Money moves outside the platform (peer-to-peer); the platform only records the amount and whether a Member has paid. Distinct from Billing.

### Payment Handle
A Commissioner's identifier on a peer-to-peer payment service (Venmo, Zelle, CashApp, PayPal, Google Pay) displayed to Members so they can pay the Entry Fee. The platform never moves Entry Fee money.

### Paid Status
The authoritative per-Member flag recording that a Member has paid the Entry Fee. Set only by a Commissioner (or Super Admin), server-side; never writable by the Member. Stored on the Member Record. Some Pool types gate play on it (e.g. a Bracket may require `PAID` to submit), so it must stay commissioner-authoritative. Distinct from a Member Payment Claim.

### Member Payment Claim
A Member's honor-system self-report that they have sent the Entry Fee (`memberReportedPaid` on their own Member Record). Advisory only: it never sets Paid Status and never gates play. A Commissioner reviews claims and confirms them into Paid Status.

### Billing
The commissioner-side subscription relationship between a Commissioner and the platform for a Pool (trial, tier, price, coupon) or a Bundle. Paid via Stripe. Entirely separate from Entry Fees, which flow between Members and Commissioners.

A Pool launches **free** when its expected players are at or below the free-player threshold with no paid add-on, and otherwise on a **trial** that must be paid before it ends. One exception: a Squares Pool whose configured price is $0, with no paid add-on, launches free at any size (squares has no free-plan participant cap). A hosting checkout is always priced as the Pool's stored type (`PLAN-SQUARES-ZERO-PRICE-FREE`).

### Bundle
A prepaid multi-pool purchase made by a Commissioner. Exactly two kinds: a Credit Bundle, which grants a fixed number of Pool Credits, and an Unlimited Pass, which grants unlimited pool activations for a fixed term. Bundle products are defined by a Super Admin in the billing configuration and purchased via Stripe.

### Pool Credit
A single redeemable right to activate one Pool, granted by purchasing a Credit Bundle or by Super-Admin adjustment. A Pool Credit never expires on its own; it remains redeemable until it is used or a Super Admin revokes it. A Pool Credit may carry constraints (allowed pool format, maximum players per pool).

### Unlimited Pass
A Bundle granting unlimited Pool activations during its stated term (e.g. one year). Unlike Pool Credits, an Unlimited Pass expires at the end of its term. A Super Admin may also revoke it early. A Pool that a pass activated stays active after the pass ends. A pass covers hosting only: add-ons are bought separately, and the Pool cannot grow past the pass's player limit (Kevin, 2026-12-18).

### Coupon
A discount code a Commissioner applies to a Billing purchase (pool activation or Bundle). Attributes: discount (percentage or flat), active flag, optional expiration date, optional global max uses, optional per-user limit, optional allowed pool formats. A Coupon use belongs to exactly one completed purchase; abandoned checkouts do not consume uses.

### Coupon Template
A saved, reusable Coupon definition (e.g. "Black Friday", "Pre-Season") from which a Super Admin mints new Coupons. A template is never itself redeemable.

### Billing Charge
An immutable ledger record of one completed platform payment (pool activation, Bundle purchase, or its refund/dispute adjustment). The Billing Charge ledger is the source of truth for the accounting view in the Monetization tab.

### Pool Draft
An in-progress, unlaunched Pool configuration a Commissioner is building in the creation wizard. Exists only on the Commissioner's device; becomes a Pool when launched.

### Password Reset
An admin-triggered action that sends a Firebase password-reset email to a User via the `mail` collection + Trigger Email extension. Callable by SUPER_ADMIN or MODERATOR. Logged as `PASSWORD_RESET_SENT` in the target User's Activity Log.

### Super-Admin Dashboard
The single admin surface for SUPER_ADMIN users, organized as exactly eight tabs: Overview, Pools, Members, Operations, Test Suite, Monetization, Themes, System. Every admin capability lives in exactly one tab; no capability is duplicated across tabs.

### Operations
The Super-Admin Dashboard tab that is the sole home for one-off administrative data actions (initialize, import, sync, backfill, score, fix). Every action runs behind an explain-then-confirm guardrail and is recorded in the Admin Audit Log.

### Test Suite
The Super-Admin Dashboard tab that is the sole home for simulation and testing tools (pool simulations, tournament simulation, AI testing). Testing capabilities exist nowhere else in the admin surface.

### Sim Run
A single execution of the simulation harness, identified by a Run ID. Every artifact a Sim Run creates carries the Run ID so it can never be confused with real play and can be completely removed afterward. A Sim Run that leaves residue after cleanup is a defect.

### Test Pool
A Pool created by a Sim Run. Permanently marked with the Run's identity and excluded from all real statistics, aggregates, member-facing surfaces, and automatic season processing.

### Scenario
A declarative fixture describing one simulated contest end to end: pool settings, a synthetic schedule with predetermined results, simulated participants and their picks (hand-authored or deterministically generated), and the assertions that define pass/fail. A Scenario with no assertions is invalid — "it ran" is never a pass.

### Golden Scenario
A Scenario that exercises the real member-facing action paths (submitting picks, rebuys, scoring, finalization, payout recording) rather than fabricating state directly, so a green result certifies the production path a real Member would travel.

### Scenario Oracle
An independent computation of a Scenario's expected outcomes derived only from the fixture itself, never from the engine under test. Any disagreement between the Scenario Oracle and the engine is a finding to investigate, not a value to sync.

### Pool Lifecycle State
The derived status of a Pool over its life: `OPEN` (accepting entries), `LOCKED` (entries closed, awaiting/underway play), `LIVE` (games in progress), `FINAL` (scored, results settled), `CLOSED` (archived by admin/commissioner via `closePool`, removed from active operation). Computed by `getPoolLifecycleState`. Distinct from the raw `status` field; `CLOSED` is set by the `closePool` callable and must be visible in every Pool listing.

**What counts as `FINAL` (2026-09-09, PR #682).** Any ONE of: a non-null `finalizedAt` (the NFL season finalizer, `maybeFinalizeNFLPool`, stamps this and writes NO status — it leaves whatever `status` the pool already had, typically `OPEN` or `LOCKED`, untouched, and other paths such as `backfillPools`, cancel or archive may change it later, so `finalizedAt` is honoured independently of `status`); `isFinal: true`; any `closedVia` other than `ADMIN_CLOSE`; or a raw `status` of `FINAL`, `CANCELED`, `COMPLETED` or `ARCHIVED`, compared **case-insensitively** (the archive path stores lowercase `archived`). `closedVia: 'ADMIN_CLOSE'` wins over all of these and yields `CLOSED`, not `FINAL`. The server's `isTerminalPool` (`functions/src/lib/autoScoreDecisions.ts`) applies the `finalizedAt` / `isFinal` / status parts of this rule before scoring but does NOT read `closedVia` — so a pool carrying only a non-admin `closedVia` is `FINAL` to client readers while still scoreable server-side. Known gap: the functions-side `isFinishedPool` (`lib/poolInclusion.ts`, commissioner aggregate + member-record backfill) does not yet read `finalizedAt` or `FINAL`.

### Settlement (split pot)
A Survivor Pool ended early because the players still ALIVE agreed to split the pot (PLAN-SPLIT-POT-SETTLEMENT, 2026-10-08). Performed only by the `settlePool` callable (owner / `managerUid` / SUPER_ADMIN — never a co-commissioner), and only with the winners equal to the exact ALIVE set. It runs the season finalizer early (`maybeFinalizeNFLPool` with `force: 'SETTLED'`, which skips only the season-completeness test), so every ALIVE entry is ranked 1st, the 1st-place prize is split between them in Season Places, and season history records them as champions. The Pool then carries `status: 'COMPLETED'`, `closedVia: 'SETTLED'` and a server-owned `settlement` record; its Lifecycle State reads `FINAL` (not `CLOSED` — only `ADMIN_CLOSE` is `CLOSED`). Unlike an admin close it is NOT stats-free and it does email members; it never writes `isLocked` / `isFinal` / `scores.gameStatus`, whose triggers would misfire on an NFL pool. The recorded pot is entry fees only — rebuy dues are excluded and stated as `settlement.rebuyDuesExcluded`. After a settlement, cancellation, admin close or finalization, every NFL play path (pick, proxy pick, rebuy, join) refuses with `POOL_OVER`.

### Health Snapshot
The result of probing external integrations (ESPN API, Firestore, email delivery, Cloud Functions) via the `getAdminHealthSnapshot` callable, surfaced in the Overview tab's API Status Center. A Health Snapshot is a point-in-time reading; persisting a history of snapshots and running them on a schedule is a stated goal.

### Roster
The canonical list of every Member of a single Pool, together with each Member's Paid Status and Entry Fee owed. Materialized as one Member Record per Member per Pool. The Roster always includes the Commissioner (seeded as a Member on Pool creation) and every Member who has joined, whether or not they have played. It is the single surface a Commissioner uses to see who is in the pool and who has paid, and the same source both the member-facing payments view and the commissioner-facing payments management view read from.

### Member Record
The one document per Member per Pool (`pools/{poolId}/members/{uid}`) that is the Roster and payment truth for every Pool type. Carries the Member's identity (`userName`), role, join time, Paid Status, any Member Payment Claim, per-square dues for Squares (`unitsOwned`/`unitsPaid`), and rebuy dues where applicable (`rebuyOwed`/`rebuyPaid`, written in the rebuy transaction). Created when a Member joins (and for the owner when the Pool is created), independent of whether they have played. Deliberately separate from the playable Entry: it exists for pick-less Members and Commissioners, and it does not vary in cardinality or shape by Pool type. Membership is stored in three places that must agree — `pools/{id}.participantIds` (the array every authorization check and roster reader resolves), the Member Record, and the user-side `participations` mirror — and every join path writes all three in one transaction (`stageEnrollment` + `ensureMemberRecord` on the NFL paths; `reconcileMembership` exists in `lib/memberRecord.ts` for the same purpose but has no callers as of 2026-09-10). On the NFL types an ACCEPTED PICK is also a join: a host or a confirmed Super Admin who submits picks without ever calling `joinNFLPool` is enrolled in the same transaction as the Entry, subject to the same seat gates as an explicit join (PLAN-ADMIN-PICK-IMPLICIT-JOIN). Ordinary Members must already be on the Roster to submit. **Squares is not on the three-store invariant.** Reserving a square (`reserveSquare` / `reserveSquares`) and taking guest squares into an account (`claimMySquares`, `claimByCode`) add the uid to `participantIds` only, in the transaction that writes the squares. The `participations` mirror is then built by the `syncParticipantIndices` trigger from `squares[].reservedByUid`, and no Member Record is written by those callables. A guest — a player with no account — is not a Member at all: their squares are held by the hash of a key in their browser (`squares[].guestKeyHash`), and they become a Member when they claim those squares into an account (PLAN-SQUARES-REOPEN A2/A3).

### Entry
A Member's playable participation record in one Pool — the picks, bracket, squares, or selections themselves. Its cardinality and shape are per Pool type: some types allow more than one Entry per Member (Bracket, Playoff). Distinct from the Member Record: an Entry is about play, a Member Record is about membership and money. A Member may appear on the Roster (Member Record) before any Entry exists.

### Pool Homepage (Overview)
The member-facing landing view for a single Pool (the "Pool Home" tab, formerly "Overview"). Shows that Pool's slate, live scores, standings, consensus, and the member's own performance — only the cards that apply to the Pool's type. The tab is reflected in the URL so the browser Back button steps through tabs rather than leaving the Pool.

### Consensus
The distribution of how players picked each game — the share who picked each team. Distinct from Live Win Probability (a game-outcome estimate). Consensus has two scopes: Pool Consensus and Site-Wide Consensus. Consensus replaces the former fabricated "win probability" pick tile.

### Pool Consensus
Consensus over the entries of one Pool: of the members who picked a given game, what percentage took each team. Produced as a Pool-scoped server aggregate and **visible live, at all times** — recomputed on every submit, never gated on a lock. It is never computed on the client from raw entries, so it exposes counts only and never says who picked what.

> 🔨 **Kevin's ruling, 2026-08-11** (`PLAN-COMMISSIONER-BLIND-PICKS` Q4, overruling that plan's own recommendation). This entry previously read *"revealed per game only after that game's effective lock"*, and the client enforced that in `PickDistribution`. Both are gone: a live crowd split is a product feature, and what commissioner-blind picks protects is an **individual's** pick, which an aggregate cannot express. Known and accepted consequence: in a very small Pool the split is close to identifying. Reopening that is a product decision, not a bug.

### Pick Reveal
When one Member's actual pick becomes visible to another. Enforced **server-side only**, by the `getPoolPicks` callable — no client re-derives it, and raw entry documents stay unreadable until the Pool is `FINAL`/`COMPLETED`.

The boundary is the **same instant the picker's own deadline was**, so nobody is shown a pick the picker could still change:

| Pool shape | A pick reveals |
|---|---|
| Pick'em, per-game lock | per GAME, as each kicks off |
| Pick'em in weekly-lock mode (confidence or not), Survivor, Margin | the whole WEEK at once, at its single deadline |
| Pick'em, per-game lock, confidence points on | per GAME — pick AND weight — as each kicks off; a game that has started is closed by every path (`PLAN-CONFIDENCE-PER-GAME-LOCK`) |

**Points-left total (Pick'em only, `PLAN-PTS-LEFT-HIDDEN-TOTAL`, Kevin 2026-11-23).** Before a pick reveals, `getPoolPicks` may still send ONE number per entry: the points on that entry's hidden picks whose games are not decided (confidence weights summed, or one per pick). It is never a pick, a team, or a per-game weight. It lets Pts Left and Max show a figure for every Member. The Commissioner turns it off with `settings.shareHiddenPointsLeft: false` (default on); then nothing is sent and those cells read "?" until the games kick off.

**Who may read a reveal:** any **proven Member** of the Pool (Kevin's ruling, 2026-08-14 — *"make it visible for all users if pool is locked"*), the Commissioner, and Super Admin. A non-member is refused. Membership for THIS read is a **canonical Member Record** — one carrying a server-stamped `joinedAt`, which no client path can write. `participantIds` is deliberately **not** accepted here, and is separately server-owned in `firestore.rules` because it is an authorization input.

> ⚠️ **Both halves are needed and they do different jobs.** The rules lock stops FUTURE manager writes; requiring a canonical record ignores the ones already there, since a pool created before that lock carries an array a manager could already have added anyone to. Locking a door does not evict who is inside. Cost, accepted by Kevin 2026-08-14: a member on a legacy pool with no server-written record sees no picks until a join path writes them one.

> ⚠️ **This SUPERSEDES `PLAN-COMMISSIONER-BLIND-PICKS` Q5**, which read *"Does anything change for ordinary members? **No.**"* Members now see the same reveal a Commissioner does. What did **not** change is the TIMING — the widening is about **who**, never **when**.

**One Commissioner-only exception:** the per-Member *completeness count* ("14 of 16 Picks Set") is returned live, before any reveal, because chasing missing picks is the Commissioner's job. Members receive it only once the week reveals — otherwise the whole Pool could watch each other's sheets fill in before kickoff. A Member who has left the Pool is filtered out of a Member's view entirely, though the Commissioner still sees their entry.

### Site-Wide Consensus
Consensus aggregated across every Pool on the platform for a given game/week: of all players site-wide who picked that game, the percentage on each team. Maintained by a server aggregation (no client may read every Pool's entries) built from per-Pool shards and rolled up idempotently. Scoped by Pool type (never one blended figure across types) and **published live**, as aggregate counts only — individual picks are never exposed. The client reads the resulting projection. Same ruling as Pool Consensus above: the former "only after a game's effective lock" wording is superseded.

### Live Win Probability
A real, game-outcome win estimate for an in-progress or scheduled NFL game, sourced from ESPN's win-probability data and stored on the game record. Distinct from Consensus (which is about picks, not outcomes). Shown alongside the live score and Consensus on the Pool Homepage.

### Performance Stats
The persisted, real per-player performance record used by metrics and Player Profiles: per-week correct/incorrect (W-L), accuracy, rank percentile, streaks, and pool-type-specific figures (survival, margin). Derived when a week is scored and rolled into per-user aggregates. Replaces the previously fabricated radar/accuracy values. "League average" comparisons are the real Pool or Site-Wide averages of these stats, never hardcoded constants.

### Player Profile
A per-player page showing that player's Performance Stats across all Pools they have entered: performance chart, weekly record, pick history, team-by-team performance, yearly record, and Profit. Reads a sanitized public projection of the player's stats — never the player's private per-user aggregates or per-Pool history, which stay owner-readable because they span unrelated private Pools. The projection exposes aggregate and finalized/scored data only, and carries no Pool identifiers — an anonymous visitor can never infer which (possibly private) Pools a player belongs to; per-Pool detail is revealed only to the player themself, co-members of that Pool, and admins. A player's pick history shows only picks that have already been scored (stricter than the per-game lock gate), so the profile never leaks un-revealed picks. Modeled on a public expert profile but without gambling "units." Achievements are hosted by the profile but awarded by a separate future feature. Every Pool member has one, and an Expert renders through the same profile.

### Profit
The net money a player has won across all Pools they have participated in: prizes recorded for them via Payout Records (whether or not the Commissioner has settled them yet) minus Entry Fees owed. Aggregated per player for the Player Profile. Entry Fees and prizes move peer-to-peer; Profit is a recorded figure, not money the platform holds. A Pool whose payouts have not yet been recorded still counts its Entry Fees, and the profile discloses how many Pools have payouts pending — the figure is never silently incomplete.

### Payout Record
A Commissioner's server-logged statement that a prize amount was awarded to a Member in a Pool, including whether it has been settled yet. The platform records the figure and the settlement state; the money itself moves peer-to-peer. Payout Records are the sole source of the prizes side of Profit — the platform never computes or fabricates a payout a Commissioner did not record. A Payout Record **may name a week** (a Weekly Prize award, bound to that week's published places and frozen prize) or an entry with no week (a Season Prize award, bound to the Pool's published season places); such bound awards live at a deterministic id, so recording twice records once, and are corrected by supersession after a rescore. A record with no entry (bonus, adjustment) is free-form. Every prize is **displayed until recorded** — the published figure is an estimate the Commissioner turns into a Payout Record by ticking it in the Payment Ledger (ADR 0008).

### Squares Winner Record
One document per prize claim on a Squares Pool (`pools/{poolId}/winners/{id}`): `q1`, `half`, `q3`, `final`, each with an optional `_reverse` twin, `final_rollover` for an unclaimed final prize, and `event_*` for each score of an Every-Score-Pays Pool. It names the winning square, who holds it, and the dollar amount — it is what the pool page shows, what the winner email is sent from, and what a Commissioner pays from. It is **not** a Payout Record: Squares predates the Payment Ledger and does not use it. Written only by Cloud Functions, and it **follows the scores**: every score pass recomputes what the rules call for (`shared/squaresPayouts.ts`) and writes only the differences, so a period that finalized late or a corrected score brings the records back in line. What is on record is not re-decided by later changes to the grid — a name put on an unsold winning square afterwards does not win it. The rules it carries: **charity comes off the pot first**, and prize percentages apply to what is left; **reverse winners** means the winning square and the digit-swapped square each claim half, and one square holding both claims takes the whole prize; an **unsold** claim either stays with the organizer (recorded `Unsold`, with its amount) or, with rollover on, moves to the next period (recorded `Rollover`, $0), and an unclaimed FINAL prize goes to the last player who won or to a one-time server-side random draw. **"Paid" on a Winner Record means the PRIZE was handed over** (`isPaid`, with `paidAmount` — what the prize was at that moment); it is unrelated to `squares[].isPaid`, which means the player paid for the square. A Squares Pool created before 2026-11-10 keeps its records exactly as they were written under the earlier rules (PLAN-SQUARES-REOPEN D14).

### Squares Game Link
The live game a Squares Pool is scored from: `gameId`, `gameTime` (the kickoff) and `league` on the pool, written by the game picker (in the wizard at creation, or on the manage page). Linking also sets the grid to lock itself at kickoff. **A grid that has played a game is bound to that game:** once it has Squares Winner Records, a score history (`scoreEvents`), or scores showing play, linking a DIFFERENT game is refused, because its winner records, any final-prize draw and the score sync's per-pool markers all belong to the game it played. Re-linking the SAME game is allowed, and keeps the scores. A game that has kicked off cannot be linked. (`src/utils/linkSquaresGame.ts`; tests in `linkSquaresGame.test.ts`. PLAN-SQUARES-SERVER-FIELDS makes the link a server callable, `linkSquaresPoolGame`, which enforces the same rule.)

### Weekly Prize
The whole-dollar amount an entry is owed for its place in one scored week of an NFL Pool with a weekly pot: the frozen per-week pot (weekly allocation ÷ weeks in season) × the payout place percentages, ties splitting the covered places evenly. Published by the scorer on the week's recap together with the full ranking (`weeklyPlaces` + `weeklyPrize`), frozen at first publication, re-ranked but never re-priced on a rescore, and `null` when the week has no weekly pot. An estimate the Commissioner settles peer-to-peer; not money the platform holds.

### Season Prize
The whole-dollar amount an entry is owed for its final season place: the frozen season pot (the whole net pot for a single-pot Pool, the season half for a Hybrid Pool) × the payout place percentages, ties — after the season-tie cascade (Pick'em: most correct picks; Margin: the standings cascade in full) — splitting the covered places evenly. Published on the Pool at Season Finalization (`seasonPlaces` + `seasonPrize`), frozen there, and re-ranked but never re-priced if a rescore re-finalizes. Same estimate-until-recorded rule as the Weekly Prize.

### Season Finalization
The automatic settling of an NFL Pool's competitive results once its last scheduled week is scored: final ranks and season history are written for every Member who actually played, without any human action, and are re-derived (not frozen) if results are later corrected. Distinct from admin close (an administrative archival that settles nothing) and from recording payouts (a separate Commissioner action). Stats never wait on a human; money always does.

### Profile Subject
The entity a Player Profile page describes: either a Player (a User) or an Expert. Both kinds share one profile shape and one public projection; an Expert carries no money figures.

### Expert
A synthetic Profile Subject representing a non-player pick source tracked against real game results — e.g. ESPN FPI or the Vegas line. An Expert has a per-game pick record like a Player but no Pools, Entries, Entry Fees, or Profit.

### Achievement
A badge earned by a Player and displayed on their Player Profile. The awarding engine is a separate future feature; the profile hosts earned Achievements from day one and shows an honest empty state until the engine exists.

### Expert Picks
A planned feature surfacing outside "expert" picks per game (and their records) to Pool members, modeled on public pick-aggregator sites. Deferred: it depends on choosing a compliant data source (licensed feed / official API / admin-curated import) before implementation — third-party scraping is out of scope pending that decision.

### Roster Summary
A server-maintained projection per Pool (`pools/{poolId}/rosterSummary`) holding aggregate figures — member count, Dues Collected, Dues Expected, paid/unpaid counts, and a derived guest/unclaimed-squares dues bucket (so unclaimed Squares money is not lost when the `"guest"` sentinel is excluded from Member Records). Readable only by the Pool's Members, Commissioner, and admins. Updated in the same transaction as every membership/payment mutation, so it never lags the Member Records it summarizes. Exists so a Member can see the honest pot before the Pool locks, without being granted read access to other Members' raw Entries.

### Pool Homepage
The member-facing landing view for a single Pool, showing that Pool's standings, charts, deadline state, and only the cards that apply to that Pool's type (e.g. a Survivor card appears only on a Survivor Pool, a Margin card only on a Margin Pool). Every Pool has exactly one Pool Homepage regardless of type. Distinct from the Commissioner Hub, which spans many Pools.

### Commissioner Hub
The multi-Pool management surface for a Commissioner, listing every Pool they own or manage and summarizing them with Commissioner Aggregate Stats. Reached from the header's "Manage My Pools" entry. Distinct from "My Entries", which lists the Pools a User participates in as a Member. The two are separate destinations even though a Commissioner is usually both.

### Commissioner Aggregate Stats
The server-maintained rollup describing a Commissioner's footprint across all their Pools: number of Pools managed, total Members, Dues Collected, Dues Expected, and total Payouts recorded. Maintained by a Cloud Function that triggers on Member Record writes (membership/payment changes), not on Entry pick/score writes; never trusted from a client-computed blob. Dues are computed by per-Pool-type adapters — Squares dues come from per-square units, and rebuy dues (e.g. Survivor rebuys) are included from the payment ledger — so the figures are not a naive `fee × members`. Only Pools passing the shared inclusion predicate count (excluding COMPLETED, archived, CANCELED, ADMIN_CLOSE, and `sim-*` test pools). "Revenue" language is avoided on Commissioner surfaces because Entry Fees move peer-to-peer and the platform never holds the money — the honest words are Dues Collected and Dues Expected.
