import { describe, it, expect } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import * as ts from 'typescript'
import { parse as parseYaml } from 'yaml'
// The glob → RegExp translation is shared with asar-unpack-closure.test.ts (#232).
import { globToRegExp } from '../helpers/globs'
import {
  asarPackageDirs,
  builderFile,
  builderRequire,
  packedArtifact,
  packedFuseWire,
  packedNodeModules,
  packedPathExists,
  PACKED_ENV,
  type LockPackages,
  type PackedPackage
} from '../helpers/asar-layout'
import { hangBudgetMs } from '../helpers/hang-budget'
import { builderConfig, DESKTOP_ROOT, filesUnder, lockPackages, REPO_ROOT, repoText, type BuilderConfig } from '../helpers/repo-files'
import { bashLegSkipped, outputOf } from '../helpers/script-legs'
import { KIT_PLATFORM_SPECS } from '../../src/main/services/commercial-drive'
import { resolveAppSkillsDir } from '../../src/main/services/drive'
import { discoverModelManifests, resolveBundledManifestsDir } from '../../src/main/services/models'
import { START_FILE_NAMES } from '../../src/main/services/updates/drive-release'
import { NODE_RECONCILE_FS, OWNED_HASHES_FILE, readOwnedHashTable, reconcileSourceOf } from '../../src/main/services/updates/reconcile'
import { APP_SCHEME } from '../../src/main/app-protocol'
import { validateRuntimeSources } from '../../src/shared/runtime-sources'

// L18 (audit-2026-06-13): @napi-rs/canvas is an OPTIONAL transitive dep of pdfjs-dist —
// a platform-specific native `.node` (Skia) the app's code never imports (pdf.js tries to at its
// first import and does without it: pdf-parser-packaged.test.ts runs the parser that way, #685).
// electron-builder's collector would otherwise pack the win32 `.node` into app.asar, breaking the pure-JS /
// cross-OS portable posture (a Windows binary shipped on a macOS/Linux drive). The
// exclusion is invisible until release packaging, so guard it here in the green gate.

describe('electron-builder packaging excludes the @napi-rs/canvas native binary (L18)', () => {
  it('the exclusion glob actually matches the platform-specific native package paths', () => {
    const exclusion = (builderConfig().files ?? []).find((f) => f.startsWith('!') && /@napi-rs\/canvas/.test(f))
    expect(exclusion, 'expected a "!**/@napi-rs/canvas*/**"-style exclusion in files').toBeTruthy()
    const rx = globToRegExp(exclusion!.slice(1))
    for (const p of [
      'node_modules/@napi-rs/canvas/index.js',
      'node_modules/@napi-rs/canvas-win32-x64-msvc/skia.win32-x64-msvc.node',
      'node_modules/@napi-rs/canvas-darwin-arm64/skia.darwin-arm64.node',
      'apps/desktop/node_modules/@napi-rs/canvas-linux-x64-gnu/skia.linux-x64-gnu.node'
    ]) {
      expect(rx.test(p), `exclusion should match ${p}`).toBe(true)
    }
  })
})

// Wave DEP-6: pdfjs-dist's standard_fonts/ does not ship. pdf.js reads those files only
// through `standardFontDataUrl`, which the app never sets, and the LiberationSans files in
// it are Liberation 1.07.4 under GPL v2 with a physical-product clause (pdfjs-dist 6.3
// corrected their notice from OFL). Starting to load standard fonts means revisiting both.
describe('electron-builder packaging excludes pdfjs-dist standard fonts', () => {
  const exclusion = (builderConfig().files ?? []).find(
    (f) => f.startsWith('!') && f.includes('pdfjs-dist/standard_fonts')
  )

  it('negates standard_fonts/ and nothing else of pdfjs-dist', () => {
    expect(exclusion, 'expected a "!**/node_modules/pdfjs-dist/standard_fonts/**" exclusion').toBeTruthy()
    const rx = globToRegExp(exclusion!.slice(1))
    for (const p of [
      'node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf',
      'node_modules/pdfjs-dist/standard_fonts/FoxitSerif.pfb',
      'node_modules/pdfjs-dist/standard_fonts/LICENSE_LIBERATION'
    ]) {
      expect(rx.test(p), `should exclude ${p}`).toBe(true)
    }
    for (const p of [
      'node_modules/pdfjs-dist/package.json',
      'node_modules/pdfjs-dist/legacy/build/pdf.mjs',
      'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
      'node_modules/pdfjs-dist/wasm/openjpeg.wasm',
      'node_modules/pdfjs-dist/cmaps/Identity-H.bcmap'
    ]) {
      expect(rx.test(p), `should keep ${p}`).toBe(false)
    }
  })

  it('the app never points pdf.js at standard fonts (the exclusion is only safe while so)', () => {
    const source = filesUnder(join(DESKTOP_ROOT, 'src'), /\.(ts|tsx|mjs|js|html)$/)
    expect(source.filter((p) => /standardFontDataUrl|standard_fonts/.test(readFileSync(p, 'utf8')))).toEqual([])
  })
})

// streamdown 2.6 dropped its hard dependency on mermaid (#550), and with it the ~136 MB
// mermaid/cytoscape/d3/dagre/roughjs chain that DEP-3 kept out of app.asar with ~40 `files:`
// negations. Mermaid diagrams are an opt-in streamdown plugin now (`@streamdown/mermaid`), which
// this app does not install (mdPlugins = { math }; assistant-markdown.test.tsx pins the fence).
// If mermaid re-enters the production graph (that plugin adopted, or a dependency pulling it in),
// app.asar would carry the whole chain and DOMPurify would be live in the renderer: this goes red
// so that is decided rather than inherited. The DEP-3 negation block is in git history.
describe('mermaid stays out of the production graph (streamdown 2.6, #550)', () => {
  it('no mermaid package is reachable from apps/desktop', () => {
    const names = packedNodeModules(lockPackages()).map((p) => p.dest.replace(/^.*node_modules\//, ''))
    expect(names).toContain('streamdown') // the walk does reach the chat renderer
    expect(names.filter((n) => n === 'mermaid' || n.startsWith('@mermaid-js/'))).toEqual([])
  })
})

// #548: a negation is checked where electron-builder PACKS each package, not at its lockfile path.
// The collector re-hoists the production graph and applies the negations to that layout, so a
// package nested under a negated parent can land at `node_modules/<name>` and ship past the
// parent's negation (`tinyexec`, until #536). `packedNodeModules` (tests/helpers/asar-layout.ts)
// replays it. Every packed package is a production one, so no package-level negation may cover
// one, except the deliberate L18 canvas exclusion (an optional native dep the app never imports).
describe('files negations never remove a package the app needs (#548)', () => {
  it('no negation but the canvas one covers a package where electron-builder packs it', () => {
    const negations = (builderConfig().files ?? [])
      .filter((f) => f.startsWith('!') && !f.includes('@napi-rs/canvas'))
      .map((f) => globToRegExp(f.slice(1)))
    const removed = packedNodeModules(lockPackages()).filter((p) =>
      negations.some((rx) => rx.test(p.dest + '/x.js'))
    )
    expect(
      removed.map((p: PackedPackage) => `${p.dest} (${p.id})`),
      'these packages are needed by the production graph but excluded from app.asar — remove their negation'
    ).toEqual([])
  })

  // The row above probes a package's top directory, so a negation of one of its sub-paths escapes it.
  it('files is exactly the app bundle, package.json and the four negations', () => {
    expect(builderConfig().files).toEqual([
      'out/**/*',
      '!out/preview/**',
      '!out/tools/**',
      'package.json',
      '!**/node_modules/@napi-rs/canvas*/**',
      '!**/node_modules/pdfjs-dist/standard_fonts/**'
    ])
  })

  it('every files and asarUnpack glob has a shape the coarse translator reads', () => {
    const cfg = builderConfig()
    const globs = [...(cfg.files ?? []), ...(cfg.asarUnpack ?? [])]
    expect(globs.length).toBeGreaterThan(0)
    // Braces come out as literals, ? stays a regex quantifier and a trailing `.*` keeps a raw dot-star: such a negation
    // would be a silent no-op in the notices and in these gates, though electron-builder would honour it.
    expect(globs.filter((g) => /[{}?[\]()]|\.\*/.test(g))).toEqual([])
  })
})

// #548: the layout model itself. The two fixtures are the shapes that decide where a nested
// package lands; the last check compares the model with a real build when one is pointed at.
describe('the app.asar layout model (#548)', () => {
  it('hoists a nested package to the top when only a dev package held that slot (the tinyexec escape)', () => {
    // The pre-#536 shape: vitest 3's tinyexec 0.3 held the top-level slot, so @antfu/install-pkg's
    // 1.2.4 sat nested under the negated `@antfu/` in the lockfile.
    const packages: LockPackages = {
      'apps/desktop': { name: 'app', dependencies: { streamdown: '^1.0.0' } },
      'node_modules/streamdown': { version: '1.0.0', dependencies: { mermaid: '^1.0.0' } },
      'node_modules/mermaid': { version: '1.0.0', dependencies: { '@antfu/install-pkg': '^1.0.0' } },
      'node_modules/@antfu/install-pkg': { version: '1.0.0', dependencies: { tinyexec: '^1.0.0' } },
      'node_modules/@antfu/install-pkg/node_modules/tinyexec': { version: '1.2.4' },
      'node_modules/tinyexec': { version: '0.3.2', dev: true }
    }
    const antfu = globToRegExp('**/node_modules/@antfu/**')
    // What the lockfile-path check saw…
    expect(antfu.test('node_modules/@antfu/install-pkg/node_modules/tinyexec/x.js')).toBe(true)
    // …and where electron-builder put it.
    const tinyexec = packedNodeModules(packages).find((p) => p.id === 'tinyexec@1.2.4')
    expect(tinyexec?.dest).toBe('node_modules/tinyexec')
    expect(antfu.test(`${tinyexec?.dest}/x.js`)).toBe(false)
  })

  it('keeps a conflicting copy nested under its parent', () => {
    const packages: LockPackages = {
      'apps/desktop': { name: 'app', dependencies: { streamdown: '^1.0.0', 'react-markdown': '^1.0.0' } },
      'node_modules/streamdown': { version: '1.0.0', dependencies: { marked: '^17.0.0', mermaid: '^1.0.0' } },
      'node_modules/react-markdown': { version: '1.0.0', dependencies: { marked: '^17.0.0' } },
      'node_modules/marked': { version: '17.0.6' },
      'node_modules/mermaid': { version: '1.0.0', dependencies: { marked: '^16.0.0' } },
      'node_modules/mermaid/node_modules/marked': { version: '16.4.2' }
    }
    const dests = Object.fromEntries(packedNodeModules(packages).map((p) => [p.id, p.dest]))
    expect(dests['marked@17.0.6']).toBe('node_modules/marked')
    expect(dests['marked@16.4.2']).toBe('node_modules/mermaid/node_modules/marked')
  })

  it('breaks a tie in npm child order, whatever order the lockfile lists the dependencies (marked 17 over mermaid 16)', () => {
    // One dependent each, the #550 shape: the hoister takes the first child it meets, so `.sort(byNpmOrder)` decides.
    const packages: LockPackages = {
      'apps/desktop': { name: 'app', dependencies: { streamdown: '^1.0.0' } },
      'node_modules/streamdown': { version: '1.0.0', dependencies: { mermaid: '^1.0.0', marked: '^17.0.0' } },
      'node_modules/marked': { version: '17.0.6' },
      'node_modules/mermaid': { version: '1.0.0', dependencies: { marked: '^16.0.0' } },
      'node_modules/mermaid/node_modules/marked': { version: '16.4.2' }
    }
    const dests = Object.fromEntries(packedNodeModules(packages).map((p) => [p.id, p.dest]))
    expect(dests['marked@17.0.6']).toBe('node_modules/marked')
    expect(dests['marked@16.4.2']).toBe('node_modules/mermaid/node_modules/marked')
  })

  // release.yml's build-win runs it on the build it packaged (#769); by hand, after a package build:
  // HILBERTRAUM_PACKED_ASAR=release/win-unpacked/resources/app.asar npm test -- tests/integration/packaging.test.ts
  const { asar: packedAsar } = packedArtifact()
  it.skipIf(!packedAsar)('names exactly the package directories of a real app.asar', () => {
    const negations = (builderConfig().files ?? [])
      .filter((f) => f.startsWith('!'))
      .map((f) => globToRegExp(f.slice(1)))
    const predicted = packedNodeModules(lockPackages())
      .map((p) => p.dest)
      .filter((dest) => !negations.some((rx) => rx.test(dest + '/x.js')))
    expect(asarPackageDirs(packedAsar!)).toEqual([...new Set(predicted)].sort())
  })
})

// CODE-1 (full-audit 2026-07-12b): `npm run preview:build` / `screenshot` emit the dev-only
// screenshot-verify preview harness (incl. staged demo chats) to out/preview/, and
// `electron-vite build` clears only out/main|preload|renderer — without a negation a local
// `npm run package` after a screenshot run folds the whole harness into app.asar (dead weight
// plus a discoverable staged demo chat inside a released artifact). Pin the negation like the
// standard-fonts one above: it must exist AND actually match the harness output paths
// while leaving the real out/main|preload|renderer bundles packaged.
describe('electron-builder packaging excludes the dev-only preview harness (CODE-1)', () => {
  it('negates out/preview and only out/preview', () => {
    const files = builderConfig().files ?? []
    const exclusion = files.find((f) => f.startsWith('!') && f.includes('out/preview'))
    expect(exclusion, 'expected a "!out/preview/**" exclusion in files').toBeTruthy()
    const rx = globToRegExp(exclusion!.slice(1))
    for (const p of ['out/preview/preview.html', 'out/preview/assets/preview-x.js']) {
      expect(rx.test(p), `exclusion should match ${p}`).toBe(true)
    }
    for (const p of ['out/main/index.mjs', 'out/preload/index.mjs', 'out/renderer/index.html']) {
      expect(rx.test(p), `exclusion must NOT match the shipped bundle path ${p}`).toBe(false)
    }
  })
})

// #233: out/tools/ holds the drive builders' gate tool, a build-machine tool run with plain node. `npm run build` writes it,
// and release.yml then runs `package:win` on the same tree.
describe('electron-builder packaging excludes the drive builders\' gate tool (#233)', () => {
  it('negates out/tools and only out/tools', () => {
    const exclusion = (builderConfig().files ?? []).find((f) => f.startsWith('!') && f.includes('out/tools'))
    expect(exclusion, 'expected a "!out/tools/**" exclusion in files').toBeTruthy()
    const rx = globToRegExp(exclusion!.slice(1))
    expect(rx.test('out/tools/assert-commercial-drive.mjs')).toBe(true)
    for (const p of ['out/main/index.mjs', 'out/preload/index.mjs', 'out/renderer/index.html']) {
      expect(rx.test(p), `exclusion must NOT match the shipped bundle path ${p}`).toBe(false)
    }
  })
})

// TQ-4 (full-audit 2026-07-12b, §48 LIC-1 follow-up): the desktop package.json `license` field
// is what electron-builder stamps into the artifact metadata; it must never drift from the
// repo-root GPL-3.0-or-later declaration (LICENSE file + root package.json).
describe('desktop package license matches the repo license (TQ-4)', () => {
  it('apps/desktop and root package.json both declare GPL-3.0-or-later', () => {
    const license = (...rel: string[]): unknown => (JSON.parse(repoText(...rel)) as { license?: string }).license
    expect(license('apps', 'desktop', 'package.json')).toBe('GPL-3.0-or-later')
    expect(license('package.json')).toBe('GPL-3.0-or-later')
  })
})

// #769: release.yml compares the tag with apps/desktop/package.json's version alone, and electron-builder stamps that one
// into the artifact, so a bump that misses the root package.json or the lockfile would ship unnoticed.
describe('the release version is one number (#769)', () => {
  it('the root and desktop package.json and the lockfile carry the same version', () => {
    const version = (...rel: string[]): unknown => (JSON.parse(repoText(...rel)) as { version?: string }).version
    const lock = JSON.parse(repoText('package-lock.json')) as { version?: string; packages: Record<string, { version?: string }> }
    const desktop = version('apps', 'desktop', 'package.json')
    expect(desktop).toMatch(/^\d+\.\d+\.\d+$/)
    expect({
      'package.json': version('package.json'),
      'package-lock.json version': lock.version,
      'package-lock.json packages[""]': lock.packages['']?.version,
      'package-lock.json packages["apps/desktop"]': lock.packages['apps/desktop']?.version
    }).toEqual({
      'package.json': desktop,
      'package-lock.json version': desktop,
      'package-lock.json packages[""]': desktop,
      'package-lock.json packages["apps/desktop"]': desktop
    })
  })
})

// PR #30 (portable-build-cleanup): electron-builder derives the per-platform executable /
// AppImage name from the npm package name, which in this workspace is the scoped
// "@hilbertraum/desktop" → "@hilbertraumdesktop"; the '@' is an unsafe path char and the build
// fails (first on the linux AppImage target, then mac/win once the package was renamed). A
// top-level `executableName` pins a path-safe name for every platform. Guard it in the green
// gate — the failure only surfaces when someone runs `npm run package`, never in typecheck/test.
describe('electron-builder pins a path-safe executableName (PR #30)', () => {
  it('sets a top-level executableName equal to productName', () => {
    const cfg = builderConfig()
    expect(cfg.productName, 'productName present').toBe('HilbertRaum')
    expect(cfg.executableName, 'executableName present and matches productName').toBe(
      cfg.productName
    )
    expect(cfg.executableName).toMatch(/^[A-Za-z0-9._-]+$/)
  })

  it('no per-platform section overrides executableName with a conflicting value', () => {
    const cfg = builderConfig()
    for (const section of ['win', 'mac', 'linux', 'portable'] as const) {
      const override = cfg[section]?.executableName
      // A platform may repeat the same name, but must never disagree with the top-level pin.
      if (override !== undefined) {
        expect(override, `${section}.executableName must match the top-level pin`).toBe(
          cfg.executableName
        )
      }
    }
  })

  it('the portable artifact name is the one the launcher, the sell gate and the release upload expect', () => {
    const pattern = builderConfig().portable?.artifactName ?? ''
    expect(pattern.replace('${version}', '9.9.9')).toBe(KIT_PLATFORM_SPECS['win-x64'].artifact('9.9.9'))
    const glob = pattern.replace('${version}', '*')
    expect(repoText('launchers', 'Start HilbertRaum.cmd')).toContain(glob)
    expect(repoText('.github', 'workflows', 'release.yml')).toContain(`apps/desktop/release/${glob}`)
  })

  it('the release jobs\' targets and the mac entitlements file stay what those jobs build on', () => {
    const cfg = builderConfig()
    expect(cfg.win?.target).toEqual(['portable'])
    expect(cfg.mac?.target).toEqual(['dir'])
    expect(cfg.linux?.target).toEqual(['AppImage'])
    expect(cfg.npmRebuild).toBe(false)
    for (const key of ['entitlements', 'entitlementsInherit']) {
      expect(existsSync(join(DESKTOP_ROOT, String(cfg.mac?.[key]))), key).toBe(true)
    }
  })
})

// DEP-1 §5 follow-up #1, discharged by wave DEP-4 (plan P1). `electron-builder.yml`'s
// `electronVersion:` — NOT the npm `electron` devDependency — selects the runtime that is
// actually packaged: electron-builder 26 runs from apps/desktop and cannot resolve the hoisted
// `^`-range devDep, so the field is a hand-maintained pin. DEP-1 §4(b) records what that costs:
// the first `package:win` of that wave silently shipped Electron 37 after the devDep had been
// bumped to 39, and it was caught only because a human happened to notice. The failure is
// invisible to typecheck, test and CI — it surfaces only in the bytes of a release artifact,
// which is the worst possible place to find a stale, still-vulnerable runtime.
//
// The lockfile is the source of truth here, not `node_modules`: it is committed, deterministic,
// and it is what `npm ci` installs on every CI leg and release runner. A node_modules-only check
// would false-pass against a stale local install. The installed copy is checked too, but only
// when present — CI legs set ELECTRON_SKIP_BINARY_DOWNLOAD and a slimmed context may have no
// electron at all.
describe('electron-builder.yml electronVersion tracks the electron devDependency (DEP-1 §5 #1)', () => {
  /** The version the lockfile pins for the hoisted root `node_modules/electron`. */
  function lockedElectronVersion(): string {
    const entry = lockPackages()['node_modules/electron']
    expect(entry?.version, 'package-lock.json pins node_modules/electron').toBeTruthy()
    return entry!.version!
  }

  it('electronVersion EQUALS the electron version pinned in package-lock.json', () => {
    // `electronVersion: 43.0` is valid YAML and parses to the number 43 — electron-builder
    // would then look for a nonexistent "43" release. Two dots keep it a string; no String() here.
    const pinned = builderConfig().electronVersion
    expect(
      pinned,
      'electron-builder.yml packages this exact runtime — if it disagrees with the lockfile, ' +
        'the release artifact ships a different Electron than the one CI tested (DEP-1 §4(b))'
    ).toBe(lockedElectronVersion())
  })

  // A row holding electronVersion to the declared caret range retired with #770 (owner call): `npm ci` installs the
  // lockfile's version, which can only satisfy that range, so the row above is the guard.
  it('the INSTALLED electron agrees too, when node_modules is present', (ctx) => {
    const manifest = join(REPO_ROOT, 'node_modules', 'electron', 'package.json')
    if (!existsSync(manifest)) {
      expect(process.env.CI, 'CI runs npm ci, so electron is installed at the repo root').toBeFalsy()
      ctx.skip()
    }
    const { version } = JSON.parse(readFileSync(manifest, 'utf8')) as { version: string }
    expect(version, 'a stale node_modules would package a runtime nobody tested').toBe(
      String(builderConfig().electronVersion)
    )
  })
})

// #560 + #562: the packaged binary's fuses. electron-builder flips them via @electron/fuses before
// signing; an option name it does not map is IGNORED SILENTLY (the fuse would keep its default),
// hence the exact pin and one mapping check per option. Measured, with the reasons, in
// docs/architecture.md "Electron fuses — design record (#562)"; the built exe's wire is re-checked
// by hand (docs/packaging.md "Electron fuses").
const FUSE_OPTIONS: ReadonlyArray<readonly [yamlKey: string, fuse: string, wireAt: number]> = [
  ['runAsNode', 'RunAsNode', 0],
  ['enableNodeOptionsEnvironmentVariable', 'EnableNodeOptionsEnvironmentVariable', 2],
  ['enableNodeCliInspectArguments', 'EnableNodeCliInspectArguments', 3],
  ['enableEmbeddedAsarIntegrityValidation', 'EnableEmbeddedAsarIntegrityValidation', 4],
  ['onlyLoadAppFromAsar', 'OnlyLoadAppFromAsar', 5],
  ['grantFileProtocolExtraPrivileges', 'GrantFileProtocolExtraPrivileges', 7]
]

describe('electron-builder.yml electronFuses (#560, #562)', () => {
  it('pins the fuse set exactly', () => {
    expect(builderConfig().electronFuses).toEqual({
      // #562: ELECTRON_RUN_AS_NODE and --inspect no longer reach the main process.
      runAsNode: false,
      enableNodeCliInspectArguments: false,
      // #564: OFF — NODE_OPTIONS and NODE_EXTRA_CA_CERTS no longer reach the main process. The
      // in-app downloads trust the OS certificate store instead (services/net/trust.ts), where
      // TLS-scanning antivirus and proxies install their root; on until #564 (owner decision, #562).
      enableNodeOptionsEnvironmentVariable: false,
      // #562: a modified app.asar ends the app; only app.asar is ever loaded.
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
      // #560: file:// pages lose the extra privileges (the app's pages are on hilbertraum://app).
      grantFileProtocolExtraPrivileges: false,
      resetAdHocDarwinSignature: true
    })
  })

  /** The whole wire `scripts/verify-mac-build.sh` checks a built binary against: the six fuses above plus Electron's defaults. */
  const expectedWire = (): string =>
    /^EXPECTED_WIRE="(\d{9})"$/m.exec(repoText('scripts', 'verify-mac-build.sh'))?.[1] ?? ''

  it('verify-mac-build.sh expects the wire electronFuses sets', () => {
    const wire = expectedWire()
    const fuses = builderConfig().electronFuses ?? {}
    expect(FUSE_OPTIONS.map(([, , at]) => wire[at])).toEqual(FUSE_OPTIONS.map(([key]) => (fuses[key] ? '1' : '0')))
  })

  // #769: the rows here read the yml and the installed electron-builder; this one reads the wire off a real packaged
  // executable (HILBERTRAUM_PACKED_EXE; release.yml's build-win names the one it just built), decoded by the
  // @electron/fuses that electron-builder flips the fuses with.
  const { exe: packedExe } = packedArtifact()
  it.skipIf(!packedExe)('a real packaged executable carries the expected fuse wire (#562, #769)', async () => {
    expect(await packedFuseWire(packedExe!)).toBe(expectedWire())
  })

  it('keeps what the integrity fuses need: an asar, and the header hash electron-builder writes', () => {
    const cfg = builderConfig()
    // onlyLoadAppFromAsar loads nothing but app.asar; without the hash the binary refuses to start.
    expect(cfg.asar).toBe(true)
    expect(cfg.disableAsarIntegrity).toBeUndefined()
  })

  it('the installed electron-builder still maps every option to its fuse (a rename would be a silent no-op)', () => {
    const src = builderFile('out', 'platformPackager.js')
    expect(
      [...FUSE_OPTIONS.map(([key]) => key), 'resetAdHocDarwinSignature'].sort(),
      'a new yml fuse needs a row in FUSE_OPTIONS'
    ).toEqual(Object.keys(builderConfig().electronFuses ?? {}).sort())
    for (const [key, fuse] of FUSE_OPTIONS) {
      const assignment = String.raw`config\[FuseV1Options\.` + fuse + String.raw`\]\s*=\s*fuses\.` + key + String.raw`\b`
      expect(src, key).toMatch(new RegExp(assignment))
    }
    expect(src).toMatch(/resetAdHocDarwinSignature:\s*fuses\.resetAdHocDarwinSignature/)
  })

  it('the installed electron-builder still computes the asar hash and writes it where Electron reads it', () => {
    const packager = builderFile('out', 'platformPackager.js')
    const framework = builderFile('out', 'electron', 'ElectronFramework.js')
    const mac = builderFile('out', 'electron', 'electronMac.js')
    const win = builderFile('out', 'electron', 'electronWin.js')
    expect(packager).toMatch(/asarIntegrity\s*=\s*await \(0, integrity_1\.computeData\)/)
    // Windows: the exe's INTEGRITY/ELECTRONASAR resource; macOS: Info.plist ElectronAsarIntegrity.
    expect(framework).toMatch(/addWinAsarIntegrity\)\(executable, options\.asarIntegrity\)/)
    expect(win).toMatch(/type:\s*"INTEGRITY"/)
    expect(win).toMatch(/id:\s*"ELECTRONASAR"/)
    expect(mac).toMatch(/appPlist\.ElectronAsarIntegrity\s*=/)
  })
})

// App-update G-6 (a), T7.12 (docs/app-updates.md §3.6, F-21): the AppImage's runtime. electron-builder's default toolset
// ("0.0.0", appimage-12.0.1) builds the legacy FUSE 2 runtime, which dlopen()s libfuse.so.2; a stock Ubuntu 24.04 desktop
// has no libfuse2, and without it spike 4a's AppImage with that runtime failed 3 of 3 starts (WSL2 Ubuntu 24.04). "1.0.3"
// is the static runtime (type2-runtime dd6cebe): it started 3 of 3 there, normally and under APPIMAGE_EXTRACT_AND_RUN=1,
// and F-21's APPIMAGE lookup was measured on it. Only `npm run package` on Linux reads the value, so the green gate pins
// it.
describe("electron-builder.yml's AppImage runtime is the static one (app-update G-6 (a), T7.12, spike 4a)", () => {
  it('pins toolsets.appimage "1.0.3": the static runtime, no libfuse2', () => {
    expect(builderConfig().toolsets).toEqual({ appimage: '1.0.3' })
  })

  // What the record says the switch writes (§3.6): the AppImage's .desktop entry without --no-sandbox, and AppRun's
  // `unshare -Ur true` probe kept, which adds --no-sandbox only where user namespaces are not available. Read offline from
  // the installed electron-builder with this config: its own loader and validator (a value its scheme.json does not know
  // fails `npm run package` there), its AppImage target's desktop entry (a linux or appImage `executableArgs` would
  // replace the toolset's default arguments), and its AppRun template, which both runtimes share. Only a built AppImage
  // shows the two files as shipped; this row reads what the installed electron-builder generates for them.
  it('the installed electron-builder takes it offline: the .desktop entry has no --no-sandbox, AppRun keeps its unshare probe', async () => {
    const eb = builderRequire()
    const { getConfig, validateConfiguration } = eb('./out/util/config/config') as {
      getConfig: (projectDir: string, configPath: string, configFromOptions: null) => Promise<BuilderConfig>
      validateConfiguration: (config: BuilderConfig, debugLogger: { isEnabled: boolean; add: () => void }) => Promise<void>
    }
    const config = await getConfig(DESKTOP_ROOT, join(DESKTOP_ROOT, 'electron-builder.yml'), null)
    await validateConfiguration(config, { isEnabled: false, add: () => undefined })
    // The packager fields the AppImage target's desktop entry reads, as LinuxPackager sets them from this config and
    // apps/desktop/package.json (which has no desktopName; the config has no fileAssociations or protocols).
    const pkg = JSON.parse(repoText('apps', 'desktop', 'package.json')) as { version: string; description: string }
    const packager = {
      config,
      platformSpecificBuildOptions: config.linux ?? {},
      appInfo: { productName: config.productName, buildVersion: pkg.version, description: pkg.description },
      executableName: config.executableName,
      info: { metadata: pkg },
      fileAssociations: []
    }
    const { default: AppImageTarget } = eb('./out/targets/appimage/AppImageTarget') as {
      default: new (ignored: null, packager: object, helper: object, outDir: string) => { desktopEntry: { value: Promise<string> } }
    }
    const { LinuxTargetHelper } = eb('./out/targets/LinuxTargetHelper') as { LinuxTargetHelper: new (packager: object) => object }
    const target = new AppImageTarget(null, packager, new LinuxTargetHelper(packager), join(DESKTOP_ROOT, 'release'))
    const entry = await target.desktopEntry.value
    expect(entry.split('\n').filter((line) => line.startsWith('Exec='))).toEqual(['Exec=AppRun %U'])
    const { generateAppRunScript } = eb('./out/targets/appimage/appImageUtil') as {
      generateAppRunScript: (templateConfig: Record<string, string>) => string
    }
    const appRun = generateAppRunScript({
      DesktopFileName: `${config.executableName}.desktop`,
      ExecutableName: String(config.executableName),
      ProductName: String(config.productName),
      ProductFilename: String(config.productName),
      ResourceName: `appimagekit-${config.executableName}`
    })
    expect(appRun).toMatch(/! unshare -Ur true\b[^\n]*; then\n\s*NO_SANDBOX=\(--no-sandbox\)\n/)
    expect(appRun).toContain('exec "$BIN" "${NO_SANDBOX[@]}"')
  })
})

// #1043: with `portable.unpackDirName` unset, electron-builder names one `%TEMP%\<id>` per build, so every start of
// one build unpacked into the same folder, and a second start emptied it under the running app (a first start still
// opening then never showed its window). `true` gives each start its own `$PLUGINSDIR\app`: electron-builder 26.18.0
// defines UNPACK_DIR_NAME for a string and for any falsy value (`NsisTarget.js`), so the documented `false` still
// gives the per-build folder and a string one fixed folder. Only `npm run package:win` reads the value, so the green
// gate pins it.
describe('the Windows portable stub unpacks each start into a folder of its own (#1043)', () => {
  it('pins portable.unpackDirName to the boolean true: unset, false or a string share one unpack folder between starts', () => {
    expect(builderConfig().portable?.unpackDirName).toBe(true)
  })

  // What `true` does is read from the installed electron-builder, as the fuse rows read theirs: a bump that changed
  // the mapping would bring the shared folder back with the setting unchanged. Whitespace and quotes are free; the
  // condition and the `!ifdef` are not.
  it("the installed electron-builder still maps true to the per-start folder: UNPACK_DIR_NAME only for a string or a falsy value, $PLUGINSDIR\\app unless it is defined", () => {
    const recheck = "electron-builder's portable unpack folder changed: re-check #1043's portable.unpackDirName: true after this bump"
    const target = builderFile('out', 'targets', 'nsis', 'NsisTarget.js')
    expect(target.match(/\bUNPACK_DIR_NAME\b/g), `${recheck} (NsisTarget.js names UNPACK_DIR_NAME once)`).toHaveLength(1)
    expect(target, `${recheck} (NsisTarget.js defines it only for a string or a falsy value)`).toMatch(
      /\bif\s*\(\s*typeof\s+unpackDirName\s*===\s*(["'])string\1\s*\|\|\s*!\s*unpackDirName\s*\)\s*\{?\s*defines\.UNPACK_DIR_NAME\s*=/
    )
    const nsi = builderFile('templates', 'nsis', 'portable.nsi')
    expect(nsi.match(/\bStrCpy\s+\$INSTDIR\b/g), `${recheck} (portable.nsi sets $INSTDIR twice)`).toHaveLength(2)
    expect(nsi, `${recheck} (portable.nsi leaves $PLUGINSDIR\\app only under !ifdef UNPACK_DIR_NAME)`).toMatch(
      /\bStrCpy\s+\$INSTDIR\s+"\$PLUGINSDIR\\app"\s+!ifdef\s+UNPACK_DIR_NAME\s+StrCpy\s+\$INSTDIR\s+"\$TEMP\\\$\{UNPACK_DIR_NAME\}"\s+!endif\b/
    )
  })
})

// #769: release.yml's build-win runs this file, third-party-notices.test.ts and asar-unpack-closure.test.ts against the
// build it just packaged, naming it through HILBERTRAUM_PACKED_ASAR / _EXE. Unset, every real-archive row skips, so the
// step also sets HILBERTRAUM_PACKED_REQUIRED=1: a renamed variable or a moved build then fails here instead.
describe('the real-archive rows cannot skip where a build is required (#769)', () => {
  const packed = packedArtifact()
  it.runIf(packed.required)('HILBERTRAUM_PACKED_REQUIRED: the packaged app.asar and executable are both named and exist', () => {
    expect(packedPathExists(packed.asar), `${PACKED_ENV.asar} names ${packed.asar ?? 'nothing'}`).toBe(true)
    expect(packedPathExists(packed.exe), `${PACKED_ENV.exe} names ${packed.exe ?? 'nothing'}`).toBe(true)
  })

  // A workflow change first runs at a tag, so the step's wiring is read here, on every PR: the variables the rows read,
  // the paths electron-builder writes (its output directory and executableName), and the three files.
  it('release.yml build-win runs these files on the packaged build after package:win, with the guard on', () => {
    interface Step {
      run?: string
      env?: Record<string, string>
      'working-directory'?: string
    }
    const workflow = parseYaml(repoText('.github', 'workflows', 'release.yml')) as { jobs: Record<string, { steps: Step[] }> }
    const steps = workflow.jobs['build-win'].steps
    const step = steps.find((s) => s.env?.[PACKED_ENV.required] !== undefined)
    expect(step, `build-win has a step that sets ${PACKED_ENV.required}`).toBeDefined()
    const cfg = builderConfig()
    const unpacked = `${(cfg.directories as { output: string }).output}/win-unpacked`
    expect(step!['working-directory']).toBe('apps/desktop')
    expect(step!.env).toEqual({
      [PACKED_ENV.asar]: `${unpacked}/resources/app.asar`,
      [PACKED_ENV.exe]: `${unpacked}/${cfg.executableName}.exe`,
      [PACKED_ENV.required]: '1'
    })
    // `npm test -- <files>`, as ci.yml runs vitest: never npx, which would install a missing vitest (#1067). Vitest fails
    // on a file it cannot find only when it finds none of them, so each named file is looked up here (and by this row in
    // the step itself).
    const files = ['tests/integration/packaging.test.ts', 'tests/integration/third-party-notices.test.ts', 'tests/integration/asar-unpack-closure.test.ts']
    expect(step!.run).toBe(`npm test -- ${files.join(' ')}`)
    for (const file of files) expect(existsSync(join(DESKTOP_ROOT, file)), file).toBe(true)
    const packageAt = steps.findIndex((s) => s.run === 'npm run package:win')
    expect(packageAt, 'build-win runs npm run package:win').toBeGreaterThan(-1)
    expect(steps.indexOf(step!), 'the check runs on the build package:win made').toBeGreaterThan(packageAt)
  })
})

// App-update W-15 (spike 8; docs/app-updates.md §8.7): on Windows the profile is `%APPDATA%\<app.getName()>`, and Electron
// takes that name from the packaged package.json, `productName` if present, else `name`. Today it is the `name`, so every
// version, Kit, exe name, folder and drive letter shares `%APPDATA%\@hilbertraum\desktop`. The single-instance lock, the
// workspace of an app started without a drive, and the UI preferences hang on that path, and a release that moved it
// could not be told from a first start: two versions on one computer would stop excluding each other, on Kits already
// sold. So the five things that decide it are pinned for ever. These rows read names; the path itself is read on the
// built artifact by release.yml's build-win step (the last row here reads that step on every PR).
describe("the user-data folder's name never moves (app-update W-15, spike 8)", () => {
  const PROFILE_NAME = '@hilbertraum/desktop'
  const desktopPkg = JSON.parse(repoText('apps', 'desktop', 'package.json')) as Record<string, unknown>
  const rel = (path: string): string => relative(REPO_ROOT, path).split(sep).join('/')
  // What a build or a start can be changed through: the start files, every script (the drive builders, the release
  // tools, the app's own script folder) and the workflows. `/./`: every file, whatever its extension.
  const scriptFiles = (): string[] =>
    ['launchers', 'scripts', join('apps', 'desktop', 'scripts'), join('.github', 'workflows')].flatMap((root) =>
      filesUnder(join(REPO_ROOT, root), /./)
    )
  // Every `extraMetadata` in a text that is not `extraMetadata.version`, with the up to 24 characters behind it. The
  // lookahead consumes nothing, so a second override inside those characters is matched too.
  const extraMetadataOverrides = (text: string): string[] =>
    [...text.matchAll(/extraMetadata(?=(.{0,24}))/g)].filter((m) => !/^\.version\b/.test(m[1]!)).map((m) => `${m[0]}${m[1]}`)

  it('(i) apps/desktop/package.json is named @hilbertraum/desktop', () => {
    expect(desktopPkg.name).toBe(PROFILE_NAME)
  })

  // electron-builder copies `extraMetadata` over the packaged package.json, so a `name` or `productName` there moves the
  // profile exactly as the source field would. `-c.extraMetadata.version` stays allowed: the version is not in the path.
  it('(ii) no productName reaches the packaged package.json, and nothing overrides its name', () => {
    expect(Object.keys(desktopPkg)).not.toContain('productName')
    // A `build` object in package.json would be a second electron-builder config beside electron-builder.yml.
    expect(desktopPkg.build).toBeUndefined()
    const extra = (builderConfig().extraMetadata ?? {}) as Record<string, unknown>
    expect(Object.keys(extra).filter((key) => key !== 'version')).toEqual([])
    const texts = [join(REPO_ROOT, 'package.json'), join(DESKTOP_ROOT, 'package.json'), ...scriptFiles()]
    const offenders = texts.flatMap((path) => extraMetadataOverrides(readFileSync(path, 'utf8')).map((found) => `${rel(path)}: ${found}`))
    expect(offenders, 'only extraMetadata.version may be set').toEqual([])
  })

  // The scan above judges every `extraMetadata` in a text, also a second one right behind an allowed one: a build
  // command that already sets the version is where a name override would be added.
  it('(ii) the scan reads every extraMetadata override on a line, not only the first', () => {
    expect(extraMetadataOverrides('electron-builder --win portable -c.extraMetadata.version=$V')).toEqual([])
    expect(extraMetadataOverrides('electron-builder -c.extraMetadata.version=$V -c.extraMetadata.name=x')).toEqual(['extraMetadata.name=x'])
    expect(extraMetadataOverrides('"-c.extraMetadata.version=$v" "-c.extraMetadata.productName=X"')).toEqual([
      'extraMetadata.productName=X"'
    ])
    expect(extraMetadataOverrides('electron-builder -c.extraMetadata.versionName=1')).toEqual(['extraMetadata.versionName=1'])
  })

  const PROFILE_PATH_NAMES = ['userData', 'appData', 'sessionData']
  it("(iii) src/main moves userData only for a dev run, never renames the app, and takes the lock at module top level after that", () => {
    const sources = filesUnder(join(DESKTOP_ROOT, 'src', 'main'), /\.ts$/).map((path) =>
      ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    )
    const where = (n: ts.Node): string => {
      const source = n.getSourceFile()
      return `${rel(source.fileName)}:${source.getLineAndCharacterOfPosition(n.getStart()).line + 1}`
    }
    const calleeName = (n: ts.CallExpression): string | undefined =>
      ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : undefined
    const setPathCalls: ts.CallExpression[] = []
    const renames: string[] = []
    const lockCalls: ts.CallExpression[] = []
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n)) {
        const name = calleeName(n)
        const first = n.arguments[0]
        // Three path names move the profile: `userData` itself, `appData` (userData is derived from it, `<appData>\<name>`,
        // when first asked for) and `sessionData` (Local Storage and the caches). A setPath whose first argument is not
        // a plain string cannot be judged, so it counts as one of them.
        if (name === 'setPath' && !(first !== undefined && ts.isStringLiteralLike(first) && !PROFILE_PATH_NAMES.includes(first.text))) setPathCalls.push(n)
        if (name === 'setName') renames.push(where(n))
        if (name === 'requestSingleInstanceLock') lockCalls.push(n)
      }
      if (
        ts.isBinaryExpression(n) &&
        n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        n.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
        ts.isPropertyAccessExpression(n.left) &&
        n.left.name.text === 'name' &&
        ts.isIdentifier(n.left.expression) &&
        n.left.expression.text === 'app'
      ) {
        renames.push(where(n))
      }
      ts.forEachChild(n, visit)
    }
    for (const source of sources) visit(source)

    expect(renames, 'app.setName(...) and app.name = ... move the profile').toEqual([])

    // The one setPath of a profile path: `if (isDev) app.setPath('userData', ...)`, a statement of main/index.ts itself,
    // where `isDev` is `!app.isPackaged`. A packaged build never takes it. `appData` and `sessionData` are never set,
    // not even there. A move made after the lock is one only this row sees: the lock's file is already at the old path
    // then, so release.yml's start of the built exe still finds it.
    expect(setPathCalls.map((c) => rel(c.getSourceFile().fileName))).toEqual(['apps/desktop/src/main/index.ts'])
    const setPath = setPathCalls[0]!
    const index = setPath.getSourceFile()
    const guard = setPath.parent.parent
    const moved = setPath.arguments[0]
    expect(moved !== undefined && ts.isStringLiteralLike(moved) ? moved.text : moved?.getText(), `${where(setPath)} sets`).toBe('userData')
    expect(
      ts.isExpressionStatement(setPath.parent) &&
        ts.isIfStatement(guard) &&
        guard.parent === index &&
        guard.thenStatement === setPath.parent &&
        guard.elseStatement === undefined &&
        ts.isIdentifier(guard.expression) &&
        guard.expression.text === 'isDev',
      `${where(setPath)} is "if (isDev) app.setPath('userData', ...)" at module top level`
    ).toBe(true)
    const isDevInits = index.statements.flatMap((s) =>
      ts.isVariableStatement(s)
        ? s.declarationList.declarations.filter((d) => ts.isIdentifier(d.name) && d.name.text === 'isDev').map((d) => d.initializer?.getText())
        : []
    )
    expect(isDevInits).toEqual(['!app.isPackaged'])

    // The lock is keyed on userData: taken once, by a statement of main/index.ts itself (not inside a function, a
    // branch or a block), after the dev move.
    expect(lockCalls.map((c) => rel(c.getSourceFile().fileName))).toEqual(['apps/desktop/src/main/index.ts'])
    const lock = lockCalls[0]!
    let top: ts.Node = lock
    const nested: string[] = []
    while (top.parent !== index) {
      top = top.parent
      if (ts.isFunctionLike(top) || ts.isBlock(top) || ts.isIfStatement(top) || ts.isConditionalExpression(top)) nested.push(ts.SyntaxKind[top.kind]!)
    }
    expect(nested, `${where(lock)} sits inside`).toEqual([])
    expect(index.statements.indexOf(top as ts.Statement)).toBeGreaterThan(index.statements.indexOf(guard as ts.Statement))
  })

  // A start with `--user-data-dir` gets a profile and a lock of its own (spike 8, case d2: both instances run). Three
  // dev tools pass a scratch one on purpose, so that a measurement never opens the computer's real profile.
  const PROFILE_SWITCH_TOOLS = ['scripts/verify-mac-build.sh', 'scripts/check-netlog.mjs', 'scripts/release/run-hold.ps1']
  it('(iv) no start file, script, workflow or app source passes the app a profile switch', () => {
    const scanned = scriptFiles().filter((path) => !PROFILE_SWITCH_TOOLS.includes(rel(path)))
    for (const tool of PROFILE_SWITCH_TOOLS) expect(existsSync(join(REPO_ROOT, tool)), tool).toBe(true)
    const switches = scanned.flatMap((path) =>
      [...readFileSync(path, 'utf8').matchAll(/--user-data-dir|--profile-directory/gi)].map((m) => `${rel(path)}: ${m[0]}`)
    )
    expect(switches).toEqual([])
    // What goes into the build or runs inside it: the build config (`linux.executableArgs` is the AppImage's start
    // line), the npm scripts of both package.json files, and the app's own source. There the switch's bare name is
    // refused, so `appendSwitch('user-data-dir', ...)` counts too.
    const pkgScripts = (path: string): Array<[string, string]> =>
      Object.entries((JSON.parse(readFileSync(path, 'utf8')) as { scripts?: Record<string, string> }).scripts ?? {}).map(
        ([name, command]): [string, string] => [`${rel(path)} scripts.${name}`, command]
      )
    const builderConfigs = readdirSync(DESKTOP_ROOT).filter((name) => /^electron-builder\b/.test(name))
    expect(builderConfigs).toEqual(['electron-builder.yml'])
    const built: Array<[string, string]> = [
      ...[...builderConfigs.map((name) => join(DESKTOP_ROOT, name)), ...filesUnder(join(DESKTOP_ROOT, 'src'), /\.(ts|tsx|html)$/)].map(
        (path): [string, string] => [rel(path), readFileSync(path, 'utf8')]
      ),
      ...pkgScripts(join(REPO_ROOT, 'package.json')),
      ...pkgScripts(join(DESKTOP_ROOT, 'package.json'))
    ]
    expect(built.filter(([label]) => label.includes(' scripts.')).length, 'the scan found the npm scripts').toBeGreaterThan(10)
    expect(built.flatMap(([label, text]) => [...text.matchAll(/user-data-dir|profile-directory/gi)].map((m) => `${label}: ${m[0]}`))).toEqual([])
    // The start files' other way to move it: the folder the profile is derived from (`%APPDATA%`, `$XDG_CONFIG_HOME`,
    // `$HOME`) set for the app they start.
    const envMoves = filesUnder(join(REPO_ROOT, 'launchers'), /./).flatMap((path) =>
      [...readFileSync(path, 'utf8').matchAll(/\b(APPDATA|LOCALAPPDATA|USERPROFILE|XDG_CONFIG_HOME|HOME)=/g)].map((m) => `${rel(path)}: ${m[0]}`)
    )
    expect(envMoves).toEqual([])
  })

  // None of these four moves the Windows profile, and each is fixed for another reason: `appId` is the macOS bundle id,
  // `productName` and `executableName` name the artifacts the start files look for, and the stored pages' origin is the
  // scheme. (The PR #30 rows above and app-protocol.test.ts read three of them for their own reasons.)
  it('(v) appId, the app scheme, productName and executableName stay', () => {
    const cfg = builderConfig()
    expect({ appId: cfg.appId, scheme: APP_SCHEME, productName: cfg.productName, executableName: cfg.executableName }).toEqual({
      appId: 'space.hilbertraum.app',
      scheme: 'hilbertraum',
      productName: 'HilbertRaum',
      executableName: 'HilbertRaum'
    })
  })

  // Rows (i)-(iii) pin what the path derives from; only a start of the built exe reads the path itself (T1.11 S8-1). The
  // step can run only where a build was packaged, so its wiring is read here: it starts the portable exe package:win
  // made, with a scratch drive root and no profile switch (row (iv) scans the workflows), and looks for the profile
  // under the name pinned in (i).
  it("release.yml build-win starts the packaged exe and looks for its profile under %APPDATA%\\@hilbertraum\\desktop", () => {
    interface Step {
      run?: string
      env?: Record<string, string>
      if?: unknown
      'continue-on-error'?: unknown
    }
    const workflow = parseYaml(repoText('.github', 'workflows', 'release.yml')) as {
      jobs: Record<string, { steps: Step[]; needs?: string | string[]; if?: unknown; 'continue-on-error'?: unknown }>
    }
    const steps = workflow.jobs['build-win'].steps
    const profile = `'${PROFILE_NAME.replace('/', '\\')}'`
    const found = steps.filter((s) => (s.run ?? '').includes(`Join-Path $env:APPDATA ${profile}`))
    expect(found, `one build-win step reads Join-Path $env:APPDATA ${profile}`).toHaveLength(1)
    const step = found[0]!
    expect(steps.indexOf(step)).toBeGreaterThan(steps.findIndex((s) => s.run === 'npm run package:win'))
    const artifact = (builderConfig().portable?.artifactName ?? '').replace('${version}', '*')
    expect(step.run).toContain(`apps/desktop/release/${artifact}`)
    expect(step.env?.HILBERTRAUM_DRIVE_ROOT).toMatch(/^\$\{\{ runner\.temp \}\}./)
    // The step blocks the release: it always runs, its failure fails build-win, and the job that publishes waits for
    // build-win.
    expect(step.if, 'the step has no if:').toBeUndefined()
    expect(step['continue-on-error'], 'the step has no continue-on-error').toBeUndefined()
    expect(workflow.jobs['build-win']['continue-on-error'], 'build-win has no continue-on-error').toBeUndefined()
    expect([workflow.jobs.release.needs].flat()).toContain('build-win')
  })
})

// App-update W-3 (F-3; docs/app-updates.md §2.7, "The release guard's reading"; T4.3): each build leg checks that the
// app.asar it just packaged embeds this checkout's keys.json, by running updates-bundle-check.test.ts with
// HILBERTRAUM_PACKED_ASAR naming that asar (its packed row fails when the named file is missing). A workflow change first
// runs at a dispatch or a tag, so the three steps' wiring is read here on every PR: the command (the file path; `-t`
// alone would collect and import every test file), the asar path electron-builder writes on each runner (its output
// directory and productName), the order after the package step, and nothing that lets a red step pass: no `if:`, no
// `continue-on-error:` and no `shell:` on the step (a shell template decides the step's exit code), none on its job, no
// default shell for the job or the workflow, and a release job gated on the tag alone (review R-3). The steps never set
// HILBERTRAUM_PACKED_REQUIRED, which demands the executable too (the #769 rows above). The mac leg resolves its
// `release/mac-<arch>/` folder in the step, with a Bash 3.2 script that refuses anything but one match. The command is
// `npm test -- <file>` (#1068), the form ci.yml uses: with no local vitest it fails and asks the registry for nothing, and
// a file it cannot find fails it. (_Was:_ `npx --no-install vitest run <file>`, T4.5 L-2, which asked the registry for
// vitest's metadata first and would have run a vitest from npm's own npx cache.)
describe("release.yml's three build legs check the packed app's embedded update keys (app-update W-3)", () => {
  interface Step {
    name?: string
    run?: string
    uses?: string
    with?: Record<string, unknown>
    env?: Record<string, string>
    if?: unknown
    shell?: unknown
    'continue-on-error'?: unknown
    'working-directory'?: string
  }
  interface Job {
    steps: Step[]
    needs?: string | string[]
    if?: unknown
    defaults?: unknown
    'continue-on-error'?: unknown
  }
  const TEST_FILE = 'tests/unit/updates-bundle-check.test.ts'
  const COMMAND = `npm test -- ${TEST_FILE}`
  const cfg = builderConfig()
  const output = (cfg.directories as { output: string }).output
  const workflow = parseYaml(repoText('.github', 'workflows', 'release.yml')) as { jobs: Record<string, Job>; defaults?: unknown }
  const jobs = workflow.jobs

  // `keys`: the step's own keys as written, sorted (the mac step sets no env).
  const LEGS: ReadonlyArray<{ job: string; packageRun: string; anchor: string; isAnchor: (s: Step) => boolean; keys: string[] }> = [
    {
      job: 'build-win',
      packageRun: 'npm run package:win',
      anchor: 'the #769 packaged-app check',
      isAnchor: (s) => s.env?.[PACKED_ENV.required] !== undefined,
      keys: ['env', 'name', 'run', 'working-directory']
    },
    {
      job: 'build-mac',
      packageRun: 'npm run package',
      anchor: 'the ad-hoc sign and zip',
      isAnchor: (s) => (s.run ?? '').split('\n').some((l) => l.trim().startsWith('codesign --force ')),
      keys: ['name', 'run', 'working-directory']
    },
    {
      job: 'build-linux',
      packageRun: 'npm run package',
      anchor: 'the AppImage upload',
      isAnchor: (s) => s.with?.name === 'linux-appimage',
      keys: ['env', 'name', 'run', 'working-directory']
    }
  ]

  it.each(LEGS)('$job runs the key check once, after its package step and after $anchor, and nothing lets it pass red', ({ job, packageRun, isAnchor, keys }) => {
    expect(existsSync(join(DESKTOP_ROOT, TEST_FILE)), TEST_FILE).toBe(true)
    const steps = jobs[job]!.steps
    const found = steps.filter((s) => (s.run ?? '').includes(TEST_FILE))
    expect(found, `${job} has one step that runs ${TEST_FILE}`).toHaveLength(1)
    const step = found[0]!
    expect(step['working-directory']).toBe('apps/desktop')
    const packageAt = steps.findIndex((s) => s.run === packageRun)
    expect(packageAt, `${job} runs ${packageRun}`).toBeGreaterThan(-1)
    const anchorAt = steps.findIndex(isAnchor)
    expect(anchorAt, `${job} has the step the check follows`).toBeGreaterThan(packageAt)
    expect(steps.indexOf(step), 'the check reads the build that step packaged').toBeGreaterThan(anchorAt)
    expect(step.if, 'the step has no if:').toBeUndefined()
    expect(step['continue-on-error'], 'the step has no continue-on-error').toBeUndefined()
    expect(jobs[job]!['continue-on-error'], `${job} has no continue-on-error`).toBeUndefined()
    // Review R-3: the step's keys as written pin the absence of shell: (and of any other key); the job has no if: and
    // no defaults: (a job-wide default shell would decide the step's exit code as a shell: on the step does).
    expect(Object.keys(step).sort(), `${job}'s key check step: its keys as written, no shell:`).toEqual(keys)
    expect({ if: jobs[job]!.if, defaults: jobs[job]!.defaults }, `${job} has no if: and no defaults:`).toEqual({ if: undefined, defaults: undefined })
    expect([jobs.release!.needs].flat(), `the release job waits for ${job}`).toContain(job)
    expect(`${JSON.stringify(step.env ?? {})} ${step.run}`).not.toContain(PACKED_ENV.required)
  })

  // Review R-3: a red leg blocks the release only while the release job's if: is the tag test alone (an always() or a
  // !cancelled() beside it would run it after a failed leg), and no workflow-wide default shell sits under the steps.
  // T5.7 M-3: the tag test is a tag push's, never a dispatch whose ref is a v* tag (_Was:_ "startsWith(github.ref,
  // 'refs/tags/v')" alone, which a workflow_dispatch of a v* tag passed: a second run of a published release then rewrote
  // its draft and its assets).
  it('the release job runs on a version tag push alone, and the workflow sets no default shell', () => {
    expect({ if: jobs.release!.if, defaults: workflow.defaults }).toEqual({ if: "github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')", defaults: undefined })
  })

  it('build-win and build-linux name the unpacked app.asar electron-builder leaves in place', () => {
    for (const [job, unpacked] of [['build-win', 'win-unpacked'], ['build-linux', 'linux-unpacked']] as const) {
      const step = jobs[job]!.steps.find((s) => (s.run ?? '').includes(TEST_FILE))
      expect({ env: step?.env, run: step?.run }, job).toEqual({ env: { [PACKED_ENV.asar]: `${output}/${unpacked}/resources/app.asar` }, run: COMMAND })
    }
  })

  it("build-mac resolves release/mac*/ to exactly one app.asar in the step, in Bash 3.2's syntax", () => {
    const step = jobs['build-mac']!.steps.find((s) => (s.run ?? '').includes(TEST_FILE))
    expect(step?.env).toEqual(undefined)
    const code = (step?.run ?? '')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l !== '' && !l.startsWith('#'))
    expect(code).toEqual([
      'set -euo pipefail',
      `set -- ${output}/mac*/${cfg.productName}.app/Contents/Resources/app.asar`,
      expect.stringMatching(/^if \[ "\$#" -ne 1 \] \|\| \[ ! -f "\$1" \]; then echo .+ >&2; exit 1; fi$/),
      `${PACKED_ENV.asar}="$1" ${COMMAND}`
    ])
  })

  // #1067, #1068: what `npm test -- <file>` promises the steps above and the #769 step. npx may fetch what the lockfile
  // did not install. `vitest run` ends with an error when it finds no test file; a flag in the script (--passWithNoTests),
  // the same setting in vitest.config.ts or a bare `vitest` would let a step whose file was renamed pass.
  it('no step of release.yml uses npx, and npm test in apps/desktop is "vitest run" and nothing more (#1067, #1068)', () => {
    const npx = Object.entries(jobs).flatMap(([job, j]) =>
      j.steps.flatMap((s) => (s.run ?? '').split('\n').filter((l) => /(^|[\s;&|("'])npx(\.cmd)?(\s|$)/.test(l)).map((l) => `${job}: ${l.trim()}`))
    )
    expect(npx).toEqual([])
    const pkg = JSON.parse(repoText('apps', 'desktop', 'package.json')) as { scripts: Record<string, string> }
    expect(pkg.scripts.test).toBe('vitest run')
    expect(repoText('apps', 'desktop', 'vitest.config.ts').includes('passWithNoTests'), 'vitest.config.ts names passWithNoTests').toBe(false)
  })
})

// App-update F-7 (docs/app-updates.md §5.6, "Later writers' duty"): release 1's Mac start file refuses, at every start, an
// app zip that fails its two checks, so a release must not carry one. The step first runs at a dispatch or a tag; its
// wiring is read here on every PR: once, on the zip the job uploads, with nothing that lets it pass red. Its script is run
// here too, on the POSIX legs. That the release job waits for build-mac is held by the key check's rows above.
describe("release.yml's build-mac checks the app zip as the Mac start file does (app-update F-7)", () => {
  interface Step {
    name?: string
    run?: string
    with?: Record<string, unknown>
  }
  const steps = (parseYaml(repoText('.github', 'workflows', 'release.yml')) as { jobs: Record<string, { steps: Step[] }> }).jobs['build-mac']!.steps

  it('once, between the zip and its upload, and nothing lets it pass red', () => {
    const found = steps.filter((s) => /\bunzip -tqq\b/.test(s.run ?? ''))
    expect(found).toHaveLength(1)
    const at = steps.indexOf(found[0]!)
    expect(Object.keys(found[0]!).sort(), 'a name and the script, nothing else').toEqual(['name', 'run'])
    const zipAt = steps.findIndex((s) => /\bditto -c -k\b/.test(s.run ?? ''))
    const uploadAt = steps.findIndex((s) => s.with?.name === 'mac-app')
    expect(zipAt).toBeGreaterThan(-1)
    expect(at).toBeGreaterThan(zipAt)
    expect(uploadAt).toBeGreaterThan(at)
    // The step's file pattern is the upload's: the same zip.
    expect(found[0]!.run).toContain(`set -- ${String(steps[uploadAt]!.with?.path)}\n`)
    expect(found[0]!.run!.startsWith('set -euo pipefail\n')).toBe(true)
  })

  // The script as release.yml holds it, with stand-ins for `unzip` (it ends with the row's code) and for macOS's `ditto`,
  // which unpacks a small app with the row's fault: the file of that name is a plain file that may not run. The real one
  // leaves the link and the helper so when it cannot read the zip to its end (launcher-execution.test.ts). Git Bash calls a
  // file runnable when it starts with `#!`, and its `ln -s` copies unless told to make a link.
  const DITTO = `#!/bin/bash
[ "$1 $2" = "-x -k" ] && [ -f "$3" ] && [ -d "$4" ] || exit 64
contents="$4/HilbertRaum.app/Contents"
versions="$contents/Frameworks/Electron Framework.framework/Versions"
helper="$contents/Frameworks/HilbertRaum Helper.app/Contents/MacOS"
mkdir -p "$contents/MacOS" "$versions/A" "$helper"
MSYS=winsymlinks:sys ln -s A "$versions/Current"
for program in "$contents/MacOS/HilbertRaum" "$helper/HilbertRaum Helper"; do
  echo "#!/bin/bash" > "$program"
  chmod 755 "$program"
done
for file in "$versions/Current" "$contents/MacOS/HilbertRaum" "$helper/HilbertRaum Helper"; do
  if [ "$(basename "$file")" = "$DITTO_FAULT" ]; then rm "$file"; echo A > "$file"; fi
done
`
  it.skipIf(bashLegSkipped).each<[string, { unzip?: number; fault?: string }, number, RegExp]>([
    ['passes a whole app', {}, 0, /^unzip -tqq HilbertRaum-1\.2\.3-mac-arm64\.app\.zip ended with 0\s*$/],
    ['stops at a zip that unzip calls damaged', { unzip: 2 }, 1, /calls this zip damaged/],
    ['stops at a framework whose Versions/Current is no link', { fault: 'Current' }, 1, /no link: .*\/Electron Framework\.framework\/Versions\/Current$/m],
    ['stops at a helper app whose program may not run', { fault: 'HilbertRaum Helper' }, 1, /no program that may run: .*\/HilbertRaum Helper\.app\/Contents\/MacOS\/HilbertRaum Helper$/m],
    ['stops at an app whose own program may not run', { fault: 'HilbertRaum' }, 1, /no program that may run: .*\/HilbertRaum\.app\/Contents\/MacOS\/HilbertRaum$/m]
  ])('the script %s', (_name, { unzip = 0, fault = '' }, status, says) => {
    const root = mkdtempSync(join(tmpdir(), 'hilbertraum-mac-zip-check-'))
    const [stubs, work, temp] = ['stubs', 'work', 'temp'].map((name) => join(root, name)) as [string, string, string]
    for (const dir of [stubs, work, temp]) mkdirSync(dir)
    writeFileSync(join(stubs, 'ditto'), DITTO, { mode: 0o755 })
    writeFileSync(join(stubs, 'unzip'), `#!/bin/bash\nexit ${unzip}\n`, { mode: 0o755 })
    writeFileSync(join(work, 'HilbertRaum-1.2.3-mac-arm64.app.zip'), '')
    writeFileSync(join(root, 'step.sh'), steps.find((s) => /\bunzip -tqq\b/.test(s.run ?? ''))!.run!)
    // `bash -e <file>` is how a runner starts a step without a shell:. The stand-ins go first on PATH inside bash: Git Bash
    // puts its own folder, which has an unzip, before the PATH it is given.
    const r = spawnSync('bash', ['-c', 'PATH="$(cd "$1" && pwd):$PATH"; exec bash -e "$2"', 'step', stubs, join(root, 'step.sh')], {
      cwd: work,
      encoding: 'utf8',
      timeout: hangBudgetMs(10_000),
      env: { ...process.env, RUNNER_TEMP: temp, DITTO_FAULT: fault }
    })
    expect(r.status, outputOf(r)).toBe(status)
    expect(outputOf(r)).toMatch(says)
  })
})

// App-update W-17 (T6.4a, L1-m-7; docs/app-updates.md §5.10, "The build-date step"): a build whose tree has tracked
// changes embeds no release date, and the key check's step then fails with date-not-found. So each build leg prints git's
// own list of tracked changes directly before its first build, where the log shows why (a step between the two could
// change a tracked file the print never saw; T6.4a review B m-7). A plain command step: no npx (#1067, #1068),
// no if:, nothing that could stop the leg on its own. The order is read here on every PR, since a workflow change first
// runs at a dispatch or a tag.
describe("release.yml's three build legs print their tracked changes before the build (app-update W-17)", () => {
  interface Step {
    run?: string
    uses?: string
  }
  const STATUS = 'git status --porcelain --untracked-files=no'
  const jobs = (parseYaml(repoText('.github', 'workflows', 'release.yml')) as { jobs: Record<string, { steps: Step[] }> }).jobs

  it.each(['build-win', 'build-mac', 'build-linux'])('%s prints them once, after the checkout, before every electron-vite build and directly before the first', (job) => {
    const steps = jobs[job]!.steps
    const found = steps.filter((s) => s.run === STATUS)
    expect(found, `${job} has one step that runs exactly ${STATUS}`).toHaveLength(1)
    const at = steps.indexOf(found[0]!)
    expect(Object.keys(found[0]!).sort(), 'the step is a name and the command, nothing else').toEqual(['name', 'run'])
    const checkoutAt = steps.findIndex((s) => (s.uses ?? '').startsWith('actions/checkout@'))
    const builds = steps.map((s, i) => (/\bnpm run (?:build|package)\b/.test(s.run ?? '') ? i : -1)).filter((i) => i >= 0)
    expect(builds.length, `${job} builds`).toBeGreaterThan(0)
    expect({ afterCheckout: at > checkoutAt && checkoutAt >= 0, beforeEveryBuild: builds.every((i) => at < i), directlyBeforeTheFirstBuild: builds[0] === at + 1 }).toEqual({
      afterCheckout: true,
      beforeEveryBuild: true,
      directlyBeforeTheFirstBuild: true
    })
  })
})

// App-update T5.5 (docs/app-updates.md §2.4, §5.10, §9.3 step 1; plan W-23, W-60, PA-54, G-27, G-35 (a)): release.yml's
// release side. release.yml has no PR run (a change first runs at a dispatch or a tag), so its wiring is read here on
// every PR:
// - every job runs on a pinned runner label, never a `-latest` one (W-60: a Kit tag stays rebuildable on the OS release
//   it was built on; the tools inside an image still move);
// - the `payload` job: after the three build legs, with no tag test (a dispatch reaches it: T5.8's dry run reads its
//   payload), read access only, a full checkout (every `v*` tag for make-payload's case-only twin; never sparse: a sparse
//   checkout's left-out files are skip-worktree entries, which make-payload refuses), the pinned Node, the owned-hash table's
//   check (app-update T8.2, F-29: `owned-hashes.mjs --check` needs that full history), `npm ci` (the yaml
//   package), the three legs' apps in one folder under their canonical names, then make-payload with the committed inputs
//   file and, until P7, the fixture apply scripts; the tag-gated release job takes the payload into dist before
//   SHA256SUMS.txt, as hilbertraum-release-payload.json (the signer's `--payload`);
// - build-linux's llama.cpp zip, the Linux twin of the win and mac zips (the Vulkan default; fetch-runtime unchanged);
// - each engine zip's size in bytes in its leg's log (G-27's trend);
// - the SBOM in build-linux after its last build: the pinned npm only for `npm sbom`, the lockfile left as it is, plus
//   hand-written components for Electron as shipped and the engine pins; an asset of its own, never in the signed payload;
// - the draft's fixed file list and notes name every new asset; `prerelease: true` stays (G-11 (a));
// - the actions, their pinned commits and versions (W-60's rebuild inputs, #1065): T5.5 added none.
describe("release.yml's release side: pinned labels, the payload job, the Linux zip, engine sizes, the SBOM (app-update T5.5)", () => {
  interface Step {
    name?: string
    run?: string
    uses?: string
    shell?: string
    with?: Record<string, unknown>
    env?: Record<string, unknown>
    if?: unknown
    'continue-on-error'?: unknown
  }
  interface Job {
    steps?: Step[]
    needs?: string | string[]
    if?: unknown
    'runs-on'?: unknown
    permissions?: unknown
    defaults?: unknown
    env?: unknown
    'continue-on-error'?: unknown
  }
  const workflowText = repoText('.github', 'workflows', 'release.yml')
  const jobs = (parseYaml(workflowText) as { jobs: Record<string, Job> }).jobs
  const stepsOf = (job: string): Step[] => jobs[job]?.steps ?? []
  /** A step's shell lines as written, trimmed, without blank lines and comments. */
  const codeLines = (step: Step | undefined): string[] =>
    (step?.run ?? '')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l !== '' && !l.startsWith('#'))
  const LEGS = ['build-win', 'build-mac', 'build-linux']
  const PAYLOAD_FILE = 'hilbertraum-release-payload.json'
  const SBOM_FILE = 'hilbertraum-release-sbom.cdx.json'
  const KEY_CHECK = 'tests/unit/updates-bundle-check.test.ts'
  const NO_SECRET = /secrets\.|github\.token/
  /** One exact Node 24 release; the row on the pinned Node holds every job to the same one (#1077). */
  const EXACT_NODE = /^24\.\d+\.\d+$/
  /** The release job's draft step, the one step that creates a release. */
  const draftStep = (): Step | undefined => stepsOf('release').find((s) => (s.uses ?? '').startsWith('softprops/action-gh-release@'))
  const draftFiles = (): string[] =>
    String(draftStep()?.with?.files ?? '')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l !== '')
  /** Every artifact a job of the workflow uploads: the job, the artifact's name and the file name its path ends in. */
  const uploads = (): Array<{ job: string; name: unknown; file: string }> =>
    Object.entries(jobs).flatMap(([job, j]) =>
      (j.steps ?? [])
        .filter((s) => (s.uses ?? '').startsWith('actions/upload-artifact@'))
        .map((s) => ({ job, name: s.with?.name, file: String(s.with?.path ?? '').split('/').pop() ?? '' }))
    )
  const without = (uses: string | undefined): string | undefined => uses?.replace(/@.*$/, '')
  const PAYLOAD_LINE = `node scripts/release/make-payload.mjs --checkout . --artifacts "$RUNNER_TEMP/apps" --apply launchers/apply --inputs scripts/release/payload-inputs.json --out "$RUNNER_TEMP/payload/${PAYLOAD_FILE}"`

  it('every job runs on a pinned runner label: windows-2025, macos-15 (as ci.yml), ubuntu-24.04 (W-60)', () => {
    expect(Object.fromEntries(Object.entries(jobs).map(([name, job]) => [name, job['runs-on']]))).toEqual({
      'test-win': 'windows-2025',
      'build-win': 'windows-2025',
      'build-mac': 'macos-15',
      'build-linux': 'ubuntu-24.04',
      payload: 'ubuntu-24.04',
      release: 'ubuntu-24.04'
    })
  })

  // #1077: with a major alone, setup-node takes the newest 24.x each runner holds, so two legs of one release could build
  // with two versions while the toolchain archive keeps one. A leg with no setup-node step would build with whatever Node
  // its image starts with. The walk builds the apps it walks, with the release's version.
  it('every job of release.yml that builds, tests or writes the payload sets up one and the same exact Node, and so does the update walk (#1077)', () => {
    const nodesOf = (file: string): Array<[string, unknown]> =>
      Object.entries((parseYaml(repoText('.github', 'workflows', file)) as { jobs: Record<string, Job> }).jobs).flatMap(([job, j]) =>
        (j.steps ?? []).filter((s) => without(s.uses) === 'actions/setup-node').map((s): [string, unknown] => [job, s.with?.['node-version']])
      )
    const release = nodesOf('release.yml')
    const walk = nodesOf('update-walk.yml')
    expect(release.map(([job]) => job)).toEqual(['test-win', ...LEGS, 'payload'])
    expect(walk.length).toBeGreaterThan(0)
    const node = release[0]![1]
    expect(node).toEqual(expect.stringMatching(EXACT_NODE))
    expect([...release, ...walk].filter(([, version]) => version !== node), `every one is ${String(node)}`).toEqual([])
  })

  it('the payload job: after the three build legs, no tag test, read access only, a full checkout, Node 24, the owned-hash check and npm ci, the three apps in one folder, then make-payload', () => {
    const job = jobs.payload
    expect(job, 'release.yml has a payload job').toBeDefined()
    expect([job!.needs].flat().sort()).toEqual([...LEGS].sort())
    // No `if:`: a dispatch reaches it (the release job alone is tag-gated). Read access only; nothing that lets it pass red.
    expect({ if: job!.if, permissions: job!.permissions, defaults: job!.defaults, env: job!.env, 'continue-on-error': job!['continue-on-error'] }).toEqual({
      if: undefined,
      permissions: { contents: 'read' },
      defaults: undefined,
      env: undefined,
      'continue-on-error': undefined
    })
    // The steps as written, in order. The checkout is the release commit's, full (`fetch-depth: 0` brings every tag; no
    // sparse-checkout or filter key), its token not left in .git/config for the later steps.
    const steps = stepsOf('payload')
    expect(steps.map((s) => (s.uses !== undefined ? { uses: without(s.uses), with: s.with } : { run: codeLines(s) }))).toEqual([
      { uses: 'actions/checkout', with: { 'fetch-depth': 0, 'persist-credentials': false } },
      { uses: 'actions/setup-node', with: { 'node-version': expect.stringMatching(EXACT_NODE), cache: 'npm' } },
      // T8.2 (record §6.3 "Its build"): the committed owned-hash table checked against the full history.
      { run: ['node --no-warnings scripts/release/owned-hashes.mjs --check'] },
      { run: ['npm ci'] },
      ...['win-portable', 'mac-app', 'linux-appimage'].map((name) => ({ uses: 'actions/download-artifact', with: { name, path: '${{ runner.temp }}/apps' } })),
      { run: ['git status --porcelain --untracked-files=no'] },
      { run: ['set -euo pipefail', 'mkdir "$RUNNER_TEMP/payload"', PAYLOAD_LINE] },
      { uses: 'actions/upload-artifact', with: { name: 'hilbertraum-release-payload', path: `\${{ runner.temp }}/payload/${PAYLOAD_FILE}`, 'if-no-files-found': 'error' } }
    ])
    expect(steps.filter((s) => s.if !== undefined || s['continue-on-error'] !== undefined || s.env !== undefined)).toEqual([])
    expect(JSON.stringify(job), 'no secret and no token reaches the payload job').not.toMatch(NO_SECRET)
    // The three downloads are the legs' apps, each uploaded under its canonical name (make-payload finds them by name).
    for (const [artifact, leg, platform] of [
      ['win-portable', 'build-win', 'win-x64'],
      ['mac-app', 'build-mac', 'mac-arm64'],
      ['linux-appimage', 'build-linux', 'linux-x64']
    ] as const) {
      const found = uploads().filter((u) => u.name === artifact)
      expect(found.map((u) => u.job), artifact).toEqual([leg])
      expect(globToRegExp(found[0]!.file).test(KIT_PLATFORM_SPECS[platform].artifact('9.9.9')), `${found[0]!.file} names the ${platform} app`).toBe(true)
    }
    // What the command line names from the checkout is there: the tool, the inputs file, the apply scripts every update
    // file carries (P7's launchers/apply/; T7.13 retired T5.4's fixture stand-ins).
    for (const rel of ['scripts/release/make-payload.mjs', 'scripts/release/payload-inputs.json', 'launchers/apply/apply.cmd', 'launchers/apply/apply.sh', 'scripts/release/owned-hashes.mjs']) {
      expect(existsSync(join(REPO_ROOT, ...rel.split('/'))), rel).toBe(true)
    }
  })

  it('the release job waits for the payload job and takes its payload into dist before SHA256SUMS.txt, as hilbertraum-release-payload.json', () => {
    expect([jobs.release?.needs].flat().sort()).toEqual([...LEGS, 'payload'].sort())
    const steps = stepsOf('release')
    const downloads = steps.filter((s) => (s.uses ?? '').startsWith('actions/download-artifact@'))
    // Every artifact of the run but the build legs' electron-builder caches, each by its name into dist: the payload
    // job's among them. T5.7 M-4: the caches are archive-toolchain's inputs, never the draft's, and their folders would
    // reach dist and SHA256SUMS.txt (_Was:_ one download of every artifact, merged: { path: 'dist', 'merge-multiple': true }).
    const caches = uploads().filter((u) => String(u.name).startsWith('electron-builder-cache-')).map((u) => String(u.name))
    expect(caches.sort()).toEqual(['electron-builder-cache-linux', 'electron-builder-cache-mac', 'electron-builder-cache-win'])
    const wanted = uploads().filter((u) => !caches.includes(String(u.name))).map((u) => String(u.name))
    expect(downloads.map((s) => s.with).sort((a, b) => String(a?.name).localeCompare(String(b?.name)))).toEqual([...wanted].sort().map((name) => ({ name, path: 'dist' })))
    expect(wanted).toContain('hilbertraum-release-payload')
    const lastDownloadAt = downloads.length === 0 ? -1 : steps.indexOf(downloads[downloads.length - 1]!)
    const checkAt = steps.findIndex((s) => codeLines(s).includes(`test -f dist/${PAYLOAD_FILE}`))
    const sumsAt = steps.findIndex((s) => (s.run ?? '').includes('sha256sum * > SHA256SUMS.txt'))
    expect({ downloaded: lastDownloadAt >= 0, checkedAfterTheDownloads: checkAt > lastDownloadAt, beforeTheChecksums: sumsAt > checkAt }).toEqual({
      downloaded: true,
      checkedAfterTheDownloads: true,
      beforeTheChecksums: true
    })
    expect(uploads().filter((u) => u.job === 'payload')).toEqual([{ job: 'payload', name: 'hilbertraum-release-payload', file: PAYLOAD_FILE }])
    expect(draftFiles()).toContain(`dist/${PAYLOAD_FILE}`)
  })

  it('build-linux fetches the pinned Linux llama.cpp build (the Vulkan default) after its key check, zips it as the mac leg does and uploads it', () => {
    const steps = stepsOf('build-linux')
    const keyAt = steps.findIndex((s) => (s.run ?? '').includes(KEY_CHECK))
    const fetchAt = steps.findIndex((s) => (s.run ?? '').includes('scripts/fetch-runtime.sh'))
    const uploadAt = steps.findIndex((s) => s.with?.path === 'llama-runtime-linux-x64.zip')
    // The zip without -y dereferences the archive's library links, so the tree extracts onto exFAT.
    expect(codeLines(steps[fetchAt])).toEqual([
      'set -euo pipefail',
      'STAGE="$RUNNER_TEMP/drive"',
      'mkdir -p "$STAGE"',
      'bash scripts/fetch-runtime.sh --target "$STAGE"',
      '(cd "$STAGE/runtime/llama.cpp" && zip -r "$GITHUB_WORKSPACE/llama-runtime-linux-x64.zip" linux)'
    ])
    expect(steps[uploadAt]?.with).toEqual({ name: 'linux-runtime', path: 'llama-runtime-linux-x64.zip', 'if-no-files-found': 'error' })
    expect({ afterTheKeyCheck: keyAt >= 0 && fetchAt > keyAt, uploadAfterTheZip: uploadAt > fetchAt }).toEqual({ afterTheKeyCheck: true, uploadAfterTheZip: true })
    expect(JSON.stringify(steps.slice(keyAt + 1)), 'no secret and no token reaches the steps after the key check').not.toMatch(NO_SECRET)
    // fetch-runtime takes the yaml's first linux/x64 build: the Vulkan build, extracted into the folder the zip takes.
    const linux = (validateRuntimeSources(parseYaml(repoText('model-manifests', 'runtime-sources.yaml'))).sources?.builds ?? []).find((b) => b.os === 'linux' && b.arch === 'x64')
    expect({ backend: linux?.backend, extractTo: linux?.extractTo }).toEqual({ backend: 'vulkan', extractTo: 'runtime/llama.cpp/linux' })
    expect(draftFiles()).toContain('dist/llama-runtime-linux-x64.zip')
  })

  // Run 52029623408 stopped here: the .sh unpacks a zip with `unzip`, and the Windows runner's new Git had none
  // (actions/runner-images#15504). The .ps1 needs nothing but Windows.
  it('build-win fetches the pinned Windows llama.cpp build with the PowerShell script, zips it and uploads it', () => {
    const steps = stepsOf('build-win')
    const fetchAt = steps.findIndex((s) => (s.run ?? '').includes('fetch-runtime'))
    expect(steps[fetchAt]?.shell).toBe('powershell')
    expect(codeLines(steps[fetchAt])).toEqual([
      "$ErrorActionPreference = 'Stop'",
      "$stage = Join-Path $env:RUNNER_TEMP 'drive'",
      'New-Item -ItemType Directory -Force -Path $stage | Out-Null',
      '& .\\scripts\\fetch-runtime.ps1 -Target $stage',
      'if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }'
    ])
    // The next step zips the tree the script extracts into.
    const win = (validateRuntimeSources(parseYaml(repoText('model-manifests', 'runtime-sources.yaml'))).sources?.builds ?? []).find((b) => b.os === 'win' && b.arch === 'x64')
    expect({ backend: win?.backend, extractTo: win?.extractTo }).toEqual({ backend: 'vulkan', extractTo: 'runtime/llama.cpp/win' })
    expect(codeLines(steps[fetchAt + 1]).join('\n')).toContain('-Path "$env:RUNNER_TEMP\\drive\\runtime\\llama.cpp\\win"')
    expect(steps.findIndex((s) => s.with?.path === 'llama-runtime-win-x64.zip')).toBeGreaterThan(fetchAt + 1)
  })

  // G-27's trend: each engine zip's size in bytes, in its leg's log (the record's ledger takes it from there).
  const SIZE_LINES = ['set -euo pipefail', `for zip in llama-runtime-*.zip; do echo "$zip: $(wc -c < "$zip" | tr -d ' ') bytes"; done`]
  it.each([
    ['build-win', 'llama-runtime-win-x64.zip'],
    ['build-mac', 'llama-runtime-mac-arm64.zip'],
    ['build-linux', 'llama-runtime-linux-x64.zip']
  ])("%s prints the size in bytes of %s in its log, after the zip and before the zip's upload (G-27)", (job, zip) => {
    const steps = stepsOf(job)
    const found = steps.filter((s) => JSON.stringify(codeLines(s)) === JSON.stringify(SIZE_LINES))
    expect(found, `${job} has one step that prints the engine zip's size`).toHaveLength(1)
    expect({ shell: found[0]!.shell, if: found[0]!.if }).toEqual({ shell: 'bash', if: undefined })
    const at = steps.indexOf(found[0]!)
    const madeAt = steps.findIndex((s) => (s.run ?? '').includes(zip))
    const uploadAt = steps.findIndex((s) => s.with?.path === zip)
    expect({ afterTheZip: madeAt >= 0 && at > madeAt, beforeTheUpload: uploadAt > at }).toEqual({ afterTheZip: true, beforeTheUpload: true })
  })

  const SBOM_LINE = 'npm sbom --package-lock-only --sbom-format cyclonedx > "$RUNNER_TEMP/sbom/npm-sbom.cdx.json"'
  /** build-linux's SBOM step: the one step of the workflow that installs an npm globally. */
  const sbomStep = (): Step | undefined => stepsOf('build-linux').find((s) => /\bnpm install -g\b/.test(s.run ?? ''))

  it('build-linux writes the SBOM after its last build: the pinned npm only for npm sbom, the lockfile left as it is, the output outside the tree, an asset of its own', () => {
    const installs = Object.entries(jobs).flatMap(([job, j]) =>
      (j.steps ?? []).flatMap((s) => codeLines(s).filter((l) => /\bnpm install -g\b/.test(l)).map((line) => ({ job, line })))
    )
    // The release's own installs (npm ci) run with the bundled npm; the pin is ci.yml's.
    expect(installs).toEqual([{ job: 'build-linux', line: 'npm install -g npm@11.6.2' }])
    expect(repoText('.github', 'workflows', 'ci.yml')).toContain('npm install -g npm@11.6.2')
    const steps = stepsOf('build-linux')
    const step = sbomStep()!
    const at = steps.indexOf(step)
    const lines = codeLines(step)
    // npm runs three times in the step, in this order, and never again in the leg; the lockfile is checked unchanged
    // right after `npm sbom` (it reads the lockfile alone).
    expect(lines.filter((l) => /^np[mx] /.test(l))).toEqual(['npm install -g npm@11.6.2', 'npm -v', SBOM_LINE])
    expect(lines.indexOf('npm install -g npm@11.6.2')).toBeLessThan(lines.indexOf(SBOM_LINE))
    expect(lines[lines.indexOf(SBOM_LINE) + 1]).toBe('git diff --exit-code -- package-lock.json')
    const builds = steps.map((s, i) => (/\bnpm run (?:build|package)\b/.test(s.run ?? '') ? i : -1)).filter((i) => i >= 0)
    const keyAt = steps.findIndex((s) => (s.run ?? '').includes(KEY_CHECK))
    expect({ afterEveryBuild: builds.length > 0 && builds.every((i) => i < at), afterTheKeyCheck: keyAt >= 0 && at > keyAt }).toEqual({ afterEveryBuild: true, afterTheKeyCheck: true })
    // What follows is the SBOM's upload alone: nothing else runs under the pinned npm.
    expect(steps.slice(at + 1).map((s) => ({ uses: without(s.uses), with: s.with, run: s.run }))).toEqual([
      { uses: 'actions/upload-artifact', with: { name: 'release-sbom', path: `\${{ runner.temp }}/sbom/${SBOM_FILE}`, 'if-no-files-found': 'error' }, run: undefined }
    ])
    expect({ if: step.if, 'continue-on-error': step['continue-on-error'], env: step.env }).toEqual({ if: undefined, 'continue-on-error': undefined, env: undefined })
    // Not in the signed payload: the payload job downloads the three apps alone (the row above), never the SBOM.
    expect(stepsOf('payload').filter((s) => s.with?.name === 'release-sbom')).toEqual([])
    expect(draftFiles()).toContain(`dist/${SBOM_FILE}`)
  })

  // The script loads the app's validator through trust-core.mjs (type stripping: Node 22.18 or later; the leg runs Node 24).
  it.skipIf(!process.features.typescript)("the SBOM step's script keeps npm's components and adds Electron as shipped and every engine build runtime-sources.yaml pins", () => {
    const step = sbomStep()
    expect(step, 'build-linux has the SBOM step').toBeDefined()
    // The step's components script, as bash hands it to node: the single-quoted text after `node --input-type=module -e`.
    const script = /node --input-type=module -e '([^']*)'/.exec(step!.run ?? '')?.[1]
    expect(script, 'one node --input-type=module -e script in single quotes').toBeDefined()
    const temp = mkdtempSync(join(tmpdir(), 'hilbertraum-packaging-sbom-'))
    mkdirSync(join(temp, 'sbom'))
    const npmComponent = { 'bom-ref': 'left-pad@1.3.0', type: 'library', name: 'left-pad', version: '1.3.0' }
    writeFileSync(join(temp, 'sbom', 'npm-sbom.cdx.json'), JSON.stringify({ bomFormat: 'CycloneDX', specVersion: '1.5', version: 1, components: [npmComponent] }))
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script!], { cwd: REPO_ROOT, env: { ...process.env, RUNNER_TEMP: temp }, encoding: 'utf8', windowsHide: true })
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0)
    interface Component {
      type: string
      'bom-ref': string
      name: string
      version: string
      hashes?: Array<{ alg: string; content: string }>
      externalReferences?: Array<{ type: string; url: string }>
    }
    const bom = JSON.parse(readFileSync(join(temp, 'sbom', SBOM_FILE), 'utf8')) as { bomFormat: string; components: Component[] }
    expect(bom.bomFormat).toBe('CycloneDX')
    expect(bom.components[0]).toEqual(npmComponent)
    const shape = (c: Component): string => `${c.name} ${c.version} ${(c.hashes ?? []).map((h) => `${h.alg}:${h.content}`).join(',')} ${(c.externalReferences ?? []).map((e) => `${e.type}:${e.url}`).join(',')}`
    // Electron as shipped: electron-builder.yml's electronVersion (the runtime the three apps carry), each system's
    // upstream archive with the SHA-256 the lockfile-pinned electron package's checksums.json lists.
    const electron = String(builderConfig().electronVersion)
    const sums = JSON.parse(readFileSync(join(REPO_ROOT, 'node_modules', 'electron', 'checksums.json'), 'utf8')) as Record<string, string>
    expect(bom.components.filter((c) => c.name === 'electron').map(shape)).toEqual(
      ['win32-x64', 'darwin-arm64', 'linux-x64'].map((platform) => {
        const file = `electron-v${electron}-${platform}.zip`
        return `electron ${electron} SHA-256:${sums[file]} distribution:https://github.com/electron/electron/releases/download/v${electron}/${file}`
      })
    )
    // The engine pins: every build of every engine family, as the app's validator reads the yaml (since T5.14 the macOS
    // and Linux voice engines and kiwix-tools archives at their engines-1 addresses, every llama.cpp archive at
    // upstream's; the project-signed Windows ones are T5.14b's).
    const families = validateRuntimeSources(parseYaml(repoText('model-manifests', 'runtime-sources.yaml'))).families ?? {}
    const pinned = Object.entries(families).flatMap(([family, pins]) =>
      pins === undefined ? [] : pins.builds.map((b) => `${family} ${pins.version} SHA-256:${b.sha256} distribution:${b.url}`)
    )
    expect(pinned.length).toBeGreaterThan(5)
    expect(bom.components.filter((c) => c.type === 'application').map(shape).sort()).toEqual(pinned.sort())
    expect(bom.components).toHaveLength(1 + 3 + pinned.length)
    expect(new Set(bom.components.map((c) => c['bom-ref'])).size, 'every bom-ref is unique').toBe(bom.components.length)
  })

  it('the draft names every new asset in its fixed file list and in its notes, and stays a pre-release draft (G-11 (a))', () => {
    expect(draftFiles()).toEqual([
      'dist/HilbertRaum-*',
      'dist/llama-runtime-mac-arm64.zip',
      'dist/llama-runtime-win-x64.zip',
      'dist/llama-runtime-linux-x64.zip',
      `dist/${PAYLOAD_FILE}`,
      `dist/${SBOM_FILE}`,
      'dist/SHA256SUMS.txt'
    ])
    expect({ draft: draftStep()?.with?.draft, prerelease: draftStep()?.with?.prerelease }).toEqual({ draft: true, prerelease: true })
    // Every listed file but the apps and the checksums is a file an artifact of this run holds.
    const uploaded = uploads().map((u) => `dist/${u.file}`)
    for (const line of draftFiles().filter((l) => l !== 'dist/HilbertRaum-*' && l !== 'dist/SHA256SUMS.txt')) expect(uploaded, line).toContain(line)
    // The notes: NOTES.md's text, written by a node -e script as single-quoted strings joined with `+`.
    const notes = (stepsOf('release').find((s) => (s.run ?? '').includes('Which file do I need?'))?.run ?? '').replace(/'\s*\+\s*'/g, '')
    for (const text of ['the llama-runtime-*.zip files (one each for Windows, macOS and Linux)', PAYLOAD_FILE, SBOM_FILE]) expect(notes, text).toContain(text)
  })

  // T5.7 m-2 (T5.5 S-1, carried point 1): a files: line that matches nothing fails the draft step, so no draft lacks an
  // engine zip, the SBOM or the payload (_Was:_ the action's default: a warning in the log, and the draft made).
  it('the draft step fails on a files: line that matches no file (T5.7 m-2)', () => {
    expect(draftStep()?.with?.fail_on_unmatched_files).toBe(true)
  })

  // T5.7 M-3 (record §9.9: immutable releases are the second lock, T5.6's ritual): the release job runs on a tag push
  // alone (its if:, the W-3 rows above), and its first step ends a second run of a tag whose release is published, as a
  // re-run of the tag's run would be, before the draft step can make that release a draft again and replace its assets.
  // It asks GitHub with the job's own token for "a published release with the specified tag"
  // (GET /repos/{owner}/{repo}/releases/tags/{tag}): 200 for a published one, pre-releases included, and 404 when the tag
  // has none, a draft of it included (that endpoint never returns a draft, so the tag's own draft passes). Every answer
  // but 404, and no answer (curl fails), fails the step: closed.
  it('the release job’s first step refuses a tag whose release is published, with the job’s token, passing on 404 alone (T5.7 M-3)', () => {
    const step = stepsOf('release')[0]
    expect({ name: step?.name, env: step?.env, uses: step?.uses, shell: step?.shell, if: step?.if, 'continue-on-error': step?.['continue-on-error'] }).toEqual({
      name: 'Refuse a tag whose release is published already (app-update T5.7 M-3)',
      env: { GH_TOKEN: '${{ github.token }}' },
      uses: undefined,
      shell: undefined,
      if: undefined,
      'continue-on-error': undefined
    })
    expect(codeLines(step)).toEqual([
      'set -euo pipefail',
      'if [[ ! "$GITHUB_REF_NAME" =~ ^v[0-9A-Za-z.+-]+$ ]]; then echo "::error::the tag $GITHUB_REF_NAME is no release tag v<version>"; exit 1; fi',
      `status=$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' --header "Authorization: Bearer $GH_TOKEN" --header 'Accept: application/vnd.github+json' "$GITHUB_API_URL/repos/$GITHUB_REPOSITORY/releases/tags/$GITHUB_REF_NAME")`,
      'case "$status" in',
      '404) echo "$GITHUB_REF_NAME has no published release: the draft may be written" ;;',
      '200) echo "::error::$GITHUB_REF_NAME has a published release: a second run never changes it (app-update T5.7 M-3)"; exit 1 ;;',
      '*) echo "::error::GitHub answered HTTP $status for the published release of $GITHUB_REF_NAME, not 404 (none): no draft is written"; exit 1 ;;',
      'esac'
    ])
    // The job's token reaches this step and the issues step alone; the step runs before the checkout and the draft.
    expect(stepsOf('release').filter((s) => JSON.stringify(s.env ?? {}).includes('github.token')).map((s) => s.name)).toEqual([step?.name, 'Append issues resolved since last published release'])
    expect(stepsOf('release').indexOf(draftStep()!)).toBeGreaterThan(0)
  })

  // T5.7 M-4 (record §9.9, amended 2026-11-30): each build leg keeps electron-builder's cache in a folder of its own
  // outside the checkout (no tracked file changes before the leg's last build: W-17, the rows above), made before the
  // build so that the tar below always exists. A run artifact keeps neither file modes nor links, so after the leg's last
  // build and its key check the folder is packed into one pax tar (the tar keeps both), and the tar is uploaded as the run
  // artifact electron-builder-cache-<leg>, which archive-toolchain takes per leg. The pack runs in the runner's temporary
  // folder with relative names: GNU tar (Git Bash's on the Windows runner) takes an archive name holding a drive colon
  // for a remote host, and bsdtar (System32's, macOS's) knows no --force-local. 90 days is the longest retention GitHub
  // gives an artifact of a public repository. (_Was:_ the folder itself uploaded, directly after the key check.)
  const CACHE_DIR = '${{ runner.temp }}/electron-builder-cache'
  const MAKE_CACHE = ['mkdir -p "$RUNNER_TEMP/electron-builder-cache"']
  const packLines = (leg: string): string[] => [
    'set -euo pipefail',
    'cd "$RUNNER_TEMP"',
    `tar --format=pax -cf electron-builder-cache-${leg}.tar -C electron-builder-cache .`,
    `tar -tf electron-builder-cache-${leg}.tar > /dev/null`,
    `echo "electron-builder-cache-${leg}.tar: $(wc -c < electron-builder-cache-${leg}.tar | tr -d ' ') bytes"`
  ]
  it.each([
    ['build-win', 'win', 'npm run package:win'],
    ['build-mac', 'mac', 'npm run package'],
    ['build-linux', 'linux', 'npm run package']
  ])('%s makes its electron-builder cache folder before the build, packages with it, packs it into a pax tar directly after its key check and uploads the tar as electron-builder-cache-%s (T5.7 M-4)', (job, leg, packageRun) => {
    const steps = stepsOf(job)
    const builds = steps.map((s, i) => (/\bnpm run (?:build|package)\b/.test(s.run ?? '') ? i : -1)).filter((i) => i >= 0)
    expect(builds.length, `${job} builds`).toBeGreaterThan(0)
    const made = steps.filter((s) => JSON.stringify(codeLines(s)) === JSON.stringify(MAKE_CACHE))
    expect(made, `${job} makes the cache folder once`).toHaveLength(1)
    expect({ shell: made[0]!.shell, if: made[0]!.if, beforeEveryBuild: builds.every((i) => steps.indexOf(made[0]!) < i) }).toEqual({ shell: 'bash', if: undefined, beforeEveryBuild: true })
    const packaged = steps.filter((s) => s.run === packageRun)
    expect(packaged, `${job} runs ${packageRun} once`).toHaveLength(1)
    expect(packaged[0]!.env?.ELECTRON_BUILDER_CACHE).toBe(CACHE_DIR)
    expect(steps.filter((s) => s.env?.ELECTRON_BUILDER_CACHE !== undefined).map((s) => s.env?.ELECTRON_BUILDER_CACHE)).toEqual([CACHE_DIR])
    const keyAt = steps.findIndex((s) => (s.run ?? '').includes(KEY_CHECK))
    expect(keyAt >= 0 && builds.every((i) => i < keyAt), `${job}'s key check follows every build`).toBe(true)
    const pack = steps[keyAt + 1]
    expect({ name: pack?.name, shell: pack?.shell, if: pack?.if, 'continue-on-error': pack?.['continue-on-error'], code: codeLines(pack) }).toEqual({
      name: 'Pack the electron-builder cache (app-update T5.7 M-4)',
      shell: 'bash',
      if: undefined,
      'continue-on-error': undefined,
      code: packLines(leg)
    })
    const upload = steps[keyAt + 2]
    expect(upload?.uses).toBe(RELEASE_ACTIONS.find((a) => a.startsWith('actions/upload-artifact@'))?.split(' ')[0])
    expect(upload?.with).toEqual({ name: `electron-builder-cache-${leg}`, path: `\${{ runner.temp }}/electron-builder-cache-${leg}.tar`, 'if-no-files-found': 'error', 'retention-days': 90 })
    expect({ if: upload?.if, 'continue-on-error': upload?.['continue-on-error'] }).toEqual({ if: undefined, 'continue-on-error': undefined })
    expect(uploads().filter((u) => u.name === `electron-builder-cache-${leg}`).map((u) => u.job), `electron-builder-cache-${leg} is uploaded once, by ${job}`).toEqual([job])
  })

  // W-60's rebuild inputs (#1065; T5.12 archives them): the actions release.yml uses, each at its pinned commit with the
  // version that commit is (a commit moved without its comment, or the other way round, fails). T5.5 added none. Since
  // #1065 each is a release that runs on Node 24.
  const RELEASE_ACTIONS = [
    'actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09 # v5.1.0',
    'actions/download-artifact@37930b1c2abaa49bbe596cd826c3c89aef350131 # v7.0.0',
    'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6.5.0',
    'actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f # v6.0.0',
    'softprops/action-gh-release@76df9a0d4636bcedaa4271df5a97749b18adabf5 # v3.0.6'
  ]
  /** A workflow text's `uses:` lines, from the action's name on: the commit and the comment behind it. */
  const usesLines = (text: string): string[] =>
    text
      .split('\n')
      .filter((l) => /^\s*(?:- )?uses:/.test(l))
      .map((l) => l.trim().replace(/^(?:- )?uses: /, ''))
  it('uses only the five actions it used before T5.5, each at its pinned commit with its version comment (W-60; #1065)', () => {
    const used = [...new Set(Object.values(jobs).flatMap((j) => (j.steps ?? []).flatMap((s) => (s.uses === undefined ? [] : [s.uses]))))].sort()
    expect(used).toEqual(RELEASE_ACTIONS.map((a) => a.split(' ')[0]))
    const lines = usesLines(workflowText)
    expect(lines.length).toBeGreaterThan(10)
    expect([...new Set(lines)].sort()).toEqual(RELEASE_ACTIONS)
  })

  // #1065: an action moves in every workflow at once. update-walk.yml's and voice-engines.yml's own test files hold their
  // pins to release.yml's; nothing else reads ci.yml's. cla.yml's one action is no other workflow's: its repository is
  // archived and has no release that runs on Node 24. The cache: since its v5, setup-node restores and saves an npm cache
  // by default when the root package.json's packageManager names npm, as ours does, so a step that says nothing would give
  // one to a job meant to run without (the walk, the engine files). Each setup-node step says which it wants.
  it('every workflow pins its actions by commit and version, those release.yml uses at its pins, and each setup-node step says whether it caches npm (#1065)', () => {
    const pins = new Map(RELEASE_ACTIONS.map((a) => [a.split('@')[0], a]))
    const files = filesUnder(join(REPO_ROOT, '.github', 'workflows'), /\.ya?ml$/)
    const wrong: string[] = []
    let setups = 0
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      const name = relative(REPO_ROOT, file).split(sep).join('/')
      const steps = Object.values((parseYaml(text) as { jobs: Record<string, Job> }).jobs).flatMap((j) => j.steps ?? [])
      const lines = usesLines(text)
      expect(lines, `${name}: every step that uses an action does it on a line of its own`).toHaveLength(steps.filter((s) => s.uses !== undefined).length)
      for (const line of lines) {
        const pin = pins.get(line.split('@')[0]) ?? line
        if (line !== pin || !/@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(line)) wrong.push(`${name}: ${line}`)
      }
      for (const step of steps.filter((s) => without(s.uses) === 'actions/setup-node')) {
        setups++
        if ((step.with?.cache === 'npm') === (step.with?.['package-manager-cache'] === false)) wrong.push(`${name}: setup-node with ${JSON.stringify(step.with)}`)
      }
    }
    expect(setups, 'the scan found the setup-node steps').toBeGreaterThan(10)
    expect(wrong).toEqual([])
  })

  // The committed inputs file (record §2.4; T5.1 Q1): the owner's decisions make-payload reads, at the path the payload
  // job and the signer's rebuild (T5.2) pass. Release 1's holds `engine_min` alone, each family's own pin (G-35 (a));
  // the release bump PR adds `summary`, `requires` and `min_upgrade_from` (the ritual, T5.6). The row runs make-payload
  // as the payload job does, with the inputs file and the apply folder its command line names, over a throw-away checkout
  // of a release commit (never this checkout, which may hold changes) with this tree's app package file, engine pins and
  // start files. Once a later release pins a newer engine, engine_min stays at release 1's pins (check-draft's bound,
  // T5.3) and this expectation changes with it.
  it.skipIf(!process.features.typescript)("make-payload takes the committed inputs file and the apply folder the payload job names; engine_min is release 1's own pin of every family (G-35 (a))", () => {
    const line = stepsOf('payload')
      .flatMap((s) => codeLines(s))
      .find((l) => l.startsWith('node scripts/release/make-payload.mjs '))
    expect(line, 'the payload job runs make-payload').toBeDefined()
    const words = line!.split(' ')
    const fromRepo = (flag: string): string => join(REPO_ROOT, ...(words[words.indexOf(flag) + 1] ?? '').split('/'))
    const root = mkdtempSync(join(tmpdir(), 'hilbertraum-packaging-payload-'))
    const checkout = join(root, 'checkout')
    const put = (rel: string, bytes: Buffer | string): void => {
      const file = join(checkout, ...rel.split('/'))
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, bytes)
    }
    for (const rel of ['apps/desktop/package.json', 'model-manifests/runtime-sources.yaml']) put(rel, readFileSync(join(REPO_ROOT, ...rel.split('/'))))
    // The start files only: a folder there (P7's launchers/apply/, which make-payload reads through --apply) is no file.
    for (const entry of readdirSync(join(REPO_ROOT, 'launchers'), { withFileTypes: true })) {
      if (entry.isFile()) put(`launchers/${entry.name}`, readFileSync(join(REPO_ROOT, 'launchers', entry.name)))
    }
    // HEAD's tree must hold the build-date step's file (record §5.10); a stand-in, the step's own code is this tree's.
    put('apps/desktop/build-date-plugin.ts', '// a stand-in for the build-date step\n')
    const gitConfig = join(root, 'gitconfig')
    writeFileSync(gitConfig, '')
    const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: '1' }
    for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[name]
    for (const args of [['init', '-q'], ['add', '-A'], ['commit', '-q', '-m', 'the release commit']]) {
      execFileSync('git', ['-c', 'user.name=packaging-test', '-c', 'user.email=packaging-test@example.invalid', '-c', 'core.autocrlf=false', ...args], {
        cwd: checkout,
        env: { ...env, GIT_COMMITTER_DATE: '2027-03-15T10:30:00+01:00', GIT_AUTHOR_DATE: '2027-03-15T10:30:00+01:00' },
        stdio: 'ignore'
      })
    }
    // The three apps under their canonical names: stand-in bytes (make-payload hashes them and reads no app).
    const version = (JSON.parse(repoText('apps', 'desktop', 'package.json')) as { version: string }).version
    const artifacts = join(root, 'apps')
    mkdirSync(artifacts)
    for (const platform of ['win-x64', 'mac-arm64', 'linux-x64'] as const) writeFileSync(join(artifacts, KIT_PLATFORM_SPECS[platform].artifact(version)), `a stand-in ${platform} app\n`)
    const out = join(root, PAYLOAD_FILE)
    const r = spawnSync(
      process.execPath,
      [fromRepo('node'), '--checkout', checkout, '--artifacts', artifacts, '--apply', fromRepo('--apply'), '--inputs', fromRepo('--inputs'), '--out', out],
      { encoding: 'utf8', env, windowsHide: true }
    )
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0)
    const payload = JSON.parse(readFileSync(out, 'utf8')) as { engines: Record<string, string>; engine_min: Record<string, string> }
    const families = validateRuntimeSources(parseYaml(repoText('model-manifests', 'runtime-sources.yaml'))).families ?? {}
    expect(Object.keys(payload.engines).sort()).toEqual(Object.keys(families).sort())
    expect(payload.engine_min).toEqual(payload.engines)
  })
})

// App-update F-28 (record docs/app-updates.md §6.2 "The bundled files", T8.1): the packaged app reads its model
// definitions and app skills from itself, and carries the drive files the reconcile (§6.3) and "Go back" (§6.10) write
// from. third-party-notices.test.ts holds the exact list; these rows hold where each entry lands for what reads it.
describe('electron-builder bundles what the app reads from itself, where its readers look (app-update F-28)', () => {
  const resources = (): Array<{ from: string; to: string }> => builderConfig().extraResources as Array<{ from: string; to: string }>

  it('the packaged app resolves its manifests and its app skills to the bundled copies', () => {
    // A resources folder as electron-builder lays one out: each entry's `from` copied to `<resources>/<to>`.
    const packed = mkdtempSync(join(tmpdir(), 'hilbertraum-packaging-resources-'))
    for (const { from, to } of resources()) cpSync(join(DESKTOP_ROOT, from), join(packed, ...to.split('/')), { recursive: true })
    const appPath = join(packed, 'app.asar')
    const manifests = resolveBundledManifestsDir({ isPackaged: true, resourcesPath: packed, appPath })
    expect(manifests).toBe(join(packed, 'model-manifests'))
    expect(discoverModelManifests({ bundled: manifests, overlay: null }).manifests.length).toBeGreaterThan(0)
    const skills = resolveAppSkillsDir({ isPackaged: true, resourcesPath: packed, appPath })
    expect(skills).toBe(join(packed, 'app-skills'))
    // ... and each holds what its reader reads (two swapped `to`s would still resolve).
    const skillFolders = readdirSync(skills as string, { withFileTypes: true }).filter((e) => e.isDirectory())
    expect(skillFolders.length).toBeGreaterThan(0)
    for (const e of skillFolders) expect(existsSync(join(skills as string, e.name, 'SKILL.md')), e.name).toBe(true)
  })

  it('every start file name is bundled under drive-content/ from launchers/, the reconcile\'s source for it', () => {
    for (const name of START_FILE_NAMES) expect(resources(), name).toContainEqual({ from: `../../launchers/${name}`, to: `drive-content/${name}` })
  })

  it('every script of launchers/apply/ is bundled under apply/, for "Go back"', () => {
    const names = readdirSync(join(REPO_ROOT, 'launchers', 'apply'))
    expect(names.length).toBeGreaterThan(0)
    for (const name of names) expect(resources(), name).toContainEqual({ from: `../../launchers/apply/${name}`, to: `apply/${name}` })
  })

  it('each drive-content/ entry is one repo file, under its own name, at the drive root or in docs/', () => {
    const entries = resources().filter((r) => r.to.startsWith('drive-content/'))
    expect(entries.length).toBeGreaterThan(0)
    for (const { from, to } of entries) {
      expect(to, from).toMatch(/^drive-content\/(?:docs\/)?[^/]+$/)
      expect(to.split('/').pop(), from).toBe(from.split('/').pop())
      expect(statSync(join(DESKTOP_ROOT, from)).isFile(), from).toBe(true)
    }
  })

  // App-update F-29 (T8.2; record §6.3 "Its place", "The rule, per path"): the reconcile reads `<resources>/owned-hashes.txt`
  // and, for each path the table marks shipped, its source S in the bundle, which must hold that line's bytes or the path
  // counts as failed on every drive. A resources folder laid out as electron-builder lays one out holds both.
  it('the owned-hash table is bundled as owned-hashes.txt, and each shipped line\u{2019}s source holds its bytes', async () => {
    expect(resources()).toContainEqual({ from: '../../scripts/release/owned-hashes.txt', to: OWNED_HASHES_FILE })
    const packed = mkdtempSync(join(tmpdir(), 'hilbertraum-packaging-owned-'))
    for (const { from, to } of resources()) cpSync(join(DESKTOP_ROOT, from), join(packed, ...to.split('/')), { recursive: true })
    const table = await readOwnedHashTable(NODE_RECONCILE_FS, join(packed, OWNED_HASHES_FILE), process.platform)
    const shipped = (table?.lines ?? []).filter((l) => l.shipped)
    expect(shipped.length, 'a usable table with shipped lines').toBeGreaterThan(30)
    for (const line of shipped) {
      const source = reconcileSourceOf(line.path, { resourcesPath: packed, bundledManifestsDir: join(packed, 'model-manifests') })
      expect(createHash('sha256').update(readFileSync(source)).digest('hex'), line.path).toBe(line.sha256)
    }
  })
})
