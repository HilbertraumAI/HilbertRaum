import { describe, it, expect } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DRIVE_LAYOUT_DIRS,
  DRIVE_FORMAT_VERSION,
  buildDriveJson,
  buildPolicyJson
} from '../../src/main/services/drive'
import { SUPPORTED_RUNTIME_FORMATS } from '../../src/main/services/models'
import { prepareDriveHere } from '../../src/main/services/prepare-drive-here'
import { SIDECAR_FAMILY_SPECS, compareRuntimeVersions, sidecarBinaryName, sidecarFamilySpec } from '../../src/main/services/assets'
import { declaresUnknownRole, isRealSha256, validateManifest } from '../../src/shared/manifest'
import { KIT_PLATFORMS, type RuntimeFamily } from '../../src/shared/runtime-sources'
import {
  DRIVE_LICENSE_ARTIFACTS,
  KIT_PLATFORM_SPECS,
  USER_DATA_CONFIG_FILES,
  USER_DATA_DIRS
} from '../../src/main/services/commercial-drive'
import { REPO_ROOT, filesUnder, modelManifestDocs, repoText } from '../helpers/repo-files'
import { extractScriptArray } from '../helpers/script-legs'
import { MARKER_ROWS } from '../helpers/fetch-runtime-markers'
import { committedRuntimeSources } from '../helpers/catalog'
import { tempRoot } from '../helpers/db-fixtures'

// Drift guard (audit H5 / M-A1). The drive layout, the format version, and the runtime
// build matrix have a single canonical source of truth in TypeScript / `runtime-sources.yaml`,
// but the self-contained `scripts/*.{ps1,sh}` (which must run on a fresh machine with no Node)
// RE-SPELL the same facts as literals. They are kept in sync by "keep in sync" comments only —
// nothing catches a divergence, so a script that creates `runtime/llama.cpp/macos` instead of
// `mac`, or bumps the version in 4 of 5 spots, ships a silently-broken drive that still
// "succeeds". This test mechanically extracts the script literals and asserts they match the
// canonical TS. Pure string parsing — no shell execution — so it runs in CI where only Node exists.

describe('TS ↔ shell-script drift (drive layout)', () => {
  it('prepare-drive.ps1 $Dirs matches DRIVE_LAYOUT_DIRS', () => {
    const dirs = extractScriptArray(repoText('scripts/prepare-drive.ps1'), '$Dirs = @(')
    expect(dirs).toEqual([...DRIVE_LAYOUT_DIRS])
  })

  it('prepare-drive.sh DIRS matches DRIVE_LAYOUT_DIRS', () => {
    const dirs = extractScriptArray(repoText('scripts/prepare-drive.sh'), 'DIRS=(')
    expect(dirs).toEqual([...DRIVE_LAYOUT_DIRS])
  })

  it('every script that stamps drive_format_version uses the canonical value', () => {
    for (const rel of [
      'scripts/prepare-drive.ps1',
      'scripts/prepare-drive.sh',
      'scripts/verify-models.ps1',
      'scripts/verify-models.sh'
    ]) {
      const src = repoText(rel)
      const matches = [...src.matchAll(/drive_format_version["']?\s*[=:]\s*(\d+)/g)]
      expect(matches.length, `${rel}: expected at least one drive_format_version literal`).toBeGreaterThan(0)
      for (const m of matches) {
        expect(Number(m[1]), `${rel}: drive_format_version literal`).toBe(DRIVE_FORMAT_VERSION)
      }
    }
  })
})

describe('TS ↔ shell-script drift (runtime build matrix)', () => {
  // The canonical matrix = `runtime-sources.yaml` (the same file the app + assets.ts read).
  // Family-driven over `parsed.families` (#339 P8-1) rather than hand-enumerated per-family
  // reads, so a FIFTH family can never again go unnoticed by this net the way `kiwix_tools`
  // did before this change. An OPTIONAL family (kiwix_tools) is excluded by default: it is
  // provisioned by its OWN un-numbered builder step (-KiwixSourceDir/--kiwix-source-dir,
  // #339 P8-4), not by rows in this runtime-assert matrix — the canonical gate's
  // `checkSourceBundle` verifies the source bundle, not this test — so including it here
  // would assert a matrix shape the builders deliberately never produce.
  // `includeOptional: true` is how the "the builders skip exactly the optional families"
  // test below still keeps that carve-out honest.
  function canonicalBuilds(opts: { includeOptional?: boolean } = {}): Set<string> {
    const parsed = committedRuntimeSources()
    const set = new Set<string>()
    for (const [family, block] of Object.entries(parsed.families ?? {})) {
      if (block!.optional && !opts.includeOptional) continue
      for (const b of block!.builds) set.add(`${family}|${b.backend}|${b.extractTo}`)
    }
    return set
  }

  /** The families runtime-sources.yaml marks `optional: true` today. */
  function optionalFamilies(): Set<string> {
    const parsed = committedRuntimeSources()
    const set = new Set<string>()
    for (const [family, block] of Object.entries(parsed.families ?? {})) {
      if (block!.optional) set.add(family)
    }
    return set
  }

  /** ps1 rows: `@{ family = 'llama_cpp'; dir = '…'; backend = 'vulkan'; bin = '…' }` */
  function ps1Matrix(): { family: string; dir: string; backend: string; bin: string }[] {
    const src = repoText('scripts/build-commercial-drive.ps1')
    const rows = [
      ...src.matchAll(
        /family\s*=\s*'([^']+)'\s*;\s*dir\s*=\s*'([^']+)'\s*;\s*backend\s*=\s*'([^']+)'\s*;\s*bin\s*=\s*'([^']+)'/g
      )
    ]
    expect(rows.length, 'expected the runtime-assert matrix rows in build-commercial-drive.ps1').toBeGreaterThan(0)
    return rows.map((m) => ({ family: m[1], dir: m[2], backend: m[3], bin: m[4] }))
  }

  /** sh rows: the `for rt_entry in "family|dir|backend|bin" …; do` list. The family token is the
   *  SHORT form (`llama`/`whisper`) because the loop only uses it to pick $LLAMA_VERSION vs
   *  $WHISPER_VERSION — map it back onto the canonical family name before comparing. */
  function shMatrix(): { family: string; dir: string; backend: string; bin: string }[] {
    const src = repoText('scripts/build-commercial-drive.sh')
    const start = src.indexOf('for rt_entry in')
    expect(start, 'the runtime-assert matrix loop in build-commercial-drive.sh not found').toBeGreaterThanOrEqual(0)
    const end = src.indexOf('; do', start)
    expect(end, 'the runtime-assert matrix loop in build-commercial-drive.sh is not closed').toBeGreaterThan(start)
    const rows = [...src.slice(start, end).matchAll(/"([^"|]+)\|([^"|]+)\|([^"|]+)\|([^"|]+)"/g)]
    expect(rows.length, 'expected the runtime-assert matrix rows in build-commercial-drive.sh').toBeGreaterThan(0)
    const FAMILIES: Record<string, string> = { llama: 'llama_cpp', whisper: 'whisper_cpp' }
    return rows.map((m) => {
      const family = FAMILIES[m[1]]
      expect(
        family,
        `unknown runtime-family token '${m[1]}' in build-commercial-drive.sh — the loop maps the ` +
          'short token onto a $<FAMILY>_VERSION variable; teach this test the new mapping'
      ).toBeDefined()
      return { family, dir: m[2], backend: m[3], bin: m[4] }
    })
  }

  it('build-commercial-drive.ps1 assertion matrix matches runtime-sources.yaml', () => {
    const scriptSet = new Set(ps1Matrix().map((r) => `${r.family}|${r.backend}|${r.dir}`))
    expect(scriptSet).toEqual(canonicalBuilds())
  })

  // AUD-20: the `.sh` twin re-spells the SAME matrix as its own hard-coded literals and was
  // unguarded — only the .ps1 was checked. Since #233 the verdict is the canonical gate's, so a
  // matrix that falls behind runtime-sources.yaml now means a false NOT SELLABLE, or a build the
  // native pre-flight silently skips.
  it('build-commercial-drive.sh assertion matrix matches runtime-sources.yaml', () => {
    const scriptSet = new Set(shMatrix().map((r) => `${r.family}|${r.backend}|${r.dir}`))
    expect(scriptSet).toEqual(canonicalBuilds())
  })

  // The yaml pins (family, backend, extract_to) but NOT the binary name: SIDECAR_FAMILY_SPECS does.
  // A wrong `bin` means the gate looks for a file that never exists (drive always rejected) or,
  // worse, one that always exists (gate blind).
  it('both build-commercial-drive twins agree on the per-directory runtime binary name', () => {
    const asMap = (rows: { dir: string; bin: string }[]): Record<string, string> =>
      Object.fromEntries(rows.map((r) => [r.dir, r.bin]))
    for (const r of [...ps1Matrix(), ...shMatrix()]) {
      const spec = sidecarFamilySpec(r.family as RuntimeFamily)
      expect(spec, `no SIDECAR_FAMILY_SPECS entry for ${r.family}`).toBeDefined()
      expect(r.bin, `${r.family} ${r.dir}`).toBe(sidecarBinaryName(spec!.binaryBase, r.dir.includes('/win') ? 'win' : 'linux'))
    }
    expect(asMap(shMatrix())).toEqual(asMap(ps1Matrix()))
  })

  // #339 P8-1 R-c: the two comparisons above deliberately exclude optional families
  // (kiwix_tools) because it is provisioned by its own un-numbered builder step, never by a
  // row in this runtime-assert matrix (#339 P8-4: -KiwixSourceDir/--kiwix-source-dir installs
  // the source bundle then fetches the binaries; the canonical gate's `checkSourceBundle`
  // verifies it, not this matrix). That carve-out must not become a permanent, silent blind
  // spot: this test asserts the SET of families the builder matrices skip is EXACTLY the set
  // the yaml marks optional — no more (a required family accidentally excluded would hide
  // from both matrix comparisons above) and no less (an optional family a builder DOES
  // provision through this matrix would mean the carve-out is stale).
  it('the runtime-sources families the drive builders skip are exactly the optional ones', () => {
    const allFamilies = canonicalBuilds({ includeOptional: true })
    const coveredFamilies = new Set([...ps1Matrix(), ...shMatrix()].map((r) => r.family))
    const skipped = new Set(
      [...new Set([...allFamilies].map((entry) => entry.split('|')[0]))].filter(
        (family) => !coveredFamilies.has(family)
      )
    )
    expect(skipped).toEqual(optionalFamilies())
  })
})

// --- fetch-runtime.{ps1,sh} family allow-list (#339 P8-3) ---------------------------
// The scripts hard-allow-list the families they know how to fetch (`-Family`/`--family`),
// separately from the yaml-driven `canonicalBuilds()` net above — a family can be added to
// runtime-sources.yaml (and even to `canonicalBuilds()`'s families) while the fetch scripts
// still reject it at the CLI. `ocr` is a different asset shape (`files:`, not `builds:`) and
// is hand-added to the expected set since it never appears in `parsed.families`.
describe('TS ↔ shell-script drift (fetch-runtime family allow-list, #339 P8-3)', () => {
  function yamlBuildFamilies(): string[] {
    const parsed = committedRuntimeSources()
    return Object.keys(parsed.families ?? {}).sort()
  }

  it('fetch-runtime.ps1 -Family ValidateSet matches the yaml build families + ocr', () => {
    const src = repoText('scripts/fetch-runtime.ps1')
    const m = src.match(/\[ValidateSet\(([^)]+)\)\]/)
    expect(m, 'fetch-runtime.ps1 -Family ValidateSet not found').not.toBeNull()
    const families = m![1]
      .split(',')
      .map((s) => s.trim().replace(/^'|'$/g, ''))
      .sort()
    expect(families).toEqual([...yamlBuildFamilies(), 'ocr'].sort())
  })

  // #729: the executables an install never keeps (llama-connect) are one code-side list in
  // assets.ts and a copy in each twin; a family added on one side only would ship it from the other.
  it('both fetch-runtime twins leave out exactly the neverInstalled executables of SIDECAR_FAMILY_SPECS', () => {
    const expected = Object.fromEntries(
      SIDECAR_FAMILY_SPECS.filter((s) => s.neverInstalled?.length).map((s) => [s.family, [...s.neverInstalled!]])
    )
    expect(expected).toEqual({ llama_cpp: ['llama-connect'] })
    const ps = [...repoText('scripts/fetch-runtime.ps1').matchAll(/\$NeverInstalledBases = if \(\$Family -eq '(\w+)'\) \{ @\(([^)]*)\) \}/g)]
    expect(Object.fromEntries(ps.map((m) => [m[1], m[2].split(',').map((s) => s.trim().replace(/^'|'$/g, ''))]))).toEqual(expected)
    const sh = [...repoText('scripts/fetch-runtime.sh').matchAll(/\[\[ "\$FAMILY" == "(\w+)" \]\] && NEVER_INSTALLED_BASES=\(([^)]*)\)/g)]
    expect(Object.fromEntries(sh.map((m) => [m[1], m[2].trim().split(/\s+/)]))).toEqual(expected)
  })

  // #998: both twins record every file an install holds in its marker, as the app's stage does
  // (runtime-download.ts `installedFileKeys`), and leave out the same names: the marker itself, the cpu/
  // safety net and a net swap the app left inside (cpu.new, cpu.old), which carry markers of their own.
  // script-fetch-runtime.test.ts runs each twin on its own OS; this row holds them to one list everywhere.
  it('both fetch-runtime twins record every installed file and leave out the same nested net folders (#998)', () => {
    const skipped = ['.hilbertraum-runtime.json', 'cpu', 'cpu.new', 'cpu.old']
    const ps = repoText('scripts/fetch-runtime.ps1')
    const psList = /function Get-InstalledFileNames[\s\S]*?@\(([^)]*)\) -ccontains \$e\.Name/.exec(ps)
    expect(psList, 'Get-InstalledFileNames skip list not found').not.toBeNull()
    expect(psList![1].split(',').map((s) => s.trim().replace(/^'|'$/g, ''))).toEqual(skipped)
    const sh = repoText('scripts/fetch-runtime.sh')
    const shFind = /installed_file_names\(\) \{[\s\S]*?\\\( (-path \.\/\S+(?: -o -path \.\/\S+)*) \\\) -prune/.exec(sh)
    expect(shFind, 'installed_file_names prune list not found').not.toBeNull()
    expect([...shFind![1].matchAll(/-path \.\/(\S+)/g)].map((m) => m[1]).sort()).toEqual([...skipped].sort())
    // …and each twin's marker write hashes that whole list, not the required files alone.
    expect(ps).toMatch(/foreach \(\$f in \$recordNames\) \{\s*try \{\s*\$h = \(Get-FileHash/)
    expect(sh).toMatch(/for f in "\$\{RECORD_NAMES\[@\]\}"; do\s*if h="\$\(sha256_of/)
    // Round 1: both leave out the same macOS metadata (archive-size.ts `isMacMetadataName`), record a link only
    // when it resolves to a file, and sort the names by code unit, as the app does.
    expect(ps).toContain("if (@('__MACOSX', '.DS_Store') -ccontains $e.Name -or $e.Name.StartsWith('._', [StringComparison]::Ordinal)) { continue }")
    expect(sh).toContain('case "/$name" in */__MACOSX/*|*/._*|*/.DS_Store) continue ;; esac')
    expect(ps).toContain('if (Test-Path -LiteralPath $e.FullName -PathType Leaf) { $rel }')
    expect(sh).toContain('if [[ -L "$1/$name" && ! -f "$1/$name" ]]; then')
    expect(ps).toContain('[Array]::Sort($installedNames, [System.StringComparer]::Ordinal)')
    expect(sh).toContain("sed 's|^\\./||' | LC_ALL=C sort | while IFS= read -r name; do")
  })

  it('fetch-runtime.sh --family case allow-list matches the yaml build families + ocr', () => {
    const src = repoText('scripts/fetch-runtime.sh')
    const m = src.match(/case "\$FAMILY" in\n\s*([A-Za-z0-9_|]+)\)/)
    expect(m, 'fetch-runtime.sh --family case allow-list not found').not.toBeNull()
    const families = m![1].split('|').sort()
    expect(families).toEqual([...yamlBuildFamilies(), 'ocr'].sort())
  })
})

// #873: fetch-runtime keeps an engine newer than the drive's pin, in the order the app uses (#516). script-execution.test.ts
// runs the shared table on both twins; this row holds the app's own `compareRuntimeVersions` to the same table, so the
// twins and the app cannot drift apart. Green on master by design: it guards the table, the script rows guard the scripts.
describe('TS ↔ shell-script drift (engine version order, #873)', () => {
  it.each(MARKER_ROWS.map((row) => [row.title, row] as const))('%s: the app orders the two the same way', (_title, row) => {
    expect(compareRuntimeVersions(row.marker.version, row.pin)).toBe(row.order)
    const kept = row.order === 1 && !row.flags.includes('Commercial') && !row.flags.includes('AllowDowngrade')
    expect(row.expect === 'skip-newer').toBe(kept)
  })
})

// --- Kiwix-tools corresponding-source bundle (#339 P8-4) ----------------------------
// The builder twins gained their own un-numbered step (-KiwixSourceDir/--kiwix-source-dir):
// install the source bundle via the node helper, then fetch the kiwix_tools binaries for
// the three Kit platforms with EXPLICIT archs. Both re-spell the platform list as literals —
// the same drift risk as every other matrix in this file. SOURCE FIRST is behaviour, run in
// script-orchestration.test.ts: a source dir without the archives fetches no kiwix-tools.
describe('TS ↔ shell-script drift (kiwix source bundle, #339 P8-4)', () => {
  /** ps1: `@{ Os = 'win'; Arch = 'x64' }` rows inside the kiwix fetch loop. */
  function ps1KiwixPlatforms(): Set<string> {
    const src = repoText('scripts/build-commercial-drive.ps1')
    const rows = [...src.matchAll(/Os\s*=\s*'([^']+)'\s*;\s*Arch\s*=\s*'([^']+)'/g)]
    expect(rows.length, 'expected the kiwix fetch platform rows in build-commercial-drive.ps1').toBeGreaterThan(0)
    return new Set(rows.map((m) => `${m[1]}|${m[2]}`))
  }

  /** sh: `for kiwix_entry in "win|x64" "mac|arm64" "linux|x64"; do` list. */
  function shKiwixPlatforms(): Set<string> {
    const src = repoText('scripts/build-commercial-drive.sh')
    const start = src.indexOf('for kiwix_entry in')
    expect(start, 'the kiwix fetch platform loop in build-commercial-drive.sh not found').toBeGreaterThanOrEqual(0)
    const end = src.indexOf('; do', start)
    expect(end, 'the kiwix fetch platform loop in build-commercial-drive.sh is not closed').toBeGreaterThan(start)
    const rows = [...src.slice(start, end).matchAll(/"([^"|]+)\|([^"|]+)"/g)]
    expect(rows.length, 'expected the kiwix fetch platform rows in build-commercial-drive.sh').toBeGreaterThan(0)
    return new Set(rows.map((m) => `${m[1]}|${m[2]}`))
  }

  it('both twins fetch the same three kiwix_tools platform pairs', () => {
    const canonical = new Set(KIT_PLATFORMS.map((p) => p.replace('-', '|')))
    expect(ps1KiwixPlatforms()).toEqual(canonical)
    expect(shKiwixPlatforms()).toEqual(canonical)
  })
})

// --- The voice engine's fetch step (app-update T5.14, D16) -----------------------------
// Since T5.14 runtime-sources.yaml lists a whisper.cpp build for Windows x64, macOS arm64 and Linux x64, and every Kit
// carries all three (the sell gate requires every build of a required family). Each builder twin fetches them in one
// loop over literal `os|arch` entries with an explicit arch, on the kiwix precedent. The runtime-assert matrix above
// holds the folders the pre-flight checks; this row holds the step that fills them, so a build the yaml adds or a
// spelling one twin drifts to is a red row here, not a Kit the gate refuses after the downloads.
describe('TS ↔ shell-script drift (the whisper.cpp fetch step, T5.14)', () => {
  /** The `"os|arch"` strings of the loop that starts at `header`, up to the loop's own opener `opener`. */
  function loopEntries(rel: string, header: string, opener: string): string[] {
    const src = repoText(rel)
    const start = src.indexOf(header)
    expect(start, `the whisper.cpp fetch loop ${header} in ${rel} not found`).toBeGreaterThanOrEqual(0)
    const end = src.indexOf(opener, start)
    expect(end, `the whisper.cpp fetch loop in ${rel} is not closed`).toBeGreaterThan(start)
    const entries = [...src.slice(start + header.length, end).matchAll(/["']([^"'|]+)\|([^"'|]+)["']/g)].map((m) => `${m[1]}|${m[2]}`)
    expect(entries.length, `expected the whisper.cpp fetch entries in ${rel}`).toBeGreaterThan(0)
    return entries
  }

  // Each twin splits an entry into two variables: `halves` finds which one takes the part before the `|` (the os) and
  // which the part after it (the arch), and `call` is the fetch's own spelling of the pair.
  it.each([
    [
      'scripts/build-commercial-drive.ps1',
      'foreach ($whisperEntry in @(',
      ')) {',
      (loop: string): string[] => /\$(\w+), \$(\w+) = \$whisperEntry -split '\\\|'/.exec(loop)?.slice(1) ?? [],
      (os: string, arch: string): string => `Os = $${os}; Arch = $${arch}; Family = 'whisper_cpp'; Commercial = $true`
    ],
    [
      'scripts/build-commercial-drive.sh',
      'for whisper_entry in',
      '; do',
      (loop: string): string[] => [/(\w+)="\$\{whisper_entry%%\|\*\}"/.exec(loop)?.[1] ?? '', /(\w+)="\$\{whisper_entry#\*\|\}"/.exec(loop)?.[1] ?? ''],
      (os: string, arch: string): string => `--os "$${os}" --arch "$${arch}" --family whisper_cpp --commercial`
    ]
  ])('%s fetches exactly the whisper_cpp builds of runtime-sources.yaml, each with its own os and arch', (rel, header, opener, halves, call) => {
    const yaml = (committedRuntimeSources().families?.whisper_cpp?.builds ?? []).map((b) => `${b.os}|${b.arch}`)
    expect(yaml.length).toBeGreaterThan(0)
    expect(loopEntries(rel, header, opener).sort()).toEqual([...yaml].sort())
    // The loop's fetch takes both halves of its entry, never the build host's arch (the kiwix step's rule): --os the
    // entry's first half and --arch its second, never the two swapped (class-A review R7).
    const src = repoText(rel)
    const loop = src.slice(src.indexOf(header), src.indexOf('fetch-runtime', src.indexOf(header)))
    const [os = '', arch = ''] = halves(loop)
    expect([os, arch].every((name) => /^\w+$/.test(name)), `the two halves of the entry in ${rel}`).toBe(true)
    expect(os).not.toBe(arch)
    expect(loop).toContain(call(os, arch))
  })
})

// --- Root license/attribution artifacts (LIC-1, full-audit 2026-07-12b) -------------
// prepare-drive.{ps1,sh} COPY the three drive-root notice files and
// build-commercial-drive.{ps1,sh} GATE on them — four re-spelled literals of the one
// canonical list (commercial-drive.ts DRIVE_LICENSE_ARTIFACTS). A drift here ships a
// drive the sell gate rejects (or, worse, a gate that checks the wrong filename and
// passes a non-compliant drive).
describe('TS ↔ shell-script drift (drive license artifacts, LIC-1)', () => {
  it.each([
    ['scripts/prepare-drive.ps1', '$LicenseArtifacts = @('],
    ['scripts/prepare-drive.sh', 'LICENSE_ARTIFACTS=('],
    ['scripts/build-commercial-drive.ps1', '$LicenseArtifacts = @('],
    ['scripts/build-commercial-drive.sh', 'LICENSE_ARTIFACTS=(']
  ])('%s spells exactly the canonical artifact list', (rel, header) => {
    expect(extractScriptArray(repoText(rel), header)).toEqual([...DRIVE_LICENSE_ARTIFACTS])
  })
})

// --- The knowledge-pack tools' install folders (#986 review 2) ------------------------
// The Kit gate twins name a leftover `<dir>.new`/`.old` beside every pinned build. The knowledge-pack
// tools have no row in the runtime matrix (optional family), so the twins list their folders apart; a
// list behind the yaml stops naming a leftover the canonical gate refuses.
describe('TS ↔ shell-script drift (knowledge-pack tools folders, #986)', () => {
  const yamlKiwixDirs = (): string[] => {
    const builds = committedRuntimeSources().families?.kiwix_tools?.builds ?? []
    return [...new Set(builds.map((b) => b.extractTo))].sort()
  }
  it.each([
    ['scripts/build-commercial-drive.ps1', '$KiwixToolsDirs = @('],
    ['scripts/build-commercial-drive.sh', 'KIWIX_TOOLS_DIRS=(']
  ])('%s lists every pinned kiwix_tools install folder', (rel, header) => {
    expect(yamlKiwixDirs().length).toBeGreaterThan(0)
    expect(extractScriptArray(repoText(rel), header).sort()).toEqual(yamlKiwixDirs())
  })
})

// --- The engine family dirs (T8.9, docs/app-updates.md §9.5, the engines row (b)) -------------
// The Kit gate twins name a pin folder's work folder (`<os>@<x>.new` / `.download`) in every family dir, as the canonical
// gate does in the dir of every build's `extract_to` (`runtime/<family dir>/…`). The twins spell the family dirs as a list;
// a list behind the yaml stops naming a work folder the canonical gate refuses.
describe('TS ↔ shell-script drift (engine family dirs, T8.9)', () => {
  const yamlFamilyDirs = (): string[] => {
    const dirs = Object.values(committedRuntimeSources().families ?? {}).flatMap((block) => block!.builds.map((b) => b.extractTo.split('/').slice(0, 2).join('/')))
    return [...new Set(dirs)].sort()
  }
  it.each([
    ['scripts/build-commercial-drive.ps1', '$EngineFamilyDirs = @('],
    ['scripts/build-commercial-drive.sh', 'ENGINE_FAMILY_DIRS=(']
  ])('%s lists the family dir of every pinned build', (rel, header) => {
    expect(yamlFamilyDirs()).toContain('runtime/llama.cpp')
    expect(yamlFamilyDirs().every((d) => d.startsWith('runtime/'))).toBe(true)
    expect(extractScriptArray(repoText(rel), header).sort()).toEqual(yamlFamilyDirs())
  })
})

// --- No user data on a sold drive (#893) ---------------------------------------------
// The builder's native pre-flight re-states the sell gate's user-data rule
// (commercial-drive.ts `userDataArtifacts`): the folders that must hold nothing and the config
// names a used workspace leaves. A native problem alone makes the build NOT SELLABLE, so a twin
// that drifts either way is wrong: one list longer refuses a drive the canonical gate passes,
// one list shorter stops naming a leftover.
describe('TS ↔ shell-script drift (user-data rules, #893)', () => {
  it.each([
    ['scripts/build-commercial-drive.ps1', '$UserDataDirs = @(', USER_DATA_DIRS],
    ['scripts/build-commercial-drive.sh', 'USER_DATA_DIRS=(', USER_DATA_DIRS],
    ['scripts/build-commercial-drive.ps1', '$UserDataConfigFiles = @(', USER_DATA_CONFIG_FILES],
    ['scripts/build-commercial-drive.sh', 'USER_DATA_CONFIG_FILES=(', USER_DATA_CONFIG_FILES]
  ] as const)('%s %s spells exactly the canonical list', (rel, header, canonical) => {
    expect(extractScriptArray(repoText(rel), header)).toEqual([...canonical])
  })
})

// --- config/{drive,policy}.json payload literals (audit M-A1 follow-up) -------------
// `buildDriveJson`/`buildPolicyJson` (drive.ts) are the canonical payload shapes, but the
// no-Node-on-a-fresh-machine constraint forces prepare-drive.{ps1,sh} to RE-SPELL them.
// We parse the script literals into plain objects and assert deep equality against the TS
// builders. `created_at` is dropped (a runtime timestamp, not a literal).

/** Strip the dynamic created_at before comparing — it is generated, not a literal. */
function stripCreatedAt<T extends object>(o: T): Omit<T, 'created_at'> {
  const { created_at: _drop, ...rest } = o as Record<string, unknown>
  return rest as Omit<T, 'created_at'>
}

/** Extract the dev/commercial variable assignments from the script's REAL
 *  `if [[ $DEV -eq 1 ]] … else … fi` branch — hardcoding the expected values here would
 *  let a flipped branch (e.g. a commercial drive shipping `ALLOW_LOCAL_API=true`,
 *  violating owner decision O4) stay green (review 2026-08-18). */
function parseShDevBranch(src: string, dev: boolean): Record<string, string> {
  const m = src.match(/if \[\[ \$DEV -eq 1 \]\]; then\n([\s\S]*?)\nelse\n([\s\S]*?)\nfi/)
  expect(m, 'prepare-drive.sh $DEV branch not found').not.toBeNull()
  const branch = dev ? m![1] : m![2]
  const out: Record<string, string> = {}
  for (const am of branch.matchAll(/([A-Z_]+)=(\S+?)(?:;|\s|$)/g)) out[am[1]] = am[2]
  expect(Object.keys(out).length, 'no assignments parsed from the $DEV branch').toBeGreaterThan(0)
  return out
}

/** The policy's `updates` piece (F-8, U1 (b)): its default and its `--kit` value, read from the script's own two
 *  assignments. The piece is spliced at the models block's close, so without `--kit` the output is byte for byte what it
 *  was before the key existed. The `$KIT` block sits after the `$DEV` branch: `parseShDevBranch` reads that branch up to
 *  its first `fi`. */
function parseShKitPiece(src: string, kit: boolean): string {
  const m = src.match(/\nPOLICY_UPDATES='([^']*)'\nif \[\[ \$KIT -eq 1 \]\]; then\n {2}POLICY_UPDATES='([^']*)'\nfi\n/)
  expect(m, 'prepare-drive.sh POLICY_UPDATES default + $KIT branch not found').not.toBeNull()
  return kit ? m![2] : m![1]
}

/** Parse a bash here-doc JSON body (DRIVE_JSON/POLICY_JSON), substituting the dev-mode
 *  shell vars from the script's ACTUAL branch assignments, then JSON.parse it. */
function parseShJson(src: string, varName: string, dev: boolean, kit = false): Record<string, unknown> {
  const m = src.match(new RegExp(`${varName}=\\$\\(cat <<EOF\\n([\\s\\S]*?)\\nEOF`))
  expect(m, `${varName} here-doc not found`).not.toBeNull()
  const subs: Record<string, string> = { CREATED_AT: 'x', ...parseShDevBranch(src, dev) }
  if (kit || m![1].includes('$POLICY_UPDATES')) subs.POLICY_UPDATES = parseShKitPiece(src, kit)
  let body = m![1]
  // Longest names first so e.g. $ALLOW_LOCAL_API is never half-replaced by a prefix var.
  for (const k of Object.keys(subs).sort((a, b) => b.length - a.length)) {
    body = body.replaceAll(`$${k}`, subs[k])
  }
  return JSON.parse(body) as Record<string, unknown>
}

/** Parse a PowerShell `[ordered]@{ key = value … }` block into a plain object, resolving
 *  the handful of value forms the prepare-drive payloads use for a given -Dev flag. */
function parsePsOrdered(src: string, assignTarget: string, dev: boolean): Record<string, unknown> {
  const start = src.indexOf(assignTarget)
  expect(start, `${assignTarget} not found`).toBeGreaterThanOrEqual(0)
  const open = src.indexOf('@{', start)
  // Walk to the matching close brace (payloads nest one level — policy has sub-tables).
  let depth = 0
  let end = -1
  for (let i = open + 1; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}') {
      depth--
      if (depth === 0) {
        end = i
        break
      }
    }
  }
  expect(end, `${assignTarget} block not closed`).toBeGreaterThan(open)
  return parsePsBlock(src.slice(open + 2, end), dev)
}

function parsePsValue(raw: string, dev: boolean): unknown {
  const v = raw.trim()
  if (v === '$true') return true
  if (v === '$false') return false
  if (v === '(-not $Dev)') return !dev
  if (v === '[bool]$Dev') return dev
  // created_at is a generated timestamp expression — kept as a sentinel and dropped by
  // stripCreatedAt before comparison (the sh side substitutes a placeholder likewise).
  if (v.startsWith('(Get-Date)')) return '<created_at>'
  if (/^-?\d+$/.test(v)) return Number(v)
  const str = v.match(/^'([^']*)'$/)
  if (str) return str[1]
  throw new Error(`unhandled PS value literal: ${JSON.stringify(v)}`)
}

function parsePsBlock(body: string, dev: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  // Tokenize key = value | key = [ordered]@{ … } at this level.
  let i = 0
  while (i < body.length) {
    const km = body.slice(i).match(/^[\s,]*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*/)
    if (!km) break
    const key = km[1]
    i += km[0].length
    if (body.slice(i).startsWith('[ordered]@{') || body.slice(i).startsWith('@{')) {
      const subOpen = body.indexOf('@{', i)
      let depth = 0
      let subEnd = -1
      for (let j = subOpen + 1; j < body.length; j++) {
        if (body[j] === '{') depth++
        else if (body[j] === '}') {
          depth--
          if (depth === 0) {
            subEnd = j
            break
          }
        }
      }
      out[key] = parsePsBlock(body.slice(subOpen + 2, subEnd), dev)
      i = subEnd + 1
    } else {
      const vm = body.slice(i).match(/^[^\n]*/)
      out[key] = parsePsValue(vm![0], dev)
      i += vm![0].length
    }
  }
  return out
}

describe('TS ↔ shell-script drift (config payloads)', () => {
  it('prepare-drive.sh drive.json matches buildDriveJson()', () => {
    const parsed = stripCreatedAt(parseShJson(repoText('scripts/prepare-drive.sh'), 'DRIVE_JSON', false))
    expect(parsed).toEqual(stripCreatedAt(buildDriveJson()))
  })

  it('prepare-drive.ps1 $DriveJson matches buildDriveJson()', () => {
    const parsed = stripCreatedAt(parsePsOrdered(repoText('scripts/prepare-drive.ps1'), '$DriveJson', false))
    expect(parsed).toEqual(stripCreatedAt(buildDriveJson()))
  })

  // policy.json varies by --dev: assert BOTH editions in both scripts.
  for (const dev of [false, true]) {
    it(`prepare-drive.sh policy.json matches buildPolicyJson({dev:${dev}})`, () => {
      const parsed = parseShJson(repoText('scripts/prepare-drive.sh'), 'POLICY_JSON', dev)
      expect(parsed).toEqual(buildPolicyJson({ dev }))
    })

    it(`prepare-drive.ps1 $PolicyJson matches buildPolicyJson({dev:${dev}})`, () => {
      const parsed = parsePsOrdered(repoText('scripts/prepare-drive.ps1'), '$PolicyJson', dev)
      expect(parsed).toEqual(buildPolicyJson({ dev }))
    })
  }

  // F-8, U1 (b): the Kit switch adds the Kit's updates block, in both editions of each twin. The .ps1 keeps the block in
  // a literal of its own and adds it on one line, so its $PolicyJson literal (above) is the DIY posture unchanged.
  for (const dev of [false, true]) {
    it(`prepare-drive.sh --kit policy.json matches buildPolicyJson({dev:${dev},kit:true})`, () => {
      const parsed = parseShJson(repoText('scripts/prepare-drive.sh'), 'POLICY_JSON', dev, true)
      expect(parsed).toEqual(buildPolicyJson({ dev, kit: true }))
    })

    it(`prepare-drive.ps1 -Kit $PolicyJson + $KitPolicyUpdates matches buildPolicyJson({dev:${dev},kit:true})`, () => {
      const src = repoText('scripts/prepare-drive.ps1')
      const assembly = "if ($Kit) { $PolicyJson['updates'] = $KitPolicyUpdates }"
      const code = codeLines('scripts/prepare-drive.ps1').map((l) => l.text.trim())
      expect(code, 'the one line that adds the Kit block').toContain(assembly)
      expect(code.indexOf(assembly), 'after both literals').toBeGreaterThan(code.findIndex((l) => l.startsWith('$KitPolicyUpdates = ')))
      const parsed = { ...parsePsOrdered(src, '$PolicyJson', dev), updates: parsePsOrdered(src, '$KitPolicyUpdates', dev) }
      expect(parsed).toEqual(buildPolicyJson({ dev, kit: true }))
    })
  }

  // #1146: the app is the third writer of the two files (the drive answer of the first start). What it puts on the disk is
  // what a user's own drive gets from the script: neither the dev edition nor the Kit's block.
  it('the two files the app writes are the ones prepare-drive writes', async () => {
    const root = tempRoot('drift-place')
    await prepareDriveHere({ root, platform: process.platform, runningVersion: '0.2.0', resourcesPath: root, bundledManifestsDir: null })
    const written = (name: string): Record<string, unknown> => JSON.parse(readFileSync(join(root, 'config', name), 'utf8'))
    const script = repoText('scripts/prepare-drive.sh')
    expect(written('policy.json')).toEqual(parseShJson(script, 'POLICY_JSON', false))
    expect(stripCreatedAt(written('drive.json'))).toEqual(stripCreatedAt(parseShJson(script, 'DRIVE_JSON', false)))
  })
})

// U1 (b), F-8: a DIY drive never gets the Kit block, so only the Kit builders may pass the switch. A script that runs
// prepare-drive is a code line naming it (a help or echo line that prints the command runs nothing).
describe('only the Kit builders give a drive the Kit policy', () => {
  /** Code lines of `scripts/<name>` that run prepare-drive; a comment, a .ps1's `<# … #>` help block and a printed line are not. */
  function prepareDriveRuns(name: string): string[] {
    let inHelp = false
    return repoText(`scripts/${name}`)
      .split('\n')
      .flatMap((line) => {
        const t = line.trim()
        if (name.endsWith('.ps1') && t.startsWith('<#')) inHelp = true
        const notCode = inHelp || t.startsWith('#') || /^(echo|Write-Host)\b/.test(t)
        if (inHelp && t.endsWith('#>')) inHelp = false
        return !notCode && /prepare-drive\.(ps1|sh)\b/.test(t) ? [`${name}: ${t}`] : []
      })
  }

  it('the two builders are the only scripts that run prepare-drive, and each passes the Kit switch on that call', () => {
    const runs = readdirSync(join(REPO_ROOT, 'scripts'))
      .filter((f) => /\.(ps1|sh)$/.test(f))
      .sort()
      .flatMap(prepareDriveRuns)
    expect(runs).toEqual([
      "build-commercial-drive.ps1: Run 'prepare-drive.ps1' $prep",
      'build-commercial-drive.sh: bash "$SCRIPT_DIR/prepare-drive.sh" "${PREP[@]}"'
    ])
    const ps1 = codeLines('scripts/build-commercial-drive.ps1').map((l) => l.text.trim())
    expect(ps1.filter((l) => l.startsWith('$prep = @{'))).toEqual([expect.stringMatching(/;\s*Kit = \$true\b/)])
    const sh = codeLines('scripts/build-commercial-drive.sh').map((l) => l.text.trim())
    expect(sh.filter((l) => l.startsWith('PREP=('))).toEqual([expect.stringMatching(/\s--kit\b/)])
  })
})

// --- verify-models.{ps1,sh} sha256 + supported-runtime/format gates (audit M-A1) ----
// These mirror manifest.ts `isRealSha256` and the canonical (runtime → format) support
// table SUPPORTED_RUNTIME_FORMATS (models.ts). A drift here
// mislabels weights (a placeholder passing as real, or a loadable format like the bundled
// ggml/whisper_cpp transcriber rejected as "unsupported"). We extract the gate literals
// and assert them against the canonical (runtime|format) pairs.

/** Flatten SUPPORTED_RUNTIME_FORMATS to a set of `runtime|format` strings for comparison. */
function canonicalRuntimeFormatPairs(): Set<string> {
  const set = new Set<string>()
  for (const [runtime, formats] of SUPPORTED_RUNTIME_FORMATS) {
    for (const fmt of formats) set.add(`${runtime}|${fmt}`)
  }
  return set
}

describe('TS ↔ shell-script drift (verify-models gates)', () => {
  it('both verify scripts use the same real-sha256 regex, matching isRealSha256', () => {
    const ps = repoText('scripts/verify-models.ps1').match(/-match\s+'(\^\[a-f0-9\]\{64\}\$)'/)
    const sh = repoText('scripts/verify-models.sh').match(/=~\s+(\^\[a-f0-9\]\{64\}\$)/)
    expect(ps, 'verify-models.ps1 real-sha regex not found').not.toBeNull()
    expect(sh, 'verify-models.sh real-sha regex not found').not.toBeNull()
    expect(ps![1]).toBe(sh![1])
    // Behavioural cross-check: the extracted regex agrees with the canonical predicate
    // on representative inputs (real 64-hex, short, uppercase, placeholder).
    const re = new RegExp(ps![1])
    const probes = [
      'a'.repeat(64),
      'a'.repeat(63),
      'A'.repeat(64),
      'REPLACE_WITH_REAL_HASH',
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    ]
    for (const p of probes) expect(re.test(p), `regex vs isRealSha256 on ${p}`).toBe(isRealSha256(p))
  })

  it.each([
    ['scripts/fetch-models.ps1', 1],
    ['scripts/fetch-models.sh', 1],
    ['scripts/fetch-runtime.ps1', 2],
    ['scripts/fetch-runtime.sh', 1],
    ['scripts/build-commercial-drive.ps1', 1],
    ['scripts/build-commercial-drive.sh', 1]
  ])('%s spells the real-sha256 regex exactly as verify-models does', (rel, sites) => {
    const code = codeLines(rel).map((l) => l.text).join('\n')
    const found = [...code.matchAll(/\^\[[^\]]+\]\{\d+\}\$/g)].map((m) => m[0])
    expect(found).toEqual(Array<string>(sites).fill('^[a-f0-9]{64}$'))
  })

  it('verify-models.ps1 runtime/format gate matches SUPPORTED_RUNTIME_FORMATS', () => {
    const src = repoText('scripts/verify-models.ps1')
    // $SupportedRuntimeFormats = [ordered]@{ 'llama_cpp' = 'gguf'; ...; 'whisper_cpp' = 'ggml' }
    const start = src.indexOf('$SupportedRuntimeFormats = [ordered]@{')
    expect(start, 'ps1 $SupportedRuntimeFormats table not found').toBeGreaterThanOrEqual(0)
    const end = src.indexOf('}', start)
    expect(end, 'ps1 $SupportedRuntimeFormats table not closed').toBeGreaterThan(start)
    const body = src.slice(start, end)
    const pairs = new Set(
      [...body.matchAll(/'([^']+)'\s*=\s*'([^']+)'/g)].map((m) => `${m[1]}|${m[2]}`)
    )
    expect(pairs).toEqual(canonicalRuntimeFormatPairs())
  })

  it('verify-models.sh runtime/format gate matches SUPPORTED_RUNTIME_FORMATS', () => {
    const src = repoText('scripts/verify-models.sh')
    // supported_format_for() { case "$1" in llama_cpp|llama.cpp) printf 'gguf' ;; whisper_cpp) printf 'ggml' ;; esac }
    const start = src.indexOf('supported_format_for() {')
    expect(start, 'sh supported_format_for() not found').toBeGreaterThanOrEqual(0)
    const end = src.indexOf('}', start)
    expect(end, 'sh supported_format_for() not closed').toBeGreaterThan(start)
    const body = src.slice(start, end)
    const pairs = new Set<string>()
    // Each case arm `pat1|pat2) printf 'format'` maps every runtime in the pattern to that format.
    for (const m of body.matchAll(/^\s*([A-Za-z0-9_.|]+)\)\s*printf '([^']+)'/gm)) {
      for (const runtime of m[1].split('|')) pairs.add(`${runtime}|${m[2]}`)
    }
    expect(pairs).toEqual(canonicalRuntimeFormatPairs())
  })
})

// App-update wave T2.10 (W-62 (b), 10.10): fetch-models and verify-models skip a manifest whose role their checkout's app
// does not know. The role list is a second spelling of shared/manifest.ts's, taken here from the validator's own message
// (the list it accepts), and the version they compare a min_app_version with is the checkout's apps/desktop/package.json,
// the version the app built from it reports. What the twins then do is run, not read: script-execution.test.ts.
describe('TS ↔ shell-script drift (the model scripts skip a manifest for a newer HilbertRaum, W-62 (b))', () => {
  const MODEL_SCRIPTS = ['scripts/fetch-models.ps1', 'scripts/fetch-models.sh', 'scripts/verify-models.ps1', 'scripts/verify-models.sh']
  /** The roles the app accepts, in its own order, from the error its validator gives an unknown role. */
  const appRoles = (): string[] => {
    const prefix = '"role" must be one of: '
    const line = validateManifest({ role: 'no-such-role' }).errors.find((e) => e.startsWith(prefix))
    expect(line, 'the validator names its roles').toBeDefined()
    return line!.slice(prefix.length).split(', ')
  }

  it.each(MODEL_SCRIPTS)("%s spells the app's role list", (rel) => {
    const roles = extractScriptArray(repoText(rel), rel.endsWith('.ps1') ? '$ModelRoles = @(' : 'MODEL_ROLES=(')
    expect(roles).toEqual(appRoles())
    for (const role of roles) expect(declaresUnknownRole({ role }), role).toBe(false)
  })

  // T2.7 fix round (R1 MJ-5): the app reads a manifest by its extension in any case (`K20.YAML`) and reserves
  // runtime-sources in any case (models.ts collectManifestFiles); PowerShell's -in / -notin compare without case. The .sh
  // twins' `find -name` did not, so `verify-models.sh --kit` passed a drive whose newer manifest was named in upper case.
  // What the walks then find is run on both legs: script-execution.test.ts.
  it.each(MODEL_SCRIPTS)('%s walks the manifest names the app walks, in any case', (rel) => {
    const walk = codeLines(rel).map((l) => l.text).join('\n')
    if (rel.endsWith('.ps1')) {
      expect(walk).toContain("$_.Extension -in @('.yaml', '.yml') -and $_.Name -notin @('runtime-sources.yaml', 'runtime-sources.yml')")
    } else {
      expect(walk).toMatch(/find "\$MANIFESTS_DIR" \\\( -iname '\*\.yaml' -o -iname '\*\.yml' \\\) -type f \\\n\s+! -iname 'runtime-sources\.yaml' ! -iname 'runtime-sources\.yml' \| sort/)
      expect(walk).not.toMatch(/ -name '/)
    }
  })

  it.each(MODEL_SCRIPTS)("%s reads the version it compares with from the checkout's apps/desktop/package.json", (rel) => {
    const code = codeLines(rel).map((l) => l.text).join('\n')
    if (rel.endsWith('.ps1')) {
      expect(code).toMatch(/\$AppPackageJson = Join-Path \$RepoRoot 'apps\/desktop\/package\.json'/)
      expect(code).toMatch(/ConvertFrom-Json\)\.version/)
    } else {
      expect(code).toMatch(/APP_PACKAGE_JSON="\$REPO_ROOT\/apps\/desktop\/package\.json"/)
      expect(code).toMatch(/"version"/)
    }
  })
})

// --- Provisioning-script error/repair structure (AUD-05 + AUD-24) --------------------
// These scripts have no Node — they run once, on a maintainer's machine, against multi-GB
// downloads. The properties below are structural (they hold or don't by the shape of the source),
// so a text guard is the cheapest automated check. fetch-models' AUD-24 delete rule is no longer
// read here but run, over real `file://` downloads on both twins: script-fetch-models.test.ts (#769).

/** Source lines with pure-comment lines dropped (`#` after optional leading whitespace). */
function codeLines(rel: string): { n: number; text: string }[] {
  return repoText(rel)
    .split('\n')
    .map((text, i) => ({ n: i + 1, text }))
    .filter(({ text }) => !text.trim().startsWith('#'))
}

const PROVISIONING_PS1 = [
  'scripts/build-commercial-drive.ps1',
  'scripts/fetch-runtime.ps1',
  'scripts/fetch-models.ps1',
  'scripts/prepare-drive.ps1',
  'scripts/verify-models.ps1'
]

describe('provisioning scripts — warn-and-continue error reporting (AUD-05)', () => {
  // Under `$ErrorActionPreference = 'Stop'` — which all of these set — `Write-Error` is promoted
  // from a non-terminating record to a SCRIPT-TERMINATING exception. Three consequences, all of
  // which actually bit: (a) `Write-Error '…'; $failed++; continue` never continued, so a single
  // transient download aborted the whole batch; (b) `Write-Error '…'; exit 2` never reached the
  // exit, so the process died with code 1 and callers keying on 2 mis-read the outcome; and
  // (c) the exception propagated OUT of a parent script's `& .\child.ps1` call and killed the
  // parent too. The fix is `Write-Host -ForegroundColor Red` plus an explicit `exit`.
  it.each(PROVISIONING_PS1)('%s never uses Write-Error (it is script-terminating under Stop)', (rel) => {
    // Comment lines are dropped first: the scripts legitimately NAME Write-Error in the
    // explanatory comments that record exactly this reasoning.
    const offenders = codeLines(rel)
      .filter(({ text }) => text.includes('Write-Error'))
      .map(({ n, text }) => `${rel}:${n}: ${text.trim()}`)
    expect(
      offenders,
      'use `Write-Host -ForegroundColor Red` + an explicit `exit`/`continue` instead — a ' +
        'Write-Error here terminates the script (and any parent that invoked it with `&`)'
    ).toEqual([])
  })
})

describe('provisioning scripts — every path is literal (#767)', () => {
  // A drive root is any folder a user picks, and `[` is legal in one: a `-Path` (or positional) argument is a wildcard, so
  // `Test-Path '…\Kit [1]'` found nothing and fetch-models fell back to the repo's catalog, verify-models reported 36
  // missing weights, the builder called a complete drive NOT SELLABLE. Every row of the script suites now runs on such a
  // root (`scriptRoot()`); this scan covers the branches no row reaches. A cmdlet fed by a pipeline binds -LiteralPath
  // from each object's PSPath.
  const PATH_CMDLET = /\b(Test-Path|Get-Content|Get-ChildItem|Get-Item|Get-FileHash|Remove-Item|Copy-Item|Move-Item|Rename-Item|Expand-Archive|Resolve-Path|Set-Content|Add-Content|Out-File)\b/g

  /** Each path cmdlet call whose own segment (to the next `|`, `;` or `}`) names no -LiteralPath and is not pipeline-fed. */
  function nonLiteralCalls(lines: { n: number; text: string }[]): string[] {
    const offenders: string[] = []
    lines.forEach(({ n, text }, i) => {
      for (const m of text.matchAll(PATH_CMDLET)) {
        const before = text.slice(0, m.index).trimEnd()
        const fed = before.endsWith('|') || (before === '' && (lines[i - 1]?.text.trimEnd().endsWith('|') ?? false))
        const segment = text.slice(m.index).split(/[|;}]/)[0]
        if (!fed && !segment.includes('-LiteralPath')) offenders.push(`${n}: ${text.trim()}`)
      }
    })
    return offenders
  }

  it('the scan tells a literal or pipeline-fed call from a wildcard one', () => {
    const lines = [
      'if (Test-Path -LiteralPath $a) { Remove-Item $b }',
      'Get-ChildItem -LiteralPath $d -Force |',
      '  Remove-Item -Recurse -Force',
      '$h = (Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash',
      'Get-Content $f -Raw'
    ].map((text, i) => ({ n: i + 1, text }))
    expect(nonLiteralCalls(lines)).toEqual([`1: ${lines[0].text}`, `5: ${lines[4].text}`])
  })

  it.each(PROVISIONING_PS1)('%s passes every path as -LiteralPath', (rel) => {
    expect(nonLiteralCalls(codeLines(rel)), 'a `[` in the drive root reads as a wildcard: use -LiteralPath').toEqual([])
  })
})

describe('provisioning scripts — no in-script downloader (#767)', () => {
  // The scripts download with curl.exe (or aria2c) and nothing else. A PowerShell download line is what antivirus heuristics
  // key on: while this wave replaced Invoke-WebRequest's last-resort fallback (no literal -OutFile in 5.1) with
  // `(New-Object System.Net.WebClient).DownloadFile(…)`, Norton quarantined a copy of fetch-models.ps1 as IDP.HELU.PSD11.
  // These scripts ship on every Kit and DIY drive. Every Windows from 10 1803 on ships curl.exe; without it they stop.
  const DOWNLOADER = /\b(Invoke-WebRequest|Invoke-RestMethod|Net\.WebClient|DownloadFile|DownloadString|DownloadData|Start-BitsTransfer)\b/

  it.each(PROVISIONING_PS1)('%s carries no PowerShell download line', (rel) => {
    const offenders = codeLines(rel)
      .filter(({ text }) => DOWNLOADER.test(text))
      .map(({ n, text }) => `${rel}:${n}: ${text.trim()}`)
    expect(offenders, 'download with curl.exe only: antivirus heuristics quarantine a script holding such a line').toEqual([])
  })
})

describe('fetch-models — a withdrawn upstream source is skipped, never requested (issue #196)', () => {
  // Both twins parse flat YAML and strip an inline comment at " #", so a note containing one
  // would reach the operator truncated mid-sentence. Pinned on the committed manifests because
  // that is where a maintainer writes the next note.
  it('no committed manifest hides part of its withdrawal note behind a " #"', () => {
    const notes = modelManifestDocs()
      .map((m) => (m.doc.download as Record<string, unknown> | undefined)?.withdrawn)
      .filter((n): n is string => typeof n === 'string')
    expect(notes.length, 'expected the issue-#196 notes').toBeGreaterThan(0)
    for (const n of notes) expect(n, 'truncated by the scripts\' inline-comment strip').not.toContain(' #')
  })
})

// fetch-runtime's OCR re-fetch deletes a mismatching file unconditionally (AUD-24), unlike fetch-models' size-guarded
// delete: script-fetch-runtime.test.ts runs it on both twins over a wrong file of the right length.

// The commercial gate is ONE function (#233, #234): both builders call the built
// assert-commercial-drive tool, spell the same platform labels, pass --commercial to
// every fetch-runtime run, and the fetch scripts record a binary hash only after the
// archive verified. Text pins; the execution cases live in script-execution.test.ts.
describe('one commercial gate — builder + fetch-runtime literals (#233, #234)', () => {
  const GATE_TOOL = 'apps/desktop/out/tools/assert-commercial-drive.mjs'

  it.each([
    ['scripts/build-commercial-drive.ps1', '$KitPlatforms = @('],
    ['scripts/build-commercial-drive.sh', 'KIT_PLATFORMS=(']
  ])('%s spells exactly the canonical KitPlatform list', (rel, header) => {
    expect(extractScriptArray(repoText(rel), header)).toEqual([...KIT_PLATFORMS])
  })

  it.each([
    ['scripts/build-commercial-drive.ps1', '& $nodeCmd.Source $gateTool', '$problems.Count -gt 0'],
    ['scripts/build-commercial-drive.sh', 'node "$GATE_TOOL"', '${#PROBLEMS[@]} -gt 0']
  ])('%s invokes the built canonical gate and prints SELLABLE only from its result', (rel, call, guard) => {
    const code = codeLines(rel).map((l) => l.text)
    expect(code.some((l) => l.includes(GATE_TOOL))).toBe(true)
    // One SELLABLE line, after the gate ran and after the guard that exits on any problem.
    const callAt = code.findIndex((l) => l.includes(call))
    const guardAt = code.findIndex((l) => l.includes(guard))
    const verdicts = code.flatMap((l, i) => (/SELLABLE:/.test(l) && !/NOT SELLABLE/.test(l) ? [i] : []))
    expect(callAt).toBeGreaterThanOrEqual(0)
    expect(guardAt).toBeGreaterThan(callAt)
    expect(verdicts).toHaveLength(1)
    expect(verdicts[0]).toBeGreaterThan(guardAt)
  })

  // T5.10 (W-33's envelope half; D12): both builders take the release envelope's path and hand it to the gate in its one
  // call line. The .sh array always holds the three flags, so it is never empty under Bash 3.2's `set -u`; the .ps1
  // splats an array that is empty without the flag. The executions are script-execution.test.ts's.
  it('both builders document the release envelope in their help (T5.10)', () => {
    const ps1 = repoText('scripts/build-commercial-drive.ps1')
    const ps1Help = ps1.slice(0, ps1.indexOf('#>'))
    expect(ps1Help).toMatch(/^\.PARAMETER ReleaseEnvelope\r?$/m)
    expect(ps1Help).toMatch(/^ {2}\.\\scripts\\build-commercial-drive\.ps1 .* -ReleaseEnvelope \S+/m)
    const shHelp = repoText('scripts/build-commercial-drive.sh')
      .split(/\r?\n/)
      .filter((l) => l.startsWith('#'))
      .join('\n')
    expect(shHelp).toContain('[--release-envelope <path>]')
    expect(shHelp).toMatch(/^# {3}--release-envelope /m)
  })

  it('both builders hand the gate the release envelope in its one call line (T5.10)', () => {
    const ps1 = codeLines('scripts/build-commercial-drive.ps1').map((l) => l.text.trim())
    expect(ps1.filter((l) => l.includes('$gateTool --target'))).toEqual([expect.stringMatching(/ @envelopeArgs$/)])
    expect(ps1).toContain('$envelopeArgs = @()')
    expect(ps1).toContain("if ($ReleaseEnvelope) { $envelopeArgs = @('--release-envelope', $ReleaseEnvelope) }")
    const sh = codeLines('scripts/build-commercial-drive.sh').map((l) => l.text.trim())
    expect(sh.filter((l) => l.includes('node "$GATE_TOOL"'))).toEqual(['node "$GATE_TOOL" "${GATE_ARGS[@]}" || GATE_EXIT=$?'])
    expect(sh).toContain('GATE_ARGS=(--target "$TARGET" --platforms "$PLATFORMS" --app-version "$APP_VERSION")')
    expect(sh).toContain('[[ -n "$RELEASE_ENVELOPE" ]] && GATE_ARGS+=(--release-envelope "$RELEASE_ENVELOPE")')
  })

  it('build-commercial-drive.ps1 passes -Commercial to every fetch-runtime run', () => {
    const code = codeLines('scripts/build-commercial-drive.ps1').map((l) => l.text)
    const runs = code.filter((l) => l.includes("Run 'fetch-runtime.ps1'")).length
    const flagged = code.filter((l) => /Commercial\s*=\s*\$true/.test(l)).length
    expect(runs).toBeGreaterThan(0)
    expect(flagged).toBeGreaterThanOrEqual(runs)
  })

  it('build-commercial-drive.sh passes --commercial to every fetch-runtime run', () => {
    const code = codeLines('scripts/build-commercial-drive.sh').map((l) => l.text)
    const runs = code.filter((l) => l.includes('fetch-runtime.sh')).length
    const flagged = code.filter((l) => l.includes('--commercial')).length
    expect(runs).toBeGreaterThan(0)
    expect(flagged).toBeGreaterThanOrEqual(runs)
  })

  it.each([
    ['scripts/fetch-runtime.ps1', '$archiveVerified'],
    ['scripts/fetch-runtime.sh', 'ARCHIVE_VERIFIED']
  ])('%s writes the marker binary hash only behind the archive-verified flag', (rel, flag) => {
    const src = repoText(rel)
    // The LAST `"binaries"` literal is the marker write (earlier ones read a marker).
    const markerWrite = src.lastIndexOf('"binaries"')
    expect(markerWrite, 'marker write not found').toBeGreaterThan(0)
    // The flag is tested within the 25 lines that precede the marker write.
    const window = src.slice(Math.max(0, markerWrite - 2000), markerWrite)
    expect(window.split('\n').slice(-25).join('\n')).toContain(flag)
  })
})

// #769: one name per flag across the twins: `-AcceptLicense` in the .ps1's param() is `--accept-license` among the .sh's
// case arms. A flag added to one twin alone is a command that works on one OS and stops at "Unknown argument" on the other.
describe('twin scripts take the same flags', () => {
  const kebab = (name: string): string => `--${name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}`

  /**
   * A .ps1's `param(...)` names, kebab-cased. Strings, comments and the `[...]` attributes and types go first, so
   * `[Parameter(Mandatory = $true)]` names no `$true` and a default `@('a', 'b')` is no list of names; a name right after
   * a `=` is a default's value, not a parameter.
   */
  function ps1Flags(src: string): string[] {
    const start = src.search(/^param\(/im)
    if (start < 0) throw new Error('no param( block')
    let depth = 0
    let end = -1
    let quote = ''
    for (let i = start + 'param'.length; i < src.length && end < 0; i++) {
      const c = src[i]
      if (quote) {
        if (c === quote) quote = ''
      } else if (c === "'" || c === '"') quote = c
      else if (c === '#') i = src.includes('\n', i) ? src.indexOf('\n', i) : src.length
      else if (c === '(') depth++
      else if (c === ')' && --depth === 0) end = i
    }
    if (end < 0) throw new Error('param( block not closed')
    let body = src
      .slice(start + 'param('.length, end)
      .replace(/'[^']*'|"[^"]*"/g, "''")
      .replace(/#.*$/gm, '')
    while (/\[[^[\]]*\]/.test(body)) body = body.replace(/\[[^[\]]*\]/g, ' ')
    return [...body.matchAll(/(?<!=\s*)\$([A-Za-z_]\w*)(?=\s*(?:[=,]|$))/g)].map((m) => kebab(m[1])).sort()
  }

  /** A .sh's long flags: its case arms (`--x)`, `--x=*)`, `-h|--help)`) and any `== "--x"` test, less `--help`. */
  function shFlags(src: string): string[] {
    const flags = new Set<string>()
    for (const line of src.split('\n')) {
      if (line.trim().startsWith('#')) continue
      const arm = /^\s*([-\w|=*]+)\)/.exec(line)
      for (const alt of arm?.[1].split('|') ?? []) if (alt.startsWith('--')) flags.add(alt.replace(/=\*$/, ''))
      for (const m of line.matchAll(/==\s*"(--[\w-]+)"/g)) flags.add(m[1])
    }
    flags.delete('--help') // PowerShell answers -? and Get-Help on its own
    return [...flags].sort()
  }

  const TWINS = readdirSync(join(REPO_ROOT, 'scripts'))
    .filter((f) => f.endsWith('.ps1') && existsSync(join(REPO_ROOT, 'scripts', f.replace(/\.ps1$/, '.sh'))))
    .map((f) => f.replace(/\.ps1$/, ''))

  it('finds the twins, and reads both spellings of an example', () => {
    expect(TWINS).toEqual(expect.arrayContaining(['build-commercial-drive', 'fetch-models', 'prepare-drive', 'setup-dev']))
    const ps1 = [
      'param(',
      '  [Parameter(Mandatory = $true)] [string] $Target,',
      "  [string[]] $Platforms = @('a', 'b'),",
      '  [bool] $Keep = $true, # a comment (with a paren',
      '  [switch] $DryRun',
      ')',
      '$Ignored = 1'
    ].join('\n')
    expect(ps1Flags(ps1)).toEqual(['--dry-run', '--keep', '--platforms', '--target'])
    const sh = [
      'case "$1" in',
      '  --target) T="$2"; shift 2 ;;',
      '  --target=*) T="${1#*=}"; shift ;;',
      '  --dry-run|-n) D=1; shift ;;',
      '  -h|--help) exit 0 ;;',
      '  *) exit 2 ;;',
      'esac',
      '[[ "${1:-}" == "--keep" ]] && K=1'
    ].join('\n')
    expect(shFlags(sh)).toEqual(['--dry-run', '--keep', '--target'])
  })

  it.each(TWINS)('%s: the .ps1 param() names are the .sh flags', (base) => {
    expect(shFlags(repoText(`scripts/${base}.sh`))).toEqual(ps1Flags(repoText(`scripts/${base}.ps1`)))
  })
})

const SHELL_SCRIPTS = [
  ...readdirSync(join(REPO_ROOT, 'scripts'))
    .filter((f) => f.endsWith('.sh'))
    .map((f) => `scripts/${f}`),
  'launchers/start-hilbertraum.sh',
  'launchers/Start HilbertRaum.command',
  // App-update P7 (T7.13; record §5.5 "bash rules"): stock Bash 3.2 on macOS after its re-exec, POSIX sh before it.
  'launchers/apply/apply.sh'
]

describe('shell scripts — runnable under macOS stock Bash 3.2', () => {
  // macOS ships Bash 3.2 (GPLv2) and `#!/usr/bin/env bash` resolves to it on a stock machine
  // and on the macOS runners. A Bash 4+ construct passes every Windows/Linux leg (git-bash and
  // ubuntu carry Bash 5) and then dies on a Mac with "command not found": a `mapfile` in
  // fetch-runtime.sh, added after v0.1.59, failed the v0.1.60 release's mac leg, then the only
  // place any CI ran these scripts on macOS. String scan of CODE lines only (the comments
  // legitimately name the builtins they avoid).
  const BASH4_ONLY: Array<[string, RegExp, string]> = [
    ['mapfile / readarray', /(^|[\s;&|(])(mapfile|readarray)\s/, 'mapfile -t lines'],
    ['associative array (declare/local -A)', /\b(declare|local|typeset)\s+-[a-zA-Z]*A/, 'declare -A map'],
    ['nameref (declare/local -n)', /\b(declare|local|typeset)\s+-[a-zA-Z]*n\s/, 'local -n ref=x'],
    ['case-modifying expansion ${x,,} / ${x^^}', /\$\{[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?(,,?|\^\^?)[^}]*\}/, 'x=${name,,}'],
    ['coproc', /(^|[\s;&|(])coproc\s/, 'coproc cat'],
    ['|& pipe', /\|&/, 'a |& b'],
    ['&>> redirect', /&>>/, 'a &>> log'],
    ['declare -g', /\b(declare|local|typeset)\s+-[a-zA-Z]*g/, 'declare -g FOO=1'],
    ['[[ -v', /\[\[\s+-v\s/, '[[ -v FOO ]]'],
    ['case fall-through ;& / ;;&', /;;?&\s*$/, '  a) echo a ;;&'],
    ['negative array index', /\$\{[A-Za-z_][A-Za-z0-9_]*\[-\d+\]\}/, 'x=${arr[-1]}'],
    ['${x@op} transform', /\$\{[A-Za-z_][A-Za-z0-9_]*@[A-Za-z]\}/, 'x=${y@Q}'],
    ['wait -n', /\bwait\s+-n\b/, 'wait -n'],
    ['globstar', /\bshopt\s+-s\s+globstar\b/, 'shopt -s globstar']
  ]

  it('finds the scripts it is meant to scan', () => {
    expect(SHELL_SCRIPTS).toContain('scripts/fetch-runtime.sh')
    expect(SHELL_SCRIPTS.length).toBeGreaterThanOrEqual(8)
  })

  it('every construct pattern matches its own example', () => {
    for (const [name, re, example] of BASH4_ONLY) expect(re.test(example), name).toBe(true)
  })

  for (const rel of SHELL_SCRIPTS) {
    it(`${rel} uses no Bash 4+ construct`, () => {
      const hits: string[] = []
      repoText(rel)
        .split('\n')
        .forEach((text, i) => {
          if (text.trim().startsWith('#')) return
          for (const [name, re] of BASH4_ONLY) {
            if (re.test(text)) hits.push(`${rel}:${i + 1} ${name}: ${text.trim()}`)
          }
        })
      expect(hits).toEqual([])
    })
  }
})

// #765: a `[[ … =~ … ]]` rewrites BASH_REMATCH. A function that runs one, called between a caller's
// match and its read of the capture, leaves the caller the function's capture or none, and under
// `set -u` that read ends the script. It shows only on the input that takes the call (a second OCR
// file in build-commercial-drive.sh), so the shape is checked as text, on every script.
describe('shell scripts — no capture read after a call that rewrites it', () => {
  const code = (line: string): boolean => !line.trim().startsWith('#')

  /** The functions whose body runs a `=~`, one-line (`f() { …; }`) or block form. */
  function matchingFunctions(lines: string[]): string[] {
    const names: string[] = []
    lines.forEach((line, i) => {
      const head = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)\s*\(\)\s*\{(.*)$/.exec(line)
      if (!head) return
      const [, indent, name, rest] = head
      const body = [rest]
      if (!rest.trim().endsWith('}')) {
        for (let j = i + 1; j < lines.length && lines[j] !== `${indent}}`; j++) body.push(lines[j])
      }
      if (body.some((l) => code(l) && l.includes('=~'))) names.push(name)
    })
    return names
  }

  /** `file:line` for each read of BASH_REMATCH that a completed call to such a function precedes. */
  function clobberedReads(rel: string, text: string): string[] {
    const lines = text.split('\n')
    const fns = matchingFunctions(lines)
    // A call that completes before the read: the name ends a command. `f "${BASH_REMATCH[1]}"` expands first, so it is fine.
    const call = (s: string): boolean => fns.some((fn) => new RegExp(`(^|[;&|{(\\s])${fn}\\s*(;|$)`, 'm').test(s))
    const hits: string[] = []
    let match = -1
    lines.forEach((line, i) => {
      if (!code(line)) return
      const read = line.indexOf('BASH_REMATCH')
      // A match ahead of the read on its own line is the one the read belongs to.
      if (line.includes('=~') && (read < 0 || line.indexOf('=~') < read)) match = i
      if (read >= 0 && match >= 0) {
        const after = (s: string): string => s.slice(s.lastIndexOf(']]') + 2)
        const between =
          match === i
            ? after(line.slice(0, read))
            : [after(lines[match]), ...lines.slice(match + 1, i).filter(code), line.slice(0, read)].join('\n')
        if (call(between)) hits.push(`${rel}:${i + 1}`)
      }
      if (line.includes('=~') && read >= 0 && line.indexOf('=~') > read) match = i
    })
    return hits
  }

  it('finds the #765 shape, and passes a capture handed to a function as its argument', () => {
    const fixture = [
      'check() {',
      '  [[ "$x" =~ ^[a-f0-9]{64}$ ]] && echo ok',
      '}',
      'strip() { echo "$1"; }',
      'while read -r line; do',
      '  if [[ "$line" =~ ^-\\ lang:\\ (.+)$ ]]; then',
      '    check',
      '    lang="${BASH_REMATCH[1]}"',
      '  fi',
      '  [[ "$line" =~ ^(.+)$ ]] && v="$(strip "${BASH_REMATCH[1]}")"',
      'done'
    ].join('\n')
    expect(clobberedReads('fixture', fixture)).toEqual(['fixture:8'])
  })

  for (const rel of SHELL_SCRIPTS) {
    it(`${rel} reads no capture after a call that rewrites it`, () => {
      expect(clobberedReads(rel, repoText(rel))).toEqual([])
    })
  }
})

// GNU tar reads a `C:` in an archive name as a remote host, so under Git Bash `tar -xzf 'C:\…'` opens nothing (#767). No CI
// leg runs a shell script with a tar archive on Windows, yet a person may run one under Git Bash; so the shape is checked as
// text: a script hands tar its archive on stdin (`-f -`).
describe('shell scripts — tar reads its archive from stdin', () => {
  const BY_NAME = /\btar\s+(-[A-Za-z]*f|--file)[\s=]+(?!-(\s|$))\S/

  it('the pattern finds an archive passed by name and passes stdin', () => {
    expect(BY_NAME.test('tar -xzf "$ARCHIVE" -C "$DIR"')).toBe(true)
    expect(BY_NAME.test('tar --file="$ARCHIVE" -t')).toBe(true)
    expect(BY_NAME.test('tar -xzf - -C "$DIR" < "$ARCHIVE"')).toBe(false)
  })

  it('no shell script passes tar an archive name', () => {
    const hits = SHELL_SCRIPTS.flatMap((rel) =>
      codeLines(rel)
        .filter(({ text }) => BY_NAME.test(text))
        .map(({ n, text }) => `${rel}:${n}: ${text.trim()}`)
    )
    expect(hits).toEqual([])
  })
})

// A renamed launcher or doc is skipped silently: both copy steps sit behind a plain existence test.
describe('what the scripts copy onto a drive', () => {
  it.each(['scripts/build-commercial-drive.ps1', 'scripts/build-commercial-drive.sh'])(
    '%s copies every Kit launcher and READ ME FIRST.txt',
    (rel) => {
      const line = codeLines(rel).map((l) => l.text).find((l) => l.includes('READ ME FIRST.txt'))
      for (const name of [...KIT_PLATFORMS.map((p) => KIT_PLATFORM_SPECS[p].launcher), 'READ ME FIRST.txt']) {
        expect(line, `${rel} step 5`).toContain(name)
        expect(existsSync(join(REPO_ROOT, 'launchers', name)), name).toBe(true)
      }
    }
  )

  it('both prepare-drive twins copy the same user docs, and each one exists', () => {
    const ps = repoText('scripts/prepare-drive.ps1').match(/\$DocFiles = @\(([^)]*)\)/)
    const sh = repoText('scripts/prepare-drive.sh').match(/for rel in ([^;]+);/)
    const psDocs = [...ps![1].matchAll(/'([^']+)'/g)].map((m) => m[1])
    expect(sh![1].trim().split(/\s+/)).toEqual(psDocs)
    expect(psDocs.length).toBeGreaterThan(0)
    for (const d of psDocs) expect(existsSync(join(REPO_ROOT, d)), d).toBe(true)
  })
})

// The apply scripts (app-update P7, T7.13; record §5.5 "cmd rules": a .cmd is CR LF in the repo, `.gitattributes`'s
// `launchers/apply/*.cmd text eol=crlf`, W-81; "bash rules": LF only) keep the same line ends as the start files.
describe('launchers keep the line endings their shell needs (audit M20)', () => {
  it.each(['launchers/Start HilbertRaum.cmd', 'launchers/READ ME FIRST.txt', 'launchers/apply/apply.cmd'])('%s is CRLF on every line', (rel) => {
    const text = repoText(rel)
    expect(text.length).toBeGreaterThan(0)
    expect(text.match(/(?<!\r)\n/g) ?? []).toEqual([])
  })

  it.each(['launchers/Start HilbertRaum.command', 'launchers/start-hilbertraum.sh', 'launchers/apply/apply.sh'])('%s has no CR', (rel) => {
    expect(repoText(rel)).not.toContain('\r')
  })
})

// App-update W-17, W-20 (T3.3b; docs/app-updates.md §8.4, §8.5): the Kit builders write config/kit-support.txt and then
// config/drive-release.json as the build's last writes, through two node helpers every CI leg runs directly
// (kit-support.test.ts, drive-release.test.ts). No row can run a builder's writing steps (they download first), so where
// and how the twins call the helpers is read here as text, the one proof F1 of the T3.3b sheet leaves. prepare-drive makes
// the same record call through the same runner and is run in script-execution.test.ts; the runner rows below hold the
// builder's runner to prepare-drive's, byte for byte.
describe('the Kit builders write the support end, then the release record, as their last writes (app-update W-17, W-20)', () => {
  interface Twin {
    rel: string
    prep: string
    /** The step-6 line that captures the hashes, the close of the verify-only guard, and step 1's line. */
    generate: string
    close: string
    step1: string
    /** The runner's definition line and how a call to it starts. */
    runner: string
    call: string
    /** How a call names each helper's path, and the target it hands on. */
    record: string
    stamp: string
    target: string
  }
  const TWINS: Twin[] = [
    {
      rel: 'scripts/build-commercial-drive.ps1',
      prep: 'scripts/prepare-drive.ps1',
      generate: "Run 'verify-models.ps1' @{ Target = $Target; Generate = $true }",
      close: '} # end of steps 1-6 (skipped by -VerifyOnly)',
      step1: "Step 1 'Lay out the drive (commercial policy: encryption required, no phone-home)'",
      runner: 'function Invoke-NodeHelper([string]$node, [string]$prefix, [string[]]$helperArgs) {',
      call: 'Invoke-NodeHelper ',
      record: '$ReleaseHelper',
      stamp: '$KitSupportHelper',
      target: "'--target', $NodeTarget"
    },
    {
      rel: 'scripts/build-commercial-drive.sh',
      prep: 'scripts/prepare-drive.sh',
      generate: 'bash "$SCRIPT_DIR/verify-models.sh" --target "$TARGET" --generate',
      close: 'fi # end of steps 1-6 (skipped by --verify-only)',
      step1: 'step 1 "Lay out the drive (commercial policy: encryption required, no phone-home)"',
      runner: 'node_helper() {',
      call: 'node_helper ',
      record: '"$RELEASE_HELPER"',
      stamp: '"$KIT_SUPPORT_HELPER"',
      target: '--target "$TARGET"'
    }
  ]
  const trimmed = (rel: string): string[] => codeLines(rel).map((l) => l.text.trim())
  /** The code lines that hand `helper` to a call (its own definition line left out), with their index. */
  const callsOf = (lines: string[], helper: string): Array<{ at: number; line: string }> =>
    lines.flatMap((line, at) => (line.includes(helper) && !line.startsWith(`${helper} =`) ? [{ at, line }] : []))
  /** The flags a call line passes, quoted or not. */
  const flagsOf = (line: string): string[] => [...line.matchAll(/(?:^|[\s,('"])(--[a-z][a-z-]*)/g)].map((m) => m[1])
  /** What writes onto a drive in these scripts: a child script, a copy, a node helper, a folder, a mode, a file write. */
  const WRITES = /\bRun '|Copy-Item|Invoke-NodeHelper |New-Item|Set-Content|WriteAllText|\bbash "|\bcp |\bnode_helper |\bmkdir |\bchmod /

  it.each(TWINS)('$rel calls write-drive-release.mjs once, with --target alone, after step 6 and inside the verify-only guard, as the last write', (t) => {
    const lines = trimmed(t.rel)
    expect(lines.filter((l) => l.includes('scripts/lib/write-drive-release.mjs')), 'one spelling of the helper path').toHaveLength(1)
    const calls = callsOf(lines, t.record)
    expect(calls.map((c) => c.line)).toEqual([expect.stringContaining(t.call)])
    const [call] = calls
    expect(flagsOf(call.line)).toEqual(['--target'])
    expect(call.line).toContain(t.target)
    expect(call.line, 'shows the lines starting drive-release.json').toMatch(/ '?drive-release\.json'? /)
    const generateAt = lines.indexOf(t.generate)
    const closeAt = lines.indexOf(t.close)
    expect(generateAt).toBeGreaterThan(-1)
    expect(closeAt).toBeGreaterThan(generateAt)
    expect(call.at).toBeGreaterThan(generateAt)
    expect(call.at).toBeLessThan(closeAt)
    expect(lines.slice(call.at + 1, closeAt).filter((l) => WRITES.test(l)), 'nothing writes after the record').toEqual([])
  })

  // PowerShell 5.1's native-argument quoting: a trailing backslash before the closing quote of a space-holding path
  // escapes the quote, so node is handed the target without it (a bare drive root keeps its own). T3.8: the gate's call
  // takes the same $NodeTarget, so the trim rule is spelled once.
  it('build-commercial-drive.ps1 hands node the target without a trailing backslash, a bare drive root excepted, the gate included', () => {
    const lines = trimmed('scripts/build-commercial-drive.ps1')
    const full = lines.indexOf('$Target = [System.IO.Path]::GetFullPath($Target)')
    const trim = lines.indexOf("$NodeTarget = $Target.TrimEnd('\\')")
    expect(full).toBeGreaterThan(-1)
    expect(trim).toBeGreaterThan(full)
    expect(lines[trim + 1]).toBe("if ($NodeTarget -match '^[A-Za-z]:$') { $NodeTarget += '\\' }")
    expect(lines.filter((l) => l.startsWith('$NodeTarget ')), 'set once').toHaveLength(1)
    expect(lines.filter((l) => l.includes(".TrimEnd('\\')")), 'one trim rule').toHaveLength(1)
    expect(lines.filter((l) => l.includes('$gateTarget')), 'no second spelling').toEqual([])
    expect(lines.filter((l) => l.includes('$gateTool --target'))).toEqual([expect.stringContaining('$gateTool --target $NodeTarget ')])
  })

  it('both builders check the stamp before step 1 and write it right before the record, with the same flags', () => {
    const flags = TWINS.map((t) => {
      const lines = trimmed(t.rel)
      expect(lines.filter((l) => l.includes('scripts/lib/write-kit-support.mjs')), `${t.rel}: one spelling of the helper path`).toHaveLength(1)
      const calls = callsOf(lines, t.stamp)
      expect(calls.map((c) => c.line), t.rel).toEqual([expect.stringContaining(t.call), expect.stringContaining(t.call)])
      const [check, write] = calls
      for (const c of calls) {
        expect(c.line, t.rel).toContain(t.target)
        expect(c.line, `${t.rel}: shows the lines starting kit-support.txt`).toMatch(/ '?kit-support\.txt'? /)
      }
      expect(check.at, `${t.rel}: the check comes before step 1`).toBeLessThan(lines.indexOf(t.step1))
      expect(write.at, `${t.rel}: the write comes after step 6`).toBeGreaterThan(lines.indexOf(t.generate))
      expect(write.at, `${t.rel}: the stamp is written before the record`).toBeLessThan(callsOf(lines, t.record)[0].at)
      return calls.map((c) => flagsOf(c.line))
    })
    expect(flags[0]).toEqual([['--target', '--support-end', '--check'], ['--target', '--support-end']])
    expect(flags[1]).toEqual(flags[0])
  })

  // The runner is executed through prepare-drive (script-execution.test.ts: a stub node's other lines are not shown, its
  // exit code is the result), so the builder's must be that one: node --no-warnings, the helper's own lines only, and in
  // PowerShell 5.1 the merged stderr under 'Continue', since under 'Stop' its first line would end the build.
  it.each(TWINS)("$rel runs its helpers through prepare-drive's own runner, byte for byte", (t) => {
    const block = (rel: string): string[] => {
      const lines = repoText(rel).split(/\r?\n/)
      const start = lines.indexOf(t.runner)
      expect(start, `${rel}: the runner`).toBeGreaterThan(-1)
      const end = lines.indexOf('}', start)
      expect(end, `${rel}: the runner's close`).toBeGreaterThan(start)
      return lines.slice(start, end + 1)
    }
    const runner = block(t.rel)
    expect(runner).toEqual(block(t.prep))
    expect(runner.join('\n')).toContain('--no-warnings')
    if (t.rel.endsWith('.ps1')) expect(runner.map((l) => l.trim())).toContain("$ErrorActionPreference = 'Continue'")
  })

  it.each(['scripts/prepare-drive.ps1', 'scripts/prepare-drive.sh'])('%s calls write-drive-release.mjs once, with --target alone, after the assets block', (rel) => {
    const ps1 = rel.endsWith('.ps1')
    const lines = trimmed(rel)
    expect(lines.filter((l) => l.includes('lib/write-drive-release.mjs')), 'one spelling of the helper path').toHaveLength(1)
    const calls = callsOf(lines, ps1 ? '$ReleaseHelper' : '"$RELEASE_HELPER"')
    expect(calls.map((c) => c.line)).toEqual([expect.stringContaining(ps1 ? 'Invoke-NodeHelper ' : 'node_helper ')])
    expect(flagsOf(calls[0].line)).toEqual(['--target'])
    expect(calls[0].line).toContain(ps1 ? "'--target', $NodeTarget" : '--target "$TARGET"')
    // Both ends of the assets block: the -WithAssets branch's last line and the other branch's.
    const tails = [lines.findIndex((l) => l.includes('Now capture real hashes:')), lines.findIndex((l) => l.includes('to verify checksums.'))]
    for (const tail of tails) expect(tail).toBeGreaterThan(-1)
    expect(calls[0].at).toBeGreaterThan(Math.max(...tails))
    expect(calls[0].at).toBeLessThan(lines.findIndex((l) => l.includes('Launch from the drive with HILBERTRAUM_DRIVE_ROOT')))
  })

  // Release 1 and every later version read the stamp for ever, and nothing but the Kit builder writes it (W-17; record
  // §6.9, the upgrade coverage of §10: byte-identical after an update, a fallback and "Go back").
  it('only the two Kit builders name the stamp writer, and the format module imports nothing that writes', () => {
    const notComment = (l: string): boolean => !/^\s*(#|\/\/|\*|\/\*)/.test(l)
    const scripts = readdirSync(join(REPO_ROOT, 'scripts'))
      .filter((f) => /\.(ps1|sh)$/.test(f))
      .map((f) => `scripts/${f}`)
    const lib = readdirSync(join(REPO_ROOT, 'scripts', 'lib'))
      .filter((f) => /\.m?js$/.test(f) && f !== 'write-kit-support.mjs')
      .map((f) => `scripts/lib/${f}`)
    const src = filesUnder(join(REPO_ROOT, 'apps', 'desktop', 'src'), /\.(ts|tsx|mts|js|mjs)$/).map((p) =>
      p.slice(REPO_ROOT.length + 1).split('\\').join('/')
    )
    expect(src.length, 'the walk found the app').toBeGreaterThan(100)
    const naming = [...scripts, ...lib, ...src].filter((rel) => repoText(rel).split('\n').filter(notComment).some((l) => l.includes('write-kit-support')))
    expect(naming.sort()).toEqual(['scripts/build-commercial-drive.ps1', 'scripts/build-commercial-drive.sh'])
    const fsImport = /import\s*\{([^}]*)\}\s*from\s*'node:fs'/.exec(repoText('apps/desktop/src/main/services/updates/kit-support.ts'))
    expect(fsImport, 'kit-support.ts imports node:fs').not.toBeNull()
    const names = fsImport![1].split(',').map((n) => n.trim()).filter((n) => n !== '')
    expect(names.length).toBeGreaterThan(0)
    expect(names.filter((n) => /write|append|rename|unlink|rm|mkdir|copy|cp|truncate|chmod|chown|utimes|link/i.test(n))).toEqual([])
  })
})
