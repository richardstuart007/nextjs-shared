# PLAN_reinstall-all — nextjs-shared

## Title
Versions tab: explicit project list, per-project Reinstall button (opens the project in VS Code with #reinstall ready in Claude), dependency-only #version-bump commit

## Background
After a Versions-tab Sync (e.g. `next` 16.3.6 → 16.5.0 for the GHSA security fix), every changed
project needs a clean reinstall. Claude cannot currently do this from a nextjs-shared session
(project isolation — it writes other projects' `node_modules`/`package-lock.json`). A button in this
project's own dev app is user-triggered product behavior, like Sync All.

The Versions tab's footer currently shows an incomplete one-liner
(`src/UI/OwnerSyncVersions.tsx:531`: remove node_modules + lockfile + `npm install`) — no
`--legacy-peer-deps`, no forced nextjs-shared git-ref refresh, no `.next` removal, no tsc, no build.

The header already has a `#version-bump` row (`OwnerSyncVersions.tsx:294-314`): each project cell
shows `⟳ n` = how many packages have the right version declared in `package.json` but an older one
in `node_modules` (computed by `reinstallCounts`, lines 146-168 — its comment calls it "the
#reinstall header row"). The row's label and help text (`HELP_VERSION_BUMP`: "Does a #plan,
#reinstall and #commit…") describe the `#version-bump` skill, but the counts it shows are
reinstall counts.

## Agreed (user, 2026-12-07)
- Reinstall is per project, one at a time — **no "Reinstall all"** button, script mode or loop.
- **nextjs-shared gets no Reinstall button** (its dev server is the one serving the tab; reinstall
  it with `#reinstall` in this session).
- **nextjs-shared becomes the first project column.**
- The button lives in (or replaces the text of) the existing `#version-bump` header row.
- Which projects get a Reinstall button (or similar actions) is defined in **one constant**.
- `#reinstall` may run against another project as an exception to project isolation.

## Plan

### Open decisions — to agree before `#code`
- [x] **D1 — How the button runs the reinstall.** AGREED (recommendation accepted). Recommendation: the server action opens a new,
  visible PowerShell window (`Start-Process powershell -NoExit ... reinstall-project.ps1
  -Project <name>`) and returns at once; progress and errors show in that window, which stays
  open. (Alternative: stream the output into the tab — a much bigger build.)
- [x] **D2 — The `#version-bump` row.** AGREED (user, 2026-12-07, revised): the whole
  `#version-bump` row (label, `HELP_VERSION_BUMP`, `⟳ n` cells) is replaced by a new "Reinstall"
  row. Each eligible cell is a plain "Reinstall" button — no `⟳` symbol, no count (user: redundant;
  the purple "needs npm install" cells in the grid already show it). `reinstallCounts` and
  `HELP_VERSION_BUMP` are removed with it. The "Version" row (each project's own version) stays. Recommendation: each project cell becomes a button
  labelled with the existing `⟳ n` count (or `⟳` when n is 0), and the row label/help change to
  "Reinstall" to match what the cell now does. The `#version-bump` text/help either moves into the
  new help text or is dropped — user's choice.
- [x] **D3 — DECIDED (user, 2026-12-07): (b) explicit named list.** "It is far easier to know what
  is going on" than rules that inspect each project. No change to the global "Never hardcode a
  list of project names" rule — the user's view: an explicit constant in the constants file is
  itself within the rules. The constant's comment states it is the deliberate, user-decided list
  for the Versions tab, so future sessions don't flag it.
  Still open: D3a (contents) and D3b (what the list governs) below.
- [x] **D3a — The list's contents** — CONFIRMED as below (user, 2026-12-07) (must be confirmed row by row — global "never create a
  hardcoded list without explicit confirmation" rule). Proposed, in column order:
  | name | reinstall | sync |
  |---|---|---|
  | nextjs-shared | no | yes |
  | bristol-house | yes | yes |
  | chess | yes | yes |
  | claude_setup | yes | yes |
  | infostore | yes | yes |
  | next-bridge | yes | yes |
  | next-bridgeschool | yes | yes |
  | next-dbadmin | yes | yes |
  | richard-dashboard | yes | yes |
  | bridgequiz-native | no | no |
  | bridgeschool-native | no | no |
  `sync: no` = Sync/Sync All never writes that project's package.json (protects the Expo `~`
  ranges), column still shown.
- [x] **D3b — What the list governs.** AGREED (user, 2026-12-07), including the scan-and-warn:
  the folder scan still runs, only to report projects missing from the list. Recommendation: it replaces `discoverProjects()` scanning
  everywhere in the Versions tab (columns, order, Sync scope, Reinstall buttons) — one source of
  truth. A folder under `C:\claude\github` with a `package.json` that is *not* in the list is shown
  as a warning line ("unlisted project: X") rather than silently ignored; a listed name with no
  folder is also warned.
- [ ] ~~old D3 options~~ (superseded): The global CLAUDE.md
  forbids a hardcoded project list *even with confirmation* — projects must be found by scanning
  `C:\claude\github`. Two ways to meet point 5:
  (a) **Rules, not names** (recommended, no rule change): a constant in `src/constants.ts` holding
      the per-project *capabilities as rules*, applied to the scanned list — e.g.
      `OwnerSyncVersions_projectRules`: first column = this package's own name (read from its
      `package.json`, not typed); Reinstall button = has `next` in any dependency section and is
      not this package. A new project then appears automatically with the right buttons.
  (b) **Named list**: a constant naming each project and its flags (order, reinstall yes/no). This
      needs an explicit change to the global "never hardcode a list of project names" rule first
      — and a new project wouldn't appear until it's added to the list.
- [x] **D4 — Unpushed nextjs-shared guard.** DROPPED (user, 2026-12-07): no check for
  unpushed/uncommitted nextjs-shared changes. The script never prompts, so no `-NoPrompt` switch.
  (The script still prints the installed nextjs-shared version + short commit SHA, per
  `#reinstall` step 4.)
- [x] **D5 — Scope of the isolation exception.** AGREED (recommendation accepted). Recommendation: only `#reinstall <project>`, only
  from a nextjs-shared session, running the same script — limited to deleting
  `node_modules`/`package-lock.json`/`.next`, installing, tsc and build. Never editing any file,
  never `package.json`, never committing in the other project (its regenerated
  `package-lock.json` is committed from its own session).

### Steps (subject to the decisions above)
- [x] 1. Create `scripts/reinstall-project.ps1 -Project <name>` (alongside
  `scripts/sync-versions.ts`): runs the exact `#reinstall` steps 1-7 for that one project,
  including step 4 (forced `nextjs-shared@<spec>` reinstall, printing installed version + short
  commit SHA), never writing to `package.json`; no unpushed check (D4 dropped); finds `C:\claude\github` from
  `$PSScriptRoot`; refuses a name that isn't a folder with a `package.json` there; on a failed
  delete, says to stop that project's dev server first.
- [x] 2. `src/constants.ts`: the named project list per D3/D3a (name, reinstall, sync; array order
  = column order).
- [x] 3. `src/UI/OwnerSyncVersions_actions.ts`:
  - `discoverProjects()` reads the constant instead of scanning (per D3b), plus the
    unlisted/missing-folder warnings;
  - Sync/Sync All skip projects with `sync: false`;
  - expose each project's flags to the tab;
  - new `action_reinstallProject(name)` — validates `name` against the scanned projects and the
    reinstall rule, then launches the script per D1.
- [x] 4. `src/UI/OwnerSyncVersions.tsx`: the `#version-bump` row per D2 (button only where the
  rule allows); replace the footer's incomplete one-liner with the pasteable per-project command:
  powershell -ExecutionPolicy Bypass -File C:\claude\github\nextjs-shared\scripts\reinstall-project.ps1 -Project <name>
  plus help text: stop that project's dev server first.
- [x] 5. `3) CHANGE HISTORY` entries in the changed files' main headers.
- [x] 6. Global config (Claude's own, `~/.claude/shared/...`):
  - `CLAUDE.md` "Project isolation" — add the exception per D5;
  - `skills/reinstall/SKILL.md` — optional `<project>` argument (from nextjs-shared only), running
    the script; no argument behaves exactly as today;
  - `COMMANDS.md` — update the `#reinstall` entry.
- [x] 6a. Dependency-only commit for `#version-bump` (AGREED, user, 2026-12-07) — so a version bump
  in a project with outstanding uncommitted work doesn't sweep that work into the commit:
  - `skills/version-bump/SKILL.md` step 3: commit stages **only** `package.json` (new versions +
    the patch version bump), `package-lock.json`, and the version-bump PLAN file (then its archive
    move, committed + pushed the same way). All other changes stay uncommitted in the working tree.
  - No check of what else changed in `package.json` — the user takes responsibility for any
    non-version edits in it being included.
  - Everything else in the `#commit` pipeline (tsc/build gate, patch bump, structured message, push,
    archive) is unchanged. No separate version-number handling in `#version-bump`: the project's
    version is simply its current version + one patch, done by `#commit`'s existing patch bump
    (user, 2026-12-07).
  - `skills/commit/SKILL.md`: note that its sweep-everything rule has this one exception, when
    invoked from `#version-bump`; plain `#commit` still stages everything.
  - `COMMANDS.md`: update the `#version-bump` entry.
- [x] 7. `npx tsc --noEmit` passes.
- [x] 8. (Moved to `## Testing` below — user verification.) User test: nextjs-shared is the first column with no button; non-`next` projects (native
  apps) have no button; a project's button opens a PowerShell window that reinstalls just that
  project; `#reinstall <project>` from this session works; nothing but
  `node_modules`/`package-lock.json`/`.next` changed in the other project.

### Bug found testing (user, 2026-12-07): bristol-house Reinstall fails at step 7 (build)
`next build` aborts: `"NODE_ENV" is set to "development", but next build creates a production
build`. Steps 1-6 passed. bristol-house's `.env*` files have no NODE_ENV, so it is inherited: the
button's window is spawned by nextjs-shared's own `next dev` server, which runs with
NODE_ENV=development, and cmd → powershell → npm pass it down. (Claude's own `#reinstall` shell
doesn't have it, which is why nextjs-shared's reinstall built fine.)
- [x] 11. DROPPED — D7 removes the script. (Was: fix proposed:) `scripts/reinstall-project.ps1` clears `NODE_ENV`
  from its own process environment before step 1 (`Remove-Item Env:NODE_ENV -ErrorAction
  SilentlyContinue`), with a comment why — fixes every launch path (button, pasted command, a
  shell that has NODE_ENV set) in one place. Re-test the bristol-house button.

### Follow-up (user, 2026-12-07, while testing the bristol-house Reinstall): open in VS Code instead
User prefers the button to open that project's own VS Code window and let Claude there run
`#reinstall` (and then commit the lockfile in the same session), rather than a PowerShell window.
Findings: `code` CLI is installed (`...\Microsoft VS Code\bin\code.cmd`); the installed Claude Code
extension (2.1.337) registers a URI handler for `vscode://anthropic.claude-code/open?prompt=...`
that opens a new Claude panel with that prompt (appears to pre-fill rather than auto-send —
unverified). A link goes to the most recently focused VS Code window, so timing after `code -n`
needs testing.
- [x] **D6 — Button behaviour.** DECIDED (user, 2026-12-07): (a) — the button opens the project
  in VS Code with Claude running `#reinstall` there; the PowerShell-window launch is replaced. No
  re-test of the PowerShell button (step 11's NODE_ENV fix only matters if D7 keeps the script).
- [x] **D7 — DECIDED (user, 2026-12-07): remove all of it** — `scripts/reinstall-project.ps1`, the
  footer's pasteable command, `action_reinstallProject`, and the `#reinstall <project>` isolation
  exception (global CLAUDE.md, reinstall skill, COMMANDS.md back to no exceptions). User's reason:
  in the project's own VS Code window they can review/commit outstanding work before running
  `#reinstall`, and Claude there commits the lockfile. Step 11 (NODE_ENV fix) is therefore dropped.
  The `#version-bump` dependency-only commit (step 6a) stays. Original question:
  What happens to the PowerShell path if (a): keep `scripts/reinstall-project.ps1` +
  the footer command as a manual fallback, or remove it; and whether the `#reinstall <project>`
  isolation exception is still wanted (with Claude running `#reinstall` inside each project's own
  session, it is no longer needed).
- [x] 9. Spike DONE (2026-12-07): `code -n C:\claude\github\infostore`, 6 s wait, then
  `code --open-url ...?prompt=%23reinstall` → Claude panel opened in the new infostore window with
  `#reinstall` pre-filled, not sent (user confirmed; user then ran it there and prefers this
  method). Agreed (user): wait = **4 seconds** (constant `OwnerSyncVersions_vsCodeLinkDelayMs`),
  and **reuse the project's window if already open** (`code <folder>` without `-n`).
  Original spike: from a terminal, `code -n C:\claude\github\<project>` then
  `code --open-url "vscode://anthropic.claude-code/open?prompt=%23reinstall"` — confirm the link
  lands in the new window, and whether the prompt is pre-filled or sent; find any delay needed.
- [x] 10. Implement per D6/D7:
  - `OwnerSyncVersions_actions.ts`: replace `action_reinstallProject` with
    `action_openProjectInVsCode(name)` (validated against `OwnerSyncVersions_projects`, uses the
    timing found in step 9); drop `REINSTALL_SCRIPT`.
  - `OwnerSyncVersions.tsx`: button opens VS Code; new help text (review/commit outstanding work
    first, then send the pre-filled `#reinstall`); remove the footer's pasteable command (footer
    tells you to use the project's button); CHANGE HISTORY entry.
  - Delete `scripts/reinstall-project.ps1`.
  - `constants.ts` comment: `reinstall` now means "Open in VS Code to #reinstall".
  - Revert the `#reinstall <project>` exception: global `CLAUDE.md` "Project isolation", the
    `reinstall` skill (remove the "Another project" section, restore its description), and
    `COMMANDS.md`'s `/reinstall` entry. Note the VS Code button there as user-triggered product
    behaviour, like Sync All.
  - `npx tsc --noEmit` passes.

## Changes
### scripts/reinstall-project.ps1 (new)
- `-Project <name>`: runs the `#reinstall` steps 1-7 in that one project (step 4's forced
  `nextjs-shared@<spec>` refresh prints version + short SHA; never writes `package.json`). Finds the
  github folder from `$PSScriptRoot`; refuses a name with no `package.json` folder; a failed delete
  says to stop that project's dev server. Never calls `exit`, so a `-NoExit` window stays open.
- Plain ASCII on purpose (PowerShell 5.1 reads a BOM-less script as ANSI; a UTF-8 em dash decodes
  to a quote mark) and helpers declared first (PowerShell has no function hoisting) — both noted
  in the header. Verified: parses with 0 errors, 0 non-ASCII bytes.

### src/constants.ts
- New `OwnerSyncVersions_project` type + `OwnerSyncVersions_projects` list (the 11 confirmed rows,
  array order = column order), with a comment recording it as the deliberate user-decided list.

### src/UI/OwnerSyncVersions_actions.ts
- `discoverProjects()` now returns the constant's projects (in order) whose folder has a
  `package.json`, plus their `reinstall`/`sync` flags — nextjs-shared becomes the first column.
- New `action_readProjectListWarnings()` — still scans `C:\claude\github`, only to report folders
  missing from the list (`unlisted`) and listed names with no folder (`missing`).
- New `action_reinstallProject(name)` — accepts only a listed `reinstall: true` project that exists,
  then `cmd /c start "" powershell -NoExit ... reinstall-project.ps1 -Project <name>` (detached,
  `windowsVerbatimArguments` so Node doesn't re-quote the `""` title). Launch errors are logged via
  `write_logging` (sync and async `'error'` event) and returned as a message.
- `action_syncVersions` skips `sync: false` projects entirely (no `package.json`/`.npmrc` writes).

### src/UI/OwnerSyncVersions.tsx
- `#version-bump` row replaced by a "Reinstall" row: a small `Reinstall` button under each
  `reinstall: true` project (none for nextjs-shared or the native apps), with `HELP_REINSTALL`.
  Removed `reinstallCounts` and `HELP_VERSION_BUMP`. Version row and top Refresh button unchanged.
- Launch result shown next to the sync summary (red if it failed).
- Amber warning lines for unlisted / missing projects, loaded in `handleRefresh`.
- Per-row Sync button colour/visibility ignores `sync: false` projects (matches what Sync does).
- Footer's incomplete reinstall one-liner replaced with the pasteable `reinstall-project.ps1`
  command + note that nextjs-shared is reinstalled with `#reinstall` in Claude.
- `3) CHANGE HISTORY` entry added.

### ~/.claude/shared/CLAUDE.md
- "Project isolation": the single exception — `#reinstall <project>` from a nextjs-shared session
  only, reinstall steps only (no file edits, no `package.json`, no commit); Reinstall buttons noted
  as user-triggered product behavior like Sync All.

### ~/.claude/skills/reinstall/SKILL.md (v1.2.0)
- New "Another project" section: `#reinstall <project>` from nextjs-shared only, via the script;
  must be a `reinstall: true` entry; one project per run; report the final line; never stop a dev
  server; refused from other sessions. No-argument behavior unchanged.

### ~/.claude/skills/version-bump/SKILL.md, ~/.claude/skills/commit/SKILL.md
- `#version-bump`'s commit is dependency-only: stages `package.json`, `package-lock.json`, its PLAN
  file (then the archive move); everything else stays uncommitted; no check of other
  `package.json` edits. `commit` skill notes this as its one exception to sweep-everything.

### ~/.claude/shared/COMMANDS.md
- `/reinstall` and `/version-bump` entries updated to match.

### Auto-memory
- `consuming_projects.md` (+ MEMORY.md line): records the Versions-tab constant as a user-decided
  exception to scanning, so future sessions don't flag it.

### Verification
- `npx tsc --noEmit` passes.

### Follow-up (steps 9-11): PowerShell window replaced by "open in VS Code"
Supersedes the PowerShell-related entries above (the script, `action_reinstallProject`, the
footer command, the `#reinstall <project>` exception).
- **scripts/reinstall-project.ps1** — deleted (D7).
- **src/constants.ts** — `reinstall` flag comment now describes the VS Code button; new
  `OwnerSyncVersions_vsCodeLinkDelayMs = 4000` (agreed) and `OwnerSyncVersions_vsCodeClaudePrompt =
  '#reinstall'`.
- **src/UI/OwnerSyncVersions_actions.ts** — `action_reinstallProject` + `REINSTALL_SCRIPT` replaced
  by `action_openProjectInVsCode(name)`: same validation, then `code "<folder>"` (no `-n`: reuses an
  open window — tested), wait 4 s, then `code --open-url "vscode://anthropic.claude-code/open?prompt=%23reinstall"`
  (tested: lands in the project's window, pre-filled not sent). New helpers `runVsCodeCli` (via
  `cmd.exe /c`, since `code` is `code.cmd`; waits for exit, rejects on error/non-zero) and `waitMs`.
  Failures logged via `write_logging` and returned as the message.
- **src/UI/OwnerSyncVersions.tsx** — button calls the new action; shows "Opening..." and disables
  all Reinstall buttons during the wait (so a second link can't land in the wrong window);
  `HELP_REINSTALL` rewritten; `REINSTALL_COMMAND` removed and the footer now points to the buttons;
  CHANGE HISTORY entry reworded.
- **~/.claude/shared/CLAUDE.md** — the `#reinstall <project>` exception removed; project isolation
  back to no exceptions; the buttons noted as user-triggered (they only open VS Code).
- **~/.claude/skills/reinstall/SKILL.md (v1.3.0)** — "Another project" section removed, description
  restored; a short note that it's current-project only and how the buttons use it.
- **~/.claude/shared/COMMANDS.md** — `/reinstall` entry updated to match. (`#version-bump`
  dependency-only commit, step 6a, unchanged.)
- `npx tsc --noEmit` passes.

## Testing
- [ ] Open /test/versions (or /owner → Versions) and click Refresh: nextjs-shared is the first project column, then the other projects in the list's order
- [ ] The row under "Version" is now "Reinstall" (no "#version-bump", no ⟳ counts); its ? help describes the VS Code behaviour
- [ ] Reinstall buttons appear for bristol-house, chess, claude_setup, infostore, next-bridge, next-bridgeschool, next-dbadmin, richard-dashboard — and not for nextjs-shared, bridgequiz-native, bridgeschool-native
- [ ] No amber "Unlisted project" / "Listed project not found" lines show (every folder is listed)
- [ ] Optional warning check: temporarily rename one entry in OwnerSyncVersions_projects, Refresh, confirm both warnings appear, then undo
- [ ] Click Reinstall for a project NOT currently open in VS Code: the button shows "Opening..." (all Reinstall buttons greyed), a new VS Code window opens on that project, and ~4 s later a Claude panel appears there with #reinstall typed in, not sent; the tab then shows "Opened <name> in VS Code…"
- [ ] Click Reinstall for a project that IS already open in VS Code: VS Code switches to that window (no duplicate), and the Claude panel opens there
- [ ] If the Claude panel ever lands in the wrong window (e.g. a slow start), note it — the 4 s wait may need raising
- [ ] In the project's window, send #reinstall: it reinstalls, type-checks and builds that project (no NODE_ENV build error)
- [ ] Back on the Versions tab, click Refresh: that project's purple "needs npm install" cells (e.g. next 16.5.0) turn green
- [ ] Expo rows (expo-*, react-native*): their Sync button no longer shows / is coloured only by web projects; a per-row Sync leaves both native apps' package.json untouched
- [ ] Do a Sync that changes something: the footer says to use each project's Reinstall button (no PowerShell command)
