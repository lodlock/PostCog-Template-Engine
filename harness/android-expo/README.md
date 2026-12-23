# PTE Android harness (Stage 3)

A minimal Expo SDK 58 / React Native 0.88.1 application (`com.postcog.pte.harness`) that
consumes PostCog Template Engine **only from packed tarballs** and exercises it on Android.
It is a test host, not a product. Plans: `docs/stage3/STAGE3_ENVIRONMENT_PROPOSAL.md` and
`docs/stage2/STAGE3_NATIVE_VALIDATION_PLAN.md`.

Stage 3A (this folder) prepares the JavaScript side only. **Prebuild, Gradle, adb, emulators
and device access belong to Stage 3B/3C and need separate approval.**

## Isolation

**Run every npm, npx, Expo or node command through the wrapper** (from any shell):

```powershell
pwsh -NoProfile -File harness/android-expo/scripts/pte.ps1 npm run typecheck
pwsh -NoProfile -File harness/android-expo/scripts/pte.ps1 expo --version
pwsh -NoProfile -File harness/android-expo/scripts/pte.ps1 --pte-cwd <dir inside the repository> npx tsc --noEmit
```

The wrapper applies `env.ps1` in its own process, verifies that every isolation variable resolves
inside the repository, refuses global installs and npm commands that write user configuration or
publish, runs in an explicit working directory, and tees output to `.tmp/logs/`. It compares the
user-level npm log folder, `~/.expo` and `~/.npmrc` before and after, and exits with code 90 if
any of them changed. npm's own debug logs go to `.tmp/npm-logs`.

`env.ps1` can still be dot-sourced directly for Gradle work (`build-android.ps1` does this):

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

Then execute the installed compiled packages (Stage 3B):

```powershell
node scripts/smoke-compiled.cjs   # writes artifacts/reports/smoke-compiled-<UTC time>.json; prints PTE_COMPILED_SMOKE ok
```

It runs `node_modules/@postcog/*/dist` directly and fails if any PTE module resolves to the
TypeScript sources, the monorepo's workspace links or another copy. It covers the public exports,
slider quantization, read-only behavior, schema validation and presentation resolution, and the
persistence API. Archive hashes prove the bytes match the archive; this proves the archive's
compiled code behaves like the source.

## Native builds (Stage 3B)

Never `expo run:android`, `installDebug` or any adb/device task. Debug and release are built one
after the other, never concurrently.

```powershell
cd harness/android-expo
. scripts/env.ps1 -Gradle                         # Gradle/Android homes, JDK, SDK, temp: this process only
npx expo prebuild --platform android --no-install # regenerates android/ (ignored); package.json is not changed
pwsh -NoProfile -File scripts/build-android.ps1 -Variant debug   [-Offline]
pwsh -NoProfile -File scripts/build-android.ps1 -Variant release [-Offline]
pwsh -NoProfile -File scripts/verify-apk.ps1
node scripts/verify-bundle.cjs --map artifacts/release-maps/<the .packager.map> --report bundle-gradle-release
```

- `plugins/with-harness-android.js` (applied by prebuild): arm64-v8a only, no JitPack
  repository, and the Gradle distribution pinned by its official SHA-256.
- `build-android.ps1`: writes the repository-local `.gradle-home/gradle.properties` (no daemon,
  2 workers, no parallel projects, no SDK or JDK auto-download, Kotlin in-process), verifies the
  generated project, runs the whole build at BelowNormal priority, bounds native compilation with
  CMake job pools (`scripts/gradle/harness-resources.init.gradle`), samples CPU, memory and disk
  every 15 s, and stops its own build if free space falls below 50 GB.
- Signing: both variants use `android/app/debug.keystore`, which is the Expo template's public
  debug keystore. The release APK is for local testing only and must never be distributed.
- `verify-apk.ps1`: signature, signer, package, SDK levels, ABI, permissions, manifest facts,
  16 KB alignment, Hermes bytecode, and the preserved source maps and R8 mapping. With
  `-Preserved <build id>` it checks an existing build instead and changes no artifact.
- Reports and artifacts are never overwritten. A new APK may not be used on a device until the
  owner authorizes it in `scripts/device/approved-builds.json`.

## Metro

`metro.config.js` makes the harness the only project root and watch folder, resolves modules
only from `harness/android-expo/node_modules`, and blocks the repository's `packages/`,
`examples/` and root `node_modules` as well as any
worktree under `.worktrees/`. It refuses to load if a block pattern would match the harness.

```powershell
node scripts/verify-metro-config.cjs   # block list and settings, no bundling
node scripts/verify-bundle.cjs         # release bundle via expo export:embed + source-map audit
```

## Screens

Standalone, Hosted (host tabs, navigation groups, badges, Back, keyboard avoidance, theme,
appearance and density changes, host confirmation dialog), Degraded (newer-minor definition),
Language (en/it, decimal input), Persistence (SQLite single-writer and atomic adapters,
concurrent writers, stale profile, corruption and quarantine, export/import), Slider, Workload
(W1 typing, W2 session, engine timings), Scaling (W3 at 100/250/500 nodes), Checks (validation with
hidden invalid fields, confirmation, a sensitive field, the unavailable state, the error boundary)
and Narrow (320/360 dp container).

The floating button opens the menu with the screen list, the active screen's controls and its log. Drag it out of the
way; it always stays above the keyboard. Its transparency is set in the menu, from 0 to 90%. Module screens have no other harness controls on them.

The host code (Back, dispatch, keyboard and inset wiring) is tested on shims with
`npm run test:harness` from the repository root.

Measurements are logged as `PTE_STAGE3_MEASUREMENT {json}` lines and harness events as
`PTE_HARNESS <screen> ...`; Stage 3C collects them from logcat. Render counts use a counting
component registry because React Profiler callbacks do not run in production builds.

## Device sessions (Stage 3C)

Sessions run only from the canonical `main` checkout and only with an approved build.
`scripts/device/approved-builds.json` lists each build's commit, APK hashes and the owner's
authorization; `s1-session.ps1 init` uses its `current` build. It checks:

- the repository: `main`, not a linked worktree, the same root commit, registry committed;
- the APK: SHA-256, size, and the verification report that names its build commit;
- the source: whether the files that go into an APK differ from the build commit. Documentation
  commits do not count. If source differs, `init` stops unless `-AcceptSourceDrift` is given, and
  Metro never starts.

To approve another build, the owner authorizes it, then its entry is added and committed. Finished
sessions are listed under `closedSessions` and cannot be written to.

The current build has two test configurations. The release APK embeds its JavaScript. The debug APK
contains none and gets it from Metro, so `scripts/verify-debug-js.ps1` proves what Metro would serve;
`metro-start` repeats its quick part. A `pass` or `fail` needs `-Config release` or `-Config debug`.

A harness that the session did not install is never replaced, with one exception: the exact build
recorded under `installedReplacement`. `scripts/device/s1-adopt.ps1` verifies its identity and keeps a verified copy
of its data; `adb-safe.ps1` then allows `install -r` only.

Every phone command goes through `scripts/device/adb-safe.ps1`, and the session journal is kept
by `scripts/device/s1-session.ps1` in `docs/stage3/s1/sessions/<session>/`. The wrapper uses only
the adb executable that owns the running server (checked before every command), adds the
confirmed serial to every device command, and accepts only an explicit allowlist of S1 command
forms (no shell operators or compound commands). Every change is journaled as an intent before it
runs and reconciled against the device afterwards. Failed check queries stop the command, and
touch input is sent only while the harness has focus. Push sources must be registered session
files; pull sources must be session-owned device files. `scripts/device/test-adb-safe-policy.ps1` checks the policy
and the reconciliation of interrupted operations, `test-s1-provenance.ps1` the build and
repository checks, `test-s1-replacement.ps1` the replacement rule, and `test-evidence-integrity.ps1`
that evidence survives Git unchanged, all without touching a device or starting adb. The recovery procedure for the owner is in `docs/stage3/s1/RECOVERY.md`.
