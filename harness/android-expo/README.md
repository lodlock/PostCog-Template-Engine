# PTE Android harness (Stage 3)

A minimal Expo SDK 58 / React Native 0.88.1 application (`com.postcog.pte.harness`) that
consumes PostCog Template Engine **only from packed tarballs** and exercises it on Android.
It is a test host, not a product. Plans: `docs/stage3/STAGE3_ENVIRONMENT_PROPOSAL.md` and
`docs/stage2/STAGE3_NATIVE_VALIDATION_PLAN.md`.

Stage 3A (this folder) prepares the JavaScript side only. **Prebuild, Gradle, adb, emulators
and device access belong to Stage 3B/3C and need separate approval.**

## Isolation

Dot-source the environment script in every PowerShell session that works on the harness:

```powershell
. harness/android-expo/scripts/env.ps1
```

It sets, for the current process only, the npm cache (the repository's `.npm-cache`),
`TEMP`/`TMP` (`harness/android-expo/.tmp`), the Expo CLI home (`.expo-home`), telemetry off and
`EXPO_NO_METRO_WORKSPACE_ROOT=1`. With `-Gradle` (Stage 3B only) it also sets
`GRADLE_USER_HOME` and `ANDROID_USER_HOME` inside the harness. Nothing machine-wide changes.

The harness is not an npm workspace of the repository: always install with
`--workspaces=false` from this folder.

## Packed PTE

```powershell
node harness/android-expo/scripts/pack-pte.cjs  # runs npm run build, then packs the five packages into vendor/pte
cd harness/android-expo
npm install --workspaces=false
node scripts/verify-packed-install.cjs
```

`pack-pte.cjs` always rebuilds first: Vitest runs on the TypeScript sources, so a stale `dist/`
would pass every test and still be packed. Tarballs are named after their content hash
(`postcog-<pkg>-<version>-<sha256:12>.tgz`), so a changed package always gets a new path; `npm install` then rewrites the lockfile integrity and
replaces the installed copy. Do not rely on `npm ci` after a re-pack: in Stage 3A it completed
without error while `package.json` named the new archive and the lockfile still named the old
one. Run `npm install` first, then
`npm ci` and the verifier. `verify-packed-install.cjs` checks the archive hashes, the
package.json and lockfile entries, and compares every installed file byte for byte with the
archive. `vendor/pte/manifest.json` (committed) records the source commit, versions and hashes;
the archives themselves are not committed and must be re-packed from that commit.

## Metro

`metro.config.js` makes the harness the only project root and watch folder, resolves modules
only from `harness/android-expo/node_modules`, and blocks the repository's `packages/`,
`examples/` and root `node_modules` (in this worktree and in the base checkout) as well as every
sibling worktree. It refuses to load if a block pattern would match the harness.

```powershell
node scripts/verify-metro-config.cjs   # block list and settings, no bundling
node scripts/verify-bundle.cjs         # release bundle via expo export:embed + source-map audit
```

## Screens

Standalone, Hosted (host tabs, navigation groups, badges, Back, keyboard avoidance, theme,
appearance and density changes, host confirmation dialog), Degraded (newer-minor definition),
Language (en/it, decimal input), Persistence (SQLite single-writer and atomic adapters,
concurrent writers, stale profile, corruption and quarantine, export/import), Slider, Workload
(W1 typing, W2 session, engine timings), Scaling (W3 at 100/250/500 nodes) and Narrow (320/360 dp
container).

Measurements are logged as `PTE_STAGE3_MEASUREMENT {json}` lines and harness events as
`PTE_HARNESS <screen> ...`; Stage 3C collects them from logcat. Render counts use a counting
component registry because React Profiler callbacks do not run in production builds.
