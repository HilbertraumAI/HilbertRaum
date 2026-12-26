import { describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { OLD_START_FILE_NAMES, OWNED_HASHES_HEADER, isOwnedPathShape, parseOwnedHashTable } from '../../src/main/services/updates/reconcile'
import { START_FILE_NAMES } from '../../src/main/services/updates/drive-release'
import { compareSemver, parseSemver } from '../../src/main/services/updates/version'
import { testBudgetMs } from '../helpers/hang-budget'
import { REPO_ROOT } from '../helpers/repo-files'

// F-29's table (app-update T8.2; docs/app-updates.md §6.3 "The table's format", "What is hashed", "Its build"): the
// committed generated file scripts/release/owned-hashes.txt and its generator scripts/release/owned-hashes.mjs. The
// freshness rows need no history, so they run on every CI leg (the build legs check out shallow): the format, and a
// line marked `shipped` for every owned source file of the working tree. The generator's rows run it as the release
// workflow does, a child `node` on a scratch repository with its own tags, never on this checkout's history.

const TABLE = join(REPO_ROOT, 'scripts', 'release', 'owned-hashes.txt')
const GENERATOR = join(REPO_ROOT, 'scripts', 'release', 'owned-hashes.mjs')
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
const LINE = /^([^\t\n]+)\t([0-9a-f]{64})\t([^\t\n]+)(\tshipped)?$/

/** The record's owned source files of a tree (§6.3 "The owned files": their repo sources) as drive path -> repo path. */
function ownedSources(repo: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (dir: string, rel: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const r = `${rel}/${e.name}`
      if (e.isDirectory()) walk(join(dir, e.name), r)
      else if (e.isFile() && (/\.ya?ml$/.test(e.name) || e.name === 'README.md')) out.set(r, r)
    }
  }
  if (existsSync(join(repo, 'model-manifests'))) walk(join(repo, 'model-manifests'), 'model-manifests')
  const fixed: Array<[string, string]> = [
    ['docs/user-guide.md', 'docs/user-guide.md'],
    ['docs/troubleshooting.md', 'docs/troubleshooting.md'],
    ['docs/PRIVACY.md', 'PRIVACY.md'],
    ['LICENSE', 'LICENSE'],
    ['THIRD-PARTY-NOTICES.md', 'THIRD-PARTY-NOTICES.md'],
    ['DRIVE-NOTICES.md', 'DRIVE-NOTICES.md'],
    ...[...START_FILE_NAMES, ...OLD_START_FILE_NAMES].map((n): [string, string] => [n, `launchers/${n}`])
  ]
  for (const [drive, source] of fixed) if (existsSync(join(repo, ...source.split('/')))) out.set(drive, source)
  return out
}

describe('the committed owned-hash table is fresh (record §6.3 "Its build": the test that needs no history)', () => {
  const bytes = readFileSync(TABLE)
  const text = bytes.toString('latin1')
  const rows = text.split('\n').slice(1, -1)

  it('has the format: ASCII, LF, one LF at the end, the header, every line by the grammar, sorted, one per pair', () => {
    expect(bytes.every((b) => b === 0x09 || b === 0x0a || (b >= 0x20 && b <= 0x7e)), 'ASCII without CR').toBe(true)
    expect(text.endsWith('\n') && !text.endsWith('\n\n'), 'one LF at the end').toBe(true)
    expect(text.split('\n')[0]).toBe(OWNED_HASHES_HEADER)
    const parsed = rows.map((row) => LINE.exec(row))
    expect(rows.filter((_, i) => parsed[i] === null), 'lines off the grammar').toEqual([])
    for (const m of parsed) {
      expect(isOwnedPathShape(m![1]!), m![1]).toBe(true)
      expect(parseSemver(m![3]), m![3]).not.toBeNull()
    }
    const key = (m: RegExpExecArray): string => `${m[1]}\t${m[2]}`
    expect(new Set(parsed.map((m) => key(m!))).size, 'one line per (path, sha256)').toBe(rows.length)
    for (let i = 1; i < parsed.length; i++) {
      const [a, b] = [parsed[i - 1]!, parsed[i]!]
      const order = a[1]! < b[1]! ? -1 : a[1]! > b[1]! ? 1 : compareSemver(parseSemver(a[3])!, parseSemver(b[3])!) || (a[2]! < b[2]! ? -1 : 1)
      expect(order, `${rows[i - 1]} before ${rows[i]}`).toBe(-1)
    }
    expect(parseOwnedHashTable(bytes)?.lines.length, 'the app reads every line').toBe(rows.length)
  })

  it('marks shipped exactly the bytes of every owned source file of the working tree', () => {
    const want = [...ownedSources(REPO_ROOT)].map(([drive, source]) => `${drive}\t${sha256(readFileSync(join(REPO_ROOT, ...source.split('/'))))}`)
    const shipped = rows.filter((r) => r.endsWith('\tshipped')).map((r) => r.split('\t').slice(0, 2).join('\t'))
    expect(want.length).toBeGreaterThan(30)
    expect(shipped.sort(), 'regenerate it: node scripts/release/owned-hashes.mjs').toEqual(want.sort())
  })
})

// ---- the generator, on scratch repositories

let emptyConfig = ''
function git(repo: string, ...args: string[]): string {
  if (emptyConfig === '') {
    emptyConfig = join(realpathSync.native(mkdtempSync(join(tmpdir(), 'hr-owned-git-'))), 'empty.gitconfig')
    writeFileSync(emptyConfig, '')
  }
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: emptyConfig, GIT_CONFIG_NOSYSTEM: '1' }
  for (const k of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY)$/i.test(k)) delete env[k]
  return execFileSync('git', ['-c', 'user.name=owned-test', '-c', 'user.email=owned-test@example.invalid', '-c', 'core.autocrlf=false', ...args], {
    cwd: repo,
    env,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe']
  })
}

function put(repo: string, rel: string, text: string): void {
  mkdirSync(dirname(join(repo, ...rel.split('/'))), { recursive: true })
  writeFileSync(join(repo, ...rel.split('/')), text)
}

function commit(repo: string, files: Record<string, string>, tag?: string): void {
  for (const [rel, text] of Object.entries(files)) put(repo, rel, text)
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', `commit ${Object.keys(files).join(' ')}`)
  if (tag !== undefined) git(repo, 'tag', tag)
}

/** The generator on `repo` with the default branch named (`--branch master`), as most rows run it. */
function generate(repo: string, ...args: string[]): { status: number | null; out: string } {
  return generateWith(repo, '--branch', 'master', ...args)
}

/** The generator on `repo` with exactly these arguments after `--repo`. */
function generateWith(repo: string, ...args: string[]): { status: number | null; out: string } {
  const r = spawnSync(process.execPath, ['--no-warnings', GENERATOR, '--repo', repo, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_CONFIG_GLOBAL: emptyConfig, GIT_CONFIG_NOSYSTEM: '1' },
    timeout: testBudgetMs(60_000)
  })
  return { status: r.status, out: `${r.stdout}${r.stderr}` }
}

const tableIn = (repo: string): string => readFileSync(join(repo, 'scripts', 'release', 'owned-hashes.txt'), 'utf8')

/** A repository whose tag v0.1.0 checks its start file out CR LF, and whose later commit (no tag) checks it out LF. */
function attributesRepo(): string {
  const repo = realpathSync.native(mkdtempSync(join(tmpdir(), 'hr-owned-repo-')))
  git(repo, 'init', '-q', '--initial-branch=master')
  commit(
    repo,
    {
      '.gitattributes': '* text=auto eol=lf\nlaunchers/*.cmd text eol=crlf\n',
      'launchers/Start HilbertRaum.cmd': '@echo off\nrem one\n',
      LICENSE: 'license one\n',
      'apps/desktop/package.json': '{ "version": "0.2.0" }\n'
    },
    'v0.1.0'
  )
  commit(repo, { '.gitattributes': '* text=auto eol=lf\n', LICENSE: 'license two\n' })
  return repo
}

describe('owned-hashes.mjs (record §6.3 "What is hashed", "Its build")', () => {
  it(
    'hashes each commit\u{2019}s checkout bytes under its own .gitattributes, and labels and marks each line by the record',
    () => {
      const repo = attributesRepo()
      const r = generate(repo)
      expect(r.status, r.out).toBe(0)
      const crlf = sha256(Buffer.from('@echo off\r\nrem one\r\n'))
      const lf = sha256(Buffer.from('@echo off\nrem one\n'))
      expect(tableIn(repo)).toBe(
        [
          OWNED_HASHES_HEADER,
          `LICENSE\t${sha256(Buffer.from('license one\n'))}\t0.1.0`,
          `LICENSE\t${sha256(Buffer.from('license two\n'))}\t0.2.0\tshipped`,
          ...[`Start HilbertRaum.cmd\t${crlf}\t0.1.0`, `Start HilbertRaum.cmd\t${lf}\t0.2.0\tshipped`],
          ''
        ].join('\n')
      )
    },
    testBudgetMs(60_000)
  )

  it(
    'refuses a clone without a v* release tag and writes nothing',
    () => {
      const repo = realpathSync.native(mkdtempSync(join(tmpdir(), 'hr-owned-notag-')))
      git(repo, 'init', '-q', '--initial-branch=master')
      commit(repo, { LICENSE: 'license\n', 'apps/desktop/package.json': '{ "version": "0.2.0" }\n' }, 'engines-1')
      const r = generate(repo)
      expect(r.status).toBe(1)
      expect(r.out).toMatch(/no v\* release tag/)
      expect(existsSync(join(repo, 'scripts', 'release', 'owned-hashes.txt'))).toBe(false)
    },
    testBudgetMs(60_000)
  )

  it(
    'only grows: a pair the committed table holds and no history gives stays, with its label',
    () => {
      const repo = attributesRepo()
      expect(generate(repo).status).toBe(0)
      const kept = `docs/user-guide.md\t${'e'.repeat(64)}\t0.0.1`
      const lines = tableIn(repo).split('\n')
      put(repo, 'scripts/release/owned-hashes.txt', [lines[0], ...lines.slice(1, -1), kept].sort((a, b) => (a === lines[0] ? -1 : b === lines[0] ? 1 : a < b ? -1 : 1)).join('\n') + '\n')
      expect(generate(repo).status).toBe(0)
      expect(tableIn(repo).split('\n')).toContain(kept)
    },
    testBudgetMs(60_000)
  )

  it(
    '--check holds a fresh table, ignores labels, and fails a lost pair, a lost pair of the newest tag\u{2019}s table and a wrong mark',
    () => {
      const repo = attributesRepo()
      expect(generate(repo).status).toBe(0)
      const fresh = tableIn(repo)
      expect(generate(repo, '--check').status).toBe(0)
      put(repo, 'scripts/release/owned-hashes.txt', fresh.replaceAll('\t0.1.0', '\t0.0.9'))
      expect(generate(repo, '--check').status, 'a label is never compared').toBe(0)
      const [header, ...rest] = fresh.split('\n')
      put(repo, 'scripts/release/owned-hashes.txt', [header, ...rest.filter((l) => !l.startsWith('LICENSE\t') || l.endsWith('shipped'))].join('\n'))
      expect(generate(repo, '--check').status, 'a pair of history is missing').toBe(1)
      put(repo, 'scripts/release/owned-hashes.txt', fresh.replace(/\tshipped\n/, '\n'))
      expect(generate(repo, '--check').status, 'a shipped mark is missing').toBe(1)
      // The newest release tag's own table holds a pair the committed one has lost.
      const extra = `docs/troubleshooting.md\t${'d'.repeat(64)}\t0.0.1`
      commit(repo, { 'scripts/release/owned-hashes.txt': [header, ...rest.slice(0, -1), extra].sort((a, b) => (a === header ? -1 : b === header ? 1 : a < b ? -1 : 1)).join('\n') + '\n' }, 'v0.1.1')
      // T8.8a fix round 1, K11 (a recorded setup change): the table without that pair is committed after the tag, so HEAD
      // is no release tag's commit and v0.1.1 is the newest tag below what comes next. _Was:_ `put(repo, …, fresh)`, the
      // working tree's table at the tag's own commit, which (b) now reads as the release of v0.1.1 itself.
      commit(repo, { 'scripts/release/owned-hashes.txt': fresh })
      const r = generate(repo, '--check')
      expect(r.status, r.out).toBe(1)
      expect(r.out).toMatch(/newest release tag/)
    },
    testBudgetMs(120_000)
  )

  // T8.8a fix round 1, K11 (a) (the owner's C23; review r1 run 1; record §6.3 "Its build"): the release job checks out the
  // tag, with full history; origin/master, as fetched when the job runs, may hold commits made after the tag. On a run
  // whose HEAD is a release tag's commit, --check reads the history up to that commit, never origin/master's.
  it(
    'K11 (a): --check at a release tag\u{2019}s commit reads the history up to it, not origin/master\u{2019}s commits after it',
    () => {
      const repo = realpathSync.native(mkdtempSync(join(tmpdir(), 'hr-owned-release-')))
      git(repo, 'init', '-q', '--initial-branch=master')
      commit(repo, { LICENSE: 'license one\n', 'apps/desktop/package.json': '{ "version": "0.1.0" }\n' }, 'v0.1.0')
      commit(repo, { LICENSE: 'license two\n', 'apps/desktop/package.json': '{ "version": "0.1.1" }\n' })
      expect(generate(repo).status).toBe(0)
      commit(repo, { 'scripts/release/owned-hashes.txt': tableIn(repo) }, 'v0.1.1')
      commit(repo, { LICENSE: 'license three\n' })
      git(repo, 'update-ref', 'refs/remotes/origin/master', git(repo, 'rev-parse', 'master').trim())
      git(repo, 'checkout', '-q', '--detach', 'v0.1.1')
      const r = generateWith(repo, '--check')
      expect(r.status, r.out).toBe(0)
    },
    testBudgetMs(120_000)
  )

  // K11 (b) (C23; review r1 run 2): on a release run the committed table is the tag's own, so a lost-line guard against
  // the tag's table compares the table with itself. It compares with the newest release tag below the version released.
  it(
    'K11 (b): --check at a release tag\u{2019}s commit compares with the newest release tag below it, never the tag itself',
    () => {
      const repo = realpathSync.native(mkdtempSync(join(tmpdir(), 'hr-owned-below-')))
      git(repo, 'init', '-q', '--initial-branch=master')
      const extra = `docs/troubleshooting.md\t${'d'.repeat(64)}\t0.0.1`
      commit(
        repo,
        {
          LICENSE: 'license one\n',
          'apps/desktop/package.json': '{ "version": "0.1.0" }\n',
          'scripts/release/owned-hashes.txt': `${OWNED_HASHES_HEADER}\n${extra}\n`
        },
        'v0.1.0'
      )
      commit(repo, { LICENSE: 'license two\n', 'apps/desktop/package.json': '{ "version": "0.1.1" }\n' })
      expect(generate(repo).status).toBe(0)
      const lost = tableIn(repo).split('\n').filter((line) => line !== extra).join('\n')
      expect(lost).not.toBe(tableIn(repo))
      commit(repo, { 'scripts/release/owned-hashes.txt': lost }, 'v0.1.1')
      const r = generate(repo, '--check')
      expect(r.status, r.out).toBe(1)
      expect(r.out).toMatch(/newest release tag/)
      expect(r.out).toContain('v0.1.0')
    },
    testBudgetMs(120_000)
  )

  // K11 (c) (C23; review r1 run 5): two owned paths that differ only in ASCII case name one file on NTFS, APFS and exFAT,
  // so the reconcile could take one's line as the other's. The generator and --check refuse them, current or retired.
  it(
    'K11 (c): two owned paths equal after ASCII case folding are refused by the generator and by --check, one line naming the count and the first pair',
    () => {
      const repo = realpathSync.native(mkdtempSync(join(tmpdir(), 'hr-owned-fold-')))
      git(repo, 'init', '-q', '--initial-branch=master')
      commit(repo, { 'model-manifests/foo.yaml': 'a: 1\n', LICENSE: 'license\n', 'apps/desktop/package.json': '{ "version": "0.1.0" }\n' }, 'v0.1.0')
      expect(generate(repo).status).toBe(0)
      const twin = `model-manifests/Foo.yaml\t${'f'.repeat(64)}\t0.0.1`
      const [header, ...rest] = tableIn(repo).split('\n')
      const table = [header, ...[...rest.slice(0, -1), twin].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), ''].join('\n')
      put(repo, 'scripts/release/owned-hashes.txt', table)
      for (const args of [[], ['--check']]) {
        const r = generate(repo, ...args)
        expect(r.status, r.out).toBe(1)
        expect(r.out).toContain('2 owned paths equal another after ASCII case folding, first: "model-manifests/Foo.yaml" and "model-manifests/foo.yaml"')
        expect(tableIn(repo), 'nothing written').toBe(table)
      }
    },
    testBudgetMs(120_000)
  )

  // T8.2 rulings round 1, Q1: the release job's full-history checkout has refs/remotes/origin/master and no
  // refs/remotes/origin/HEAD, so the fallback is the branch CI reads.
  it(
    'without --branch reads refs/remotes/origin/HEAD, else refs/remotes/origin/master, else refuses',
    () => {
      const repo = realpathSync.native(mkdtempSync(join(tmpdir(), 'hr-owned-branch-')))
      git(repo, 'init', '-q', '--initial-branch=master')
      commit(repo, { LICENSE: 'license one\n', 'apps/desktop/package.json': '{ "version": "0.2.0" }\n' }, 'v0.1.0')
      git(repo, 'checkout', '-q', '-b', 'side')
      commit(repo, { LICENSE: 'license side\n' })
      const side = git(repo, 'rev-parse', 'HEAD').trim()
      git(repo, 'checkout', '-q', 'master')
      commit(repo, { LICENSE: 'license two\n' })
      const sideLine = `LICENSE\t${sha256(Buffer.from('license side\n'))}\t0.2.0`
      const none = generateWith(repo)
      expect(none.status, none.out).toBe(1)
      expect(none.out).toMatch(/no default branch/)
      expect(existsSync(join(repo, 'scripts', 'release', 'owned-hashes.txt')), 'nothing written').toBe(false)
      git(repo, 'update-ref', 'refs/remotes/origin/master', git(repo, 'rev-parse', 'master').trim())
      const onMaster = generateWith(repo)
      expect(onMaster.status, onMaster.out).toBe(0)
      expect(tableIn(repo).split('\n'), 'origin/master: the side branch\u{2019}s state is no state of the default branch').not.toContain(sideLine)
      git(repo, 'update-ref', 'refs/remotes/origin/side', side)
      git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/side')
      const onHead = generateWith(repo)
      expect(onHead.status, onHead.out).toBe(0)
      expect(tableIn(repo).split('\n'), 'origin/HEAD comes first').toContain(sideLine)
    },
    testBudgetMs(120_000)
  )

  // T8.2 rulings round 1, Q10: info/attributes would change the filtered bytes, so a clone with one is refused. git reads
  // the common git dir's file, never a worktree's own git dir's, and so does the check; the line names the file.
  it(
    'refuses a clone whose info/attributes holds anything, read where git reads it (a worktree: the common git dir)',
    () => {
      const repo = attributesRepo()
      const tree = join(realpathSync.native(mkdtempSync(join(tmpdir(), 'hr-owned-wt-'))), 'wt')
      git(repo, 'worktree', 'add', '-q', '--detach', tree, 'master')
      const own = join(git(tree, 'rev-parse', '--path-format=absolute', '--git-dir').trim(), 'info', 'attributes')
      mkdirSync(dirname(own), { recursive: true })
      writeFileSync(own, 'LICENSE -text\n')
      const passes = generateWith(tree, '--branch', 'master')
      expect(passes.status, `the worktree\u{2019}s own git dir is never read: ${passes.out}`).toBe(0)
      const before = tableIn(tree)
      const common = join(git(tree, 'rev-parse', '--path-format=absolute', '--git-common-dir').trim(), 'info', 'attributes')
      mkdirSync(dirname(common), { recursive: true })
      writeFileSync(common, 'LICENSE -text\n')
      const r = generateWith(tree, '--branch', 'master')
      expect(r.status, r.out).toBe(1)
      expect(r.out.replaceAll('\\', '/').toLowerCase()).toContain(common.replaceAll('\\', '/').toLowerCase())
      expect(tableIn(tree), 'nothing written').toBe(before)
    },
    testBudgetMs(120_000)
  )
})
