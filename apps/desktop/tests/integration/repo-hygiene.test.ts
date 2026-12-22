import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import * as ts from 'typescript'
import { transformWithEsbuild } from 'vite'
import { en, UI_LANGUAGE_CODES } from '../../src/shared/i18n'
import { REGISTRATION_ADDRESS, RELEASES_ADDRESS, SUPPORT_CONTACT, UPDATE_ADDRESS } from '../../src/shared/update-address'
import { guardChildStdio } from '../../src/main/services/runtime/sidecar'
import { supportedExtensions } from '../../src/main/services/ingestion/parsers'
import { ENCRYPTED_DOC_SUFFIX } from '../../src/main/services/workspace-vault'
import { readKeysFile } from '../../src/main/services/updates/bundle-check'
import { compareSemver, parseSemver } from '../../src/main/services/updates/version'
import { tempRoot } from '../helpers/db-fixtures'
import { I18N_DIR, catalogOf } from '../helpers/i18n-catalogs'
import { DESKTOP_ROOT, REPO_ROOT, filesUnder, repoText } from '../helpers/repo-files'

// Issue #49: different npm versions compute the lockfile `peer` flags differently (a
// long-standing npm/Arborist behaviour), so with an unpinned npm every contributor's
// `npm install` rewrote package-lock.json — a permanently dirty lockfile and a broken
// `git pull` loop. The committed lockfile is canonical under the pinned version below;
// installs go through `npm ci` (CI, setup-dev, CONTRIBUTING), which never rewrites it.
describe('repo hygiene — lockfile discipline (issue #49)', () => {
  const rootPkg = JSON.parse(repoText('package.json')) as { packageManager?: string; engines?: Record<string, string> }

  it('pins the npm version the committed lockfile is canonical under', () => {
    // Exact-version corepack pin. If you bump this, regenerate package-lock.json with the
    // new version in the same commit (npm install --package-lock-only) — the pin and the
    // lockfile must stay canonical together.
    expect(rootPkg.packageManager).toMatch(/^npm@\d+\.\d+\.\d+$/)
  })

  it('declares the npm engines floor alongside the node one', () => {
    expect(rootPkg.engines?.node).toBeDefined()
    expect(rootPkg.engines?.npm).toBeDefined()
  })
})

// full-audit 2026-07-11 CODE-24/DOC-12: `analysis/extract.ts` carried a LITERAL NUL byte (a
// hash-domain separator) which made git treat the file as binary — unreviewable text diffs, and
// ripgrep silently skips it (the audit's own greps missed the file). It was rewritten to the
// escape form (byte-identical). This net bans any new literal NUL in source-code files under
// src/**, tests/**, and the repo docs/** so the whole class can't regress: a domain separator or delimiter
// must always be written as an escape. tests/ is included because the class immediately
// recurred there — the CODE-24 fix's own test file shipped with 2 literal NULs in comments,
// caught by review, not by the original src-only net. The extension filter deliberately
// excludes the legitimate BINARY fixtures under tests/ (the .png vision chart, the local-only
// real-data .pdf corpus) — only text/source files must be NUL-free.
// The text-file types both byte nets below cover (the NUL net's comments say why each one joined).
const TEXT_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|json|css|md|html|yml|yaml|txt|sh|ps1|cmd|command)$/

describe('repo hygiene — no literal NUL bytes in source (CODE-24)', () => {
  // `txt` joined the filter with licenses/ (LIC-1, 2026-07-12b): the pinned license
  // texts are inlined verbatim into the generated DRIVE-NOTICES.md, so a stray byte
  // there ships onto every drive. The .txt files under the covered roots are the TWELVE
  // captured-tool-output fixtures in `tests/fixtures/` — a `--list-devices` capture, two chat-SSE
  // timings captures (b9849, and b11146 from #512), the four b9849 load logs added by #329 and the
  // b11146 load log from #512, and the four failing-start tails from #515. They are no longer all
  // plain ASCII (the load logs carry an em dash in their `# … — argv:` header and BPE merge glyphs
  // in the vocab lines, and the b11146 log and one #515 tail keep llama.cpp's ANSI colour codes,
  // 0x1b), but the two nets here are about NUL bytes and a UTF-8 BOM, which none of them has: each was
  // byte-checked when it was added, and both nets still pass over all twelve.
  //
  // AUD-06: `sh|ps1|cmd|command` joined the filter too. Before that, the scripts/ walk below
  // covered only the .mjs files there — the 6 .sh + 8 .ps1 provisioning scripts, which are the
  // ONLY way a fresh machine builds a drive, were unguarded, as were the drive-root launchers
  // (see the launchers/ case below). Both nets share this filter, and the BOM half is the one
  // with teeth for these types: a UTF-8 BOM in front of `#!` breaks shebang recognition, so a
  // BOM'd .sh/.command stops launching with no error a buyer could act on. .ps1/.cmd are kept
  // in the NUL half regardless — a NUL makes git treat the file as binary and ripgrep skip it,
  // which is what let the original class hide.
  const walk = (dir: string): string[] => filesUnder(dir, TEXT_FILE)

  it('holds no 0x00 byte in any src file (git must see them all as text)', () => {
    const offenders = walk(join(DESKTOP_ROOT, 'src')).filter((p) => readFileSync(p).includes(0))
    expect(offenders).toEqual([])
  })

  it('holds no 0x00 byte in any tests source file either', () => {
    const offenders = walk(join(DESKTOP_ROOT, 'tests')).filter((p) =>
      readFileSync(p).includes(0)
    )
    expect(offenders).toEqual([])
  })

  // The class recurred a THIRD time, in docs/: the §47 audit ledger's own CODE-24/DOC-12 row in
  // docs/architecture.md shipped with a literal NUL (the same authoring-tool escape trap), which
  // made every plain grep over that file silently stop mid-file — including the §-anchor
  // retirement legend at its end. Docs are grep-navigated reference material, so they get the
  // same net (the extension filter keeps it to text files).
  it('holds no 0x00 byte in any docs file either', () => {
    const offenders = walk(join(REPO_ROOT, 'docs')).filter((p) =>
      readFileSync(p).includes(0)
    )
    expect(offenders).toEqual([])
  })

  // …and a FOURTH time, in BUILD_STATE.md, while WRITING UP the docs/ recurrence — the journal
  // entry describing the escape trap fell into it. Root-level .md files (BUILD_STATE, CLAUDE,
  // README, …) are scanned non-recursively: the repo root also holds node_modules, which must
  // never be walked.
  it('holds no 0x00 byte in any repo-root markdown file either', () => {
    const offenders = readdirSync(REPO_ROOT, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.md$/.test(e.name))
      .map((e) => join(REPO_ROOT, e.name))
      .filter((p) => readFileSync(p).includes(0))
    expect(offenders).toEqual([])
  })

  // full-audit 2026-07-12 TQ-1: `app-skills/*/SKILL.md` ships to the drive and is PARSED for
  // YAML frontmatter — the exact class where a stray byte breaks the skill silently (a BOM
  // recently broke a skill file's frontmatter detection). `.github/*.md` (the CLA texts) is
  // public-facing. Both trees hold only text files under the extension filter (SKILL.md +
  // example .md + schema .json + workflow .yml since the 2026-07-12b widening below) and
  // neither contains node_modules, so the recursive walk is safe.
  it('holds no 0x00 byte in any app-skills or .github text file either', () => {
    const offenders = [
      ...walk(join(REPO_ROOT, 'app-skills')),
      ...walk(join(REPO_ROOT, '.github'))
    ].filter((p) => readFileSync(p).includes(0))
    expect(offenders).toEqual([])
  })

  // full-audit 2026-07-12b TQ-1: the nets never covered .mjs/.cjs/.mts/.yml/.yaml or the
  // scripts/ trees — yet `scripts/lib/shipped-packages.mjs` is IMPORTED by a CI test (a BOM
  // there breaks the suite with an opaque parse error), `apps/desktop/scripts/*.mjs` are
  // executed by node/electron, and `model-manifests/**/*.yaml` are runtime-parsed by the
  // packaged app. The extension filter above now covers those types; this walks the three
  // missing roots (none contains node_modules).
  it('holds no 0x00 byte in any scripts or model-manifests file either', () => {
    const offenders = [
      ...walk(join(REPO_ROOT, 'scripts')),
      ...walk(join(DESKTOP_ROOT, 'scripts')),
      ...walk(join(REPO_ROOT, 'model-manifests'))
    ].filter((p) => readFileSync(p).includes(0))
    expect(offenders).toEqual([])
  })

  // LIC-1 (full-audit 2026-07-12b): licenses/*.txt are the pinned upstream license texts
  // that generate-drive-notices.mjs inlines verbatim into DRIVE-NOTICES.md (which ships
  // at the root of every prepared drive) — the same byte-trap class as the manifests.
  it('holds no 0x00 byte in any licenses/ file either', () => {
    const offenders = walk(join(REPO_ROOT, 'licenses')).filter((p) =>
      readFileSync(p).includes(0)
    )
    expect(offenders).toEqual([])
  })

  // AUD-06: launchers/ was walked by NEITHER net. Its four files (the .cmd, the .command, the
  // .sh and the READ ME FIRST.txt) are copied VERBATIM onto the root of every commercial drive
  // by the drive-build script — they are the first thing a buyer double-clicks, and nothing
  // downstream re-encodes or validates them. Small tree, no node_modules, so the recursive walk
  // is safe.
  it('holds no 0x00 byte in any drive-root launcher file either', () => {
    const files = walk(join(REPO_ROOT, 'launchers'))
    expect(files.length).toBeGreaterThanOrEqual(4) // the walk really walked (not a moved root)
    expect(files.filter((p) => readFileSync(p).includes(0))).toEqual([])
  })
})

// full-audit 2026-07-12 TQ-1 (BOM half): a UTF-8 BOM is the same authoring-tool byte-trap as
// the literal NUL, with a nastier failure mode for `app-skills/*/SKILL.md` — the frontmatter
// parser looks for `---` at byte 0, so a BOM'd skill file silently stops being a skill. Ban
// the first-3-bytes EF BB BF signature across every root the NUL net covers (same extension
// filter; PowerShell 5.1 writes BOM'd UTF-8 by default on this dev machine, so the class is
// one careless `Out-File` away).
describe('repo hygiene — no UTF-8 BOM in any covered text file (TQ-1)', () => {
  // Same filter as the NUL net above (incl. the LIC-1 `txt` widening for licenses/ and the
  // AUD-06 `sh|ps1|cmd|command` widening — see that net's comment for why shell scripts and
  // the drive-root launchers are the highest-stakes members of this class).
  const walk = (dir: string): string[] => filesUnder(dir, TEXT_FILE)
  const hasBom = (p: string): boolean => {
    const b = readFileSync(p)
    return b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf
  }

  // 2026-07-12b TQ-1: same three extra roots as the NUL net — scripts/ (root + apps/desktop;
  // shipped-packages.mjs is imported by a CI test, the walk-*.mjs are executed) and
  // model-manifests/ (runtime-parsed .yaml). The shared extension filter also gained
  // mjs|cjs|mts|yml|yaml, which pulls the .github workflow .yml files into this net too.
  //
  // AUD-06 added launchers/ (the four files copied verbatim onto every commercial drive's root)
  // and, via the shared filter, the scripts/*.{sh,ps1} that were previously invisible to this
  // walk. This is the net that MATTERS for those types: a UTF-8 BOM sits in front of the `#!`,
  // so the kernel/Finder no longer sees a shebang and the launcher silently stops launching on
  // the buyer's machine — no error message, no log, nothing to bisect. The class is one careless
  // `Out-File` away on any Windows dev box (PowerShell 5.1 writes BOM'd UTF-8 by default).
  it('no src/tests/scripts/launchers/docs/app-skills/.github/model-manifests/root-md file starts with EF BB BF', () => {
    const files = [
      ...walk(join(DESKTOP_ROOT, 'src')),
      ...walk(join(DESKTOP_ROOT, 'tests')),
      ...walk(join(DESKTOP_ROOT, 'scripts')),
      ...walk(join(REPO_ROOT, 'scripts')),
      ...walk(join(REPO_ROOT, 'launchers')), // AUD-06: shipped verbatim to the drive root
      ...walk(join(REPO_ROOT, 'model-manifests')),
      ...walk(join(REPO_ROOT, 'licenses')), // LIC-1: pinned texts inlined into DRIVE-NOTICES.md
      ...walk(join(REPO_ROOT, 'docs')),
      ...walk(join(REPO_ROOT, 'app-skills')),
      ...walk(join(REPO_ROOT, '.github')),
      ...readdirSync(REPO_ROOT, { withFileTypes: true })
        .filter((e) => e.isFile() && /\.md$/.test(e.name))
        .map((e) => join(REPO_ROOT, e.name))
    ]
    expect(files.length).toBeGreaterThan(500) // the walk really walked (not a moved root)
    // AUD-06 sub-assertion: the shebang-bearing shipped artifacts are IN the list above. Without
    // this, a future narrowing of the extension filter (or a moved launchers/ root) would take
    // them back out of the walk and leave the net green over a smaller world.
    const covered = files.map((p) => p.replace(/\\/g, '/'))
    for (const shipped of [
      'launchers/start-hilbertraum.sh',
      'launchers/Start HilbertRaum.command',
      'launchers/Start HilbertRaum.cmd',
      'scripts/prepare-drive.sh',
      'scripts/prepare-drive.ps1'
    ]) {
      expect(covered.some((p) => p.endsWith(shipped)), `${shipped} is inside the BOM walk`).toBe(true)
    }
    expect(files.filter(hasBom)).toEqual([])
  })
})

// full-audit 2026-07-12 DOC-1 (hand-off from the Phase-2 de-linkify): docs/build-log.md is the
// FROZEN archive of retired BUILD_STATE entries, relocated from the repo root — where every
// relative `](target)` used to resolve. Phase 2 de-linkified all 258 relocation-broken links
// (targets → inline code, prose byte-identical); the ONLY live relative link left is the
// header's `../BUILD_STATE.md`. This pins that state: any future retirement pass that pastes
// entries in WITH their links (or a "helpful" re-linkify) fails here instead of publishing a
// wall of dead links. Code spans are stripped first (CommonMark pairing) because the archive
// legitimately holds `](…)` sequences inside inline code — a regex/call-syntax fragment and a
// stray-backtick paragraph that never rendered as links (6 such false positives at Phase 2).
//
// AUD-21 widened the block from that one file to EVERY docs/*.md, because the relocation class
// was only half-closed: the same 2026-07-12 move that de-linkified build-log.md also lifted the
// §4 data contracts verbatim out of BUILD_STATE.md into docs/data-contracts.md, and those kept
// their root-relative `](docs/rag-design.md)` targets — which resolve to `docs/docs/rag-design.md`
// from inside docs/ and never existed (4 dead links, unnoticed until AUD-21). A per-file pin
// can only ever catch the file it names; resolving every relative target on disk closes the class
// for any future verbatim move. Anchors need only their file part to exist; absolute URLs
// (any `scheme:` prefix) and same-page `#anchor` links are out of scope.
describe('repo hygiene — docs/ markdown links resolve (DOC-1 + AUD-21)', () => {
  /** Strip fenced blocks + inline code spans (a run of N backticks closes at the next run of
   *  exactly N; an unclosed run is literal text — the CommonMark rule, which is what makes the
   *  archive's stray-backtick paragraph a non-link). */
  const stripCode = (s: string): string => {
    const noFences = s.replace(/^```[\s\S]*?^```/gm, '')
    let out = ''
    let i = 0
    while (i < noFences.length) {
      if (noFences[i] === '`') {
        let n = 1
        while (noFences[i + n] === '`') n++
        let j = i + n
        let closed = -1
        while (j < noFences.length) {
          if (noFences[j] === '`') {
            let m = 1
            while (noFences[j + m] === '`') m++
            if (m === n) {
              closed = j + m
              break
            }
            j += m
          } else j++
        }
        if (closed === -1) {
          out += noFences.slice(i, i + n)
          i += n
        } else i = closed
      } else {
        out += noFences[i]
        i++
      }
    }
    return out
  }

  /** Every `](target)` in a markdown file that is neither an absolute URL (`scheme:`) nor a
   *  same-page `#anchor` — i.e. everything that must resolve to a real path on disk. */
  const relativeLinkTargets = (file: string): string[] => {
    const text = stripCode(readFileSync(file, 'utf8'))
    const out: string[] = []
    for (const m of text.matchAll(/\[[^\]\n]*\]\(([^()\s]+)\)/g)) {
      const t = m[1]
      if (/^[a-z][a-z0-9+.-]*:/i.test(t) || t.startsWith('#')) continue
      out.push(t)
    }
    return out
  }

  const docsDir = join(REPO_ROOT, 'docs')

  it('the only relative link is the header ../BUILD_STATE.md pointer, and it resolves', () => {
    const buildLog = join(docsDir, 'build-log.md')
    const relativeTargets = relativeLinkTargets(buildLog)
    expect(relativeTargets).toEqual(['../BUILD_STATE.md'])
    for (const t of relativeTargets) {
      expect(existsSync(resolve(dirname(buildLog), t.split('#')[0])), `${t} resolves`).toBe(true)
    }
  })

  // AUD-21: the whole-directory net. A broken doc link is invisible in review (nothing renders
  // the tree) and silently costs the next reader the citation the sentence was written for.
  it('every relative markdown link in docs/*.md resolves on disk (AUD-21)', () => {
    const files = readdirSync(docsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.md'))
      .map((e) => join(docsDir, e.name))
    expect(files.length).toBeGreaterThanOrEqual(15) // the walk really walked (not a moved root)

    const broken: string[] = []
    let checked = 0
    for (const f of files) {
      for (const t of relativeLinkTargets(f)) {
        const filePart = t.split('#')[0]
        if (filePart === '') continue // `](#…)` is already filtered; a bare `](  )` cannot match
        checked++
        if (!existsSync(resolve(dirname(f), filePart)))
          broken.push(`${f.split(/[\\/]/).pop()} → ${t}`)
      }
    }
    // Without this the net would stay green if the link regex ever stopped matching (the same
    // silent-emptiness trap the walk-really-walked assertions above guard).
    expect(checked).toBeGreaterThan(100)
    expect(broken).toEqual([])
  })
})

// BUILD_STATE.md restructure (2026-07-12): the handoff file had grown to 1.48 MB / ~11,200
// lines (272 dated entries + retired handoff sections) — larger than any context window and
// beyond a single Read pass, so its own "read this FIRST" instruction silently failed: a
// fresh session got the newest journal entries and never reached the live §1–§9 sections.
// Closed waves' dated entries now retire verbatim (newest-first) to docs/build-log.md and the
// §4 data contracts live in docs/data-contracts.md; this budget makes the retention rule in
// BUILD_STATE's header mechanical instead of human-remembered. If this test fails, MOVE the
// oldest closed waves' entries to the top of docs/build-log.md — do not raise the numbers.
describe('repo hygiene — BUILD_STATE.md stays a one-pass handoff file (retention budget)', () => {
  /** Split BUILD_STATE into its `## N. …` sections, plus the dated-entry preamble at the top. */
  const sections = (): Map<string, number> => {
    const text = repoText('BUILD_STATE.md')
    const lines = text.split('\n')
    const out = new Map<string, number>()
    let current = 'preamble'
    let count = 0
    for (const line of lines) {
      const m = /^## (\d+)\. /.exec(line)
      if (m) {
        out.set(current, count)
        current = `§${m[1]}`
        count = 0
      }
      count++
    }
    out.set(current, count)
    return out
  }

  it('stays under the whole-file retention budget (archive closed waves to docs/build-log.md)', () => {
    const raw = readFileSync(join(REPO_ROOT, 'BUILD_STATE.md'))
    expect(raw.byteLength).toBeLessThanOrEqual(300 * 1024)
    expect(raw.toString('utf8').split('\n').length).toBeLessThanOrEqual(2000)
  })

  // The 2026-07-12 whole-file cap drained only the DATED ENTRIES, and the dated entries were
  // never what grew: by 2026-08-20 §3 (decisions log) and §5 (next actions) were 1,574 of 1,968
  // lines — 80% — with no drain at all. The visible cost was a section titled "Next actions (do
  // these next)" holding ~540 lines of finished work, and §5 item 14 sitting headed "REMEDIATION
  // IN PROGRESS" for a MONTH while its own closing paragraph recorded the wave complete: the file
  // had grown past the point where anyone re-read it, which is the exact failure the 2026-07-12
  // restructure existed to end. A whole-file cap cannot catch that — it goes red only once the
  // damage is total. Per-section budgets make the pressure land on the section that is actually
  // growing, while it is still cheap to fix.
  //
  // If one of these fails: MOVE, don't raise. A closed round's item collapses to outcome +
  // ledger pointer + genuinely-open residuals, and its narrative goes to docs/build-log.md
  // (verbatim) and to its durable §-record. Item NUMBERS are never renumbered — "§5 item 12"
  // citations are load-bearing.
  const BUDGETS: Record<string, number> = {
    preamble: 200, // header + retention rule + dated entries for CURRENTLY-OPEN waves
    '§1': 30, // status: a pointer, not a phase table
    '§2': 30, // only constraints that change a decision
    '§3': 20, // retired to build-log; stub only
    '§4': 20, // retired to data-contracts; stub only
    '§5': 500, // OPEN work; the one section allowed real size
    '§6': 60,
    '§7': 20,
    '§8': 80, // stub + the still-open 2026-06-13 hardening items
    '§9': 20 // folded into drive-layout.md; stub only
  }

  it('keeps every section inside its own budget (§5 holds OPEN work, not an archive)', () => {
    const actual = sections()
    // The walk really walked — a renamed/removed heading must not silently empty this test.
    expect([...actual.keys()].sort()).toEqual(Object.keys(BUDGETS).sort())

    const over = [...actual.entries()]
      .filter(([name, n]) => n > BUDGETS[name])
      .map(([name, n]) => `${name}: ${n} lines > ${BUDGETS[name]}`)
    expect(over).toEqual([])
  })

  it('§5 does not carry a closed round as a full narrative (the shape the budget protects)', () => {
    const text = repoText('BUILD_STATE.md')
    const s5 = text.slice(text.indexOf('\n## 5. '), text.indexOf('\n## 6. '))
    // A collapsed item is a handful of lines; a pasted wave narrative is dozens. Any item that
    // both declares itself complete AND runs long has been left un-collapsed.
    const items = s5.split(/\n(?=\d+\. \*\*)/).slice(1)
    const bloated = items
      .filter((it) => /ROUND COMPLETE|— CLOSED|REMEDIATION IN PROGRESS/.test(it))
      .filter((it) => it.split('\n').length > 45)
      .map((it) => it.split('\n')[0].slice(0, 60))
    expect(bloated).toEqual([])
  })
})

// AUD-02 structural latch. Every CONTENT-bearing admission check in main must go through the
// shared `workspaceAdmitsWork(workspace)` predicate (`isUnlocked() && !isLocking()`), never a
// bare `workspace.isUnlocked()`. Reason: `isUnlocked()` means only "the workspace DB handle is
// non-null", and that handle is nulled by the very LAST step of a multi-second, AWAITED lock
// teardown (sidecar suspend, in-flight stream settle, doc-task settle, resident-vector purge).
// Every `ipcMain.handle` yields the main thread at each of those awaits, so an invoke landing
// seconds after the user clicked "Lock now" was dispatched and ADMITTED with `isUnlocked()`
// still true — and the admitted work then lazily RESPAWNED the sidecar the teardown had just
// killed, leaving a multi-GB child holding document-derived text alive while the UI reports the
// workspace locked. ~15 IPC modules were converted from the bare check to the predicate.
//
// Why a repo-level text latch rather than a behavioural test: the IPC lock-coverage meta-test
// exercises handlers with a locked stand-in (`workspaceStandIn({ unlocked: false })`), and a BARE
// `isUnlocked()` check satisfies that stand-in exactly as well as the predicate does. A silent drift
// back to the bare form is therefore invisible to every existing behavioural test. This enumerates
// the bare call sites that remain and pins the set.
describe('repo hygiene — bare workspace.isUnlocked() call sites stay allowlisted (AUD-02)', () => {
  const MAIN = join(DESKTOP_ROOT, 'src', 'main')

  const tsFiles = (dir: string): string[] => filesUnder(dir, /\.(ts|tsx|mts)$/)

  /** Drop comment-only lines and any trailing `// …` tail — the conversion left a lot of prose
   *  that legitimately NAMES `isUnlocked()` while explaining why it must not be used. */
  const codeOf = (line: string): string => {
    const t = line.trim()
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return ''
    return line.replace(/\/\/.*$/, '')
  }

  /**
   * The bare call sites that are NOT admission points. Each is a status/lifecycle read: it asks
   * "is the DB readable right now?" to decide whether a *value* can be fetched (or to drive the
   * lock lifecycle itself), and answering "yes" during a teardown costs nothing — no work is
   * started, no sidecar is respawned.
   *
   * ADD AN ENTRY HERE ONLY IF THE NEW SITE IS ALSO A STATUS/LIFECYCLE READ. If the site decides
   * whether to DO work on behalf of the renderer (start a stream, spawn/ensure a sidecar, run a
   * job, write to the workspace), it is an admission point: use `workspaceAdmitsWork(...)`
   * instead and do not extend this list.
   */
  const ALLOWLIST = [
    // Startup language resolution: reads the uiLanguage setting iff the plaintext-dev workspace
    // is already open at boot. Runs before any lock can be in flight.
    'src/main/index.ts :: if (workspace.isUnlocked()) {',
    // `getAppStatus` — the status surface itself. It must stay answerable DURING a teardown
    // (that is how the renderer learns to swap to the lock gate); it starts no work.
    'src/main/ipc/registerCoreIpc.ts :: const unlocked = ctx.workspace.isUnlocked()',
    // Download gate: the *setting* half of `policyAllows ∧ settingAllows`. Reading it while
    // locking is harmless — the handlers that act on the gate admit via the predicate.
    'src/main/ipc/registerDownloadIpc.ts :: const settingAllows = ctx.workspace.isUnlocked() && getSettings(ctx.db).allowNetwork',
    // Engine-download gate: same shape, same reasoning as the model-download gate above.
    'src/main/ipc/registerEngineIpc.ts :: const settingAllows = ctx.workspace.isUnlocked() && getSettings(ctx.db).allowNetwork',
    // The unlock handler's already-open answer (#858): an open workspace gets its state back and
    // the post-unlock steps do NOT run (no unverified audit event, no duplicated log, no restarts).
    // It starts no work, it skips it; `workspaceAdmitsWork` would be false mid-teardown and would
    // run the steps the check exists to skip.
    'src/main/ipc/registerWorkspaceIpc.ts :: if (ctx.workspace.isUnlocked()) return { ok: true, state: ctx.workspace.getState() }',
    // The lock latch's own disarm-on-failure path: it must disarm ONLY while the workspace is
    // genuinely still open. A lock that already closed the DB must KEEP the latch, so the bare
    // check is precisely the intended question here — `workspaceAdmitsWork` would be false
    // mid-teardown and would skip the disarm, stranding the session. The block also re-runs the
    // two eager post-unlock restarts after the disarm (#344), which DO check `workspaceAdmitsWork`.
    'src/main/ipc/registerWorkspaceIpc.ts :: if (ctx.workspace.isUnlocked()) {',
    // `currentPolicyStatus` — the network-ceiling READ behind `getPolicy` and the offline
    // tripwire (#758; it replaced `getPolicy`'s `allowNetworkSetting()` and the startup posture
    // read). Locked ⇒ the setting reads as off (safe default); it reports, it starts no work.
    'src/main/services/policy.ts :: const allowNetwork = src.workspace.isUnlocked() ? getSettings(src.db).allowNetwork : false',
    // Vision status: a display-only availability probe. Locked ⇒ fall back to the build's isDev
    // and a cache miss; it computes install state, it does not load a model.
    'src/main/services/vision/status.ts :: const unlocked = ctx.workspace.isUnlocked()',
    // The predicate itself — this is the one place the bare read is the definition.
    'src/main/services/workspace-vault.ts :: return workspace.isUnlocked() && !workspace.isLocking()',
    // `getState()` — the controller's own unlocked/locked/uninitialized report.
    "src/main/services/workspace-vault.ts :: const state = this.isUnlocked() ? 'unlocked' : this.vaultExistsOnDisk() ? 'locked' : 'uninitialized'",
    // `unlock()`'s already-open early return — deliberately BEFORE `beginSession()` so an unlock
    // landing mid-teardown cannot disarm the latch or advance the session epoch.
    'src/main/services/workspace-vault.ts :: if (this.isUnlocked()) return this.getState()',
    // `create()`'s refusal to re-create over an open workspace.
    "src/main/services/workspace-vault.ts :: if (this.isUnlocked()) throw new Error('Workspace is already initialized.')",
    // App-update T7.1 part A2 (docs/app-updates.md §5.4, R-4): the quit lock's "is a workspace open", read after the lock
    // latch is set and before the lock, to type the lock's result (none open is `clean`). It starts no work; the latch
    // makes `workspaceAdmitsWork` false here, so it would read every open workspace as none.
    'src/main/shutdown.ts :: return ctx.workspace.isUnlocked()'
  ].sort()

  it('every bare isUnlocked() call site under src/main is a known status/lifecycle read', () => {
    const found = new Set<string>()
    const unclassified: string[] = []
    for (const file of tsFiles(MAIN)) {
      const rel = file.slice(DESKTOP_ROOT.length + 1).replace(/\\/g, '/')
      for (const rawLine of readFileSync(file, 'utf8').split('\n')) {
        const code = codeOf(rawLine)
        for (const m of code.matchAll(/isUnlocked\s*(?:\?\.)?\s*\(\s*\)/g)) {
          const before = code.slice(0, m.index)
          const after = code.slice(m.index + m[0].length)
          const entry = `${rel} :: ${code.trim().replace(/\s+/g, ' ')}`
          if (/[.?]\s*$/.test(before)) found.add(entry) // a real `receiver.isUnlocked()` call
          else if (/^\s*:/.test(after)) continue // `isUnlocked(): boolean` — a declaration
          else unclassified.push(entry) // e.g. a destructured/aliased call — fail closed
        }
      }
    }

    // A receiver-less call would slip past the classifier above; refuse to guess.
    expect(unclassified, 'unrecognised isUnlocked() call shape — widen this classifier').toEqual([])

    expect(
      [...found].sort(),
      'A bare `workspace.isUnlocked()` under src/main changed. If the new/changed site decides ' +
        'whether to DO work for the renderer (start a stream, spawn a sidecar, run a job, write ' +
        'to the workspace), it is an ADMISSION point: switch it to `workspaceAdmitsWork(...)` — ' +
        'a bare check admits work for the whole multi-second lock teardown, which then respawns ' +
        'the sidecars the teardown just killed. Only extend the ALLOWLIST above (with a comment ' +
        'saying why) when the site is a pure status/lifecycle READ.'
    ).toEqual(ALLOWLIST)
  })
})

// #790: a piped stdio stream of a spawned child can emit an 'error' of its own (measured: a spawn
// that fails before libuv opens its pipes, on Windows), and with no listener that is an uncaught
// exception, which in the main process is a crash. Every site's own row proves its guard; this
// keeps it true for a spawn that does not exist yet, which no behavioural test can reach. A text
// latch, like AUD-02 above: (a) the modules that may start a process are listed, so a new one is
// looked at, and (b) a file whose spawn pipes a stream calls the guard at least once per such spawn.
// What a text check cannot see: a spawn with no `stdio` option at all (Node's default pipes all
// three; every spawn here states its stdio, and a new module trips (a)), and whether each call
// guards the right child (the per-site rows prove that for the sites that exist).
describe('repo hygiene — every piped stdio stream of a spawned child has an error listener (#790)', () => {
  const MAIN = join(DESKTOP_ROOT, 'src', 'main')
  const GUARD = guardChildStdio.name // follows a rename of the helper
  const relOf = (file: string): string => file.slice(DESKTOP_ROOT.length + 1).replace(/\\/g, '/')
  const codeLines = (file: string): string[] =>
    readFileSync(file, 'utf8')
      .split('\n')
      .map((line) => {
        const t = line.trim()
        return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') ? '' : line.replace(/\/\/.*$/, '')
      })
  const files = filesUnder(MAIN, /\.(ts|tsx|mts)$/)

  it('the modules that import node:child_process are the known spawn owners', () => {
    const importers = files
      .filter((f) => codeLines(f).some((l) => /from\s+['"](?:node:)?child_process['"]/.test(l)))
      .map(relOf)
      .sort()
    expect(files.length).toBeGreaterThan(100) // the walk really walked (not a moved root)
    expect(
      importers,
      'A module under src/main now imports node:child_process (or no longer does). A child it spawns ' +
        `with a piped stream (Node's default stdio is 'pipe' for all three) must pass through ${GUARD}() ` +
        'right after spawn() returns (#790): without it a stream error crashes the main process. Then ' +
        'update this list.'
    ).toEqual([
      'src/main/services/engine-health.ts',
      'src/main/services/runtime-download.ts',
      'src/main/services/runtime/gpu.ts',
      'src/main/services/runtime/sidecar.ts',
      'src/main/services/transcriber/cli.ts',
      'src/main/services/updates/handoff-spawn.ts', // app-update T7.1 part A2: the hand-off's one spawn, stdio 'ignore'
      'src/main/services/zim/index.ts',
      'src/main/services/zim/serve.ts'
    ])
  })

  it('every file whose spawn pipes a stream calls the guard once per such spawn', () => {
    const piped = new Map<string, number>()
    const unclassified: string[] = []
    let stdioOptions = 0
    for (const file of files) {
      for (const line of codeLines(file)) {
        // A shorthand `{ stdio }` says nothing this check can read: fail closed.
        if (/[{,]\s*stdio\s*[,}]/.test(line)) unclassified.push(`${relOf(file)} :: ${line.trim()}`)
        for (const m of line.matchAll(/\bstdio\s*:\s*(.*)$/g)) {
          stdioOptions++
          const value = m[1]!.trim()
          // Only an inline literal is read; anything else (a variable, a call) fails closed.
          const literal = /^\[[^\]]*\]/.exec(value)?.[0] ?? /^(['"])[a-z]+\1/.exec(value)?.[0]
          if (literal === undefined) unclassified.push(`${relOf(file)} :: ${line.trim()}`)
          else if (/['"](?:pipe|overlapped)['"]/.test(literal)) piped.set(relOf(file), (piped.get(relOf(file)) ?? 0) + 1)
        }
      }
    }
    expect(stdioOptions).toBeGreaterThanOrEqual(7) // the scan really found the spawn options
    expect(unclassified, `a stdio option this check cannot read; spell it inline or widen the check`).toEqual([])
    const calls = new RegExp(`(?<!function\\s+)\\b${GUARD}\\(`, 'g') // a call, not the definition
    const unguarded = [...piped].filter(
      ([rel, count]) => (codeLines(join(DESKTOP_ROOT, rel)).join('\n').match(calls)?.length ?? 0) < count
    )
    expect(piped.size).toBeGreaterThanOrEqual(5) // llama-server, the probe, the engine check, whisper-cli, kiwix-serve
    expect(
      unguarded.map(([rel, count]) => `${rel} (${count} piped)`),
      `call ${GUARD}(child, …) right after spawn() returns for every spawn that pipes a stream (#790)`
    ).toEqual([])
  })
})

// App-update plan T2.2 (Δ-40, Δ-42 row 8, row N12): node:sqlite's `defensive` default depends on the runtime (spike 7:
// on in the packaged app's Node 24.22.1, off under vitest on Node 24.13.0, absent on Node 22.21.1), so a read-write
// connection under src/main passes `defensive: true` itself and the tests run the database as the app does.
// db-schema-meta's N11 proves the option in effect on an `openDatabase` handle. Nothing observable can show it on the
// lock's WAL retry (`checkpointLeftoverWal`: a checkpoint does nothing defensive mode forbids, and node:sqlite has a
// setter but no getter), nor on a connection added later, so this is a syntax latch: src/main constructs ONE read-write
// connection, and it is defensive; every other constructor is read-only. Read from the syntax tree, not by text, so a
// rename of the factory or of a variable changes nothing; an alias of the class, a spread or a computed options object
// fails closed.
describe('repo hygiene — every read-write node:sqlite connection under src/main is defensive (app-update T2.2)', () => {
  const MAIN = join(DESKTOP_ROOT, 'src', 'main')
  const relOf = (file: string): string => file.slice(DESKTOP_ROOT.length + 1).replace(/\\/g, '/')

  /** A literal `true`/`false` option, `absent`, or `unreadable` (anything this check cannot judge). */
  const option = (options: ts.Expression | undefined, name: string): boolean | 'absent' | 'unreadable' => {
    if (options === undefined) return 'absent'
    if (!ts.isObjectLiteralExpression(options)) return 'unreadable'
    if (options.properties.some((p) => ts.isSpreadAssignment(p) || (p.name !== undefined && ts.isComputedPropertyName(p.name)))) {
      return 'unreadable'
    }
    const prop = options.properties.find(
      (p) => p.name !== undefined && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === name
    )
    if (prop === undefined) return 'absent'
    if (!ts.isPropertyAssignment(prop)) return 'unreadable'
    if (prop.initializer.kind === ts.SyntaxKind.TrueKeyword) return true
    if (prop.initializer.kind === ts.SyntaxKind.FalseKeyword) return false
    return 'unreadable'
  }

  it('src/main constructs one read-write DatabaseSync, with `defensive: true`; every other one is `readOnly: true`', () => {
    const readWrite: Array<{ at: string; defensive: boolean | 'absent' | 'unreadable' }> = []
    const readOnly: string[] = []
    const unclassified: string[] = []
    const sqliteModules = new Set<string>()
    for (const file of filesUnder(MAIN, /\.(ts|tsx|mts)$/)) {
      const text = readFileSync(file, 'utf8')
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
      const at = (n: ts.Node): string => `${relOf(file)}:${source.getLineAndCharacterOfPosition(n.getStart()).line + 1}`
      const visit = (n: ts.Node): void => {
        // The module specifier in code (a require, an import, `typeof import(…)`), never a comment.
        if (ts.isStringLiteral(n) && n.text === 'node:sqlite') sqliteModules.add(relOf(file))
        if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'enableDefensive') {
          unclassified.push(`${at(n)} enableDefensive()`) // the setter can switch the option off again
        }
        if (ts.isIdentifier(n) && n.text === 'DatabaseSync') {
          const parent = n.parent
          if (ts.isNewExpression(parent) && parent.expression === n) {
            const options = parent.arguments?.[1]
            const ro = option(options, 'readOnly')
            const defensive = option(options, 'defensive')
            if (ro === 'unreadable' || defensive === 'unreadable') unclassified.push(`${at(n)} options`)
            else if (ro === true) readOnly.push(at(n))
            else readWrite.push({ at: at(n), defensive })
          } else if (!ts.isTypeQueryNode(parent) && !(ts.isBindingElement(parent) && parent.propertyName === undefined)) {
            unclassified.push(`${at(n)} ${parent.getText(source).slice(0, 60)}`) // an alias would construct unseen
          }
        }
        ts.forEachChild(n, visit)
      }
      visit(source)
    }
    // The walk really found the module and its constructors (not a moved root): the probe's read-only open, at least.
    expect([...sqliteModules]).toEqual(['src/main/services/db.ts'])
    expect(readOnly.length).toBeGreaterThanOrEqual(1)
    expect(unclassified, 'a DatabaseSync use this check cannot judge: construct it inline, or widen the check').toEqual([])
    expect(
      readWrite.map((s) => s.defensive),
      `the read-write constructors under src/main (${readWrite.map((s) => s.at).join(', ')}): open every read-write ` +
        'connection through the one factory in db.ts, which passes `defensive: true` (T2.2)'
    ).toEqual([true])
  })
})

// App-update plan T2.2 fix round (review 1, R1-1): an open writes the `last_writer` stamp only once the app version is
// set (`setStampAppVersion`); unset, it writes none. Every row sets the version itself, so a release whose start lost
// the call, or moved it below the first open (the plaintext workspace opens inside `initBackend`'s `workspace.init()`),
// would pass the whole suite and never stamp: the one thing no later version can add to Kits already sold (G-9). Read
// from the syntax tree: `main/index.ts` makes the call once, unconditionally at module scope, with `app.getVersion()`,
// before the statement that starts the backend; and no `WorkspaceController` is built at module scope.
describe('repo hygiene — the app sets the stamp version before it opens a database (app-update T2.2)', () => {
  it('main/index.ts calls setStampAppVersion(app.getVersion()) once, at module scope, before the backend can start', () => {
    const file = join(DESKTOP_ROOT, 'src', 'main', 'index.ts')
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    const calls: ts.CallExpression[] = []
    const moduleLevelControllers: ts.Node[] = []
    const insideFunction = (n: ts.Node): boolean => {
      for (let p = n.parent; p !== undefined; p = p.parent) if (ts.isFunctionLike(p)) return true
      return false
    }
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'setStampAppVersion') calls.push(n)
      if (ts.isNewExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'WorkspaceController' && !insideFunction(n)) {
        moduleLevelControllers.push(n)
      }
      ts.forEachChild(n, visit)
    }
    visit(source)
    expect(calls, 'exactly one setStampAppVersion(...) call in main/index.ts').toHaveLength(1)
    const call = calls[0]!
    // Unconditional, at module scope: the call is a statement of the file itself, not inside a function or a block.
    const statement = call.parent
    expect(ts.isExpressionStatement(statement) && statement.parent === source).toBe(true)
    const [arg, ...rest] = call.arguments
    expect(rest).toEqual([])
    expect(
      arg !== undefined &&
        ts.isCallExpression(arg) &&
        arg.arguments.length === 0 &&
        ts.isPropertyAccessExpression(arg.expression) &&
        ts.isIdentifier(arg.expression.expression) &&
        arg.expression.expression.text === 'app' &&
        arg.expression.name.text === 'getVersion'
    ).toBe(true)
    // Before the first module-level statement that names `initBackend` (other than its own declaration): the start.
    const namesInitBackend = (n: ts.Node): boolean =>
      (ts.isIdentifier(n) && n.text === 'initBackend' && !(ts.isFunctionDeclaration(n.parent) && n.parent.name === n)) ||
      (ts.forEachChild(n, (c) => (namesInitBackend(c) ? true : undefined)) ?? false)
    const start = source.statements.findIndex((s) => namesInitBackend(s))
    expect(start).toBeGreaterThanOrEqual(0)
    expect(source.statements.indexOf(statement as ts.Statement)).toBeLessThan(start)
    expect(moduleLevelControllers).toEqual([])
  })
})

// App-update T2.6: X01 (`main.workspace.newer`) and C01 (`.schemaUnreadable`) name this version's number. Main fills
// its message with the version `main/index.ts` passes the workspace IPC beside the context (`WorkspaceIpcHooks`), and
// the gate fills its copy from the state main answers (`WorkspaceStateInfo.appVersion`). The hook is optional (the
// test contexts leave it out), so a start that lost it would pass the whole suite and show every buyer "{version}" in
// English, frozen in release 1. Read from the syntax tree: the one `registerWorkspaceIpc(...)` call passes an object
// literal whose `appVersion` is `app.getVersion()`.
describe('repo hygiene — the app passes its version to the workspace IPC (app-update T2.6)', () => {
  it('main/index.ts calls registerWorkspaceIpc(ctx, { …, appVersion: app.getVersion() }) once', () => {
    const file = join(DESKTOP_ROOT, 'src', 'main', 'index.ts')
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    const calls: ts.CallExpression[] = []
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'registerWorkspaceIpc') calls.push(n)
      ts.forEachChild(n, visit)
    }
    visit(source)
    expect(calls, 'exactly one registerWorkspaceIpc(...) call in main/index.ts').toHaveLength(1)
    const hooks = calls[0]!.arguments[1]
    const appVersion =
      hooks !== undefined && ts.isObjectLiteralExpression(hooks)
        ? hooks.properties.find(
            (p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'appVersion'
          )
        : undefined
    const value = appVersion?.initializer
    expect(
      value !== undefined &&
        ts.isCallExpression(value) &&
        value.arguments.length === 0 &&
        ts.isPropertyAccessExpression(value.expression) &&
        ts.isIdentifier(value.expression.expression) &&
        value.expression.expression.text === 'app' &&
        value.expression.name.text === 'getVersion',
      'the hooks object passed to registerWorkspaceIpc carries `appVersion: app.getVersion()`'
    ).toBe(true)
  })
})

// App-update T3.10 (W-14, F-11): the unlock line's drive comes through the same hooks object (`updateLog`), optional like
// `appVersion` (the test contexts leave it out and write no line), so a start that lost it would pass the whole suite
// and write no unlock line on any Kit: the only durable trace of a refused unlock. It must be the paths the startup line
// is written to: the one `writeStartupLine(<paths>, …)` call's first argument, by name.
describe('repo hygiene — the app passes the update log’s drive to the workspace IPC (app-update T3.10)', () => {
  it('main/index.ts passes the workspace IPC the paths the startup line goes to, as `updateLog`', () => {
    const file = join(DESKTOP_ROOT, 'src', 'main', 'index.ts')
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    const calls = new Map<string, ts.CallExpression[]>()
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        calls.set(n.expression.text, [...(calls.get(n.expression.text) ?? []), n])
      }
      ts.forEachChild(n, visit)
    }
    visit(source)
    const startup = calls.get('writeStartupLine') ?? []
    expect(startup, 'exactly one writeStartupLine(...) call in main/index.ts').toHaveLength(1)
    const drive = startup[0]!.arguments[0]
    expect(drive !== undefined && ts.isIdentifier(drive), 'writeStartupLine is given the start’s paths by name').toBe(true)
    const hooks = (calls.get('registerWorkspaceIpc') ?? [])[0]?.arguments[1]
    const updateLog =
      hooks !== undefined && ts.isObjectLiteralExpression(hooks)
        ? hooks.properties.find(
            (p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'updateLog'
          )
        : undefined
    const value = updateLog?.initializer
    expect(
      value !== undefined && ts.isIdentifier(value) && value.text === (drive as ts.Identifier).text,
      'the hooks object passed to registerWorkspaceIpc carries `updateLog: <the paths writeStartupLine is given>`'
    ).toBe(true)
  })
})

// App-update T6.12 (F-21, W-58; docs/app-updates.md §3.6 "Where it is decided", "How it reaches the screen", "Quit
// HilbertRaum"): the macOS cache-copy fact is decided once in `initBackend`, from `locateDriveRoot`'s answer, before
// `resolvePaths` and anything it makes; the gate learns it through the workspace IPC's hooks, and the main window's close
// reads it with the state at the close. Both readers are optional (a test context leaves them out), so a start that lost
// either would pass every other suite and show no notice, or keep a Mac app open after "Quit HilbertRaum". Nothing is
// written for it: the value is read nowhere else (no log field), and the notice's code is in no file under `src/main`
// but the notice channel's two lists (T7.9, Δ-118; the last row below).
describe('repo hygiene — the macOS cache-copy fact: decided once, read by the gate and the close only (app-update T6.12)', () => {
  it('main/index.ts decides it in initBackend between locateDriveRoot and resolvePaths, and hands it to the hooks and the lifecycle', () => {
    const file = join(DESKTOP_ROOT, 'src', 'main', 'index.ts')
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    const calls = new Map<string, ts.CallExpression[]>()
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        calls.set(n.expression.text, [...(calls.get(n.expression.text) ?? []), n])
      }
      ts.forEachChild(n, visit)
    }
    visit(source)
    const one = (name: string): ts.CallExpression => {
      const found = calls.get(name) ?? []
      expect(found, `exactly one ${name}(...) call in main/index.ts`).toHaveLength(1)
      return found[0]!
    }
    const decide = one('isMacCacheCopy')
    const locate = one('locateDriveRoot')
    const resolvePathsCall = one('resolvePaths')
    const initBackend = source.statements.find(
      (s): s is ts.FunctionDeclaration => ts.isFunctionDeclaration(s) && s.name?.text === 'initBackend'
    )
    expect(initBackend, 'function initBackend').toBeDefined()
    expect(decide.getStart() > initBackend!.getStart() && decide.getEnd() < initBackend!.getEnd(), 'inside initBackend').toBe(true)
    expect(locate.getEnd() < decide.getStart() && decide.getEnd() < resolvePathsCall.getStart(), 'after locateDriveRoot, before resolvePaths').toBe(true)

    // Its four facts, the record's: this platform, the drive root locateDriveRoot answered, Electron's exe, the home folder.
    const located = locate.parent
    expect(ts.isVariableDeclaration(located) && ts.isIdentifier(located.name), 'locateDriveRoot’s answer is kept by name').toBe(true)
    const facts = decide.arguments[0]
    expect(decide.arguments).toHaveLength(1)
    expect(facts !== undefined && ts.isObjectLiteralExpression(facts)).toBe(true)
    const factText = Object.fromEntries(
      (facts as ts.ObjectLiteralExpression).properties.map((p) => [
        p.name?.getText(source) ?? '',
        ts.isPropertyAssignment(p) ? p.initializer.getText(source) : p.getText(source)
      ])
    )
    expect(factText).toEqual({
      platform: 'process.platform',
      driveRoot: `${((located as ts.VariableDeclaration).name as ts.Identifier).text}.root`,
      exePath: "app.getPath('exe')",
      home: 'homedir()'
    })

    // The answer is kept in a module variable (the lifecycle's dependencies are built at module level), by assignment.
    const assigned = decide.parent
    expect(
      ts.isBinaryExpression(assigned) && assigned.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(assigned.left),
      'the answer is assigned to a variable'
    ).toBe(true)
    const kept = ((assigned as ts.BinaryExpression).left as ts.Identifier).text
    const declaredAtModuleLevel = source.statements.some(
      (s) => ts.isVariableStatement(s) && s.declarationList.declarations.some((d) => ts.isIdentifier(d.name) && d.name.text === kept)
    )
    expect(declaredAtModuleLevel, `${kept} is a module-level variable`).toBe(true)

    // The gate's reader: the one registerWorkspaceIpc call's hooks object carries it, as a plain property.
    const hooks = one('registerWorkspaceIpc').arguments[1]
    const hook =
      hooks !== undefined && ts.isObjectLiteralExpression(hooks)
        ? hooks.properties.find(
            (p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'macCacheCopy'
          )
        : undefined
    expect(hook !== undefined && ts.isIdentifier(hook.initializer) && hook.initializer.text === kept, `macCacheCopy: ${kept}`).toBe(true)

    // The close's reader: the lifecycle's own dependency, with the state at the close (null with no context), a line of
    // its own beside #1002's narrower `workspaceLocked`.
    const deps = one('createAppLifecycleHandlers').arguments[0]
    const close =
      deps !== undefined && ts.isObjectLiteralExpression(deps)
        ? deps.properties.find(
            (p): p is ts.PropertyAssignment =>
              ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'macCacheCopyClose'
          )
        : undefined
    expect(close?.initializer.getText(source)).toBe(
      `() => ({ macCacheCopy: ${kept}, state: ctx?.workspace.getState().state ?? null })`
    )

    // Nothing else reads it: its declaration, the assignment, the hook and the lifecycle dependency (no log field).
    let uses = 0
    const count = (n: ts.Node): void => {
      if (ts.isIdentifier(n) && n.text === kept) uses++
      ts.forEachChild(n, count)
    }
    count(source)
    expect(uses, `${kept} is named only where it is declared, decided, handed to the gate and read at the close`).toBe(4)

    // Nor in the two files that carry it on (T6.12 review m4), counted the same way (names in the syntax tree, so a
    // comment does not count): in ipc/registerWorkspaceIpc.ts the hook `macCacheCopy` (declared, read once at
    // registration, put on a gate's state) and the latch `macCacheCopyNotice` (declared, read and cleared at an
    // `unlocked` state, cleared in `forGate`, read there); in shutdown.ts the close's dependency `macCacheCopyClose`
    // (declared, called once). A log call naming one of them turns this red.
    const usesIn = (file: string, name: string): number => {
      const path = join(DESKTOP_ROOT, 'src', 'main', ...file.split('/'))
      const tree = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
      let n = 0
      const countIn = (node: ts.Node): void => {
        if (ts.isIdentifier(node) && node.text === name) n++
        ts.forEachChild(node, countIn)
      }
      countIn(tree)
      return n
    }
    expect({
      'ipc/registerWorkspaceIpc.ts macCacheCopy': usesIn('ipc/registerWorkspaceIpc.ts', 'macCacheCopy'),
      'ipc/registerWorkspaceIpc.ts macCacheCopyNotice': usesIn('ipc/registerWorkspaceIpc.ts', 'macCacheCopyNotice'),
      'shutdown.ts macCacheCopyClose': usesIn('shutdown.ts', 'macCacheCopyClose')
    }).toEqual({
      'ipc/registerWorkspaceIpc.ts macCacheCopy': 3,
      'ipc/registerWorkspaceIpc.ts macCacheCopyNotice': 5,
      'shutdown.ts macCacheCopyClose': 2
    })

    // The counts above see a name, not a value: a log line of `facts` in shutdown.ts's `macCacheCopyQuits`, of the state
    // `forGate` answers in registerWorkspaceIpc.ts, or of the paths `isMacCacheCopy` compares in services/workspace.ts
    // (a home folder, an executable's path) names none of them (T6.9b lens 3 m2). So these bodies make no call whose
    // target starts with `log.`, `deps.log.` or `console.`: the three functions, and the two handlers whose answer is
    // `forGate`'s, `getWorkspaceState` and `lockWorkspace`. A body not found is a red row too (null), so a rename cannot
    // empty the check.
    const logCallsIn = (file: string, pick: (node: ts.Node, tree: ts.SourceFile) => ts.Node | undefined): string[] | null => {
      const path = join(DESKTOP_ROOT, 'src', 'main', ...file.split('/'))
      const tree = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
      let body: ts.Node | undefined
      const find = (node: ts.Node): void => {
        body ??= pick(node, tree)
        if (body === undefined) ts.forEachChild(node, find)
      }
      find(tree)
      if (body === undefined) return null
      const calls: string[] = []
      const walk = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && /^(?:log|deps\.log|console)\./.test(node.expression.getText(tree))) calls.push(node.getText(tree))
        ts.forEachChild(node, walk)
      }
      walk(body)
      return calls
    }
    /** The body of the function named `name`: a declaration, or a variable whose value is an arrow or a function. */
    const fn =
      (name: string) =>
      (node: ts.Node): ts.Node | undefined => {
        if (ts.isFunctionDeclaration(node) && node.name?.text === name) return node.body
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.initializer !== undefined) {
          if (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) return node.initializer.body
        }
        return undefined
      }
    /** The handler `ipcHandle(IPC.<channel>, handler)` registers. */
    const handlerOf =
      (channel: string) =>
      (node: ts.Node, tree: ts.SourceFile): ts.Node | undefined => {
        if (!ts.isCallExpression(node) || node.expression.getText(tree) !== 'ipcHandle' || node.arguments[0]?.getText(tree) !== `IPC.${channel}`) return undefined
        const handler = node.arguments[1]
        return handler !== undefined && (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) ? handler.body : undefined
      }
    expect({
      'shutdown.ts macCacheCopyQuits': logCallsIn('shutdown.ts', fn('macCacheCopyQuits')),
      'ipc/registerWorkspaceIpc.ts forGate': logCallsIn('ipc/registerWorkspaceIpc.ts', fn('forGate')),
      'ipc/registerWorkspaceIpc.ts getWorkspaceState handler': logCallsIn('ipc/registerWorkspaceIpc.ts', handlerOf('getWorkspaceState')),
      'ipc/registerWorkspaceIpc.ts lockWorkspace handler': logCallsIn('ipc/registerWorkspaceIpc.ts', handlerOf('lockWorkspace')),
      'services/workspace.ts isMacCacheCopy': logCallsIn('services/workspace.ts', fn('isMacCacheCopy'))
    }).toEqual({
      'shutdown.ts macCacheCopyQuits': [],
      'ipc/registerWorkspaceIpc.ts forGate': [],
      'ipc/registerWorkspaceIpc.ts getWorkspaceState handler': [],
      'ipc/registerWorkspaceIpc.ts lockWorkspace handler': [],
      'services/workspace.ts isMacCacheCopy': []
    })
  })

  // Since T7.9 (Δ-118) main names the code in two lists and nowhere else: the notice channel's closed list of codes
  // (record §5.7 "The notice channel", outcome.ts `NOTICE_CODES`) and the codes main cannot check ("When a shown notice
  // is logged", service.ts `UNCHECKED_NOTICES`). The decision still writes nothing: a cache-copy start has no prepared
  // drive, so the window's `shown` of it writes no line (updates-notice `nt-shown-mac-cache-copy`). Each place is
  // the declaration its string literal stands in; a mention outside a string literal (a comment, a template) is red too.
  it('the notice’s code stands under src/main only in the notice channel’s two lists; the decision itself writes nothing', () => {
    const mainDir = join(DESKTOP_ROOT, 'src', 'main')
    const named = filesUnder(mainDir, /\.(ts|tsx|mts|cts|js|json)$/).flatMap((f) => {
      const text = readFileSync(f, 'utf8')
      if (!text.includes('UPD-MAC-CACHE-COPY')) return []
      const file = relative(mainDir, f).split(sep).join('/')
      const tree = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
      const where: string[] = []
      const visit = (node: ts.Node): void => {
        if (ts.isStringLiteralLike(node) && node.text === 'UPD-MAC-CACHE-COPY') {
          let up: ts.Node | undefined = node.parent
          while (up !== undefined && !ts.isVariableDeclaration(up)) up = up.parent
          where.push(`${file} ${up !== undefined && ts.isIdentifier(up.name) ? up.name.text : '(no declaration)'}`)
        }
        ts.forEachChild(node, visit)
      }
      visit(tree)
      const mentions = text.split('UPD-MAC-CACHE-COPY').length - 1
      return mentions === where.length ? where : [...where, `${file} ${mentions - where.length} mention(s) outside a string literal`]
    })
    expect(named.sort()).toEqual(['services/updates/outcome.ts NOTICE_CODES', 'services/updates/service.ts UNCHECKED_NOTICES'])
  })
})

// App-update W-65 (T2.14 S-2): a skill folder made for a newer version is not one that "could not be read". The Skills
// tab counts the two apart (`reconcileStatus()`: `errorCount` and `needsNewerAppCount`), and so must the start's log
// lines, which support reads after a "Go back": a count of unreadable folders that includes the newer ones blames the
// user's files. `main/index.ts` is composition with no harness, so the lines are read from the syntax tree: inside the
// function that runs the start's `skills.reconcile()`, the "could not be read" line takes its count and codes from
// `skills.reconcileStatus()`, and a second line takes `needsNewerAppCount` from it.
describe('repo hygiene — the start logs skills made for a newer version apart from unreadable ones (app-update W-65)', () => {
  it("main/index.ts's skill lines count from skills.reconcileStatus(): errorCount apart from needsNewerAppCount", () => {
    const file = join(DESKTOP_ROOT, 'src', 'main', 'index.ts')
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    const isCallOf = (n: ts.Node, object: string, method: string): n is ts.CallExpression =>
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      ts.isIdentifier(n.expression.expression) &&
      n.expression.expression.text === object &&
      n.expression.name.text === method
    const reconciles: ts.CallExpression[] = []
    const findReconcile = (n: ts.Node): void => {
      if (isCallOf(n, 'skills', 'reconcile') && n.arguments.length === 0) reconciles.push(n)
      ts.forEachChild(n, findReconcile)
    }
    findReconcile(source)
    expect(reconciles, "exactly one skills.reconcile() in main/index.ts (the start's)").toHaveLength(1)
    let scope: ts.Node = reconciles[0]!
    while (!ts.isFunctionLike(scope) && scope.parent !== undefined) scope = scope.parent
    // The names bound to `skills.reconcileStatus()` in that function, and every `log.<level>(text, { … })` in it.
    const statusNames = new Set<string>()
    const lines: Array<{ text: string; fields: Map<string, string> }> = []
    const walk = (n: ts.Node): void => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && isCallOf(n.initializer, 'skills', 'reconcileStatus')) {
        statusNames.add(n.name.text)
      }
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        ts.isIdentifier(n.expression.expression) &&
        n.expression.expression.text === 'log' &&
        n.arguments.length === 2 &&
        ts.isStringLiteralLike(n.arguments[0]!) &&
        ts.isObjectLiteralExpression(n.arguments[1]!)
      ) {
        const fields = new Map<string, string>()
        for (const p of (n.arguments[1] as ts.ObjectLiteralExpression).properties) {
          if (ts.isPropertyAssignment(p) && ts.isIdentifier(p.name)) fields.set(p.name.text, p.initializer.getText(source))
        }
        lines.push({ text: (n.arguments[0] as ts.StringLiteralLike).text, fields })
      }
      ts.forEachChild(n, walk)
    }
    walk(scope)
    expect(statusNames.size, 'the function binds skills.reconcileStatus() to a name').toBeGreaterThan(0)
    const fromStatus = (expr: string | undefined, member: string): boolean =>
      expr !== undefined && [...statusNames].some((name) => expr.replace(/\s+/g, '').includes(`${name}.${member}`))
    const unreadable = lines.filter((l) => l.text === 'Some skill folders could not be read')
    expect(unreadable, 'one "could not be read" line').toHaveLength(1)
    expect(fromStatus(unreadable[0]!.fields.get('count'), 'errorCount'), 'its count is the status errorCount').toBe(true)
    expect(fromStatus(unreadable[0]!.fields.get('codes'), 'errorCodes'), 'its codes are the status errorCodes').toBe(true)
    const newer = lines.filter((l) => fromStatus(l.fields.get('count'), 'needsNewerAppCount'))
    expect(newer, 'one line counts the folders made for a newer version').toHaveLength(1)
    expect(newer[0]!.text).toMatch(/newer version/)
  })
})

// App-update T2.6 (O15): the update address the copy names (`{address}` in X01 and C01; later F-2's refusals, F-21 and
// the support notices of P4, P6 and P7) is one constant, `UPDATE_ADDRESS` in `shared/update-address.ts`, which main and
// the renderer import: no other file under src/ writes it. Until P11c types the real address it is a placeholder on
// the reserved `.invalid` domain (RFC 2606), which must never ship: release 1's version bump moves
// apps/desktop/package.json off the version below, and from then on the address must be the real one. (A master
// release synced into the integration branch moves the version too: then this row asks for the address early, or for
// the version below to follow.)
const VERSION_BEFORE_RELEASE_1 = '0.1.66'
/** True when the address is the placeholder and the version is no longer the one before release 1's bump. */
const placeholderAddressShips = (address: string, version: string): boolean =>
  new URL(address).hostname.endsWith('.invalid') && version !== VERSION_BEFORE_RELEASE_1

describe('repo hygiene — the update address is one constant, and its placeholder never ships (app-update T2.6)', () => {
  // T6.4b (record §3.3): the releases page and O4's two values are constants of the same module, each written once.
  it.each([
    ['UPDATE_ADDRESS', UPDATE_ADDRESS],
    ['RELEASES_ADDRESS', RELEASES_ADDRESS],
    ['REGISTRATION_ADDRESS', REGISTRATION_ADDRESS],
    ['SUPPORT_CONTACT', SUPPORT_CONTACT]
  ])('src/ writes %s once, in shared/update-address.ts', (name, value) => {
    const writes = filesUnder(join(DESKTOP_ROOT, 'src'), /\.(ts|tsx)$/).flatMap((file) => {
      const count = readFileSync(file, 'utf8').split(value).length - 1
      return count === 0 ? [] : [`${relative(DESKTOP_ROOT, file).split('\\').join('/')}: ${count}`]
    })
    expect(writes, `import ${name} from shared/update-address.ts instead of writing it`).toEqual([
      'src/shared/update-address.ts: 1'
    ])
  })

  it('the placeholder address does not outlive version 0.1.66: release 1’s version bump needs the real address', () => {
    const version = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'package.json'), 'utf8')).version as string
    expect(
      placeholderAddressShips(UPDATE_ADDRESS, version),
      `UPDATE_ADDRESS (${UPDATE_ADDRESS}) is still the placeholder at version ${version}: type the real address (P11c, O15)`
    ).toBe(false)
  })

  // O4's two values (record §3.3 "O4's two values"): each compared with its own placeholder text, byte for byte, never by
  // a URL test, since the owner may type the support contact as an email address or plain text.
  it.each([
    ['REGISTRATION_ADDRESS', REGISTRATION_ADDRESS, 'https://registration-address.invalid'],
    ['SUPPORT_CONTACT', SUPPORT_CONTACT, 'https://support-contact.invalid']
  ])('%s’s placeholder does not outlive version 0.1.66', (name, value, placeholder) => {
    const version = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'package.json'), 'utf8')).version as string
    expect(
      value === placeholder && version !== VERSION_BEFORE_RELEASE_1,
      `${name} (${value}) is still the placeholder at version ${version}: type the owner's value (P11c, O4)`
    ).toBe(false)
  })
})

// #188 wave — the bundler tripwire. `electron-vite`'s `esmShimPlugin` decides where to inject its
// CommonJS shim by finding the LAST match of a loose "static import" regex over the whole rendered
// chunk. That regex matches the bare word `import` (preceded by whitespace/`;`/start) followed
// immediately by a quote — which is ALSO what a string literal ending in the word "import" looks
// like. When such a literal lands after the real last import in the bundle, the plugin computes a
// bogus offset and wedges the shim INTO the string, and the build dies with a bewildering
// "Unterminated string literal" pointing at unrelated code hundreds of lines away.
//
// It cost this wave a full debug cycle: `npm run typecheck` and the entire test suite pass, and
// only `npm run build` fails — which is exactly why the phase gate is typecheck → build → test in
// that order. esbuild strips the comments BETWEEN statements before the plugin runs, so this row
// reads string literals; the comments it keeps (inside an expression or a class body) are the next
// row's (P2 exit).
describe('repo hygiene — no string literal ends with the bare word "import" (#188 bundler trap)', () => {
  const walk = (dir: string): string[] => filesUnder(dir, /\.(ts|tsx)$/)
  // A quote closing immediately after ` import`, with the line NOT being a real import statement.
  const TRAP = /(^|[\s;])import(['"])/

  it('no src file closes a string literal right after the word "import"', () => {
    const offenders: string[] = []
    for (const p of walk(join(DESKTOP_ROOT, 'src'))) {
      readFileSync(p, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/^\s*(import|export)\s/.test(line)) return // a real import/export statement
          if (/^\s*(\/\/|\*|\/\*)/.test(line)) return // comments are stripped before the plugin
          if (TRAP.test(line)) offenders.push(`${p}:${i + 1}: ${line.trim()}`)
        })
    }
    // If this fires: reword the string so it does not END on "import" (e.g. "…was imported").
    expect(offenders).toEqual([])
  })
})

// App-update P2 exit: the #188 trap, in comments. Vite hands each module to esbuild before Rollup joins them, and
// esbuild drops a comment between statements but KEEPS one inside an expression or a class body (an array element's, an
// object property's, a class member's JSDoc, an argument's: measured on esbuild 0.25.12). The plugin's regex takes such a
// comment for an import as it takes a string: the word `import`, then a quote (`an audio import's row; the engines'`),
// or words, `from` and a quote. The shim then lands after the last such match. Inside an array literal the build fails
// (`Expected "(" but found "__cjs_mod__"`: T2.12's persisted-messages.ts). Inside a comment or a string the build passes
// with the shim commented out, so main had no `require` and `tesseract.ts`'s bare `require.resolve` of the OCR worker
// script threw into its fallback (the integration base's bundle: a class-member JSDoc of transcriber/cli.ts; that call no
// longer needs the shim, see the next row). So the row reads
// what the plugin reads: every module the main bundle takes in (src/main/index.ts and every relative value import under
// it), as esbuild hands it on, against the plugin's own regex from the installed electron-vite. The only matches
// allowed are the module's own import and export-from declarations (Rollup drops or hoists them to the chunk's head).
describe('repo hygiene — in the main bundle, only import declarations match the esm shim regex (#188, P2 exit)', () => {
  /** `ESMStaticImportRe` from the installed electron-vite, sticky: a dependency update that drops or renames it fails. */
  const shimRegex = (): RegExp => {
    const chunks = join(dirname(createRequire(join(DESKTOP_ROOT, 'package.json')).resolve('electron-vite')), 'chunks')
    for (const name of readdirSync(chunks)) {
      const m = /^const ESMStaticImportRe = \/(.+)\/([a-z]*);$/m.exec(readFileSync(join(chunks, name), 'utf8'))
      if (m) return new RegExp(m[1]!, m[2]!.replace('g', '') + 'y')
    }
    throw new Error(`no ESMStaticImportRe in ${chunks}: re-check where electron-vite's esm shim lands in out/main/index.mjs`)
  }

  /** The modules the main bundle takes in: src/main/index.ts and every relative value import, re-export and import(). */
  const mainModules = (): string[] => {
    const seen = new Set<string>()
    const unresolved: string[] = []
    const queue = [join(DESKTOP_ROOT, 'src', 'main', 'index.ts')]
    while (queue.length > 0) {
      const file = queue.pop()!
      if (seen.has(file)) continue
      seen.add(file)
      const visit = (n: ts.Node): void => {
        const spec =
          ts.isImportDeclaration(n) && !n.importClause?.isTypeOnly
            ? n.moduleSpecifier
            : ts.isExportDeclaration(n) && !n.isTypeOnly
              ? n.moduleSpecifier
              : ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword
                ? n.arguments[0]
                : undefined
        if (spec !== undefined && ts.isStringLiteral(spec) && spec.text.startsWith('.')) {
          const base = resolve(dirname(file), spec.text.replace(/\?.*$/, ''))
          const hit = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')].find((c) => existsSync(c) && statSync(c).isFile())
          if (hit === undefined) unresolved.push(`${relative(DESKTOP_ROOT, file)}: ${spec.text}`)
          else queue.push(hit)
        }
        ts.forEachChild(n, visit)
      }
      visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true))
    }
    expect(unresolved, 'every relative import of a main module resolves to a file').toEqual([])
    return [...seen]
  }

  it("no comment esbuild keeps and no string of a main module matches electron-vite's ESMStaticImportRe", async () => {
    const shim = shimRegex()
    const modules = mainModules()
    expect(modules.length, 'the walk follows main’s imports (303 modules at P2’s exit)').toBeGreaterThan(100)
    const offenders: string[] = []
    for (const file of modules) {
      const { code } = await transformWithEsbuild(readFileSync(file, 'utf8'), file)
      const out = ts.createSourceFile(`${file}.js`, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
      const declarations = out.statements.filter(
        (s) => ts.isImportDeclaration(s) || (ts.isExportDeclaration(s) && s.moduleSpecifier !== undefined)
      )
      for (const word of code.matchAll(/(?<=\s|^|;)import/gmu)) {
        const at = word.index
        shim.lastIndex = at
        if (!shim.test(code)) continue
        if (declarations.some((d) => at >= d.getStart(out) && at < d.end)) continue
        const line = code.slice(code.lastIndexOf('\n', at) + 1).split('\n', 1)[0]!.trim()
        offenders.push(`${relative(DESKTOP_ROOT, file).split('\\').join('/')}: ${line}`)
      }
    }
    expect(
      offenders,
      'reword each so the word "import" is not followed by a quote, or by words, "from" and a quote (e.g. "a row of an audio import")'
    ).toEqual([])
  })

  // App-update P2 exit (owner call 2026-11-25): main must not NEED the shim either. The shim binds `require`,
  // `__filename` and `__dirname` for the whole chunk, and the row above can only keep it at the chunk's head. A main
  // module that reads one of them bare breaks again the day the shim lands wrong: in 0.1.66 tesseract.ts's bare
  // `require.resolve` threw, and the OCR worker was started from inside app.asar instead of app.asar.unpacked. A module
  // that needs one declares it itself from `import.meta.url`, as index.ts and ocr/rasterizer.ts do for `__dirname`
  // (`createRequire(import.meta.url)` for `require`). Read on the TypeScript source, so a comment or a string never counts.
  it('no main module reads a CommonJS global (require, __dirname, __filename) it does not declare itself', () => {
    const cjsGlobals = new Set(['require', '__dirname', '__filename'])
    const offenders: string[] = []
    for (const file of mainModules()) {
      const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
      const declared = new Set<string>()
      const reads: ts.Identifier[] = []
      const visit = (n: ts.Node): void => {
        if (ts.isIdentifier(n) && cjsGlobals.has(n.text)) {
          const p = n.parent
          const named = (p as { name?: ts.Node }).name === n
          if (
            named &&
            (ts.isVariableDeclaration(p) || ts.isParameter(p) || ts.isFunctionDeclaration(p) || ts.isBindingElement(p) ||
              ts.isImportClause(p) || ts.isImportSpecifier(p) || ts.isNamespaceImport(p))
          ) {
            declared.add(n.text)
          } else if (
            !(named && (ts.isPropertyAccessExpression(p) || ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p) ||
              ts.isMethodDeclaration(p) || ts.isPropertySignature(p) || ts.isMethodSignature(p))) &&
            !(ts.isQualifiedName(p) && p.right === n)
          ) {
            reads.push(n)
          }
        }
        ts.forEachChild(n, visit)
      }
      visit(source)
      for (const id of reads) {
        if (declared.has(id.text)) continue
        const line = source.getLineAndCharacterOfPosition(id.getStart(source)).line + 1
        offenders.push(`${relative(DESKTOP_ROOT, file).split('\\').join('/')}:${line}: ${id.text}`)
      }
    }
    expect(offenders, 'declare it from import.meta.url, e.g. createRequire(import.meta.url).resolve(…)').toEqual([])
  })
})

// The CHANGELOG is the body of every GitHub release page: release.yml extracts the section
// matching the version being tagged and publishes it verbatim. It sat outside the per-phase
// ritual (CLAUDE.md mandates docs/ + BUILD_STATE, never this file) and outside any test, and
// drifted until it published "No public release yet" — plus a recommendation for three model
// files that had been withdrawn upstream — on a public download page. These are the
// invariants that would have caught that.
describe('repo hygiene — CHANGELOG is release-page-shaped', () => {
  const changelog = repoText('CHANGELOG.md')
  const version = JSON.parse(
    readFileSync(join(DESKTOP_ROOT, 'package.json'), 'utf8')
  ).version as string

  // Headings look like "## [0.1.57] — 2026-08-17". The em dash is the committed style; accept
  // a plain hyphen too so a hand-typed entry fails on substance, not on punctuation.
  const VERSION_HEADING = /^## \[(\d+\.\d+\.\d+)\][^\n]*$/gm

  it('has a section for the version in package.json', () => {
    // The release ritual: the version-bump PR renames [Unreleased] to the version it cuts, so
    // the tag publishes notes for THAT release. Bumping without it would fall back to
    // [Unreleased] and publish whatever had accumulated there under the new version's name.
    expect(changelog).toContain(`## [${version}]`)
  })

  it('keeps an [Unreleased] section for work not yet cut', () => {
    // release.yml's fallback, and where the next release's entries accumulate.
    expect(changelog).toContain('## [Unreleased]')
  })

  it('dates every released version section', () => {
    const undated = [...changelog.matchAll(VERSION_HEADING)]
      .map((m) => m[0])
      .filter((h) => !/\d{4}-\d{2}-\d{2}/.test(h))
    expect(undated).toEqual([])
  })

  it('links every version section it declares', () => {
    // Keep a Changelog's compare links: a section with no link ref renders as literal
    // brackets on the release page and in every markdown viewer.
    const missing = [...changelog.matchAll(VERSION_HEADING)]
      .map((m) => m[1])
      .filter((v) => !changelog.includes(`\n[${v}]: http`))
    expect(missing).toEqual([])
  })

  it('states the public-release posture instead of denying it', () => {
    // The exact sentence that shipped on seven public release pages.
    expect(changelog).not.toMatch(/No public release yet/i)
  })
})

// #252: every `ipcMain.handle` registration in the main process goes through
// `guardedHandle` (src/main/ipc/guarded-handle.ts), which refuses an untrusted sender before
// the handler body runs. A registrar that kept the direct `ipcMain` import would leave the
// guard partial while every test stayed green (the harness is permissive), so the ban is
// structural: no bare `ipcMain.handle(` and no `ipcMain` import under src/main/ipc/** except
// in the guard module itself.
describe('repo hygiene — every ipcMain.handle under src/main/ipc goes through the guard (#252)', () => {
  const ipcDir = join(DESKTOP_ROOT, 'src', 'main', 'ipc')
  const sources = readdirSync(ipcDir)
    .filter((f) => f.endsWith('.ts') && f !== 'guarded-handle.ts')
    .map((f) => ({ file: f, src: readFileSync(join(ipcDir, f), 'utf8') }))

  it('no bare ipcMain.handle( remains outside guarded-handle.ts', () => {
    const offenders = sources
      .map(({ file, src }) => ({ file, n: (src.match(/ipcMain\.handle\(/g) ?? []).length }))
      .filter(({ n }) => n > 0)
      .map(({ file, n }) => `${file}: ${n}`)
    expect(offenders).toEqual([])
  })

  it('no registrar imports ipcMain at all (the guard is the only registration path)', () => {
    const offenders = sources
      .filter(({ src }) => /import\s*\{[^}]*\bipcMain\b[^}]*\}\s*from\s*'electron'/.test(src))
      .map(({ file }) => file)
    expect(offenders).toEqual([])
  })

  it('the guard module itself is the one place that calls ipcMain.handle', () => {
    const guard = readFileSync(join(ipcDir, 'guarded-handle.ts'), 'utf8')
    const code = guard.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '') // its comments name the call too
    expect((code.match(/ipcMain\.handle\(/g) ?? []).length).toBe(1)
  })

  it('the permissive ANY_SENDER set stays out of src/main: only the test harness has one', () => {
    const mainDir = join(DESKTOP_ROOT, 'src', 'main')
    const offenders = filesUnder(mainDir, /\.ts$/)
      .filter((p) => /\bANY_SENDER\b/.test(readFileSync(p, 'utf8')))
      .map((p) => p.slice(mainDir.length + 1))
    expect(offenders).toEqual([])
  })
})

/** The CLDR plural categories in their canonical order. */
const CLDR_PLURAL_ORDER: readonly string[] = ['zero', 'one', 'two', 'few', 'many', 'other']

/** One plural form in a catalog's source text: its CLDR category and its first and last line. */
interface PluralFormLines {
  form: string
  start: number
  end: number
}

/** Every `<base>.<CLDR form>` property of a catalog's source text, by base, in source order (one parse). */
function pluralFormsByBase(fileName: string, text: string): Map<string, PluralFormLines[]> {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const lineOf = (pos: number): number => source.getLineAndCharacterOfPosition(pos).line
  const byBase = new Map<string, PluralFormLines[]>()
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.name)) {
      const key = node.name.text
      const dot = key.lastIndexOf('.')
      const form = key.slice(dot + 1)
      if (dot > 0 && CLDR_PLURAL_ORDER.includes(form)) {
        const base = key.slice(0, dot)
        byBase.set(base, [...(byBase.get(base) ?? []), { form, start: lineOf(node.getStart(source)), end: lineOf(node.getEnd()) }])
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return byBase
}

/**
 * How the plural forms of `base` sit in a catalog's source text: `.one` and `.other` present, each
 * form once and in CLDR order, and each form starting on the line after the previous one ends (a
 * value wrapped onto its own line is fine; another key, a comment or a blank line is not).
 */
function pluralFormLayoutProblems(fileName: string, text: string, base: string): string[] {
  return formLayoutProblems(base, pluralFormsByBase(fileName, text).get(base) ?? [])
}

/**
 * The same for every plural base of a catalog file, from one parse. A base is a key with a `.one`
 * form (`packs.addFailed.other` alone is a plain key that happens to end in a form's name).
 */
function everyPluralBaseLayout(fileName: string, text: string): { bases: string[]; problems: string[] } {
  const bases = [...pluralFormsByBase(fileName, text)].filter(([, forms]) => forms.some((f) => f.form === 'one'))
  return {
    bases: bases.map(([base]) => base).sort(),
    problems: bases.flatMap(([base, forms]) => formLayoutProblems(base, forms))
  }
}

function formLayoutProblems(base: string, forms: readonly PluralFormLines[]): string[] {
  const problems: string[] = []
  for (const form of ['one', 'other']) {
    if (!forms.some((f) => f.form === form)) problems.push(`${base}.${form}: missing`)
  }
  const order = forms.map((f) => f.form)
  const cldr = [...order].sort((a, b) => CLDR_PLURAL_ORDER.indexOf(a) - CLDR_PLURAL_ORDER.indexOf(b))
  if (new Set(order).size !== order.length) problems.push(`${base}: a form appears twice (${order.join(', ')})`)
  else if (order.join() !== cldr.join()) problems.push(`${base}: forms out of CLDR order (${order.join(', ')})`)
  for (let i = 1; i < forms.length; i++) {
    if (forms[i].start !== forms[i - 1].end + 1) {
      problems.push(`${base}.${forms[i].form}: not on the line after ${base}.${forms[i - 1].form}`)
    }
  }
  return problems
}

// ZIM knowledge packs (PR #294 → #301), plan §0.3 item 5: the wave's acceptance matrix is a checked-in
// INVENTORY (`tests/fixtures/zim/required-checks.json`), not a memory. A row is one named automated test
// or one piece of required manual evidence; its status says whether the case exists yet. What this net
// protects against is the quiet way an acceptance gate goes green: a pending case represented by a
// passing dummy, a `.skip`/`.todo` left in a required suite, an `it.fails` baseline nobody listed (so
// nobody is forced to flip it), or a test renamed away from the inventory that now names nothing.
// Style matches the rest of this file — readdir walks + regexes over source text, no test-runner API.
describe('repo hygiene — the ZIM required-check inventory is honest (PR #294 → #301, plan §0.3 item 5)', () => {
  const inventoryPath = join(DESKTOP_ROOT, 'tests', 'fixtures', 'zim', 'required-checks.json')
  type Status = 'implemented' | 'baseline-pending' | 'pending' | 'manual-evidence'
  interface Row {
    id: string
    tid: string
    gate: 'P7' | 'P8'
    phase: string
    findings: string[]
    status: Status
    file?: string
    test?: string
    evidence?: string
    note?: string
  }
  const STATUSES: ReadonlySet<string> = new Set(['implemented', 'baseline-pending', 'pending', 'manual-evidence'])
  const rows = (): Row[] => (JSON.parse(readFileSync(inventoryPath, 'utf8')) as { checks: Row[] }).checks
  const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  /** `it('name'` / `it.fails('name'` / `test(…` — any quote style; reports whether the match is `.fails`. */
  const findTest = (source: string, name: string): { found: boolean; fails: boolean } => {
    const re = new RegExp('\\b(?:it|test)(\\.fails)?\\(\\s*([\'"`])' + escapeRe(name) + '\\2')
    const m = re.exec(source)
    return { found: m !== null, fails: m !== null && m[1] !== undefined }
  }
  const walkTests = (dir: string): string[] => filesUnder(dir, /\.test\.tsx?$/)
  const rel = (p: string): string => p.slice(DESKTOP_ROOT.length + 1).split('\\').join('/')
  const basename = (p: string): string => rel(p).split('/').pop() ?? ''

  it('parses; four statuses only; unique ids; every T01–T19 has a P7-gated row, every T20 row is P8-gated', () => {
    const all = rows()
    expect(all.length).toBeGreaterThan(0)
    const ids = all.map((r) => r.id)
    expect(new Set(ids).size, 'duplicate row ids').toBe(ids.length)
    const bad = all.filter(
      (r) =>
        !/^T(0[1-9]|1\d|20)$/.test(r.tid) ||
        !STATUSES.has(r.status) ||
        !['P7', 'P8'].includes(r.gate) ||
        typeof r.phase !== 'string' ||
        !Array.isArray(r.findings)
    )
    expect(bad.map((r) => r.id)).toEqual([])
    const present = new Set(all.map((r) => r.tid))
    const required = Array.from({ length: 19 }, (_, i) => `T${String(i + 1).padStart(2, '0')}`)
    expect(required.filter((t) => !present.has(t)), 'T-IDs with no row at all').toEqual([])
    expect(all.filter((r) => r.tid !== 'T20' && r.gate !== 'P7').map((r) => r.id)).toEqual([])
    expect(all.filter((r) => r.tid === 'T20' && r.gate !== 'P8').map((r) => r.id)).toEqual([])
  })

  it('every implemented / baseline-pending row names a test that exists, in the named file, in the matching form', () => {
    const problems: string[] = []
    for (const r of rows()) {
      if (r.status !== 'implemented' && r.status !== 'baseline-pending') continue
      if (!r.file || !r.test) {
        problems.push(`${r.id}: needs file + test`)
        continue
      }
      const p = join(DESKTOP_ROOT, r.file)
      if (!existsSync(p)) {
        problems.push(`${r.id}: ${r.file} does not exist`)
        continue
      }
      const { found, fails } = findTest(readFileSync(p, 'utf8'), r.test)
      if (!found) problems.push(`${r.id}: no it()/test() named "${r.test}" in ${r.file}`)
      else if (r.status === 'implemented' && fails) problems.push(`${r.id}: listed implemented but is it.fails`)
      else if (r.status === 'baseline-pending' && !fails)
        problems.push(`${r.id}: listed baseline-pending but is a plain it — flip the inventory row`)
    }
    expect(problems).toEqual([])
  })

  it('every pending row names its planned home and is not secretly already there; every manual-evidence row records evidence or its pending owner', () => {
    const problems: string[] = []
    for (const r of rows()) {
      if (r.status === 'pending') {
        if (!r.file || !r.test || !/^P\d/.test(r.phase)) problems.push(`${r.id}: pending needs file + test + owning phase`)
        else if (existsSync(join(DESKTOP_ROOT, r.file)) && findTest(readFileSync(join(DESKTOP_ROOT, r.file), 'utf8'), r.test).found)
          problems.push(`${r.id}: listed pending but a test with that exact name exists — update the status`)
      }
      if (r.status === 'manual-evidence' && !(typeof r.evidence === 'string' && r.evidence.trim().length > 20))
        problems.push(`${r.id}: manual-evidence needs a real evidence pointer or "pending — <owner>"`)
    }
    expect(problems).toEqual([])
  })

  it('no ZIM test file carries .skip/.todo/.only, and every it.fails in the ZIM suites is a listed baseline-pending row', () => {
    const all = rows()
    const listedFiles = new Set(all.filter((r) => r.file).map((r) => r.file as string))
    // This file is itself listed (the L2 / plural-pair rows) but its regexes and messages spell the
    // patterns they hunt for, so the net skips it — it holds no tests of the ZIM feature anyway.
    const zimFiles = walkTests(join(DESKTOP_ROOT, 'tests')).filter(
      (p) => basename(p) !== 'repo-hygiene.test.ts' && (/zim/i.test(basename(p)) || listedFiles.has(rel(p)))
    )
    expect(zimFiles.length).toBeGreaterThan(5) // the walk really walked
    const baselines = new Set(all.filter((r) => r.status === 'baseline-pending').map((r) => `${r.file}::${r.test}`))
    const problems: string[] = []
    for (const p of zimFiles) {
      const src = readFileSync(p, 'utf8')
      const focus = /\b(?:it|test|describe)\.(?:skip|todo|only)\(/.exec(src)
      if (focus) problems.push(`${rel(p)}: ${focus[0]}`)
      const failsRe = /\b(?:it|test)\.fails\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g
      for (let m = failsRe.exec(src); m !== null; m = failsRe.exec(src)) {
        const key = `${rel(p)}::${m[2]}`
        if (!baselines.has(key)) problems.push(`${rel(p)}: it.fails("${m[2]}") is not a baseline-pending inventory row`)
      }
    }
    expect(problems).toEqual([])
  })

  it('the drive zim/ dir is git-ignored, anchored like /runtime/ (PR #294 L2)', () => {
    const lines = repoText('.gitignore').split(/\r?\n/)
    expect(lines).toContain('/zim/')
    // Anchored ONLY — a bare `zim/` would un-track apps/desktop/src/main/services/zim/ (the /runtime/ bug).
    expect(lines.filter((l) => /^\/?zim\/?$/.test(l.trim()))).toEqual(['/zim/'])
  })

  // PR #294 review INFO: the chat.scope.projectCount pair had been split apart in a catalog. Every
  // catalog keeps all the forms of each plural base on consecutive lines, in CLDR order; a language
  // with more forms than .one/.other (Russian .few/.many, French .many) puts them in between. One
  // row per registered language, so the rows cannot come out empty, and the parse must find every
  // plural base the loaded catalog has; i18n-unused-keys.test.ts refuses a catalog file of a
  // language that is not registered.
  it.each(UI_LANGUAGE_CODES.map((code) => [`${code}.ts`, code, join(I18N_DIR, `${code}.ts`)] as const))(
    '%s: all forms of every plural base are consecutive lines in CLDR order (PR #294 review INFO, split plural pair)',
    (_name, code, file) => {
      const { bases, problems } = everyPluralBaseLayout(file, readFileSync(file, 'utf8'))
      const loaded = Object.keys(catalogOf(code))
        .filter((key) => key.endsWith('.one'))
        .map((key) => key.slice(0, -'.one'.length))
        .sort()
      expect(bases).toEqual(loaded)
      expect(problems).toEqual([])
    }
  )

  it.each([
    ['the .one/.other pair on consecutive lines', ["  'n.count.one': '{count} x',", "  'n.count.other': '{count} xs',"], []],
    [
      'four forms in CLDR order, one value wrapped',
      ["  'n.count.one': '{count} x',", "  'n.count.few':", "    '{count} xa',", "  'n.count.many': '{count} xb',", "  'n.count.other': '{count} xc',"],
      []
    ],
    [
      '.other above .few',
      ["  'n.count.one': '{count} x',", "  'n.count.other': '{count} xc',", "  'n.count.few': '{count} xa',"],
      ['n.count: forms out of CLDR order (one, other, few)']
    ],
    [
      'another key between the forms',
      ["  'n.count.one': '{count} x',", "  'n.label': 'X',", "  'n.count.other': '{count} xs',"],
      ['n.count.other: not on the line after n.count.one']
    ],
    [
      'a comment between the forms',
      ["  'n.count.one': '{count} x',", '  // note', "  'n.count.other': '{count} xs',"],
      ['n.count.other: not on the line after n.count.one']
    ],
    ['no .other', ["  'n.count.one': '{count} x',"], ['n.count.other: missing']]
  ])('the layout check on a fixture catalog: %s', (_title, lines, problems) => {
    const text = `export const xx = {\n${lines.join('\n')}\n}\n`
    expect(pluralFormLayoutProblems('xx.ts', text, 'n.count')).toEqual(problems)
  })

  it('T17 security-model.md carries the kiwix-serve exception to the per-spawn-key claim and the R-9 wording is present in security-model.md, PRIVACY.md and known-limitations.md', () => {
    // #301 P5, findings DOC-1 / M1: the pre-P5 text claimed EVERY sidecar's own HTTP port is
    // closed by the per-spawn API key. kiwix-serve has no such key (it implements no request
    // authentication upstream), so that claim must be carved out by name, not just qualified by
    // a new subsection sitting beside unqualified prose (plan §9.19 (f)1-2).
    const paragraphContains = (text: string, startMarker: string, needle: string): boolean => {
      const start = text.indexOf(startMarker)
      if (start === -1) return false
      const end = text.indexOf('\n\n', start)
      const para = end === -1 ? text.slice(start) : text.slice(start, end)
      return para.includes(needle)
    }
    const securityModel = repoText('docs', 'security-model.md')
    const privacy = repoText('PRIVACY.md')
    const knownLimitations = repoText('docs', 'known-limitations.md')
    const userGuide = repoText('docs', 'user-guide.md')
    // Markdown source soft-wraps a long sentence across lines; collapse whitespace runs to a
    // single space on both sides so a wrapped quote still counts as verbatim.
    const oneLine = (s: string): string => s.replace(/\s+/g, ' ')

    expect(
      paragraphContains(securityModel, '**Sidecar requests are authenticated', 'kiwix-serve'),
      'the "Sidecar requests are authenticated" paragraph must name kiwix-serve as the exception'
    ).toBe(true)
    expect(
      paragraphContains(securityModel, "**The sidecars' own HTTP ports**", 'kiwix-serve'),
      'the "sidecars\' own HTTP ports … closed by the per-spawn key" item must carve out kiwix-serve'
    ).toBe(true)
    expect(
      /^#### kiwix-serve — the one unauthenticated sidecar/m.test(securityModel),
      'security-model.md must carry the dedicated kiwix-serve subsection heading'
    ).toBe(true)
    expect(securityModel.includes('R-9'), 'security-model.md must record residual R-9').toBe(true)
    expect(knownLimitations.includes('R-9'), 'known-limitations.md must record residual R-9').toBe(true)

    // The one user-facing R-9 sentence (plan §9.19 (f)3), VERBATIM across every mirror.
    const sentence =
      'While the workspace is unlocked and a knowledge pack has been used in a chat, other ' +
      'programs running under your own user account on this computer can read the enabled ' +
      'packs through the pack server, which has no password of its own; locking or quitting ' +
      'stops it.'
    expect(oneLine(privacy).includes(sentence), 'PRIVACY.md must quote the R-9 sentence verbatim').toBe(true)
    expect(
      oneLine(knownLimitations).includes(sentence),
      'known-limitations.md must quote the R-9 sentence verbatim'
    ).toBe(true)
    expect(oneLine(userGuide).includes(sentence), 'user-guide.md must quote the R-9 sentence verbatim').toBe(
      true
    )
    expect(
      oneLine(securityModel).includes(sentence),
      'security-model.md must quote the R-9 sentence verbatim (the counterpart it introduces)'
    ).toBe(true)
  })

  it('the network-inventory sentence is stated identically wherever it lives (#339 P8-5)', () => {
    // The app's network footprint grew a third leg (the optional kiwix-tools family, #339
    // P8-1/P8-2) and a fourth (the optional OCR language files, #410): models + the AI engine +
    // the optional knowledge-pack tools + the optional OCR files, all behind the same gate. This
    // ONE sentence is the shared statement of that inventory — pinned
    // VERBATIM across every doc that states it, and echoed in the Settings/Privacy tab hint
    // (en.ts `privacy.network.hint`) so the UI copy cannot drift from the docs silently.
    const oneLine = (s: string): string => s.replace(/\s+/g, ' ')
    const sentence =
      'The only things the app ever downloads are AI models, the AI engine, the optional ' +
      'knowledge-pack tools and the optional text-recognition (OCR) files — each one only after ' +
      'you confirm it, each one verified before use.'
    const privacy = repoText('PRIVACY.md')
    const readme = repoText('README.md')
    const userGuide = repoText('docs', 'user-guide.md')
    const securityModelDoc = repoText('docs', 'security-model.md')

    expect(oneLine(privacy).includes(sentence), 'PRIVACY.md must state the sentence verbatim').toBe(true)
    expect(oneLine(readme).includes(sentence), 'README.md must state the sentence verbatim').toBe(true)
    expect(oneLine(userGuide).includes(sentence), 'user-guide.md must state the sentence verbatim').toBe(
      true
    )
    expect(
      oneLine(securityModelDoc).includes(sentence),
      'security-model.md must state the sentence verbatim'
    ).toBe(true)
    expect(
      oneLine(en['privacy.network.hint']).includes(sentence),
      'en.ts privacy.network.hint must state the sentence verbatim so the UI cannot drift from the docs'
    ).toBe(true)
  })

  it('no living doc or English UI string still states a retired, shorter inventory (#410)', () => {
    // The sentence test above only asserts the CURRENT wording is present — an old copy left
    // beside it (a second paragraph, another doc, another UI key) passed it. When the inventory
    // gained the OCR files (#410), six such copies were found by review, not by this net. The
    // frozen archive `docs/build-log.md` is exempt: it keeps retired text verbatim by design.
    const oneLine = (s: string): string => s.replace(/\s+/g, ' ')
    const retired =
      'The only things the app ever downloads are AI models, the AI engine and the optional ' +
      'knowledge-pack tools —'
    const docs = [
      ...readdirSync(REPO_ROOT).filter((f) => f.endsWith('.md')).map((f) => join(REPO_ROOT, f)),
      ...readdirSync(join(REPO_ROOT, 'docs'))
        .filter((f) => f.endsWith('.md') && f !== 'build-log.md')
        .map((f) => join(REPO_ROOT, 'docs', f))
    ]
    const offenders = docs.filter((f) => oneLine(readFileSync(f, 'utf8')).includes(retired))
    const uiKeys = Object.entries(en)
      .filter(([, value]) => oneLine(value).includes(retired))
      .map(([key]) => `en.ts ${key}`)
    expect([...offenders, ...uiKeys]).toEqual([])
  })
})

// #512 (PR #524): `scripts/fetch-runtime.sh` was committed as 100644, so the documented direct call
// (`scripts/fetch-runtime.sh --target …`) failed with "Permission denied" on the rig. The scripts
// call each other through `bash`, which hid it. Every tracked shell script under scripts/ must be
// executable in the git index (launchers get their bit from build-commercial-drive at drive time).
describe('repo hygiene — scripts/*.sh are executable in git (#512)', () => {
  let index = ''
  try {
    index = execFileSync('git', ['ls-files', '-s', '--', 'scripts/*.sh'], { cwd: REPO_ROOT, encoding: 'utf8' })
  } catch {
    index = '' // not a git checkout (e.g. a source tarball) — nothing to check
  }
  it.skipIf(index === '')('every scripts/*.sh has mode 100755', () => {
    const lines = index.trim().split('\n')
    expect(lines.length).toBeGreaterThanOrEqual(7)
    const notExecutable = lines.filter((l) => !l.startsWith('100755 ')).map((l) => l.split('\t')[1])
    expect(notExecutable).toEqual([])
  })
})

// W-81 (app-update plan, T2.8): `.gitignore` had an unanchored `release/`, meant for electron-builder's output
// (`electron-builder.yml` `directories.output: release`, i.e. apps/desktop/release/). It also ignored every file under
// scripts/release/ (the update wave's snapshot, payload, signing and check tools) and any fixture folder named release/,
// so a plain `git add` skipped them and a PR could merge without them. Walking the real folders cannot catch that: git
// says nothing about a tracked file, and an ignored one never reaches CI. So the row asks git to judge MADE-UP paths by
// the rules alone (`--no-index`): one per folder the wave commits into, one per trap name its later fixtures carry (a
// nested release/, the drive marker, and the drive folders whose rules are anchored to the root: a bare `runtime/` once
// un-tracked the runtime service). The build output must stay ignored, which also proves the judge can see a match.
// Names the repo ignores everywhere on purpose (`*.log`, `*.db`, `*.sqlite`, `*.bin`, `*.key`, `models/`, `workspace/`,
// `logs/`, `dist/`, `out/`) are not probed: a fixture avoids them. The verdict includes the box's own excludes, so a red
// on one box only can name a personal rule (`git check-ignore -v --no-index <path>` says which).
describe("repo hygiene — no ignore rule drops the update wave's release tools or golden fixtures (W-81)", () => {
  let inCheckout = false
  try {
    inCheckout = execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim() === 'true'
  } catch {
    inCheckout = false // not a git checkout (e.g. a source tarball) — nothing to judge
  }
  /** The probes git's ignore rules match (`--stdin` without `-v`, so a negated rule counts as not ignored). */
  const ignoredAmong = (probes: string[]): string[] => {
    try {
      const input = `${probes.join('\n')}\n`
      const out = execFileSync('git', ['check-ignore', '--no-index', '--stdin'], { cwd: REPO_ROOT, encoding: 'utf8', input })
      return out.split('\n').map((l) => l.trim()).filter((l) => l !== '')
    } catch (err) {
      if ((err as { status?: number }).status === 1) return [] // exit 1: no probe is ignored; 128 (git refused) rethrows
      throw err
    }
  }
  const fixtures = 'apps/desktop/tests/fixtures'
  const notIgnored = [
    // one per folder
    'scripts/release/probe.mjs',
    `${fixtures}/readers/v0.0.0/probe.cjs`,
    `${fixtures}/updates/vectors/probe.json`,
    `${fixtures}/workspace-history/v0.0.0/probe.json`,
    `${fixtures}/vault-golden/v0.0.0-workspace.json`,
    `${fixtures}/golden-fixtures.sha256`, // the golden-fixture manifest's own path
    // one per trap name
    `${fixtures}/readers/set/release/probe.json`,
    `${fixtures}/readers/set/.hilbertraum-runtime.json`,
    `${fixtures}/readers/set/runtime/probe.json`,
    `${fixtures}/readers/set/zim/probe.json`,
    `${fixtures}/readers/set/ocr/probe.json`,
    `${fixtures}/readers/set/tmp/probe.json`
  ]
  const stayIgnored = ['apps/desktop/release/win-unpacked/HilbertRaum.exe', 'release/HilbertRaum.AppImage']
  it.skipIf(!inCheckout)('ignores exactly the build output among the probes (scripts/release/ and the fixture folders are tracked)', () => {
    expect(ignoredAmong([...notIgnored, ...stayIgnored])).toEqual(stayIgnored)
  })
})

// T2.8 (app-update plan C14, W-53, W-80 (d)): the golden fixtures are captures of released code's own output (the vault
// descriptors) and bundles of released code (the reader snapshots). Release 1 is judged against them for ever, and no
// rerun reproduces a descriptor (its salt and key are random), so their bytes are locked here. The manifest
// tests/fixtures/golden-fixtures.sha256 is `sha256sum` text: `<64 hex>  <path under tests/fixtures/, forward slashes>`,
// LF only (fixtures are stored byte for byte, `.gitattributes`, so a CRLF line would be committed as one), sorted by
// path, one line per file. The folders of ALWAYS_GOLDEN are golden whatever the manifest says, so deleting a folder's
// last line unlocks nothing (the wave review's L-5), and so is every other top-level folder a line names: each file of a
// golden folder needs a line, so a fixture cannot join, change or go missing unseen. A later phase adds lines only.
// By hand: `cd apps/desktop/tests/fixtures && sha256sum -c golden-fixtures.sha256`.
describe('repo hygiene — every golden fixture matches the sha256 manifest (T2.8)', () => {
  const fixtures = join(DESKTOP_ROOT, 'tests', 'fixtures')
  const ALWAYS_GOLDEN = ['display-map', 'readers', 'release-tooling', 'schema-meta', 'updates', 'vault-golden']
  const LINE = /^([0-9a-f]{64}) {2}((?:[A-Za-z0-9_.@+-]+\/)+[A-Za-z0-9_.@+-]+)$/

  it('lists every file of the golden folders once, with the sha256 of its bytes', () => {
    const bytes = readFileSync(join(fixtures, 'golden-fixtures.sha256'))
    const text = bytes.toString('utf8')
    const problems: string[] = []
    if (bytes.includes(0x0d)) problems.push('the manifest holds a carriage return (LF only)')
    if (!text.endsWith('\n')) problems.push('the manifest does not end with a newline')
    const listed = new Map<string, string>()
    text.replace(/\n$/, '').split('\n').forEach((line, i) => {
      const m = LINE.exec(line)
      if (!m || m[2].split('/').some((s) => s === '.' || s === '..')) problems.push(`line ${i + 1} is not "<sha256>  <dir>/<file>": ${line}`)
      else if (listed.has(m[2])) problems.push(`${m[2]} is listed twice`)
      else listed.set(m[2], m[1])
    })
    const paths = [...listed.keys()]
    if (paths.join('\n') !== [...paths].sort().join('\n')) problems.push('the lines are not sorted by path')
    for (const [path, sha256] of listed) {
      const file = join(fixtures, ...path.split('/'))
      if (!existsSync(file)) problems.push(`${path} is listed but missing`)
      else if (createHash('sha256').update(readFileSync(file)).digest('hex') !== sha256) problems.push(`${path} does not match its sha256`)
    }
    const golden = new Set([...ALWAYS_GOLDEN, ...paths.map((p) => p.split('/')[0])])
    for (const dir of golden) {
      for (const file of filesUnder(join(fixtures, dir), /./)) {
        const path = file.slice(fixtures.length + 1).split('\\').join('/')
        if (!listed.has(path)) problems.push(`${path} is in a golden folder but not in the manifest`)
      }
    }
    expect(problems).toEqual([])
    expect(ALWAYS_GOLDEN.every((dir) => paths.some((p) => p.startsWith(`${dir}/`)))).toBe(true) // never an empty lock
  })
})

// App-update T11.14 (the wave review's L-7): reader-snapshots.test.ts runs release 1's own readers only once its
// RELEASE_1_TAG names release 1's tag, and skips those rows until then, so a forgotten step would stay green. Release 1 is
// the lowest v<version> tag whose keys.json holds a key (record §9.3 step 4). A tag on HEAD itself asks for nothing: the
// release's own test run, on its tag, comes before a snapshot of it can be cut. The first row speaks in a clone that has
// fetched the tag and its history, so in a full run on a developer's computer, and never in CI: CI's checkouts are one
// commit deep and hold no tag but the one they were started for, on HEAD. git is asked for local objects only.
describe('repo hygiene — once release 1 is tagged, its own readers are tested (app-update T11.14)', () => {
  const KEYS = 'apps/desktop/src/main/services/updates/keys.json'
  /** git in `cwd`, whatever repository a git hook's environment names, fetching nothing a partial clone lacks. */
  const git = (cwd: string, args: string[], input = '', more: NodeJS.ProcessEnv = {}): string => {
    const env: NodeJS.ProcessEnv = { ...process.env, GIT_NO_LAZY_FETCH: '1', ...more }
    for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[name]
    return execFileSync('git', args, { cwd, encoding: 'utf8', env, input, stdio: ['pipe', 'pipe', 'pipe'] })
  }

  /** Release 1 among the tags behind HEAD, or null. */
  const release1Behind = (repo: string): string | null => {
    const tags = git(repo, ['for-each-ref', '--merged=HEAD', '--no-contains=HEAD', '--format=%(refname:strip=2)', 'refs/tags/v*'])
      .split('\n')
      .flatMap((line) => {
        const semver = parseSemver(line.trim().slice(1))
        return semver === null ? [] : [{ tag: line.trim(), semver }]
      })
      .sort((a, b) => compareSemver(a.semver, b.semver))
    // One answer per tag, in order: the blob's id, or `<name> missing` for a tag from before keys.json.
    const blobs = git(repo, ['cat-file', '--batch-check=%(objectname)'], tags.map(({ tag }) => `refs/tags/${tag}:${KEYS}\n`).join('')).split('\n')
    const keyed = tags.find((_, i) => {
      if (!/^[0-9a-f]{40,64}$/.test(blobs[i])) return false
      const read = readKeysFile(Buffer.from(git(repo, ['cat-file', 'blob', blobs[i]])))
      return read.valid && read.keys.length > 0
    })
    return keyed?.tag ?? null
  }

  /** What `snapshots`, reader-snapshots.test.ts's text, still owes the repository's release 1. */
  const owed = (repo: string, snapshots: string): string[] => {
    const tag = release1Behind(repo)
    // The one form read is `'<tag>'` at the line's end: any other (`null` too) counts as not set, so it can only be red.
    const named = /^const RELEASE_1_TAG(?:: string \| null)? = '([^']+)'$/m.exec(snapshots)?.[1] ?? null
    return tag === null || named === tag ? [] : [`release 1 is tagged ${tag}, and RELEASE_1_TAG in reader-snapshots.test.ts is ${named ?? 'not set'}: cut its reader snapshots and set it (T11.14)`]
  }

  let inCheckout = false
  try {
    inCheckout = git(REPO_ROOT, ['rev-parse', '--is-inside-work-tree']).trim() === 'true'
  } catch {
    inCheckout = false // no git checkout (a source tarball): no tag to read
  }
  it.skipIf(!inCheckout)('reader-snapshots.test.ts names release 1 as soon as its tag lies behind HEAD', () => {
    expect(owed(REPO_ROOT, readFileSync(join(DESKTOP_ROOT, 'tests', 'integration', 'reader-snapshots.test.ts'), 'utf8'))).toEqual([])
  })

  it('in a repository of its own: a tag without a key and the tag on HEAD ask for nothing; the first keyed tag behind HEAD asks for its name', () => {
    const root = tempRoot('hygiene-release-1')
    const repo = join(root, 'repo')
    writeFileSync(join(root, 'gitconfig'), '')
    mkdirSync(dirname(join(repo, KEYS)), { recursive: true })
    const run = (...args: string[]): string =>
      git(repo, ['-c', 'user.name=hygiene-test', '-c', 'user.email=hygiene-test@example.invalid', ...args], '', { GIT_CONFIG_GLOBAL: join(root, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' })
    const committed = readKeysFile(readFileSync(join(REPO_ROOT, KEYS)))
    const marker = committed.valid ? committed.value.slice(0, committed.value.indexOf(':') + 1) : expect.unreachable('the committed keys.json does not read')
    const key = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
    const commit = (keys: string, tag?: string): void => {
      writeFileSync(join(repo, KEYS), `${JSON.stringify({ key_set: marker + keys }, null, 2)}\n`)
      run('add', '-A')
      run('commit', '-q', '--allow-empty', '-m', tag ?? 'after the release')
      if (tag !== undefined) run('tag', tag)
    }
    const naming = (value: string): string => `const RELEASE_1_TAG: string | null = ${value}\n`
    const asks = (named: string): string[] => [`release 1 is tagged v0.2.0, and RELEASE_1_TAG in reader-snapshots.test.ts is ${named}: cut its reader snapshots and set it (T11.14)`]
    run('init', '-q')
    commit('', 'v0.1.67')
    commit(key, 'v0.2.0')
    expect(owed(repo, naming('null'))).toEqual([])
    commit(key, 'v0.10.0')
    commit(key)
    expect(owed(repo, naming('null'))).toEqual(asks('not set'))
    expect(owed(repo, naming("'v0.10.0'"))).toEqual(asks('v0.10.0'))
    expect(owed(repo, naming("'v0.2.0'"))).toEqual([])
  })
})

// App-update C8 (docs/app-updates.md §2.7 "Test keys", §10.7 "No private key"; T4.1, widened by T4.5 L-1): no file under
// tests/fixtures/ holds a private key, test keys included. The vector generators make each key pair in memory and write
// only its public half; this row refuses, in every file there whatever its extension or folder: the start of a PKCS#8
// Ed25519 private key, v1 (RFC 5208) or v2 (RFC 5958's OneAsymmetricKey, which adds the public key: a SEQUENCE of 0x51
// bytes with RFC 5958's implicit `[1]`, of 0x53 where an encoder wraps the BIT STRING; Node 24 loads both), as hex in
// either case or as base64; a PEM `PRIVATE KEY` armor line; and a JWK private key (a `"kty"` key with the value `"OKP"`
// beside a `"d"` key). What it cannot catch: a raw 32-byte seed (or a seed followed by its public key), which no text
// tells from a public key or a hash (each generator's review holds that case); a key inside a base64 payload (the
// base64 start is found only where the key's DER begins the encoded bytes, or a multiple of three bytes into them, and a
// PEM text encoded again is not decoded); a key in any other encoding; and a file outside tests/fixtures/.
describe('repo hygiene — no private key under tests/fixtures/ (app-update C8, record §10.7)', () => {
  const dir = join(DESKTOP_ROOT, 'tests', 'fixtures')
  const PKCS8_ED25519_HEX = '302e020100300506032b657004220420'
  const PKCS8_ED25519_BASE64 = 'MC4CAQAw' + 'BQYDK2VwBCIEI' // in two parts, so this file is no match for a secret scanner
  // v2's two SEQUENCE lengths (0x51, 0x53), also in parts.
  const PKCS8_V2_ED25519_HEX = ['3051', '3053'].map((start) => start + '020101' + '300506032b657004220420')
  const PKCS8_V2_ED25519_BASE64 = ['MFEC', 'MFMC'].map((start) => start + 'AQEw' + 'BQYDK2VwBCIEI')
  const PEM_PRIVATE = /-----BEGIN(?: [A-Z0-9]+)* PRIVATE KEY-----/

  /** The private-key forms a text holds, by name. */
  const privateKeyForms = (text: string): string[] => {
    const found: string[] = []
    const lower = text.toLowerCase()
    if (lower.includes(PKCS8_ED25519_HEX)) found.push('PKCS#8 Ed25519 key (hex)')
    if (text.includes(PKCS8_ED25519_BASE64)) found.push('PKCS#8 Ed25519 key (base64)')
    if (PKCS8_V2_ED25519_HEX.some((needle) => lower.includes(needle))) found.push('PKCS#8 v2 Ed25519 key (hex)')
    if (PKCS8_V2_ED25519_BASE64.some((needle) => text.includes(needle))) found.push('PKCS#8 v2 Ed25519 key (base64)')
    if (PEM_PRIVATE.test(text)) found.push('a PRIVATE KEY line')
    if (/"kty"\s*:\s*"OKP"/.test(text) && /"d"\s*:/.test(text)) found.push('a JWK private key')
    return found
  }

  it('no file there holds the start of a PKCS#8 Ed25519 key, a PRIVATE KEY line or a JWK private key', () => {
    const files = filesUnder(dir, /./) // throws on zero, so the scan cannot pass on nothing
    // latin1 reads every byte as one character, so a binary file is scanned too and never throws.
    const offenders = files.flatMap((p) =>
      privateKeyForms(readFileSync(p, 'latin1')).map((form) => `${relative(DESKTOP_ROOT, p).split(sep).join('/')}: ${form}`)
    )
    expect(offenders).toEqual([])
  })

  it('the scan finds each form (hex in either case) and passes public keys and prose', () => {
    const pem = (label: string): string => `-----BEGIN ${label}-----\nAAAA\n-----END ${label}-----\n`
    expect(privateKeyForms(`{"pkcs8":"${PKCS8_ED25519_HEX}00"}`)).toEqual(['PKCS#8 Ed25519 key (hex)'])
    expect(privateKeyForms(PKCS8_ED25519_HEX.toUpperCase())).toEqual(['PKCS#8 Ed25519 key (hex)'])
    expect(privateKeyForms(`${PKCS8_ED25519_BASE64}g`)).toEqual(['PKCS#8 Ed25519 key (base64)'])
    // v2, both lengths (T4.5 L-1): each built from its DER start, a seed of zeros after it.
    for (const len of ['51', '53']) {
      const v2 = Buffer.from(`30${len}020101300506032b657004220420` + '00'.repeat(32), 'hex')
      expect(privateKeyForms(`{"pkcs8":"${v2.toString('hex')}"}`), len).toEqual(['PKCS#8 v2 Ed25519 key (hex)'])
      expect(privateKeyForms(v2.toString('hex').toUpperCase()), len).toEqual(['PKCS#8 v2 Ed25519 key (hex)'])
      expect(privateKeyForms(`"${v2.toString('base64')}"`), len).toEqual(['PKCS#8 v2 Ed25519 key (base64)'])
    }
    expect(privateKeyForms(pem('PRIVATE KEY'))).toEqual(['a PRIVATE KEY line'])
    expect(privateKeyForms(pem('OPENSSH PRIVATE KEY'))).toEqual(['a PRIVATE KEY line'])
    expect(privateKeyForms('{"kty":"OKP","crv":"Ed25519","x":"AAAA","d":"AAAA"}')).toEqual(['a JWK private key'])
    expect(privateKeyForms('{\n  "kty" : "OKP",\n  "crv": "Ed25519",\n  "d"\t:\n "AAAA"\n}')).toEqual(['a JWK private key'])
    // Public halves, other key types and prose about the rule pass.
    for (const text of [
      'MCowBQYDK2VwAyEA' + 'A'.repeat(43) + '=', // an Ed25519 SPKI in base64 (record §2.7)
      '302a300506032b6570032100' + '00'.repeat(32), // the same in hex
      PKCS8_ED25519_BASE64.toLowerCase(), // base64 is case-sensitive
      pem('PUBLIC KEY'),
      '{"kty":"OKP","crv":"Ed25519","x":"AAAA"}', // a JWK public key
      'No file holds a PRIVATE KEY line, a "kty" of "OKP" or a "d" key.'
    ]) {
      expect(privateKeyForms(text), text).toEqual([])
    }
  })
})

// App-update M-1 (T4.5 security review; docs/app-updates.md §2.7 "Test keys", plan C8): no key of the committed keys.json
// is a test key. Under K1 any one embedded key signs alone for the life of a build, and neither the release guard (it
// compares the build with this file) nor a key count (it counts this file) tells a test key from a real one, so this
// row compares the keys themselves, by id (§2.7, "A key's id"). None may be one of RFC 8032 §7.1's five test keys (the
// RFC prints their private halves; taken from spec/ed25519.json's PUBLIC KEY values), nor a public key a committed
// vector names: an entry of a `keys` list, of a `keySet` string, or of the `key_set` in a `keysJson` text, at any depth
// of any .json under tests/fixtures/updates/ (T6.0b widened it from updates/vectors/, so the golden update file's key
// set, updates/golden-keys.json, and any later key-bearing fixture there are covered).
// keys.json is read as the file readers read it (`readKeysFile`,
// through the one parser), so a file that does not read fails here too. Not caught: a test key that no committed file
// names (a key a test makes at run time, the walk's one-time key, §10.4); the key proof and the owner's key count (§2.8)
// keep those out. The set is empty until the key ceremony, so the second and third rows prove the check on keys of
// their own.
describe('repo hygiene — the committed keys.json holds no RFC 8032 test key and no vector key (app-update M-1, C8)', () => {
  const KEYS_JSON = join(DESKTOP_ROOT, 'src', 'main', 'services', 'updates', 'keys.json')
  const UPDATES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
  const VECTORS = join(UPDATES, 'vectors')
  const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex') // record §2.7, "Shape"
  const idOf = (der: Buffer): string => createHash('sha256').update(der).digest('hex')
  const readJson = (...rel: string[]): unknown => JSON.parse(readFileSync(join(VECTORS, ...rel), 'utf8'))

  /** The ids of RFC 8032 §7.1's five keys, from spec/ed25519.json's `publicKey` (the RFC's printed hex). */
  const rfc8032Ids = (): Set<string> =>
    new Set((readJson('spec', 'ed25519.json') as Array<{ publicKey: string }>).map((v) => idOf(Buffer.concat([SPKI_PREFIX, Buffer.from(v.publicKey, 'hex')]))))

  /** The ids of the keys a parsed vector file names in a `keys` list, a `keySet` or a `keysJson` text, at any depth. */
  const keyIdsIn = (value: unknown, ids: Set<string> = new Set()): Set<string> => {
    const add = (entry: unknown): void => {
      if (typeof entry !== 'string') return
      const der = Buffer.from(entry, 'base64') // lenient on purpose: a vector's malformed entry may still hold a key
      if (der.length === SPKI_PREFIX.length + 32 && der.subarray(0, SPKI_PREFIX.length).equals(SPKI_PREFIX)) ids.add(idOf(der))
    }
    const addSet = (keySet: unknown): void => {
      if (typeof keySet === 'string') keySet.slice(keySet.indexOf(':') + 1).split(',').forEach(add)
    }
    if (Array.isArray(value)) value.forEach((item) => keyIdsIn(item, ids))
    else if (typeof value === 'object' && value !== null) {
      for (const [name, field] of Object.entries(value)) {
        if (name === 'keys' && Array.isArray(field)) field.forEach(add)
        if (name === 'keySet') addSet(field)
        if (name === 'keysJson' && typeof field === 'string') {
          try {
            addSet((JSON.parse(field.charCodeAt(0) === 0xfeff ? field.slice(1) : field) as { key_set?: unknown } | null)?.key_set)
          } catch {
            // a vector's keys.json text that is no JSON names no key here
          }
        }
        keyIdsIn(field, ids)
      }
    }
    return ids
  }

  let known: { readonly rfc: Set<string>; readonly vectors: Set<string> } | undefined
  const knownKeys = (): { readonly rfc: Set<string>; readonly vectors: Set<string> } =>
    (known ??= { rfc: rfc8032Ids(), vectors: filesUnder(UPDATES, /\.json$/).reduce((ids, path) => keyIdsIn(JSON.parse(readFileSync(path, 'utf8')), ids), new Set<string>()) })

  /** The test keys among the keys of the keys.json at `path`: one line per finding, in the set's order. */
  const testKeysIn = (path: string): string[] => {
    const read = readKeysFile(readFileSync(path))
    if (!read.valid) return [`keys.json does not read (${read.fault})`]
    const { rfc, vectors } = knownKeys()
    return read.keys.flatMap(({ id }) => [
      ...(rfc.has(id) ? [`${id}: one of RFC 8032 §7.1's five test keys`] : []),
      ...(vectors.has(id) ? [`${id}: a public key a committed vector names`] : [])
    ])
  }

  it('no key of the committed keys.json is an RFC 8032 test key or a key a committed vector names', () => {
    expect(testKeysIn(KEYS_JSON)).toEqual([])
  })

  it('a scratch keys.json: an RFC 8032 key and vector keys are named, a key no file names passes', () => {
    // RFC 8032 TEST 1's key and id as spec/ed25519.json holds them (the id computed by a second tool, PROVENANCE.md), the
    // first key of a positive and of a negative envelope vector, and a key made here (its public half only).
    const rfc = (readJson('spec', 'ed25519.json') as Array<{ spki: string; keyId: string }>)[0]!
    const vectorKey = (...rel: string[]): string => (readJson(...rel) as Array<{ keys?: string[] }>).find((v) => (v.keys ?? []).length > 0)!.keys![0]!
    const positive = vectorKey('positive', 'vectors-envelope.json')
    const negative = vectorKey('negative', 'vectors-envelope.json')
    // The golden update file's key (T6.0b): golden-keys.json lies beside vectors/, not under it.
    const golden = (JSON.parse(readFileSync(join(UPDATES, 'golden-keys.json'), 'utf8')) as { keys: string[] }).keys[0]!
    const fresh = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
    const committed = readKeysFile(readFileSync(KEYS_JSON))
    const marker = committed.valid ? committed.value.slice(0, committed.value.indexOf(':') + 1) : ''
    expect(marker).not.toBe('')
    const named = (key: string): string => `${idOf(Buffer.from(key, 'base64'))}: a public key a committed vector names`
    const dir = mkdtempSync(join(tmpdir(), 'hr-hygiene-keys-'))
    try {
      const write = (name: string, text: string): string => {
        writeFileSync(join(dir, name), text)
        return join(dir, name)
      }
      const keysJson = (keys: string[]): string => `${JSON.stringify({ key_set: marker + keys.join(',') }, null, 2)}\n`
      expect(testKeysIn(write('test-keys.json', keysJson([rfc.spki, fresh, positive, negative, golden])))).toEqual([
        `${rfc.keyId}: one of RFC 8032 §7.1's five test keys`,
        named(rfc.spki),
        named(positive),
        named(negative),
        named(golden)
      ])
      expect(testKeysIn(write('fresh-key.json', keysJson([fresh])))).toEqual([])
      expect(testKeysIn(write('no-set.json', '{}\n'))).toEqual(['keys.json does not read (not-a-string)'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    expect(knownKeys().rfc.size).toBe(5)
  })

  it('the vector reader takes a key from a keys list, a keySet and a keysJson text at any depth, and skips malformed ones', () => {
    const keys = Array.from({ length: 3 }, () => generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }))
    const [a, b, c] = keys.map((der) => der.toString('base64'))
    const bom = String.fromCharCode(0xfeff) // the file readers refuse it; the key in the text is still named
    const found = keyIdsIn([
      { keys: [a, 7, 'not base64'] },
      { nested: [{ deeper: { keySet: `any-marker:${b}` } }] },
      { other: { keysJson: `${bom}${JSON.stringify({ key_set: `any-marker:${c}` })}` } },
      { keysJson: '{"key_set":' },
      { keySet: 7 }
    ])
    expect([...found].sort()).toEqual(keys.map(idOf).sort())
  })
})

// App-update F-27 (W-64, rule d; docs/app-updates.md §7.7, "File names in the workspace"). At every start of an encrypted
// workspace, before any password, `shredStalePlaintext` (workspace-vault.ts) overwrites and removes every file in
// `workspace/documents/` and `workspace/images/` whose name passes one of two tests: it holds `.parse`, or it ends `.tmp`.
// Those are the names of transients (a decrypted working copy, a write temp), so nothing is lost. Release 1 is the oldest
// version that will ever open a workspace, and its sweep can never be changed in the field: a later version that stores
// a file under a name the sweep matches loses that file at the first start after a "Go back". The stored copy of a
// document is `<id><ext>` in a plaintext workspace and `<id><ext>.enc` in an encrypted one (`prepareDocument`,
// ingestion/index.ts), `<id>` a UUID and `<ext>` the extension of the imported file, so a file type added to the readable
// set (`supportedExtensions()`, the parsers' own list) is what could bring such a name in. This row fails then.
// It reads the sweep's tests out of the function's own text (they are the frozen half) and takes the extensions from the
// production list. Not covered: a file of a type the app refuses keeps its own extension in its stored copy, whatever it
// is, and the image history's copies take theirs from a private table of two (`vision/history.ts`).
describe('repo hygiene — no stored copy takes a name the start sweep shreds (app-update F-27, W-64)', () => {
  type NameTest = { readonly method: string; readonly text: string }

  /** The tests `shredStalePlaintext` applies to a file name before it shreds the file: every string-method call with one
   *  string-literal argument (`name.includes('.parse')`) in the condition of an `if` whose branch calls `shredFile`. */
  function sweepNameTests(vaultSource: string): NameTest[] {
    const source = ts.createSourceFile('workspace-vault.ts', vaultSource, ts.ScriptTarget.Latest, true)
    const tests: NameTest[] = []
    const callsShred = (n: ts.Node): boolean => {
      let hit = false
      const walk = (x: ts.Node): void => {
        if (ts.isCallExpression(x) && ts.isIdentifier(x.expression) && x.expression.text === 'shredFile') hit = true
        ts.forEachChild(x, walk)
      }
      walk(n)
      return hit
    }
    const collect = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.arguments.length === 1) {
        const arg = n.arguments[0]
        if (ts.isStringLiteralLike(arg)) tests.push({ method: n.expression.name.text, text: arg.text })
      }
      ts.forEachChild(n, collect)
    }
    const inSweep = (n: ts.Node): void => {
      if (ts.isIfStatement(n) && callsShred(n.thenStatement)) collect(n.expression)
      ts.forEachChild(n, inSweep)
    }
    const find = (n: ts.Node): void => {
      if (ts.isFunctionDeclaration(n) && n.name?.text === 'shredStalePlaintext' && n.body) inSweep(n.body)
      else ts.forEachChild(n, find)
    }
    find(source)
    return tests
  }

  /** Every stored-copy name an extension list gives (plaintext and encrypted) that one of the sweep's tests matches. */
  function storedNamesTheSweepShreds(tests: readonly NameTest[], extensions: readonly string[]): string[] {
    const id = '0b9f6c1e-5a44-4d0c-9a57-3f6f0c1d2e7a' // a document id is a UUID: no dot in it
    const shredded = (name: string): boolean =>
      tests.some(({ method, text }) => {
        if (method === 'includes') return name.includes(text)
        if (method === 'endsWith') return name.endsWith(text)
        if (method === 'startsWith') return name.startsWith(text)
        throw new Error(`the sweep tests a name with .${method}(), which this row cannot apply: teach it`)
      })
    return extensions.flatMap((ext) => [`${id}${ext}`, `${id}${ext}${ENCRYPTED_DOC_SUFFIX}`]).filter(shredded)
  }

  const liveTests = (): NameTest[] =>
    sweepNameTests(readFileSync(join(DESKTOP_ROOT, 'src', 'main', 'services', 'workspace-vault.ts'), 'utf8'))

  // This pin is release 1's frozen pair. A later version that changes its own sweep never edits it: it adds a row for its
  // own pair, and keeps release 1's pair as an input of the extension check below (T2.11 Opus re-check, m-16).
  it('the sweep shreds a name that holds `.parse` or ends `.tmp`, and nothing else (frozen: release 1 runs it for ever)', () => {
    expect(liveTests()).toEqual([
      { method: 'includes', text: '.parse' },
      { method: 'endsWith', text: '.tmp' }
    ])
  })

  it('no file type the app reads gives its stored copy such a name, plaintext or encrypted', () => {
    const extensions = supportedExtensions()
    expect(extensions.length).toBeGreaterThan(0) // never an empty list
    expect(extensions.filter((ext) => !/^\.[a-z0-9]+$/.test(ext))).toEqual([]) // lower case, with the dot, as the store writes it
    expect(storedNamesTheSweepShreds(liveTests(), extensions)).toEqual([])
  })

  it('the pin itself names the copy a new type would lose, and reads a changed sweep', () => {
    const id = '0b9f6c1e-5a44-4d0c-9a57-3f6f0c1d2e7a'
    const live = liveTests()
    // `<id>.tmp` is swept; `<id>.tmp.enc` is not (it does not END `.tmp`): the plaintext copy is the one lost.
    expect(storedNamesTheSweepShreds(live, ['.pdf', '.tmp'])).toEqual([`${id}.tmp`])
    expect(storedNamesTheSweepShreds(live, ['.parsed'])).toEqual([`${id}.parsed`, `${id}.parsed${ENCRYPTED_DOC_SUFFIX}`])
    const widened = `export function shredStalePlaintext(): void {
      for (const name of names) if (name.includes('.parse') || name.endsWith('.tmp') || name.endsWith('.pdf.enc')) shredFile(name)
    }`
    expect(sweepNameTests(widened)).toHaveLength(3)
    expect(storedNamesTheSweepShreds(sweepNameTests(widened), ['.pdf'])).toEqual([`${id}.pdf${ENCRYPTED_DOC_SUFFIX}`])
    // A test outside the `if` that shreds, or in another function, is not the sweep's.
    expect(sweepNameTests(`export function other(): void { if (name.endsWith('.tmp')) shredFile(name) }`)).toEqual([])
    expect(sweepNameTests(`export function shredStalePlaintext(): void { if (name.endsWith('.enc')) keep(name) }`)).toEqual([])
  })
})

// #891: the "Use this model" channel is `runtime:use` (IPC.useModel). A "models"-prefixed spelling of it, written by
// analogy with `models:select` and then copied from comment to comment, sent readers hunting for a channel that does not
// exist. The frozen archive (docs/build-log.md) keeps retired text verbatim, so it is the one exemption.
const STALE_USE_CHANNEL = ['models', 'use'].join(':') // not written whole, so this file is not its own offender
describe(`repo hygiene — no stale ${STALE_USE_CHANNEL} channel name (#891)`, () => {
  it('names the use-model channel runtime:use in every tracked source, doc, script and config file outside docs/build-log.md', () => {
    // Every tracked file of the text types below, so a skill, a launcher, a manifest or a config comment is covered too.
    const TEXT_FILE = /\.(tsx?|[cm]?[jt]s|json|md|ya?ml|sh|ps1|cmd|command|txt|html|css)$/
    const files = execFileSync('git', ['ls-files', '-z'], { cwd: REPO_ROOT, encoding: 'utf8' })
      .split('\0')
      .filter((p) => TEXT_FILE.test(p) && p !== 'docs/build-log.md')
    expect(files.length).toBeGreaterThan(500) // the scan reads the real tree, not an empty list
    const offenders = files.filter((p) => readFileSync(join(REPO_ROOT, p), 'utf8').includes(STALE_USE_CHANNEL))
    expect(offenders).toEqual([])
  })
})

// #915: every wait in tests/ takes its ceiling from tests/helpers/hang-budget.ts. Three budgets sat outside it and never
// widened on the starved CI runners: vitest's `vi.waitFor` default (1 s, and vitest has no config key for it),
// testing-library's `asyncUtilTimeout` (1 s) and any literal `timeout:`. The setup file now raises the testing-library
// default once (asserted by tests/unit/hang-budget.dom.test.ts), so what is left to enforce here is source-level:
//   R1  every `vi.waitFor` / `vi.waitUntil` passes `{ timeout: hangBudgetMs(…) }` (or `hangBudgetMs(…)` itself, the
//       numeric form vitest also takes);
//   R2  no wait passes a LITERAL timeout: a numeric options argument, or `timeout: <number>`. That covers `vi.waitFor`,
//       `vi.waitUntil`, testing-library `waitFor` / `waitForElementToBeRemoved` (second argument) and `find(All)By*`
//       (third). Under the raised default a literal is narrower than passing nothing. An options expression this row
//       cannot read (a variable, a spread, a computed key, anything but exactly `hangBudgetMs(n)`) fails closed;
//   R3  a testing-library wait already has the 5000 setup default, so `{ timeout: hangBudgetMs(<literal below 5000>) }`
//       on one NARROWS it. `vi.waitFor` defaults to 1 s, so any `hangBudgetMs(n)` widens it. A renamed import
//       (`waitFor as wait`) is followed, and a literal `undefined` options argument counts as no options.
// A bare testing-library wait is fine. A bare `waitFor` counts as testing-library's only when the file imports it from
// `@testing-library/*`, so a local helper of that name is not a wait. A timing PROOF is an explicit assertion, never a
// wait budget (hang-budget.ts header), so no allowlist is needed.
describe('repo hygiene — every wait takes its ceiling from hang-budget (#915)', () => {
  /** Every offending wait as `file:line kind`, plus how many waits (and how many `vi.waitFor`) the walk saw. */
  const scan = (): { violations: string[]; waits: number; viWaits: number } => {
    const testsDir = join(DESKTOP_ROOT, 'tests')
    const violations: string[] = []
    let waits = 0
    let viWaits = 0
    for (const file of filesUnder(testsDir, /\.(ts|tsx|mts)$/)) {
      const text = readFileSync(file, 'utf8')
      if (!/waitFor|waitUntil|find(All)?By/.test(text)) continue // cheap prefilter: most files never wait
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
      const rel = file.slice(DESKTOP_ROOT.length + 1).replace(/\\/g, '/')
      // local name -> imported name, so `import { waitFor as wait }` is still a testing-library waitFor
      const fromTestingLibrary = new Map<string, string>()
      for (const st of source.statements) {
        if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue
        const bindings = st.importClause?.namedBindings
        if (!bindings || !ts.isNamedImports(bindings) || !st.moduleSpecifier.text.startsWith('@testing-library/')) continue
        for (const el of bindings.elements) fromTestingLibrary.set(el.name.text, el.propertyName?.text ?? el.name.text)
      }
      type Verdict = 'widening' | 'literal' | 'narrow' | 'no-timeout' | 'unreadable'
      /** A testing-library wait already has the setup default (5000), so a smaller budget narrows it; `vi.waitFor` has 1 s. */
      const judgeBudget = (expr: ts.Expression, library: boolean): Verdict => {
        if (ts.isNumericLiteral(expr)) return 'literal'
        const exactCall = ts.isCallExpression(expr) && ts.isIdentifier(expr.expression) && expr.expression.text === 'hangBudgetMs' && expr.arguments.length === 1
        if (!exactCall) return 'unreadable' // anything but exactly hangBudgetMs(n) fails closed
        if (!library) return 'widening'
        const arg = expr.arguments[0]
        if (!ts.isNumericLiteral(arg)) return 'unreadable'
        return Number(arg.text.replace(/_/g, '')) < 5000 ? 'narrow' : 'widening'
      }
      const judge = (opt: ts.Expression, library: boolean): Verdict => {
        if (ts.isIdentifier(opt) && opt.text === 'undefined') return 'no-timeout' // a literal undefined is no options
        if (!ts.isObjectLiteralExpression(opt)) return judgeBudget(opt, library) // vi.waitFor(cb, hangBudgetMs(5000)), the numeric form
        // A spread or a computed key may carry a timeout this row cannot see, so it fails closed. A quoted key is the same key.
        if (opt.properties.some((p) => ts.isSpreadAssignment(p) || (p.name && ts.isComputedPropertyName(p.name)))) return 'unreadable'
        const timeout = opt.properties.find((p) => p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === 'timeout')
        if (!timeout) return 'no-timeout'
        if (!ts.isPropertyAssignment(timeout)) return 'unreadable'
        return judgeBudget(timeout.initializer, library)
      }
      const visit = (n: ts.Node): void => {
        if (ts.isCallExpression(n)) {
          const callee = n.expression
          const viName =
            ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === 'vi' && /^(waitFor|waitUntil)$/.test(callee.name.text)
              ? callee.name.text
              : undefined
          const name = ts.isIdentifier(callee) ? (fromTestingLibrary.get(callee.text) ?? callee.text) : ts.isPropertyAccessExpression(callee) ? callee.name.text : ''
          const isLibraryWait =
            !viName && (name === 'waitFor' || name === 'waitForElementToBeRemoved') && (ts.isPropertyAccessExpression(callee) || fromTestingLibrary.has((callee as ts.Identifier).text))
          const isFind = /^find(All)?By[A-Z]\w*$/.test(name)
          if (viName || isLibraryWait || isFind) {
            waits++
            if (viName) viWaits++
            const opt = n.arguments[isFind ? 2 : 1]
            const verdict: Verdict | 'none' = opt ? judge(opt, !viName) : 'none'
            const where = `${rel}:${source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1}`
            if (viName && verdict !== 'widening') violations.push(`${where} vi.${viName} needs { timeout: hangBudgetMs(n) } (found: ${verdict})`)
            else if (!viName && verdict === 'narrow')
              violations.push(`${where} ${name}: this hangBudgetMs(n) is below the 5000 setup default, so it NARROWS the wait; drop the option, or use n of 5000 or more`)
            else if (!viName && (verdict === 'literal' || verdict === 'unreadable'))
              violations.push(`${where} ${name}: drop the ${verdict} timeout (the setup default applies), or pass { timeout: hangBudgetMs(n) } with n a number of 5000 or more`)
          }
        }
        ts.forEachChild(n, visit)
      }
      visit(source)
    }
    return { violations, waits, viWaits }
  }

  it('every vi.waitFor passes hangBudgetMs, and no wait passes a literal timeout', () => {
    const { violations, waits, viWaits } = scan()
    // The walk reads the real tree: it saw the whole wait population, not an empty or half-parsed one.
    expect(waits).toBeGreaterThan(1500)
    expect(viWaits).toBeGreaterThan(40) // catches a broken walk, not a refactor that deletes a few waits (71 today)
    expect(violations).toEqual([])
  })
})

// #960 (from #832): every renderer row ends on the unmocked-bridge check because `tests/setup.ts` registers it once, in
// an `afterEach` inside its jsdom branch. Nothing else fails when that hook goes: ~70 suites call their own check, so
// dropping the shared one would silently stop covering every other renderer file. This reads the setup file's
// structure (not its text), so reformatting, comments and renaming the import leave it green; removing the call,
// dropping the `afterEach`, moving it out of the `window` branch or unplugging the file from `setupFiles` turn it red.
describe('repo hygiene — the shared unmocked-api-call hook is registered (#960)', () => {
  function hookIsInWindowBranch(sourceText: string): boolean {
    const source = ts.createSourceFile('setup.ts', sourceText, ts.ScriptTarget.Latest, true)
    let found = false
    const calls = (n: ts.Node, name: string): boolean => {
      let hit = false
      const walk = (x: ts.Node): void => {
        if (ts.isCallExpression(x) && ts.isIdentifier(x.expression) && x.expression.text === name) hit = true
        ts.forEachChild(x, walk)
      }
      walk(n)
      return hit
    }
    const inWindowBranch = (n: ts.Node): boolean => {
      for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
        if (ts.isIfStatement(p) && /\bwindow\b/.test(p.expression.getText(source))) return true
      }
      return false
    }
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'afterEach') {
        const cb = n.arguments[0]
        const callback = cb && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) ? cb : undefined
        if (callback && calls(callback.body, 'assertNoUnexpectedApiCalls') && inWindowBranch(n)) found = true
      }
      ts.forEachChild(n, visit)
    }
    visit(source)
    return found
  }

  it('tests/setup.ts runs assertNoUnexpectedApiCalls in an afterEach inside its window branch', () => {
    expect(hookIsInWindowBranch(readFileSync(join(DESKTOP_ROOT, 'tests', 'setup.ts'), 'utf8'))).toBe(true)
  })

  it('the pin itself refuses a hook outside the branch or without the call', () => {
    expect(hookIsInWindowBranch(`if (typeof window !== 'undefined') { afterEach(() => { assertNoUnexpectedApiCalls() }) }`)).toBe(true)
    expect(hookIsInWindowBranch(`afterEach(() => { assertNoUnexpectedApiCalls() })`)).toBe(false)
    expect(hookIsInWindowBranch(`if (typeof window !== 'undefined') { afterEach(() => {}) }`)).toBe(false)
    expect(hookIsInWindowBranch(`if (typeof window !== 'undefined') { assertNoUnexpectedApiCalls() }`)).toBe(false)
  })

  it('vitest.config.ts still loads tests/setup.ts for every file', () => {
    expect(readFileSync(join(DESKTOP_ROOT, 'vitest.config.ts'), 'utf8')).toMatch(/setupFiles:\s*\[[^\]]*'\.\/tests\/setup\.ts'/)
  })
})

// App-update W-15 (spike 8; docs/app-updates.md §8.7): the renderer's `localStorage` lives in the profile folder on the
// user's computer (`%APPDATA%\@hilbertraum\desktop` on Windows), which every version and every Kit on that computer
// shares and no drive carries along. Chromium recreates a store it cannot open, and an older version may meet a newer
// one's store. So nothing whose loss changes what the app does may live there: only a UI preference that falls back to a
// default. This is the list. A new key joins it with what it holds and why losing it is harmless; anything else
// belongs in the workspace's settings. Read from the syntax tree: every `localStorage` use under src/renderer and
// src/preload must be a getItem / setItem / removeItem call whose key is a string, or a constant that is one. The
// folder `renderer/preview/` is left out: the screenshot harness, which never ships (packaging.test.ts, CODE-1).
describe('repo hygiene — the renderer keeps only listed UI preferences in localStorage (app-update W-15)', () => {
  /** key → what it holds, and what a lost or foreign value means. */
  const LOCAL_STORAGE_KEYS: Record<string, string> = {
    'hilbertraum.uiLanguage':
      'the last resolved UI language, for the screens before unlock (the setting itself is in the workspace). Lost or not a ' +
      'language this build has: those screens follow the OS language until the next unlock writes it again',
    'hilbertraum.chat.listCollapsed': "'1' when the conversation list is collapsed. Lost: the list opens expanded",
    'hilbertraum.docs.railCollapsed': "'1' when the Documents section rail is collapsed. Lost: the rail opens expanded",
    'hilbertraum.docs.locationsMoreOpen': "'1' when the rail's \"More\" list is open. Lost: it starts closed",
    // App-update T6.4b (docs/app-updates.md §8.4 "The dismissal's key and form", §8.7).
    'hilbertraum.updates.dismissedReminders':
      'the local date "Hide for 6 months" was last chosen on each update reminder (JSON, one entry per code; a write ' +
      'keeps every entry it did not set). Lost, foreign or not readable: a reminder only shows again',
    // App-update T8.10 (docs/app-updates.md §6.4 "Where its state is kept", "What clears it").
    'hilbertraum.updates.afterUpdateDismissed':
      'the version whose "After the update" card was closed with its x on this computer (JSON, `{ version }`). Lost, ' +
      'foreign or not readable: the card only shows again'
  }

  // The profile's other stores carry the same hazard as localStorage and hold nothing today, so each is refused by
  // name: a property, a `['name']` access or a bare identifier of that name, whatever it hangs on.
  const OTHER_WEB_STORAGE: Record<string, string> = {
    indexedDB: 'IndexedDB',
    caches: 'CacheStorage',
    getDirectory: 'the origin private file system (navigator.storage.getDirectory)',
    cookie: 'cookies (document.cookie)',
    openDatabase: 'Web SQL'
  }

  it('every localStorage key is on the list, and no other web storage of the profile is used', () => {
    const preview = join(DESKTOP_ROOT, 'src', 'renderer', 'preview') + sep
    const sources = [join(DESKTOP_ROOT, 'src', 'renderer'), join(DESKTOP_ROOT, 'src', 'preload')]
      .flatMap((dir) => filesUnder(dir, /\.tsx?$/))
      .filter((path) => !path.startsWith(preview))
      .map((path) =>
        ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
      )
    const where = (n: ts.Node): string => {
      const source = n.getSourceFile()
      const file = relative(DESKTOP_ROOT, source.fileName).split(sep).join('/')
      return `${file}:${source.getLineAndCharacterOfPosition(n.getStart()).line + 1}`
    }
    // Every `const NAME = '<string>'` of those files: a key is usually such a constant, sometimes imported.
    const constants = new Map<string, Set<string>>()
    const uses: ts.Node[] = []
    const otherStorage: string[] = []
    const visit = (n: ts.Node): void => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer !== undefined && ts.isStringLiteralLike(n.initializer)) {
        constants.set(n.name.text, (constants.get(n.name.text) ?? new Set()).add(n.initializer.text))
      }
      const named = (name: string): boolean =>
        (ts.isPropertyAccessExpression(n) && n.name.text === name) ||
        (ts.isElementAccessExpression(n) && ts.isStringLiteralLike(n.argumentExpression) && n.argumentExpression.text === name) ||
        (ts.isIdentifier(n) && n.text === name && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n))
      if (named('localStorage')) uses.push(n)
      for (const [name, store] of Object.entries(OTHER_WEB_STORAGE)) if (named(name)) otherStorage.push(`${where(n)}: ${store}`)
      // `navigator.storage` (the StorageManager) is the way into the origin private file system.
      if ((ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) && named('storage') && /\bnavigator$/.test(n.expression.getText())) {
        otherStorage.push(`${where(n)}: navigator.storage`)
      }
      ts.forEachChild(n, visit)
    }
    for (const source of sources) visit(source)

    const keys = new Set<string>()
    const unjudged: string[] = []
    for (const use of uses) {
      const method = use.parent
      const call = method.parent
      const key =
        ts.isPropertyAccessExpression(method) &&
        method.expression === use &&
        ['getItem', 'setItem', 'removeItem'].includes(method.name.text) &&
        ts.isCallExpression(call) &&
        call.expression === method
          ? call.arguments[0]
          : undefined
      const values =
        key === undefined ? undefined : ts.isStringLiteralLike(key) ? new Set([key.text]) : ts.isIdentifier(key) ? constants.get(key.text) : undefined
      if (values?.size === 1) keys.add([...values][0]!)
      else unjudged.push(`${where(use)}: ${call.getText().slice(0, 80)}`)
    }
    expect(uses.length, 'the scan found the localStorage uses').toBeGreaterThan(0)
    expect(unjudged, 'a localStorage use whose key this row cannot read').toEqual([])
    expect([...keys].sort()).toEqual(Object.keys(LOCAL_STORAGE_KEYS).sort())
    expect(otherStorage, 'no other web storage: each of these lives in the same shared profile').toEqual([])
  })
})

// The Edit tool once wrote a right-to-left override into a test's string literal as the raw character where the
// escape was meant (app-update wave, T3.8's fix round, S-1). Such a character shows nothing in a diff or an editor and
// reorders what a reviewer sees, and a raw line or paragraph separator ends a line for some tools and not for others.
// So no tracked source file under the roots below holds one raw: the bidirectional controls (U+202A to U+202E,
// U+2066 to U+2069, U+200E, U+200F, U+061C) and U+2028, U+2029. Written as an escape in source they stay allowed,
// and that is how a test that needs one writes it. The code points are numbers here so that this file holds none.
describe('repo hygiene — no raw bidirectional-control or line-separator characters in source', () => {
  const RANGES: Array<[number, number]> = [
    [0x202a, 0x202e],
    [0x2066, 0x2069],
    [0x200e, 0x200f],
    [0x061c, 0x061c],
    [0x2028, 0x2029]
  ]
  const refused = new RegExp(`[${RANGES.map(([from, to]) => `${String.fromCharCode(from)}-${String.fromCharCode(to)}`).join('')}]`, 'g')
  /** Every refused character of a text as `line N: U+XXXX`. */
  const rawControls = (text: string): string[] =>
    [...text.matchAll(refused)].map(
      (m) => `line ${text.slice(0, m.index).split('\n').length}: U+${m[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`
    )

  it('no tracked source, script, workflow or doc file under apps, scripts, launchers, docs and .github holds one', () => {
    const SOURCE_FILE = /\.(ts|tsx|mjs|js|ps1|sh|cmd|yml|md)$/
    const files = execFileSync('git', ['ls-files', '-z', '--', 'apps', 'scripts', 'launchers', 'docs', '.github'], {
      cwd: REPO_ROOT,
      encoding: 'utf8'
    })
      .split('\0')
      .filter((p) => SOURCE_FILE.test(p) && existsSync(join(REPO_ROOT, p)))
    expect(files.length).toBeGreaterThan(500) // the scan reads the real tree, not an empty list
    const offenders = files.flatMap((p) => rawControls(readFileSync(join(REPO_ROOT, p), 'utf8')).map((found) => `${p} ${found}`))
    // No file is exempt. (The #663 entity row in tests/unit/zim-html.test.ts needs two of these marks in an expected
    // value and writes them in the braced escape form, which the Edit tool leaves as written.)
    expect(offenders).toEqual([])
  })

  it('the scan itself finds each of the fourteen characters, and neither an escape nor a neighbouring character', () => {
    const codes = RANGES.flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => from + i))
    expect(codes).toHaveLength(14)
    for (const code of codes) expect(rawControls(`a${String.fromCharCode(code)}b`), `U+${code.toString(16)}`).toHaveLength(1)
    expect(rawControls(`const a = 1\nconst b = '${String.fromCharCode(0x202e)}'\n`)).toEqual(['line 2: U+202E'])
    // An escape in source is six ordinary characters.
    expect(rawControls(`const b = '${'\\'}u202E ${'\\'}u2028'`)).toEqual([])
    // Not refused: zero-width space and joiners (emoji sequences use U+200D), the no-break spaces, the word joiner, a BOM.
    for (const code of [0x200b, 0x200c, 0x200d, 0x00a0, 0x202f, 0x2060, 0xfeff, 0x2065, 0x206a]) {
      expect(rawControls(String.fromCharCode(code)), `U+${code.toString(16)}`).toEqual([])
    }
  })
})

// App-update CF-17 (T1.11 pass 3, P3-6; record §5.6 "Rule 1, `Start HilbertRaum.cmd`"): rule 1 hands over with
// `(goto) 2>nul & start …`, and `(goto)` returns from the current batch context, so a batch file that `call`s the start
// file while updates\applying\ exists ends right there with it: its later lines never run. The limit is recorded for
// buyers (known-limitations.md); this row keeps the repo's own scripts, tests and workflows from writing such a caller.
// It reads every text file under the source, test, script, launcher and workflow roots for a cmd `call` (the command word:
// at a line's start, or after `&`, `|`, `(` or `@`; any case) whose line goes on to name `Start HilbertRaum.cmd`. A
// wrapper runs the start file by its name as its last line instead (`"%~dp0Start HilbertRaum.cmd" %*`, which hands over
// and never returns), and the update harness starts it in a console of its own (tests/helpers/apply-harness.ts).
describe('repo hygiene — no repo script or test `call`s the Windows start file (app-update CF-17)', () => {
  const CALLS_START = /(?:^|[\s&|(@])call\s+[^\r\n]*?start hilbertraum\.cmd/gim
  const callers = (text: string): string[] => [...text.matchAll(CALLS_START)].map((m) => m[0].trim())

  it('no source, test, script, launcher or workflow file calls Start HilbertRaum.cmd', () => {
    const files = [
      ...filesUnder(join(DESKTOP_ROOT, 'src'), TEXT_FILE),
      ...filesUnder(join(DESKTOP_ROOT, 'tests'), TEXT_FILE),
      ...filesUnder(join(DESKTOP_ROOT, 'scripts'), TEXT_FILE),
      ...filesUnder(join(REPO_ROOT, 'scripts'), TEXT_FILE),
      ...filesUnder(join(REPO_ROOT, 'launchers'), TEXT_FILE),
      ...filesUnder(join(REPO_ROOT, '.github'), TEXT_FILE)
    ]
    expect(files.length).toBeGreaterThan(500) // the walk really walked (not a moved root)
    const found = files.flatMap((p) => callers(readFileSync(p, 'utf8')).map((c) => `${relative(REPO_ROOT, p).split(sep).join('/')}: ${c}`))
    expect(found).toEqual([])
  })

  it('the scan finds a call in each written form and passes a start by name, a start command and a label call', () => {
    // Built from pieces, so this file itself holds no line the scan above would find.
    const call = ['ca', 'll'].join('')
    for (const line of [`${call} "%~dp0Start HilbertRaum.cmd" %*`, `  ${call.toUpperCase()} "C:\\Kit\\Start HilbertRaum.cmd"`, `if exist x (${call} "%~dp0start hilbertraum.cmd")`, `@${call} "Start HilbertRaum.cmd"`, `set "A=1" & ${call} "%~dp0Start HilbertRaum.cmd"`]) {
      expect(callers(line), line).toHaveLength(1)
    }
    for (const line of ['"%~dp0Start HilbertRaum.cmd" %*', 'start "" "%~dp0Start HilbertRaum.cmd"', `${call} :log moved`, `// never a \`${call}\` of Start HilbertRaum.cmd (prose)`, `re${call} Start HilbertRaum.cmd`]) {
      expect(callers(line), line).toEqual([])
    }
  })
})
