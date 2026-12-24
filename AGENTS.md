# AGENTS.md: working rules for this repository

These rules apply to every agent and contributor. The owner's direct instructions take precedence.
Current project state is in [AGENT_HANDOFF.md](AGENT_HANDOFF.md); direction is in
[docs/ROADMAP.md](docs/ROADMAP.md).

## Development model: main first

- Planned, sequential milestones are developed and committed on `main`.
- A new branch or worktree needs the owner's explicit approval, each time. They are reserved for
  approved experimental directions and for work that genuinely needs concurrent isolation.
- An experimental branch starts from the current `main`. A successful experiment is merged back into
  `main` before the next experimental branch is created.
- Never chain feature branches for sequential phases.
- Use commits and milestone tags as recovery checkpoints, not branches.
- Do not squash, rebase, reset, force-push, rewrite history or discard commits.
- Do not push, publish, delete branches or remove worktrees without explicit approval.
- Commit only when the owner asks for it or the approved task includes it.

## Handoff

- `AGENT_HANDOFF.md` on `main` is the canonical project state and must be accurate after every
  substantial task. Update its "Current state" block and add a dated section. Commit it with the work
  it describes.
- Earlier sections are historical. Correct them with a later note, not by rewriting them.

## Boundaries

- All project files, temporary files, worktrees and development artifacts stay inside the repository
  root. Worktrees, when approved, go in `.worktrees/`.
- Do not modify sibling repositories (LODNARB, YuE2 Android or others), global packages, user-level
  tool configuration or system settings.
- No machine-specific absolute paths, credentials, device serials or personal identifiers in
  tracked files or commit messages.
- PTE never depends on a consumer application, and needs no network at runtime.

## Commands

Run npm, npx, Expo and node through the isolation wrapper, from any shell. It keeps caches, logs and
temporary files in the repository, and exits with code 90 if user-level npm or Expo files changed.

```powershell
pwsh -NoProfile -File harness/android-expo/scripts/pte.ps1 --pte-cwd . npm ci
pwsh -NoProfile -File harness/android-expo/scripts/pte.ps1 --pte-cwd . npm run build
pwsh -NoProfile -File harness/android-expo/scripts/pte.ps1 --pte-cwd . npm test
```

| Script | Needs first |
|---|---|
| `test`, `test:audit`, `test:perf` | root `npm ci`. They run on TypeScript sources, so they do not prove `dist` is current |
| `test:react18` | root `npm ci`; installs React 18.3.1 into `.compat/` |
| `test:harness` | root `npm ci` and the harness's own `npm ci --workspaces=false` (its `tsconfig.json` extends Expo's) |
| `test:packed`, `typecheck:preview` | `npm run build`. `test:packed` tests freshly packed `dist` |
| `typecheck` | rewrites `dist`; do not run it at the same time as `test:packed` |

Run `test:perf` on its own; its timings are not reliable next to other suites.

## Approval gates

Each of these needs separate, explicit approval:

- Android prebuild or Gradle builds;
- any adb command, device access, APK installation, or Metro for device testing;
- a new implementation milestone, including any roadmap item.

Before a device session, run these offline tests. None touches a device or starts adb:

```powershell
pwsh -NoProfile -File harness/android-expo/scripts/device/test-s1-provenance.ps1
pwsh -NoProfile -File harness/android-expo/scripts/device/test-adb-safe-policy.ps1
pwsh -NoProfile -File harness/android-expo/scripts/device/test-s1-replacement.ps1
pwsh -NoProfile -File harness/android-expo/scripts/device/test-evidence-integrity.ps1
pwsh -NoProfile -File harness/android-expo/scripts/verify-debug-js.ps1
```

Only APKs that `harness/android-expo/scripts/device/approved-builds.json` marks as approved may be installed.
Approving a build, or changing which one is current, needs the owner's explicit authorization.

Device commands go only through `harness/android-expo/scripts/device/adb-safe.ps1`. Never start, stop or
restart the adb server.

## Evidence

- **The GitHub repository is public. Never commit screenshots or recordings of the owner's phone**; they are private test
  material. They stay on disk in the session's `evidence` folder, which `.gitignore` covers for images and video. Do not force-add them.
- **Do not push.** Unpushed history still contains 85 phone screenshots (commits `268e818`, `af73973`, `740e2d2`), and the session
  logs name apps on the phone. The owner must first decide how to publish without them.
- `.gitattributes` keeps session evidence byte for byte. Do not renormalize the repository or change its rules without approval.
- Never modify recorded evidence, and never rewrite historical paths to look like current ones.
- The preserved artifacts are the only copies, and Git does not protect them. Never run `git clean -x` here.
  Before removing any checkout, verify it against
  [docs/stage3/PRESERVED_ARTIFACTS.md](docs/stage3/PRESERVED_ARTIFACTS.md).
- Report what was not run or not verified. A test on the shim is not evidence of device behaviour.
