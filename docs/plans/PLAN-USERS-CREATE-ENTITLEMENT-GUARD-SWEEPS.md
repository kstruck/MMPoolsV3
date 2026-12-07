# PLAN-USERS-CREATE-ENTITLEMENT-GUARD — sweeps

Deterministic grep run on `fix/users-create-entitlement-guard` against
`origin/main` @ `e26a850`. Re-run before implementing.

Purpose: the finding is a CREATE branch omitting a protection its sibling UPDATE
enforces on server-owned fields. The sweep asks: **is `users` the only place
this pattern occurs?** i.e. every client-writable `create`/`write` branch that
is not `if false` and not SUPER_ADMIN-only — does it either deny create, pin its
fields, or leave a server-owned field forgeable?

## S1 — Every client-writable create/write branch

```
grep -nE "allow (create|write|.*create)" firestore.rules | grep -v "if false"
```

| Line | Path | Branch | Classification |
|---|---|---|---|
| 8, 14, 1156, 1167, 1212, 1224, 1309 | prop_questions, nfl_games, config, system, tournaments, themes, settings | `if isSuperAdmin()` (+ doc-id guards) | **SUPER_ADMIN-claim-gated** — not client-exploitable |
| 809 | `pools/{}/ai_requests` create | `auth && userId==uid && isPoolParticipant() && billing.featuresUnlocked.aiCommissioner` | **pinned** — userId bound, participant + paid-entitlement gated |
| 822 | `pools/{}/announcements` create/update/delete | owner / managerUid / NFL co-manager / SA | **authz-scoped** — no forgeable server-owned field |
| 852 | `pools/{}/messages` create | `authorUid==uid && kind!='AI' && authorName!='AI Commissioner' && text bounds && timestamp ≤ now+60s` | **pinned** — identity, kind, byline, ordering all bound |
| 1083 | `pools/{}/shareClicks` create | `auth != null` | **analytics, acknowledged in-rule** — no server-owned field written; read-gated to owner/SA |
| 1092 | `users/{uid}` write | create: role-only (BUG); update: 6-field block | **THE FINDING — create laxer than update. Fixed by this plan.** |
| 1297 | `referrals` create | `referredUserId==uid && status=='pending' && creditAwarded==false` | **pinned** — `referrerId` unpinned but award side (`creditReferralOnPayment`) blocks `referrerId===ownerId` and only credits a server-written referral tied to a real paid activation |

## S2 — Result

`users/{uid}` (line 1092) is the **only** client-writable create branch that
omitted a protection its sibling enforces on server-owned fields. Every other
branch either denies create (`if false`, not listed above), is
SUPER_ADMIN-claim-gated, or explicitly pins/scopes its create payload. The
`members/{uid}` rule is the positive control: its update uses
`hasOnly(['memberReportedPaid','memberReportedAt'])` and its create is `if
false`.

Blast radius: bounded to this one rule. No sibling create branch needs the same
fix.
