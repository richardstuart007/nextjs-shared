'use client'

//==============================================================================================
//  1) DESCRIPTION
//    OwnerSyncVersions — cross-project package-version matrix, with per-package target pinning
//    (deps/overrides) and a one-click Sync that applies targets/npm-latest to every project's
//    package.json + .npmrc
//
//  3) CHANGE HISTORY
//    2026-09-28 — with no Dep/Override target, a project ahead of npm latest (semver-compared,
//                 prerelease-aware) no longer shows a Sync button and is shown in teal
//    2026-12-07 — projects (columns, order, Sync scope) now come from the explicit
//                 OwnerSyncVersions_projects constant instead of a folder scan, with warnings
//                 for folders missing from it; nextjs-shared is the first column; Sync skips
//                 sync: false projects; the #version-bump row is replaced by a Reinstall row
//                 (a button per reinstall: true project that opens the project in VS Code with
//                 a Claude panel pre-filled with #reinstall)
//==============================================================================================

import { useState, useEffect, useMemo } from 'react'
import { MyButton } from '../components/MyButton'
import { MyInput } from '../components/MyInput'
import { MyHelp } from '../components/MyHelp'
import { OwnerSyncVersions_projects } from '../constants'
import {
  action_readProjectListWarnings,
  action_openProjectInVsCode,
  action_syncVersions,
  action_readVersions,
  action_readInstalledVersions,
  action_readSections,
  action_fetchLatestVersions,
  action_readLocalPackageVersions,
  action_readProjectVersions,
  action_readTargets,
  action_saveTarget,
  action_deleteTarget,
  type ProjectListWarnings,
  type SyncResult,
  type SyncTargets,
  type VersionMatrix,
  type SectionMatrix,
} from './OwnerSyncVersions_actions'
import sectionExceptions from './section-exceptions.json'
import { isAheadOfLatest } from './OwnerSyncVersions_semver'

const SECTION_ORDER: Record<string, number> = { d: 0, v: 1, p: 2, o: 3 }
const SECTION_LABELS: Record<string, string> = {
  d: 'dependencies',
  v: 'devDependencies',
  p: 'peerDependencies',
  o: 'overrides',
}

//
//  Compact "?" trigger for the column-heading MyHelp popovers — sized down to fit the text-xxs header row
//
const HELP_BUTTON_CLASS = 'text-xxs text-blue-600 hover:text-blue-800 border border-blue-300 rounded px-1 leading-none'

//
//  MyHelp_panelDftClass + right-0 so the Sync column's popover (far-right column) opens leftward and stays on-screen
//
const SYNC_HELP_PANEL_CLASS = 'absolute right-0 z-10 mt-1 p-3 bg-blue-50 border border-blue-200 rounded-md text-xs space-y-2 max-w-md shadow-md'

const HELP_LATEST =
  'Newest version published to the npm registry right now (live lookup; for nextjs-shared, the local source version minus one patch = last published release). Independent of your projects — a project column only shows this value after a Sync brings it up to date, so rows normally sit behind it. A project already ahead of it (e.g. on a beta line not yet tagged latest) shows in teal and is never downgraded to it by Sync.'
const HELP_INSTALLED =
  'The version actually resolved into node_modules (the highest across all project columns). Project cells show the declared package.json spec instead, so they only match this where the project exact-pins and has been npm install-ed; ranges (^, ~) and stale installs make them differ.'
const HELP_DEP =
  'Optional pin: the version to set for this package in its dependencies / devDependencies / peerDependencies section on Sync. Blank = Sync uses npm latest, but never downgrades a project that is already ahead of it. An explicit Dep target is applied as-is, even if that is a downgrade.'
const HELP_OVERRIDE =
  'Optional pin: the version to force via the package.json "overrides" block on Sync. Blank = no override.'
const HELP_SYNC_ROW =
  "Runs Sync for just this one package across every project: writes its Dep target (or Override target, or npm latest if neither is set — skipping projects already ahead of npm latest) into each project's package.json, then reinstall the changed projects. The button colour is that row's biggest version gap — red = a major behind, orange = minor, amber = patch, blue = already aligned. It turns blue after a successful Sync."
const HELP_SYNC_ALL =
  "Same as a per-row Sync but for every package at once — brings all projects' package.json up to each package's Dep/Override target or npm latest (never downgrading a project already ahead of npm latest) in one pass, then reinstall each changed project."
const HELP_REINSTALL =
  "Opens that project in VS Code (or switches to its window if it's already open) with a new Claude panel and #reinstall typed in, not sent. Review or commit any outstanding work there first, stop that project's dev server, then press Enter. Claude in that project's own session then reinstalls, type-checks and builds, and you can commit the regenerated package-lock.json there. Which projects get a button is set in OwnerSyncVersions_projects (constants.ts); nextjs-shared has none — it's this window."

//
//  Same compact size as the per-row Sync button (md: variants repeated — MyButton's default
//  is 'h-6 md:h-8' / 'px-1 md:px-2', so a bare h-6/px-1.5 only replaces the non-variant half)
//
const REINSTALL_BTN_CLASS = 'h-6 md:h-6 px-1.5 md:px-1.5 text-xxs'

//
//  Column-order-independent lookups of the per-project flags in OwnerSyncVersions_projects
//
const REINSTALL_PROJECTS = new Set(OwnerSyncVersions_projects.filter(p => p.reinstall).map(p => p.name))
const SYNC_PROJECTS = new Set(OwnerSyncVersions_projects.filter(p => p.sync).map(p => p.name))

//
//  Severity ranking so a row's worst version gap can be picked out (major beats minor beats patch)
//
const DIFF_RANK: Record<'major' | 'minor' | 'patch', number> = { major: 3, minor: 2, patch: 1 }

//
//  Project cell that is newer than npm latest with no Dep/Override target set — Sync skips it.
//  Teal, distinct from green-700 (aligned + installed) and the red/orange/yellow "behind" palette.
//
const AHEAD_OF_LATEST_CLASS = 'text-teal-600 font-semibold'
const AHEAD_OF_LATEST_TITLE = 'Ahead of npm latest — Sync leaves it alone. Set a Dep target to pin it explicitly.'

export default function OwnerSyncVersions() {
  const [matrix, setMatrix] = useState<VersionMatrix | null>(null)
  const [installed, setInstalled] = useState<VersionMatrix | null>(null)
  const [latest, setLatest] = useState<Record<string, string> | null>(null)
  const [localVersions, setLocalVersions] = useState<Record<string, string>>({})
  const [projectVersions, setProjectVersions] = useState<Record<string, string>>({})
  const [targets, setTargets] = useState<SyncTargets>({ deps: {}, overrides: {} })
  const [syncResults, setSyncResults] = useState<SyncResult[] | null>(null)
  const [sections, setSections] = useState<SectionMatrix | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [parseErrors, setParseErrors] = useState<string[]>([])
  const [refreshError, setRefreshError] = useState<string | null>(null)
  const [filterMajor, setFilterMajor] = useState(true)
  const [filterMinor, setFilterMinor] = useState(true)
  const [filterPatch, setFilterPatch] = useState(true)
  const [projectListWarnings, setProjectListWarnings] = useState<ProjectListWarnings>({ unlisted: [], missing: [] })
  const [reinstallMessage, setReinstallMessage] = useState<{ ok: boolean; message: string } | null>(null)
  const [openingProject, setOpeningProject] = useState<string | null>(null)

  useEffect(() => {
    handleRefresh()
  }, [])

  const projects = matrix ? Object.keys(matrix) : []
  const packages = matrix
    ? [...new Set(Object.values(matrix).flatMap(row => Object.keys(row)))].sort()
    : []

  const dominantSection = useMemo(() => {
    const result: Record<string, string> = {}
    if (!sections) return result
    for (const pkg of packages) {
      const counts: Record<string, number> = {}
      for (const proj of projects) {
        const code = sections[proj]?.[pkg]
        if (!code) continue
        for (const letter of code) counts[letter] = (counts[letter] ?? 0) + 1
      }
      let best = ''
      let bestCount = -1
      for (const sec of ['d', 'v', 'p', 'o']) {
        const c = counts[sec] ?? 0
        if (c > bestCount) { bestCount = c; best = sec }
      }
      result[pkg] = best
    }
    return result
  }, [sections, packages, projects])

  const sortedPackages = useMemo(() =>
    [...packages].sort((a, b) => {
      const sa = SECTION_ORDER[dominantSection[a] ?? ''] ?? 4
      const sb = SECTION_ORDER[dominantSection[b] ?? ''] ?? 4
      return sa !== sb ? sa - sb : a.localeCompare(b)
    }),
    [packages, dominantSection]
  )

  const installedMax: Record<string, string> = {}
  if (installed) {
    for (const pkg of packages) {
      const versions = projects.map(p => installed[p]?.[pkg]).filter((v): v is string => v != null)
      if (versions.length > 0) installedMax[pkg] = versions.reduce((a, b) => semverCompare(a, b) >= 0 ? a : b)
    }
  }

  const refreshLabel = refreshing ? 'Refreshing...' : 'Refresh'
  const syncSummary = syncResults
    ? (syncResults.every(r => r.changes.length === 0)
        ? 'All already at target'
        : `Updated ${syncResults.filter(r => r.changes.length > 0).length} project(s)`)
    : ''
  const syncDisabled = syncing || !matrix
  const syncLabel = syncing ? 'Syncing...' : 'Sync'
  const majorChipClass = `px-1.5 py-0.5 rounded border cursor-pointer ${filterMajor ? 'bg-red-100 text-red-800 border-red-300' : 'text-gray-400 border-gray-300'}`
  const minorChipClass = `px-1.5 py-0.5 rounded border cursor-pointer ${filterMinor ? 'bg-orange-100 text-orange-800 border-orange-300' : 'text-gray-400 border-gray-300'}`
  const patchChipClass = `px-1.5 py-0.5 rounded border cursor-pointer ${filterPatch ? 'bg-yellow-100 text-yellow-800 border-yellow-300' : 'text-gray-400 border-gray-300'}`
  const matrixLoading = !matrix
  const anySyncChanges = syncResults?.some(r => r.changes.length > 0) ?? false
  const showUnlistedWarning = projectListWarnings.unlisted.length > 0
  const unlistedWarningText = `Unlisted project(s): ${projectListWarnings.unlisted.join(', ')} — add to OwnerSyncVersions_projects (constants.ts) to show them`
  const showMissingWarning = projectListWarnings.missing.length > 0
  const missingWarningText = `Listed project(s) not found: ${projectListWarnings.missing.join(', ')} — no package.json folder under C:\\claude\\github`
  const reinstallMessageClass = `text-xxs ${reinstallMessage?.ok ? 'text-gray-500' : 'text-red-600'}`

  return (
    <div className='p-4'>
      <div className='w-fit'>
      <div className='flex items-center gap-3 mb-2'>
        <MyButton onClick={handleRefresh} disabled={refreshing}>
          {refreshLabel}
        </MyButton>
        {refreshError && (
          <span className='text-xxs text-red-600'>{refreshError}</span>
        )}
        {syncResults && (
          <span className='text-xxs text-gray-500'>
            {syncSummary}
          </span>
        )}
        {reinstallMessage && (
          <span className={reinstallMessageClass}>{reinstallMessage.message}</span>
        )}
        <div className='ml-auto flex items-center gap-1'>
          <MyButton onClick={handleSync} disabled={syncDisabled} overrideClass='bg-red-600 hover:bg-red-700'>
            {syncLabel}
          </MyButton>
          <MyHelp text={HELP_SYNC_ALL} />
        </div>
      </div>
      <div className='flex items-center gap-4 mb-4 text-xxs'>
        <span className='text-green-700'>● Up to date</span>
        <span className='text-purple-600'>● Needs npm install</span>
        <button
          onClick={() => setFilterMajor(f => !f)}
          className={majorChipClass}
        >
          ● Major
        </button>
        <button
          onClick={() => setFilterMinor(f => !f)}
          className={minorChipClass}
        >
          ● Minor
        </button>
        <button
          onClick={() => setFilterPatch(f => !f)}
          className={patchChipClass}
        >
          ● Patch
        </button>
        <span className='flex items-center gap-1'>
          <span className='inline-block w-3 h-3 bg-pink-100 border border-gray-300'></span>
          Wrong section
        </span>
      </div>

      {showUnlistedWarning && <p className='mb-1 text-xxs text-amber-700'>{unlistedWarningText}</p>}
      {showMissingWarning && <p className='mb-1 text-xxs text-amber-700'>{missingWarningText}</p>}
      {matrixLoading && <p className='text-xxs text-gray-400'>Loading...</p>}
      {matrix && (
        <div className='overflow-x-auto'>
          <table className='text-xxs table-fixed border-collapse'>
            <thead>
              <tr className='bg-yellow-100 text-left'>
                <th className='w-44 px-2 py-1 font-bold text-gray-600 border border-gray-200'>Package</th>
                <th className='w-24 px-2 py-1 font-bold text-gray-600 border border-gray-200'>
                  <span className='inline-flex items-center gap-1'>
                    Latest
                    <MyHelp text={HELP_LATEST} buttonClass={HELP_BUTTON_CLASS} />
                  </span>
                </th>
                <th className='w-24 px-2 py-1 font-bold text-gray-600 border border-gray-200'>
                  <span className='inline-flex items-center gap-1'>
                    Installed
                    <MyHelp text={HELP_INSTALLED} buttonClass={HELP_BUTTON_CLASS} />
                  </span>
                </th>
                <th className='w-28 px-2 py-1 font-bold text-blue-600 border border-gray-200'>
                  <span className='inline-flex items-center gap-1'>
                    Dep
                    <MyHelp text={HELP_DEP} buttonClass={HELP_BUTTON_CLASS} />
                  </span>
                </th>
                <th className='w-28 px-2 py-1 font-bold text-amber-600 border border-gray-200'>
                  <span className='inline-flex items-center gap-1'>
                    Override
                    <MyHelp text={HELP_OVERRIDE} buttonClass={HELP_BUTTON_CLASS} />
                  </span>
                </th>
                {projects.map(p => {
                  const hasParseError = parseErrors.includes(p)
                  const headerClass = `w-32 px-2 py-1 font-bold border border-gray-200 ${hasParseError ? 'text-red-600' : 'text-gray-600'}`
                  const headerText = `${p}${hasParseError ? ' !' : ''}`
                  return (
                    <th key={p} className={headerClass}>
                      {headerText}
                    </th>
                  )
                })}
                <th className='w-20 px-2 py-1 font-bold text-gray-600 border border-gray-200'>
                  <span className='inline-flex items-center gap-1'>
                    Sync
                    <MyHelp text={HELP_SYNC_ROW} buttonClass={HELP_BUTTON_CLASS} panelClass={SYNC_HELP_PANEL_CLASS} />
                  </span>
                </th>
              </tr>
              <tr className='bg-yellow-100 text-left'>
                <th className='px-2 py-1 font-bold text-gray-600 border border-gray-200'>Version</th>
                <th className='px-2 py-1 border border-gray-200'></th>
                <th className='px-2 py-1 border border-gray-200'></th>
                <th className='px-2 py-1 border border-gray-200'></th>
                <th className='px-2 py-1 border border-gray-200'></th>
                {projects.map(proj => (
                  <th key={proj} className='px-2 py-1 font-mono font-semibold text-gray-600 border border-gray-200'>
                    {projectVersions[proj] ?? ''}
                  </th>
                ))}
                <th className='px-2 py-1 border border-gray-200'></th>
              </tr>
              <tr className='bg-yellow-100 text-left'>
                <th className='px-2 py-1 font-bold text-gray-600 border border-gray-200'>
                  <span className='inline-flex items-center gap-1'>
                    Reinstall
                    <MyHelp text={HELP_REINSTALL} buttonClass={HELP_BUTTON_CLASS} />
                  </span>
                </th>
                <th className='px-2 py-1 border border-gray-200'></th>
                <th className='px-2 py-1 border border-gray-200'></th>
                <th className='px-2 py-1 border border-gray-200'></th>
                <th className='px-2 py-1 border border-gray-200'></th>
                {projects.map(proj => {
                  const showReinstall = REINSTALL_PROJECTS.has(proj)
                  const reinstallLabel = openingProject === proj ? 'Opening...' : 'Reinstall'
                  const reinstallDisabled = openingProject !== null
                  return (
                    <th key={proj} className='px-1 py-0.5 border border-gray-200'>
                      {showReinstall && (
                        <MyButton onClick={() => handleReinstall(proj)} disabled={reinstallDisabled} overrideClass={REINSTALL_BTN_CLASS}>
                          {reinstallLabel}
                        </MyButton>
                      )}
                    </th>
                  )
                })}
                <th className='px-2 py-1 border border-gray-200'></th>
              </tr>
            </thead>
            <tbody>
              {sortedPackages.flatMap((pkg, i) => {
                const pkgSection = dominantSection[pkg] ?? ''
                const prevSection = i > 0 ? (dominantSection[sortedPackages[i - 1]] ?? '') : ''
                const showHeader = pkgSection !== prevSection && pkgSection !== ''
                const latestVer = latest?.[pkg]
                const depTarget = targets.deps[pkg]
                const overrideTarget = targets.overrides[pkg]
                const reference = depTarget ?? overrideTarget ?? latestVer
                //
                //  Reference falls back to npm latest only when no Dep/Override target is set —
                //  the only case where a project ahead of the reference is left alone by Sync
                //
                const referenceIsLatest = depTarget == null && overrideTarget == null && latestVer != null
                const localVer = localVersions[pkg]
                const displayLatest = localVer ?? latestVer
                const sectionColSpan = 6 + projects.length

                //
                //  Row-level scan of every project cell:
                //    worstDiff       — biggest version gap, drives the Sync button colour
                //    syncWouldChange — whether a Sync would actually rewrite any project's
                //                      package.json for this package; when false the row's
                //                      Sync button is hidden entirely (nothing to do)
                //
                //  A URL-referenced dep (e.g. nextjs-shared) is only rewritten by Sync when a
                //  target is set to replace the URL, so it counts toward syncWouldChange only then.
                //
                let worstDiff: 'major' | 'minor' | 'patch' | null = null
                let syncWouldChange = false
                for (const proj of projects) {
                  //
                  //  sync: false projects (Expo native apps) are never written by Sync, so they
                  //  must not make a row's Sync button appear or set its colour
                  //
                  if (!SYNC_PROJECTS.has(proj)) continue
                  const projVer = matrix[proj]?.[pkg] ?? null
                  if (projVer === null) continue
                  const projInst = installed?.[proj]?.[pkg] ?? null
                  let d: 'major' | 'minor' | 'patch' | 'same' | null = null
                  if (projVer.includes(':')) {
                    if (localVer != null && projInst != null && projInst !== localVer) d = versionDiff(projInst, localVer)
                    if ((depTarget != null || overrideTarget != null) && reference != null && projVer !== reference) syncWouldChange = true
                  } else if (referenceIsLatest && isAheadOfLatest(projVer, latestVer!)) {
                    //
                    //  Ahead of npm latest with no target set — Sync skips it, so no button/colour
                    //
                    continue
                  } else if (reference != null && projVer !== reference) {
                    syncWouldChange = true
                    d = versionDiff(projVer, reference)
                  }
                  if (d != null && d !== 'same' && (worstDiff === null || DIFF_RANK[d] > DIFF_RANK[worstDiff])) worstDiff = d
                }
                //
                //  md: variants are repeated because MyButton's default class is 'h-6 md:h-8' /
                //  'px-1 md:px-2' — a bare h-4/px-1.5 only replaces the non-variant half
                //
                //
                //  Severity palette — red / orange / yellow, kept in step with the cell text
                //  colours below and the Major/Minor/Patch filter chips. Patch (yellow) button
                //  gets dark text since white on yellow-500 is unreadable.
                //
                const syncBtnSize = 'h-6 md:h-6 px-1.5 md:px-1.5 text-xxs'
                const syncBtnClass =
                  worstDiff === 'major' ? `${syncBtnSize} bg-red-600 hover:bg-red-700` :
                  worstDiff === 'minor' ? `${syncBtnSize} bg-orange-500 hover:bg-orange-600` :
                  worstDiff === 'patch' ? `${syncBtnSize} bg-yellow-500 hover:bg-yellow-600 text-gray-900` :
                  syncBtnSize

                const dataRow = (
                  <tr key={pkg} className='odd:bg-white even:bg-gray-50'>
                    <td className='px-2 py-0.5 font-mono text-gray-700 border border-gray-200'>{pkg}</td>
                    <td className='px-2 py-0.5 font-mono text-gray-500 border border-gray-200'>
                      {displayLatest ?? '…'}
                    </td>
                    <td className='px-2 py-0.5 font-mono text-gray-500 border border-gray-200'>
                      {installedMax[pkg] ?? ''}
                    </td>
                    <td className='px-1 py-0.5 border border-gray-200'>
                      <MyInput
                        overrideClass='h-5 w-full text-xxs font-mono rounded-none border-0 bg-transparent text-left px-0'
                        defaultValue={depTarget ?? ''}
                        placeholder=''
                        onBlur={e => handleTargetBlur(pkg, e.target.value, 'deps')}
                      />
                    </td>
                    <td className='px-1 py-0.5 border border-gray-200'>
                      <MyInput
                        overrideClass='h-5 w-full text-xxs font-mono rounded-none border-0 bg-transparent text-left px-0'
                        defaultValue={overrideTarget ?? ''}
                        placeholder=''
                        onBlur={e => handleTargetBlur(pkg, e.target.value, 'overrides')}
                      />
                    </td>
                    {projects.map(proj => {
                      const ver = matrix[proj]?.[pkg] ?? null
                      const isUrl = ver?.includes(':') ?? false
                      const instVer = installed?.[proj]?.[pkg] ?? null
                      const sectionCode = sections?.[proj]?.[pkg]
                      const sectionMismatch =
                        !!dominantSection[pkg] &&
                        sectionCode != null &&
                        !sectionCode.includes(dominantSection[pkg]) &&
                        !(sectionExceptions as Record<string, string[]>)[proj]?.includes(pkg)
                      if (isUrl) {
                        const upToDate = localVer != null && instVer === localVer
                        const behind = localVer != null && instVer != null && !upToDate
                        let urlMismatchClass = ''
                        if (behind && instVer != null && localVer != null) {
                          const diff = versionDiff(instVer, localVer)
                          const highlighted =
                            (diff === 'major' && filterMajor) ||
                            (diff === 'minor' && filterMinor) ||
                            (diff === 'patch' && filterPatch)
                          if (highlighted) {
                            urlMismatchClass =
                              diff === 'major' ? 'text-red-600 font-semibold' :
                              diff === 'minor' ? 'text-orange-500 font-semibold' : 'text-yellow-500 font-semibold'
                          } else {
                            urlMismatchClass = 'font-bold text-gray-400'
                          }
                        }
                        const urlCellClass = `px-2 py-0.5 font-mono border border-gray-200 ${sectionMismatch ? 'bg-pink-100' : ''} ${
                          instVer == null
                            ? 'text-gray-300'
                            : upToDate
                            ? 'text-green-700'
                            : behind
                            ? urlMismatchClass
                            : 'text-gray-400'
                        }`
                        const showUrlSectionCode = instVer != null && !!sectionCode
                        return (
                          <td
                            key={proj}
                            className={urlCellClass}
                          >
                            {instVer ?? ''}
                            {showUrlSectionCode && (
                              <span className='ml-1 font-normal text-gray-400'>{sectionCode}</span>
                            )}
                          </td>
                        )
                      }
                      const aligned = reference != null && ver === reference
                      const aheadOfLatest = !aligned && ver !== null && referenceIsLatest && isAheadOfLatest(ver, latestVer!)
                      const cellTitle = aheadOfLatest ? AHEAD_OF_LATEST_TITLE : undefined
                      const refBase = reference ? extractBaseVersion(reference) : null
                      const isInstalled = aligned && instVer != null && refBase != null && semverCompare(instVer, refBase) >= 0
                      let mismatchClass = ''
                      if (!aligned && ver !== null) {
                        const diff = (reference != null && ver != null) ? versionDiff(ver, reference) : 'major'
                        const highlighted =
                          (diff === 'major' && filterMajor) ||
                          (diff === 'minor' && filterMinor) ||
                          (diff === 'patch' && filterPatch)
                        if (highlighted) {
                          mismatchClass =
                            diff === 'major' ? 'text-red-600 font-semibold' :
                            diff === 'minor' ? 'text-orange-500 font-semibold' : 'text-yellow-500 font-semibold'
                        } else {
                          mismatchClass = 'font-bold text-gray-400'
                        }
                      }
                      const cellClass = `px-2 py-0.5 font-mono border border-gray-200 ${sectionMismatch ? 'bg-pink-100' : ''} ${
                        ver === null
                          ? 'text-gray-300'
                          : aheadOfLatest
                          ? AHEAD_OF_LATEST_CLASS
                          : !aligned
                          ? mismatchClass
                          : isInstalled
                          ? 'text-green-700'
                          : 'text-purple-600 font-semibold'
                      }`
                      const verText = ver === null ? '' : ver
                      const showSectionCode = ver !== null && !!sectionCode
                      return (
                        <td
                          key={proj}
                          className={cellClass}
                          title={cellTitle}
                        >
                          {verText}
                          {showSectionCode && (
                            <span className='ml-1 font-normal text-gray-400'>{sectionCode}</span>
                          )}
                        </td>
                      )
                    })}
                    <td className='px-1 py-0.5 border border-gray-200 text-center'>
                      {syncWouldChange && (
                        <MyButton
                          onClick={() => handleSyncPackage(pkg)}
                          disabled={syncing}
                          overrideClass={syncBtnClass}
                        >
                          Sync
                        </MyButton>
                      )}
                    </td>
                  </tr>
                )
                return showHeader ? [
                  <tr key={`section-${pkgSection}`} className='bg-gray-200'>
                    <td colSpan={sectionColSpan} className='px-2 py-0.5 font-bold text-gray-600 text-xxs'>
                      {SECTION_LABELS[pkgSection] ?? pkgSection}
                    </td>
                  </tr>,
                  dataRow,
                ] : [dataRow]
              })}
            </tbody>
          </table>
        </div>
      )}

      {anySyncChanges && (
        <div className='mt-3 text-xxs text-gray-500'>
          Reinstall each updated project with its Reinstall button (opens it in VS Code with #reinstall
          ready in Claude). nextjs-shared: run #reinstall in this window&apos;s Claude with its dev server stopped.
        </div>
      )}
      </div>
    </div>
  )

  //----------------------------------------------------------------------------------------------
  //  handleRefresh — reloads the full version matrix, targets, installed versions,
  //  project versions, sections, npm-latest, and local (GitHub-referenced) versions
  //----------------------------------------------------------------------------------------------
  async function handleRefresh() {
    setRefreshing(true)
    setRefreshError(null)
    try {
      const [vr, t, ins, pv, sec, plw] = await Promise.all([action_readVersions(), action_readTargets(), action_readInstalledVersions(), action_readProjectVersions(), action_readSections(), action_readProjectListWarnings()])
      setProjectListWarnings(plw)
      const { matrix: m, parseErrors: pe } = vr
      setMatrix(m)
      setParseErrors(pe)
      setTargets(t)
      setInstalled(ins)
      setProjectVersions(pv)
      setSections(sec)
      const packages = [...new Set(Object.values(m).flatMap(row => Object.keys(row)))].sort()
      const urlPackages = packages.filter(pkg =>
        Object.values(m).some(row => row[pkg]?.includes(':'))
      )
      const [l, lv] = await Promise.all([
        action_fetchLatestVersions(packages),
        action_readLocalPackageVersions(urlPackages),
      ])
      setLatest(l)
      setLocalVersions(lv)
    } catch (error) {
      //
      //  Any read/fetch failing used to leave the button stuck on "Refreshing..." forever
      //  (no finally) with the Latest column blank — surface it and let finally reset the button
      //
      setRefreshError('Refresh failed (' + (error as Error).message + ') — click Refresh to retry')
    } finally {
      setRefreshing(false)
    }
  }

  //----------------------------------------------------------------------------------------------
  //  handleSync — runs action_syncVersions, then reloads the same data as handleRefresh
  //  (minus targets/project versions/local versions, which sync doesn't change)
  //----------------------------------------------------------------------------------------------
  async function handleSync() {
    setSyncing(true)
    setSyncResults(null)
    const results = await action_syncVersions()
    setSyncResults(results)
    const [vr, ins, sec] = await Promise.all([action_readVersions(), action_readInstalledVersions(), action_readSections()])
    const { matrix: m, parseErrors: pe } = vr
    setMatrix(m)
    setParseErrors(pe)
    setInstalled(ins)
    setSections(sec)
    const packages = [...new Set(Object.values(m).flatMap(row => Object.keys(row)))].sort()
    const urlPackages = packages.filter(pkg =>
      Object.values(m).some(row => row[pkg]?.includes(':'))
    )
    const [l, lv] = await Promise.all([
      action_fetchLatestVersions(packages),
      action_readLocalPackageVersions(urlPackages),
    ])
    setLatest(l)
    setLocalVersions(lv)
    setSyncing(false)
  }

  //----------------------------------------------------------------------------------------------
  //  handleReinstall — opens one project in VS Code with #reinstall pre-filled in a Claude
  //  panel, and shows whether that worked; the reinstall itself happens in that window when
  //  the user sends it (click Refresh here afterwards). All Reinstall buttons are disabled
  //  during the few-second wait so a second click can't send its link to the wrong window.
  //
  //  Params:
  //    proj — the project's folder name (a reinstall: true entry in OwnerSyncVersions_projects)
  //----------------------------------------------------------------------------------------------
  async function handleReinstall(proj: string) {
    setReinstallMessage(null)
    setOpeningProject(proj)
    try {
      const result = await action_openProjectInVsCode(proj)
      setReinstallMessage(result)
    } finally {
      setOpeningProject(null)
    }
  }

  //----------------------------------------------------------------------------------------------
  //  handleTargetBlur — saves (or, if cleared, deletes) one package's target version
  //
  //  Params:
  //    pkg   — package name
  //    value — the input's current value
  //    kind  — which target section this input edits ('deps' or 'overrides')
  //----------------------------------------------------------------------------------------------
  async function handleTargetBlur(pkg: string, value: string, kind: 'deps' | 'overrides') {
    const trimmed = value.trim()

    if (trimmed === '') {
      await action_deleteTarget(pkg, kind)
      setTargets(prev => {
        const next = { deps: { ...prev.deps }, overrides: { ...prev.overrides } }
        delete next[kind][pkg]
        return next
      })
      return
    }

    if (trimmed !== targets[kind][pkg]) {
      await action_saveTarget(pkg, trimmed, kind)
      setTargets(prev => ({ ...prev, [kind]: { ...prev[kind], [pkg]: trimmed } }))
    }
  }

  //----------------------------------------------------------------------------------------------
  //  handleSyncPackage — same as handleSync but scoped to a single package across all projects
  //
  //  Params:
  //    pkg — the package name to sync (its Dep/Override target if set, else npm latest)
  //----------------------------------------------------------------------------------------------
  async function handleSyncPackage(pkg: string) {
    setSyncing(true)
    setSyncResults(null)
    const results = await action_syncVersions(pkg)
    setSyncResults(results)
    const [vr, ins, sec] = await Promise.all([action_readVersions(), action_readInstalledVersions(), action_readSections()])
    const { matrix: m, parseErrors: pe } = vr
    setMatrix(m)
    setParseErrors(pe)
    setInstalled(ins)
    setSections(sec)
    const packages = [...new Set(Object.values(m).flatMap(row => Object.keys(row)))].sort()
    const urlPackages = packages.filter(p =>
      Object.values(m).some(row => row[p]?.includes(':'))
    )
    const [l, lv] = await Promise.all([
      action_fetchLatestVersions(packages),
      action_readLocalPackageVersions(urlPackages),
    ])
    setLatest(l)
    setLocalVersions(lv)
    setSyncing(false)
  }
}

//----------------------------------------------------------------------------------
//  semverCompare — compares two semver strings' major.minor.patch segments
//
//  Params:
//    a, b — semver strings (a pre-release suffix, if any, is ignored)
//
//  Returns:
//    negative if a < b, positive if a > b, 0 if equal
//----------------------------------------------------------------------------------
function semverCompare(a: string, b: string): number {
  const pa = a.replace(/-.*$/, '').split('.').map(Number)
  const pb = b.replace(/-.*$/, '').split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

//----------------------------------------------------------------------------------
//  extractBaseVersion — strips a leading range operator (>=, ^, ~, etc.) from a version spec
//
//  Params:
//    value — a version spec, e.g. '^1.2.3'
//
//  Returns:
//    the bare version, e.g. '1.2.3'
//----------------------------------------------------------------------------------
function extractBaseVersion(value: string): string {
  const result = value.replace(/^[>=<^~\s]+/, '')
  return result
}

//----------------------------------------------------------------------------------
//  versionDiff — classifies how two versions differ
//
//  Params:
//    a, b — version specs to compare (range operators stripped via extractBaseVersion)
//
//  Returns:
//    'major' | 'minor' | 'patch' | 'same', for the highest-order segment that differs
//----------------------------------------------------------------------------------
function versionDiff(a: string, b: string): 'major' | 'minor' | 'patch' | 'same' {
  const pa = extractBaseVersion(a).split('.').map(Number)
  const pb = extractBaseVersion(b).split('.').map(Number)
  if ((pa[0] ?? 0) !== (pb[0] ?? 0)) return 'major'
  if ((pa[1] ?? 0) !== (pb[1] ?? 0)) return 'minor'
  if ((pa[2] ?? 0) !== (pb[2] ?? 0)) return 'patch'
  return 'same'
}
