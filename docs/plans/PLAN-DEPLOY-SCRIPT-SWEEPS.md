# PLAN-DEPLOY-SCRIPT — sweeps

Run 2026-12-31 on the branch base `390c5ba4`. Re-run before changing the
helper's parser.

## S1 — Every import form in `functions/src` the graph must follow

```
grep -rnE "import\(\s*['\"]|require\(\s*['\"]\.|^import ['\"]" functions/src --include=*.ts | grep -v __tests__
```

| Site | Form | Covered by |
|---|---|---|
| `functions/src/index.ts:3` | side-effect `import "./lib/globalOptions"` | "all" trigger (plan §3.1 rule 3) |
| `functions/src/poolParams.ts:143` | dynamic `await import("./audit")` | dynamic-import rule |
| `functions/src/reminders.ts:659` | dynamic `await import("./autoLock")` | dynamic-import rule |
| `functions/src/types.ts:797` | type position `import("./shared/schemas/billingConfig")` | dynamic-import rule |

No `require("./…")` in `functions/src` today; the helper follows it anyway.
Static `import … from` and `export … from` are the remaining forms.

## S2 — `shared/**` imports leave `shared/`?

```
grep -rnE "from ['\"]\.\./" shared --include=*.ts | grep -v __tests__
```

Every hit is `shared/schemas/*.ts` → `../<file>` inside `shared/`. None leaves
the folder, so mapping `functions/src/shared/X` to `shared/X` is exact.

## S3 — Export forms in `functions/src/index.ts`

```
grep -n "export" functions/src/index.ts
```

All exports are `export { … } from "./module"`, single- or multi-line
(`./couponTemplates` spans lines 54-61). No `export *`, no `export const`.
The helper fails loudly (exit 2) if it finds no exports at all.
