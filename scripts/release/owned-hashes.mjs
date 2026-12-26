#!/usr/bin/env node
// Writes the owned-hash table (app-update P8, T8.2; F-29; docs/app-updates.md §6.3, the rows "The table's format",
// "What is hashed" and "Its build", which are the authority for every rule here): scripts/release/owned-hashes.txt, a
// committed generated file the app bundles as `<resources>/owned-hashes.txt`, and its reconcile's only evidence of which
// drive files are the app's own (reconcile.ts).
//
//   node scripts/release/owned-hashes.mjs [--repo <checkout>] [--branch <ref>] [--check]
//
// What goes in:
// - the tree of every release tag (`v<SemVer>`), each owned source path that tag holds;
// - every commit of the default branch's first-parent history that changed an owned source path or a `.gitattributes`
//   (`--branch`; else, on a release run, whose HEAD is a release tag's commit, HEAD's history, never origin/master as
//   fetched when the job runs; else refs/remotes/origin/HEAD, else refs/remotes/origin/master; none of them: refused;
//   T8.8a fix round 1, K11 (a));
// - the working tree's owned source files, whose lines carry the `shipped` mark;
// - the committed table (the working tree's scripts/release/owned-hashes.txt): the table only grows, so every
//   (path, sha256) pair it holds stays, with its own label when no fresh generation gives one.
// The owned source paths and their drive paths (§6.3 "The owned files"): model-manifests/**/*.yaml, *.yml and README.md
// at their own paths; docs/user-guide.md, docs/troubleshooting.md; PRIVACY.md as docs/PRIVACY.md; LICENSE,
// THIRD-PARTY-NOTICES.md, DRIVE-NOTICES.md; launchers/<name> at the root for the start files (drive-release.ts's
// START_FILE_NAMES) and the three of v0.1.0 to v0.1.8 (reconcile.ts's OLD_START_FILE_NAMES, which this list must equal:
// owned-hashes-table.test.ts holds the shipped set to the working tree).
//
// What is hashed: the bytes a checkout of that commit gives, `git --attr-source=<commit> cat-file --filters
// <commit>:<path>`, so the commit's own .gitattributes decide them (the start files and READ ME FIRST.txt CR LF), with
// core.autocrlf false, core.eol lf, no global attributes file and no system one (GIT_ATTR_NOSYSTEM), so a maintainer's
// settings never change them. A git without --attr-source, and a clone whose info/attributes holds anything, are
// refused: the file git reads, `git rev-parse --git-path info/attributes`, which in a worktree is the common git dir's
// (`--git-common-dir`), not the worktree's own `--git-dir`. Reads are shared by (path, blob, the .gitattributes files that apply), and one git runs per read (the
// batch form of cat-file takes no attribute source per object).
//
// Each line's label (§6.3 "The table's format"): the oldest release tag whose tree holds those bytes at the source path,
// else the first release tag whose history holds a commit that held them, else apps/desktop/package.json's version.
// A path with a byte outside printable ASCII, a TAB or a line end, or a part the app's reader refuses, is refused, and
// so are two owned paths, current or retired (a fresh generation's and the committed table's), equal after ASCII case
// folding (K11 (c)): one line names their count and the first pair.
//
// --check (the release workflow's payload job, which checks out with full history): writes nothing; fails when a pair
// of a fresh generation, or a pair of the table the newest release tag holds, is missing from the committed table, or
// when the committed `shipped` marks are not a fresh generation's. On a release run that tag is the newest one strictly
// below the release (F-4's order), since the committed table is the release tag's own (K11 (b)). Labels are never
// compared.
//
// Git runs by its arguments, without a shell, with --no-replace-objects, without the variables that name another
// repository (walk-build.mjs's GIT_ENV_DROPPED) and with GIT_NO_LAZY_FETCH=1. The SemVer rules and the start files'
// names are release 1's own code, loaded through trust-core.mjs (Node 22.18 or later; `node --no-warnings` silences
// a harmless MODULE_TYPELESS_PACKAGE_JSON warning).
//
// Exit codes: 0 written, or --check holds · 1 refused, failed, or --check fails (nothing written) · 2 usage.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { devNull } from 'node:os'
import { join, resolve } from 'node:path'
import { loadTrustCore, REPO_ROOT, TrustCoreError } from './trust-core.mjs'
import { GIT_ENV_DROPPED } from './walk-build.mjs'

const TOOL = 'owned-hashes'
const USAGE = `${TOOL}: usage: node scripts/release/owned-hashes.mjs [--repo <checkout>] [--branch <ref>] [--check]`

/** The table, '/'-separated from the repository's top (§6.3 "Its place"). */
export const TABLE_REL = 'scripts/release/owned-hashes.txt'
/** Line 1 of the table (§6.3 "The table's format"); reconcile.ts's OWNED_HASHES_HEADER. */
export const TABLE_HEADER = 'hilbertraum-owned-hashes 1'
/** The start files of v0.1.0 to v0.1.8 (reconcile.ts's OLD_START_FILE_NAMES). */
const OLD_START_FILE_NAMES = Object.freeze(['Start Private AI Drive.cmd', 'Start Private AI Drive.command', 'start-private-ai-drive.sh'])
/** Fixed owned sources: repo path -> drive path. */
const FIXED_SOURCES = Object.freeze({
  'docs/user-guide.md': 'docs/user-guide.md',
  'docs/troubleshooting.md': 'docs/troubleshooting.md',
  'PRIVACY.md': 'docs/PRIVACY.md',
  LICENSE: 'LICENSE',
  'THIRD-PARTY-NOTICES.md': 'THIRD-PARTY-NOTICES.md',
  'DRIVE-NOTICES.md': 'DRIVE-NOTICES.md'
})
/** The paths whose change can change an owned file's checkout bytes: the sources and every .gitattributes above them. */
const HISTORY_PATHSPECS = Object.freeze(['model-manifests', 'launchers', 'docs/user-guide.md', 'docs/troubleshooting.md', 'docs/.gitattributes', ...Object.keys(FIXED_SOURCES).filter((p) => !p.startsWith('docs/')), '.gitattributes'])
const MIRROR = 'model-manifests'
/** One part of a drive path the app's reader takes (reconcile.ts's SEGMENT and SEGMENT_REFUSED). */
const SEGMENT = /^[\x20-\x7e]+$/
const SEGMENT_REFUSED = /[/\\:*?"<>|]/
const LINE = /^([^\t\n]+)\t([0-9a-f]{64})\t([^\t\n]+)(\tshipped)?$/
const GIT_TIMEOUT_MS = 120_000

class Refusal extends Error {}
const refuse = (message) => {
  throw new Refusal(`${TOOL}: ${message}; nothing written`)
}
const codeOf = (err) => (typeof err?.code === 'string' ? err.code : (err?.name ?? 'error'))
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

// ---- arguments

function parseArgs(argv) {
  const out = { repo: REPO_ROOT, branch: null, check: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--check') out.check = true
    else if ((a === '--repo' || a === '--branch') && i + 1 < argv.length) out[a.slice(2)] = argv[++i]
    else return null
  }
  out.repo = resolve(out.repo)
  return out
}

// ---- git

function gitEnv() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !GIT_ENV_DROPPED.includes(name.toUpperCase()) && name.toUpperCase() !== 'GIT_ATTR_SOURCE'))
  return { ...env, GIT_NO_LAZY_FETCH: '1', GIT_ATTR_NOSYSTEM: '1' }
}

/** git in `repo` with the settings that keep a checkout's bytes the commit's own; a Buffer, or throws. */
function gitBytes(repo, args, { attrSource } = {}) {
  const pre = ['--no-replace-objects', '-C', repo, '-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', `core.attributesFile=${devNull}`]
  if (attrSource !== undefined) pre.push(`--attr-source=${attrSource}`)
  return execFileSync('git', [...pre, ...args], { env: gitEnv(), stdio: ['ignore', 'pipe', 'pipe'], timeout: GIT_TIMEOUT_MS, windowsHide: true, maxBuffer: 268_435_456 })
}
const git = (repo, args, opts) => gitBytes(repo, args, opts).toString('utf8')
function gitOk(repo, args, opts) {
  try {
    return git(repo, args, opts)
  } catch {
    return null
  }
}

/** An owned source path's drive path, or null when the path is no owned source. */
function driveOf(source, startFiles) {
  if (Object.hasOwn(FIXED_SOURCES, source)) return FIXED_SOURCES[source]
  if (source.startsWith('launchers/')) {
    const name = source.slice('launchers/'.length)
    return startFiles.includes(name) || OLD_START_FILE_NAMES.includes(name) ? name : null
  }
  if (!source.startsWith(`${MIRROR}/`)) return null
  const name = source.slice(source.lastIndexOf('/') + 1)
  return name.endsWith('.yaml') || name.endsWith('.yml') || name === 'README.md' ? source : null
}

/** Refuses a drive path the table cannot hold or the app's reader would skip. */
function checkPath(path) {
  if (!/^[\x20-\x7e]+$/.test(path)) refuse(`an owned path holds a byte outside printable ASCII (${JSON.stringify(path)})`)
  if (!path.split('/').every((p) => SEGMENT.test(p) && !SEGMENT_REFUSED.test(p) && p !== '.' && p !== '..')) refuse(`an owned path holds a part the app's reader refuses (${JSON.stringify(path)})`)
}

/** A commit's owned files: [{ source, drive, blob, attrs }], `attrs` the .gitattributes blobs that apply to it. */
function ownedEntries(repo, commit, startFiles) {
  const out = gitBytes(repo, ['ls-tree', '-r', '-z', '--full-tree', commit]).toString('utf8')
  const attrsByDir = new Map()
  const files = []
  for (const record of out.split('\0')) {
    if (record === '') continue
    const tab = record.indexOf('\t')
    const [mode, type, blob] = record.slice(0, tab).split(' ')
    const path = record.slice(tab + 1)
    if (type !== 'blob') continue
    const slash = path.lastIndexOf('/')
    if (path.slice(slash + 1) === '.gitattributes') attrsByDir.set(slash < 0 ? '' : path.slice(0, slash), blob)
    if (mode !== '100644' && mode !== '100755') continue
    const drive = driveOf(path, startFiles)
    if (drive !== null) files.push({ source: path, drive, blob })
  }
  for (const f of files) {
    const dirs = ['']
    const parts = f.source.split('/')
    for (let i = 1; i < parts.length; i++) dirs.push(parts.slice(0, i).join('/'))
    f.attrs = dirs.map((d) => attrsByDir.get(d) ?? '-').join(',')
  }
  return files
}

// ---- the working tree

/** The working tree's owned source files: [{ drive, sha256 }]. */
function workingTreeFiles(repo, startFiles) {
  const out = []
  const walk = (dir, rel) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const r = `${rel}/${e.name}`
      if (e.isDirectory()) walk(join(dir, e.name), r)
      else if (e.isFile() && driveOf(r, startFiles) !== null) out.push({ drive: r, sha256: sha256(readFileSync(join(dir, e.name))) })
    }
  }
  if (existsSync(join(repo, MIRROR)) && lstatSync(join(repo, MIRROR)).isDirectory()) walk(join(repo, MIRROR), MIRROR)
  const fixed = [...Object.keys(FIXED_SOURCES), ...[...startFiles, ...OLD_START_FILE_NAMES].map((n) => `launchers/${n}`)]
  for (const source of fixed) {
    const file = join(repo, ...source.split('/'))
    if (existsSync(file) && lstatSync(file).isFile()) out.push({ drive: driveOf(source, startFiles), sha256: sha256(readFileSync(file)) })
  }
  for (const f of out) checkPath(f.drive)
  return out
}

// ---- the table's text

/** A table's pairs: Map `${path}\t${sha}` -> { path, sha256, version, shipped }. Refuses what is no table. */
function parseTable(text, what) {
  const lines = text.split('\n')
  if (lines[0] !== TABLE_HEADER) refuse(`${what}'s first line is not "${TABLE_HEADER}"`)
  if (lines[lines.length - 1] !== '') refuse(`${what} does not end with one LF`)
  const pairs = new Map()
  for (const line of lines.slice(1, -1)) {
    const m = LINE.exec(line)
    if (m === null) refuse(`${what} holds a line off the grammar (${JSON.stringify(line.slice(0, 80))})`)
    pairs.set(`${m[1]}\t${m[2]}`, { path: m[1], sha256: m[2], version: m[3], shipped: m[4] !== undefined })
  }
  return pairs
}

function tableText(pairs, semver) {
  const rows = [...pairs.values()].sort(
    (a, b) => byCodeUnit(a.path, b.path) || semver.compareSemver(semver.parseSemver(a.version), semver.parseSemver(b.version)) || byCodeUnit(a.sha256, b.sha256)
  )
  return [TABLE_HEADER, ...rows.map((r) => `${r.path}\t${r.sha256}\t${r.version}${r.shipped ? '\tshipped' : ''}`), ''].join('\n')
}

// ---- the generation

function generate(repo, branchArg, semver, startFiles) {
  if (gitOk(repo, ['rev-parse', '--is-inside-work-tree']) === null) refuse('the checkout is no git working tree')
  // git's own path for it: in a worktree the common git dir's info/attributes, which every worktree of the clone reads.
  const infoFile = resolve(repo, git(repo, ['rev-parse', '--git-path', 'info/attributes']).trim())
  if (existsSync(infoFile) && statSync(infoFile).size > 0) {
    refuse(`${infoFile} (info/attributes of the clone's common git dir) holds attributes, which would make the checkout bytes differ from CI's; empty it or run in another clone`)
  }

  // The release tags, oldest first.
  const tags = git(repo, ['for-each-ref', '--format=%(refname:strip=2)', 'refs/tags/v*'])
    .split('\n')
    .filter((name) => name.startsWith('v') && semver.parseSemver(name.slice(1)) !== null)
    .map((name) => ({ name, version: name.slice(1), parsed: semver.parseSemver(name.slice(1)) }))
    .sort((a, b) => semver.compareSemver(a.parsed, b.parsed) || byCodeUnit(a.name, b.name))
  if (tags.length === 0) refuse('this clone holds no v* release tag (fetch the tags, or clone with full history)')
  for (const t of tags) t.commit = git(repo, ['rev-parse', '--verify', '-q', `refs/tags/${t.name}^{commit}`]).trim()
  if (gitOk(repo, ['rev-parse', '--verify', '-q', `${tags[0].commit}^{commit}`], { attrSource: tags[0].commit }) === null) {
    refuse('this git does not know --attr-source (git 2.40 or later is needed)')
  }

  // A release run (T8.8a fix round 1, K11 (a), the owner's C23): HEAD is a release tag's commit (the release job checks
  // out the tag). The highest such tag is the release; its run reads the history up to HEAD, never origin/master as
  // fetched when the job runs, which may hold commits made after the tag.
  const head = gitOk(repo, ['rev-parse', '--verify', '-q', 'HEAD^{commit}'])?.trim() ?? null
  const releaseTag = tags.filter((t) => t.commit === head).at(-1) ?? null

  // The default branch.
  const branch =
    branchArg ??
    (releaseTag !== null ? 'HEAD' : null) ??
    (gitOk(repo, ['symbolic-ref', '-q', 'refs/remotes/origin/HEAD'])?.trim() || null) ??
    (gitOk(repo, ['rev-parse', '--verify', '-q', 'refs/remotes/origin/master']) !== null ? 'refs/remotes/origin/master' : null)
  if (branch === null) refuse('no default branch: refs/remotes/origin/HEAD and refs/remotes/origin/master are missing; name one with --branch')
  if (gitOk(repo, ['rev-parse', '--verify', '-q', `${branch}^{commit}`]) === null) refuse(`the branch ${branch} is no commit`)
  const commits = git(repo, ['rev-list', '--first-parent', branch, '--', ...HISTORY_PATHSPECS]).split('\n').filter((c) => c !== '')

  // Each state's bytes: one read per (source, blob, attributes).
  const shaOfRead = new Map()
  const stateOf = (commit, f) => {
    const key = `${f.source}\0${f.blob}\0${f.attrs}`
    let sha = shaOfRead.get(key)
    if (sha === undefined) {
      checkPath(f.drive)
      sha = sha256(gitBytes(repo, ['cat-file', '--filters', `${commit}:${f.source}`], { attrSource: commit }))
      shaOfRead.set(key, sha)
    }
    return `${f.drive}\t${sha}`
  }
  const tagLabel = new Map() // pair -> the oldest tag's version holding it
  for (const t of tags) for (const f of ownedEntries(repo, t.commit, startFiles)) {
    const pair = stateOf(t.commit, f)
    if (!tagLabel.has(pair)) tagLabel.set(pair, t.version)
  }
  const commitsOf = new Map() // pair -> the default-branch commits holding it
  for (const c of commits) for (const f of ownedEntries(repo, c, startFiles)) {
    const pair = stateOf(c, f)
    if (!commitsOf.has(pair)) commitsOf.set(pair, new Set())
    commitsOf.get(pair).add(c)
  }
  // The first release tag whose history holds a commit (tags oldest first).
  const tagHistories = []
  const firstTagOf = (commit) => {
    for (let i = 0; i < tags.length; i++) {
      if (tagHistories[i] === undefined) tagHistories[i] = new Set(git(repo, ['rev-list', tags[i].commit]).split('\n'))
      if (tagHistories[i].has(commit)) return tags[i]
    }
    return null
  }
  const packageVersion = (() => {
    let version
    try {
      version = JSON.parse(readFileSync(join(repo, 'apps', 'desktop', 'package.json'), 'utf8')).version
    } catch (err) {
      refuse(`apps/desktop/package.json could not be read (${codeOf(err)})`)
    }
    if (semver.parseSemver(version) === null) refuse('apps/desktop/package.json holds no SemVer version')
    return version
  })()
  const labelOf = (pair) => {
    if (tagLabel.has(pair)) return tagLabel.get(pair)
    let best = null
    for (const c of commitsOf.get(pair) ?? []) {
      const t = firstTagOf(c)
      if (t !== null && (best === null || semver.compareSemver(t.parsed, best.parsed) < 0)) best = t
    }
    return best?.version ?? packageVersion
  }

  const fresh = new Map()
  for (const pair of new Set([...tagLabel.keys(), ...commitsOf.keys()])) {
    const [path, sha] = pair.split('\t')
    fresh.set(pair, { path, sha256: sha, version: labelOf(pair), shipped: false })
  }
  const shipped = new Set()
  for (const f of workingTreeFiles(repo, startFiles)) {
    const pair = `${f.drive}\t${f.sha256}`
    shipped.add(pair)
    if (!fresh.has(pair)) fresh.set(pair, { path: f.drive, sha256: f.sha256, version: labelOf(pair), shipped: false })
  }
  for (const [pair, row] of fresh) row.shipped = shipped.has(pair)
  const neverAtTag = [...commitsOf.keys()].filter((p) => !tagLabel.has(p)).length
  const states = new Set([...tagLabel.keys(), ...commitsOf.keys()]).size
  return { fresh, shipped, tags, commits, states, neverAtTag, releaseTag }
}

/** K11 (c) (C23): refuses owned paths, current or retired (a fresh generation's and the committed table's), of which
 *  two are equal after ASCII case folding: NTFS, APFS and exFAT hold them as one file. One line: the count of such paths
 *  and the first pair in code-unit order. */
function refuseCaseTwins(paths) {
  const byFold = new Map()
  let first = null
  for (const path of [...new Set(paths)].sort(byCodeUnit)) {
    const fold = path.replace(/[A-Z]/g, (c) => c.toLowerCase())
    const group = byFold.get(fold)
    if (group === undefined) byFold.set(fold, [path])
    else {
      if (first === null) first = [group[0], path]
      group.push(path)
    }
  }
  if (first === null) return
  const count = [...byFold.values()].filter((group) => group.length > 1).reduce((n, group) => n + group.length, 0)
  refuse(`${count} owned paths equal another after ASCII case folding, first: ${JSON.stringify(first[0])} and ${JSON.stringify(first[1])}`)
}

// ---- main

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args === null) {
    console.error(USAGE)
    return 2
  }
  try {
    let core
    try {
      core = await loadTrustCore(TOOL)
    } catch (err) {
      if (err instanceof TrustCoreError) throw new Refusal(err.message)
      throw err
    }
    const semver = { parseSemver: core.version.parseSemver, compareSemver: core.version.compareSemver }
    const startFiles = [...core.driveRelease.START_FILE_NAMES]
    const tableFile = join(args.repo, ...TABLE_REL.split('/'))
    const committed = existsSync(tableFile) ? parseTable(readFileSync(tableFile, 'latin1'), 'the committed table') : null
    const g = generate(args.repo, args.branch, semver, startFiles)
    refuseCaseTwins([...[...g.fresh.values()].map((r) => r.path), ...[...(committed?.values() ?? [])].map((r) => r.path)])

    if (args.check) {
      const problems = []
      if (committed === null) problems.push(`no committed table at ${TABLE_REL}`)
      else {
        const lost = [...g.fresh.keys()].filter((pair) => !committed.has(pair))
        if (lost.length > 0) problems.push(`${lost.length} pair(s) of a fresh generation are missing, first: ${lost[0].replace('\t', ' ')}`)
        const marked = new Set([...committed].filter(([, r]) => r.shipped).map(([pair]) => pair))
        const wrong = [...new Set([...marked, ...g.shipped])].filter((pair) => marked.has(pair) !== g.shipped.has(pair))
        if (wrong.length > 0) problems.push(`${wrong.length} shipped mark(s) differ from a fresh generation's, first: ${wrong[0].replace('\t', ' ')}`)
        // K11 (b) (C23): on a release run the committed table is the release tag's own, so the guard compares with the
        // newest release tag strictly below the version released (F-4's order); otherwise with the newest release tag.
        const below = g.releaseTag === null ? g.tags : g.tags.filter((t) => semver.compareSemver(t.parsed, g.releaseTag.parsed) < 0)
        const newest = below.at(-1)
        const held = newest === undefined ? null : gitOk(args.repo, ['cat-file', 'blob', `${newest.commit}:${TABLE_REL}`])
        if (held !== null) {
          const lostOfTag = [...parseTable(held, `the newest release tag's (${newest.name}) table`).keys()].filter((pair) => !committed.has(pair))
          if (lostOfTag.length > 0) problems.push(`${lostOfTag.length} pair(s) of the newest release tag's (${newest.name}) table are missing, first: ${lostOfTag[0].replace('\t', ' ')}`)
        }
      }
      if (problems.length > 0) {
        for (const p of problems) console.error(`${TOOL}: --check: ${p}`)
        console.error(`${TOOL}: --check fails: regenerate the table (node scripts/release/owned-hashes.mjs) and commit it`)
        return 1
      }
      console.log(`${TOOL}: --check holds: ${committed.size} lines, ${g.shipped.size} shipped`)
      return 0
    }

    const merged = new Map(g.fresh)
    for (const [pair, row] of committed ?? []) if (!merged.has(pair)) merged.set(pair, { ...row, shipped: false })
    const text = tableText(merged, semver)
    mkdirSync(join(args.repo, 'scripts', 'release'), { recursive: true })
    const tmp = `${tableFile}.tmp`
    writeFileSync(tmp, text, { encoding: 'latin1', flag: 'w' })
    renameSync(tmp, tableFile)
    const paths = new Set([...merged.values()].map((r) => r.path)).size
    console.log(
      `${TOOL}: wrote ${TABLE_REL}: ${merged.size} lines, ${paths} paths, ${g.shipped.size} shipped; ${g.tags.length} release tags, ${g.commits.length} default-branch commits; ${g.states} states of history (${g.neverAtTag} never at a tag); ${Buffer.byteLength(text, 'latin1')} bytes`
    )
    return 0
  } catch (err) {
    if (err instanceof Refusal) {
      console.error(err.message)
      return 1
    }
    console.error(`${TOOL}: failed (${codeOf(err)}); nothing written`)
    return 1
  }
}

process.exitCode = await main()
