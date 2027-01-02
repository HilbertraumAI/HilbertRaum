import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The update service (app-update T6.2 part 2; F-5, F-14's service half, F-21's refusal; docs/app-updates.md §3.5, §3.6,
// §4.5): the one object the five update channels register (T6.3, T6.10a) and the start step, on a real scratch file
// system (record §10.1, the integration tier). The service's own API is driven: `importFile`, `status`, `cancel`,
// `discardStaged` and `supportDetails` (record §5.9, whose builder's own rows are updates-support-details.test.ts), with the file dialog a stub that answers a path, closed, or holds until the row lets it go. Every case of
// tests/fixtures/updates/import/cases.json that case-owners.json gives the service runs here, through that API, against
// its `expect` (T6.0b, written from the record before this code existed); the reader's and staging's own cases run in
// updates-bundle.test.ts and updates-staging.test.ts. The rows of their own state their expected values from the fixtures
// (F-5's f5-staged.json, F-11's vectors-import.json, last-result.json) or, where none holds the value, from the record row
// each one names.
//
// The update.log lines are the ones P3's appender writes on the drive: the time comes from a faked `Date` set to the
// case's clock, and the OS token is the running system's (the appender reads process.platform; the record's lines are
// win32's, so a line is compared with its OS token taken as this system's).
//
// Three seams, each a module import replaced by vi.mock and nothing else: node:timers/promises' setTimeout (the retry
// waits of fs-retry.ts's schedule and of the probe return at once), and bundle.ts's readUpdateFile, which calls the real
// reader and records the options the service hands it and each checked file's `stage` and `close` calls (T6.1 review m-3,
// m-5); where a row sets them, it awaits a hook before the real data pass or the real close, and hands on a refusal with
// a cause of the row's (T6.9). No key is written: the signers are made in memory (update-bundles.ts), and the golden key
// set is public. Non-ASCII test strings are written as `\u{...}` escapes.
const seams = vi.hoisted(() => ({
  reads: [] as Array<{ cancelled: () => boolean }>,
  files: [] as Array<{ stage: number; close: number; order: string[]; options: { cancelled: () => boolean; progress: (done: number) => void } | null }>,
  /** Awaited before the real data pass starts, when a row sets it. */
  beforeStage: null as (() => Promise<void>) | null,
  /** Awaited before a checked file's real close, when a row sets it. */
  beforeClose: null as (() => Promise<void>) | null,
  /** When a row sets it, a refusal the reader answers is handed on with this cause. */
  refusalCause: null as { code: string | null; syscall: string | null } | null
}))
vi.mock('node:timers/promises', async (importOriginal) => {
  const orig = await importOriginal<typeof import('node:timers/promises')>()
  const mocked = { ...orig, setTimeout: async () => undefined }
  return { ...mocked, default: mocked }
})
vi.mock('../../src/main/services/updates/bundle', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../../src/main/services/updates/bundle')>()
  const readUpdateFile: typeof orig.readUpdateFile = async (path, options) => {
    seams.reads.push(options)
    const read = await orig.readUpdateFile(path, options)
    if (read.kind === 'refused' && seams.refusalCause !== null) return { ...read, cause: seams.refusalCause }
    if (read.kind !== 'checked') return read
    const calls = { stage: 0, close: 0, order: [] as string[], options: null as (typeof seams.files)[number]['options'] }
    seams.files.push(calls)
    const file = read.file
    return {
      kind: 'checked',
      file: {
        payload: file.payload,
        envelope: file.envelope,
        present: file.present,
        totalBytes: file.totalBytes,
        stage: async (stageOptions) => {
          calls.stage++
          calls.order.push('stage')
          calls.options = stageOptions
          await seams.beforeStage?.()
          return file.stage(stageOptions)
        },
        close: async () => {
          calls.close++
          calls.order.push('close')
          await seams.beforeClose?.()
          return file.close()
        }
      }
    }
  }
  return { ...orig, readUpdateFile }
})

import { createHash } from 'node:crypto'
import { appendFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { open as openFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, sep } from 'node:path'
import { renameWithRetry } from '../../src/main/services/fs-retry'
import { logRedactionRoots, setLogRedactionRoots } from '../../src/main/services/log-redact'
import { log } from '../../src/main/services/logging'
import { readUpdatePolicy } from '../../src/main/services/policy'
import type { BundleFileHandle, BundleFileSystem } from '../../src/main/services/updates/bundle'
import { readDriveRelease, rootApps } from '../../src/main/services/updates/drive-release'
import type { UpdateKey } from '../../src/main/services/updates/envelope'
import { readKitSupport } from '../../src/main/services/updates/kit-support'
import {
  createUpdateService,
  NODE_START_FS,
  START_WAIT_MS,
  type HandoffQuestions,
  type StartFileSystem,
  type UpdateAuditEvent,
  type UpdateAuditHook,
  type UpdateService,
  type UpdateServiceDeps
} from '../../src/main/services/updates/service'
import { NODE_STAGING_FS, type StagingFileHandle, type StagingFileSystem } from '../../src/main/services/updates/staging'
import { appendUpdateLogLine } from '../../src/main/services/updates/update-log'
import type { UpdatesStatus } from '../../src/shared/updates/import-types'
import { SUPPORT_REFERENCE_CODES } from '../../src/shared/updates/support-reference'
import { FOLDER_LINKS, type FolderLink } from '../helpers/folder-links'
import { hangBudgetMs, until, within } from '../helpers/hang-budget'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { buildCaseFile, bytesOf, envelopeBytes, IMPORT_FIXTURES, loadImportCases, makeBundleSigners, type BuildSpec, type BytesSpec, type ImportCase } from '../helpers/update-bundles'
import { hostOf, keySet, semver, type Host } from '../helpers/update-inputs'

const UPDATES_FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
const table = loadImportCases()
const OWNERS = (JSON.parse(readFileSync(join(IMPORT_FIXTURES, 'case-owners.json'), 'utf8')) as { owners: Record<string, string> }).owners
const signers = makeBundleSigners() // in memory; nothing of them is written
const TEST_KEYS = keySet([signers.test.spki.toString('base64')])
const isWindows = process.platform === 'win32'

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
const caseOf = (id: string): ImportCase => {
  const c = table.cases.find((k) => k.id === id)
  expect(c, id).toBeDefined()
  return c!
}
const WIN32: Host = hostOf({ id: 'a row of its own', host: 'win32' })
/** What the build-date reader answers in these rows (record §5.10's reader is T6.4a's; the service hands it on). */
const BUILD_DATE = '2026-10-01T12:00:00Z'
/** A payload's own text (cases.json `payloads`), read for the values it carries. */
const payloadOf = (name: string): { version: string; issued: string; requires?: Record<string, string> } => JSON.parse(table.payloads[name] as string)
/** The support block's form (record §5.9, table B.10; T6.10a's golden). */
const FORM = JSON.parse(readFileSync(join(IMPORT_FIXTURES, 'support-block-form.json'), 'utf8')) as { firstLine: string; labels: string[]; notAPreparedDrive: string }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  seams.reads = []
  seams.files = []
  seams.beforeStage = null
  seams.beforeClose = null
  seams.refusalCause = null
})
afterEach(() => {
  vi.useRealTimers()
})

// ---- small waits on observable state (never a fixed sleep)

interface Gate {
  readonly reached: Promise<void>
  hit(): Promise<void>
  release(): void
}
function gate(): Gate {
  let reach!: () => void
  let open!: () => void
  const reached = new Promise<void>((resolve) => (reach = resolve))
  const opened = new Promise<void>((resolve) => (open = resolve))
  return {
    reached,
    hit: async () => {
      reach()
      await opened
    },
    release: () => open()
  }
}
const turns = async (n: number): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((resolve) => setImmediate(resolve))
}
/** A promise and whether it has settled yet. */
function tracked<T>(promise: Promise<T>): { promise: Promise<T>; settled: () => boolean } {
  let done = false
  void promise.then(
    () => (done = true),
    () => (done = true)
  )
  return { promise, settled: () => done }
}

// ---- a scratch drive, planted as a case's `drive` and `host` say (cases.json `schema.drive`, `schema.host`)

interface Drive {
  dir: string
  root: string
  outside: string
  userData: string
  at(path: string): string
  rel(path: string): string
}

/** policy.json for what readUpdatePolicy answers (record §8.1): no file for allowed without a cap. */
function policyText(policy: Host['policy']): string | null {
  if (policy.install === 'managed') return '{"updates":{"allow_user_install":false}}'
  if (policy.install === 'invalid') return '{"updates":{"allow_user_install":"no"}}'
  return policy.maxVersion === null ? null : JSON.stringify({ updates: { max_version: policy.maxVersion } })
}

function setPolicy(drive: Drive, policy: Host['policy']): void {
  const path = drive.at('config/policy.json')
  const text = policyText(policy)
  if (text === null) rmSync(path, { force: true })
  else writeFileSync(path, text)
  const read = readUpdatePolicy(drive.at('config'))
  expect({ install: read.install, maxVersion: read.maxVersion?.text ?? null }).toEqual(policy)
}

function makeDrive(host: Host, parent?: string): Drive {
  const dir = parent ?? mkdtempSync(join(tmpdir(), 'hr-updates-service-'))
  const root = join(dir, 'drive')
  const outside = join(dir, 'outside')
  const userData = join(dir, 'user-data')
  for (const folder of [join(root, 'config'), outside, userData]) mkdirSync(folder, { recursive: true })
  const at = (path: string): string =>
    path.startsWith('<outside>/') ? join(outside, ...path.slice('<outside>/'.length).split('/')) : join(root, ...path.split('/'))
  const rel = (path: string): string => relative(root, path).split(sep).join('/')
  const drive = { dir, root, outside, userData, at, rel }
  if (host.prepared !== false) writeFileSync(join(root, 'config', 'drive.json'), '{}')
  if (host.driveAppVersion !== null) writeFileSync(join(root, 'config', 'drive-release.json'), JSON.stringify({ format: 1, app_version: host.driveAppVersion }))
  for (const name of host.rootApps ?? []) writeFileSync(join(root, name), '')
  if (host.prepared !== false) setPolicy(drive, host.policy)
  return drive
}

const dataOf = (spec: unknown): Buffer => bytesOf((typeof spec === 'string' ? table.data[spec] : spec) as BytesSpec)
const STD_FILES = (JSON.parse(table.payloads.std as string) as { files: Array<{ name: string; size: number; sha256: string; group?: string }> }).files

/** `{staged: <v>, bundle: <set>}`: updates/staging/<v>/ as record §4.6 writes it (the standard payload's entries). */
function plantStaged(drive: Drive, version: string, set: string): void {
  const members = table.sets[set]!.slice(1)
  const entries = STD_FILES.filter((f) => members.some((m) => m.name === f.name))
  const dir = drive.at(`updates/staging/${version}`)
  mkdirSync(join(dir, 'files'), { recursive: true })
  for (const m of members) writeFileSync(join(dir, 'files', m.name), dataOf(m.data))
  writeFileSync(join(dir, 'hilbertraum-release.dsse.json'), '{}')
  writeFileSync(join(dir, 'staged.txt'), entries.map((e) => `${e.size} ${e.name}\n`).join(''))
  const listed = entries.map(({ name, size, sha256: hash, group }) => (group === undefined ? { name, size, sha256: hash } : { name, size, sha256: hash, group }))
  writeFileSync(join(dir, 'staged.json'), JSON.stringify({ format: 1, version, files: listed }))
}

const JUNCTION_OR_LINK: FolderLink = FOLDER_LINKS[0]![1]

function plant(drive: Drive, items: ReadonlyArray<Record<string, unknown>>, folderLink: FolderLink = JUNCTION_OR_LINK): void {
  for (const item of items) {
    if (typeof item.staged === 'string') {
      plantStaged(drive, item.staged, item.bundle as string)
      continue
    }
    const at = drive.at((item.dir ?? item.file ?? item.link) as string)
    if (typeof item.dir === 'string') {
      mkdirSync(at, { recursive: true })
      continue
    }
    mkdirSync(dirname(at), { recursive: true })
    if (typeof item.file === 'string') writeFileSync(at, dataOf(item.data))
    else if (typeof item.link === 'string' && item.target === 'dir') folderLink(drive.at(item.to as string), at)
    else throw new Error(`a drive item this file does not plant: ${JSON.stringify(item)}`)
  }
}

/** A tree as lstat sees it, never through a link. */
function snapshot(path: string): unknown {
  let info
  try {
    info = lstatSync(path)
  } catch {
    return 'absent'
  }
  if (info.isSymbolicLink()) return { link: readlinkSync(path) }
  if (info.isDirectory()) return { dir: readdirSync(path).sort().map((name) => [name, snapshot(join(path, name))]) }
  return { file: sha256(readFileSync(path)) }
}
const isAbsent = (path: string): boolean => snapshot(path) === 'absent'

/** The versions staged on the drive, by their markers (read here, not by the code under test). */
function stagedVersions(drive: Drive): string[] {
  const staging = drive.at('updates/staging')
  if (isAbsent(staging) || !lstatSync(staging).isDirectory()) return []
  return readdirSync(staging).flatMap((name) => {
    try {
      return [(JSON.parse(readFileSync(join(staging, name, 'staged.json'), 'utf8')) as { version: string }).version]
    } catch {
      return []
    }
  })
}

// ---- the file-system calls the service is handed, through recorders that cause a row's faults and holds

const injected = (code: string, syscall: string): Error => Object.assign(new Error(`injected ${code}`), { code, syscall })

interface Rule {
  call: string
  when: (rel: string) => boolean
  error?: Error
  /** Held until the row releases it (the first matching call only). */
  hold?: Gate
  times?: number
}

interface Recorder<T> {
  fs: T
  /** Every call, in order: `<call> <drive-relative path>` (`.` for the root). */
  calls: string[]
}

function armed(drive: Drive, rules: readonly Rule[], calls: string[]): (call: string, path: string) => Promise<void> | void {
  const left = new Map(rules.map((rule) => [rule, rule.times ?? (rule.hold ? 1 : Infinity)]))
  return (call, path) => {
    const rel = drive.rel(path) || '.'
    calls.push(`${call} ${rel}`)
    for (const rule of rules) {
      if (rule.call !== call || !rule.when(rel) || left.get(rule)! <= 0) continue
      left.set(rule, left.get(rule)! - 1)
      if (rule.hold) return rule.hold.hit()
      throw rule.error
    }
  }
}

/** What a listing answers instead of the real one (its drive-relative path, `.` for the root, and the real names). */
type Listing = (rel: string, names: string[]) => string[]

/** The start step's synchronous calls (NODE_START_FS) and status's, recorded; a rule may fail one, a listing may answer
 *  other names. */
function startRecorder(drive: Drive, rules: readonly Rule[] = [], calls: string[] = [], listing?: Listing): Recorder<StartFileSystem> {
  const check = armed(drive, rules.filter((r) => !r.hold), calls)
  const list = (path: string): string[] => {
    const names = NODE_START_FS.readdirSync(path)
    return listing === undefined ? names : listing(drive.rel(path) || '.', names)
  }
  return {
    calls,
    fs: {
      readdirSync: (path) => (check('readdirSync', path), list(path)),
      lstatSync: (path) => (check('lstatSync', path), NODE_START_FS.lstatSync(path))
    }
  }
}

/** Staging's calls (NODE_STAGING_FS), recorded; a rule fails or holds one; `statfs` answers the row's numbers. */
function stagingRecorder(drive: Drive, rules: readonly Rule[] = [], statfs: { value?: { bsize: number; bavail: number } } = {}): Recorder<StagingFileSystem> & { writes: string[] } {
  const calls: string[] = []
  const writes: string[] = []
  const check = armed(drive, rules, calls)
  const real = NODE_STAGING_FS
  const wrote = (...paths: string[]): void => void writes.push(...paths.map((p) => drive.rel(p)))
  return {
    calls,
    writes,
    fs: {
      readdir: async (path) => (await check('readdir', path), real.readdir(path)),
      lstat: async (path) => (await check('lstat', path), real.lstat(path)),
      realpath: async (path) => (await check('realpath', path), real.realpath(path)),
      mkdir: async (path) => (await check('mkdir', path), wrote(path), real.mkdir(path)),
      rmdir: async (path) => (await check('rmdir', path), wrote(path), real.rmdir(path)),
      unlink: async (path) => (await check('unlink', path), wrote(path), real.unlink(path)),
      rename: async (from, to) => (await check('rename', from), wrote(from, to), real.rename(from, to)),
      statfs: async (path) => (await check('statfs', path), statfs.value ?? real.statfs(path)),
      open: async (path, flags) => {
        await check('open', path)
        if (typeof flags === 'string' ? /[wax+]/.test(flags) : (flags & 3) !== 0 || (flags & 64) !== 0) wrote(path)
        const handle = await real.open(path, flags)
        const wrapped: StagingFileHandle = {
          stat: () => handle.stat(),
          read: async (buffer, offset, length, position) => (await check('read', path), handle.read(buffer, offset, length, position)),
          write: async (buffer, offset, length) => (await check('write', path), handle.write(buffer, offset, length)),
          sync: async () => (await check('sync', path), handle.sync()),
          close: () => handle.close()
        }
        return wrapped
      }
    }
  }
}

/** What the service hands the reader (T6.1): node:fs/promises' open, fs-retry's rename and unlink, recorded: each
 *  update-file handle with its closes, each member opened. A rule fails or holds a call. */
function bundleRecorder(drive: Drive, rules: readonly Rule[] = []): Recorder<BundleFileSystem> & { updateFiles: Array<{ closed: number }>; members: string[] } {
  const calls: string[] = []
  const updateFiles: Array<{ closed: number }> = []
  const members: string[] = []
  const check = armed(drive, rules, calls)
  const wrap = (handle: BundleFileHandle, path: string, onClose: () => void): BundleFileHandle => ({
    stat: () => handle.stat(),
    read: async (buffer, offset, length, position) => (await check('read', path), handle.read(buffer, offset, length, position)),
    write: async (buffer, offset, length) => (await check('write', path), handle.write(buffer, offset, length)),
    sync: () => handle.sync(),
    close: async () => {
      onClose()
      return handle.close()
    }
  })
  return {
    calls,
    updateFiles,
    members,
    fs: {
      open: async (path, flags) => {
        await check('open', path)
        const handle = (await openFile(path, flags)) as unknown as BundleFileHandle
        if (typeof flags === 'number') {
          const file = { closed: 0 }
          updateFiles.push(file)
          return wrap(handle, path, () => file.closed++)
        }
        members.push(basename(path))
        return wrap(handle, path, () => undefined)
      },
      rename: async (from, to) => (await check('rename', from), renameWithRetry(from, to)),
      unlink: async (path) => (await check('unlink', path), unlink(path))
    }
  }
}

// ---- the dialog stub

type DialogAnswer = 'file' | 'closed' | 'hold' | 'throw' | { path: string }
interface Dialog {
  opened: number
  queue: DialogAnswer[]
  reached: Promise<void>
  release(path: string | null): void
}
function dialogStub(file: () => string | null): { dialog: Dialog; chooseFile: (caller: unknown) => Promise<string | null> } {
  let reach!: () => void
  let answer!: (path: string | null) => void
  const dialog: Dialog = {
    opened: 0,
    queue: [],
    reached: new Promise<void>((resolve) => (reach = resolve)),
    release: (path) => answer(path)
  }
  const chooseFile = async (): Promise<string | null> => {
    dialog.opened++
    const next = dialog.queue.shift() ?? 'closed'
    if (next === 'throw') throw new Error('the dialog could not open')
    if (next === 'closed') return null
    if (next === 'file') return file()
    if (next === 'hold') {
      const held = new Promise<string | null>((resolve) => (answer = resolve))
      reach()
      return held
    }
    return next.path
  }
  return { dialog, chooseFile }
}

// ---- one service on one scratch drive

interface HarnessOptions {
  keys?: readonly UpdateKey[]
  startRules?: Rule[]
  /** The array the start recorder writes its calls into (for a hook that runs inside the start step). */
  startCalls?: string[]
  /** The start step's and status's listings answer these names instead. */
  startListing?: Listing
  /** The host the service is handed, made from the case's. */
  host?: (base: UpdateServiceDeps['host']) => UpdateServiceDeps['host']
  /** Run before the real appender with the event (a throw here is the appender's). */
  beforeAppend?: (event: string) => void
  stagingRules?: Rule[]
  bundleRules?: Rule[]
  folderLink?: FolderLink
  startHook?: UpdateServiceDeps['startHook']
  /** A layout of null: a failure state that has none (record §3.5 "A root that is no prepared drive"). */
  noLayout?: boolean
  /** A drive made by the row before the service is built. */
  drive?: Drive
  build?: BuildSpec | null
  dialog?: DialogAnswer[]
  /** The reads the service is handed, made from the recorded real ones (T6.9b: a read that answers another type). */
  reads?: (base: UpdateServiceDeps['reads']) => UpdateServiceDeps['reads']
  /** What `updates:handoff` and the confirmation are handed, made from the stand-in (T7.5a part A2: the drive's app). */
  handoff?: (base: UpdateServiceDeps['handoff']) => UpdateServiceDeps['handoff']
}

interface Harness {
  host: Host
  drive: Drive
  service: UpdateService
  start: Recorder<StartFileSystem>
  staging: ReturnType<typeof stagingRecorder>
  bundle: ReturnType<typeof bundleRecorder>
  statfs: { value?: { bsize: number; bavail: number } }
  reads: string[]
  appended: string[]
  dialog: Dialog
  mono: { value: number }
  /** The built update file's path (beside the drive, never on it), or null. */
  file: string | null
  lines(): string[]
}

function writeBuild(drive: Drive, build: BuildSpec, name = 'update.hrupdate'): string {
  const folder = join(drive.dir, 'download')
  mkdirSync(folder, { recursive: true })
  const path = join(folder, name)
  writeFileSync(path, buildCaseFile(table, build, signers).bytes)
  return path
}

/** What `updates:handoff` is handed where a row is not about it (T7.1: the hand-off's own rows are
 *  updates-handoff.test.ts's): no folder is synced, so the import's synced-folder check passes; this computer is the
 *  host's; step (1) and the questions are never reached from these rows. */
function handoffStandIn(host: Host): UpdateServiceDeps['handoff'] {
  const never = (): never => {
    throw new Error('the hand-off is not this file\u{2019}s')
  }
  return {
    step1: { decideNow: never, remove: never },
    olderThanDrive: () => null,
    driveApp: () => false,
    syncedFolder: async () => false,
    computer: () => ({ os: host.os, boot: 1_700_000_000 })
  }
}

/** Each hand-off question a row reached (none may: the afterEach below checks). The service catches a question that
 *  throws and answers `aborted`, as it does with no questions set, so the trap notes the reach as well as throwing. */
const questionsReached: string[] = []
const questionsTrap: HandoffQuestions = {
  askTasks: () => (questionsReached.push('askTasks'), Promise.reject(new Error('the hand-off is not this file\u{2019}s'))),
  saveChanges: () => (questionsReached.push('saveChanges'), Promise.reject(new Error('the hand-off is not this file\u{2019}s'))),
  tasksRunning: () => {
    questionsReached.push('tasksRunning')
    throw new Error('the hand-off is not this file\u{2019}s')
  }
}
afterEach(() => {
  expect(questionsReached.splice(0), 'a hand-off question reached from this file').toEqual([])
})

function harness(host: Host, items: ReadonlyArray<Record<string, unknown>> = [], options: HarnessOptions = {}): Harness {
  vi.setSystemTime(new Date(host.now))
  const drive = options.drive ?? makeDrive(host)
  plant(drive, items, options.folderLink)
  const file = options.build ? writeBuild(drive, options.build) : null
  const start = startRecorder(drive, options.startRules, options.startCalls, options.startListing)
  const statfs: Harness['statfs'] = { value: host.statfs }
  const staging = stagingRecorder(drive, options.stagingRules, statfs)
  const bundle = bundleRecorder(drive, options.bundleRules)
  const reads: string[] = []
  const appended: string[] = []
  const mono = { value: 1_000 }
  const { dialog, chooseFile } = dialogStub(() => file)
  dialog.queue.push(...(options.dialog ?? []))
  const hostDeps: UpdateServiceDeps['host'] = { platform: host.os, osVersion: () => host.osVersion, glibc: () => host.glibc, uiLanguage: () => host.uiLanguage }
  const readDeps: UpdateServiceDeps['reads'] = {
    policy: (dir) => (reads.push('policy'), readUpdatePolicy(dir)),
    driveRelease: (root) => (reads.push('driveRelease'), readDriveRelease(root)),
    rootApps: (root) => (reads.push('rootApps'), rootApps(root)),
    kitSupport: (root) => (reads.push('kitSupport'), readKitSupport(root)),
    buildDate: () => BUILD_DATE
  }
  const service = createUpdateService({
    paths: options.noLayout ? null : { rootPath: drive.root, configPath: drive.at('config'), isPreparedDrive: host.prepared !== false },
    keys: options.keys ?? (host.keys.length === 0 ? [] : TEST_KEYS),
    runningVersion: semver(host.runningVersion),
    host: options.host?.(hostDeps) ?? hostDeps,
    clock: { now: () => Date.now(), monotonic: () => mono.value },
    reads: options.reads?.(readDeps) ?? readDeps,
    chooseFile,
    appendLog: (paths, event, fields) => {
      appended.push(event)
      options.beforeAppend?.(event)
      return appendUpdateLogLine(paths, event, fields)
    },
    fs: { bundle: bundle.fs, staging: staging.fs, start: start.fs },
    startHook: options.startHook,
    handoff: options.handoff?.(handoffStandIn(host)) ?? handoffStandIn(host)
  })
  service.setHandoffQuestions(questionsTrap)
  const lines = (): string[] => {
    const log = drive.at('updates/update.log')
    return isAbsent(log) ? [] : readFileSync(log, 'latin1').split('\n').filter((line) => line !== '')
  }
  return { host, drive, service, start, staging, bundle, statfs, reads, appended, dialog, mono, file, lines }
}

/** A line of the record (written for win32) as this system's appender writes it: its OS token is process.platform. */
const onThisSystem = (line: string, os = 'win32'): string => line.replace(`r1-app ${os} `, `r1-app ${process.platform} `)

/** Nothing is written outside `updates/` on the drive (the brief core). */
function expectWritesUnderUpdates(h: Harness): void {
  for (const path of h.staging.writes) expect(/^updates(\/|$)/i.test(path), `written outside updates/: ${path}`).toBe(true)
}

// ---- an answer in the case table's form (cases.json `schema.expect`)

type Answer = Awaited<ReturnType<UpdateService['importFile']>> | Awaited<ReturnType<UpdateService['cancel']>> | Awaited<ReturnType<UpdateService['discardStaged']>>

function tableForm(answer: Answer): Record<string, unknown> {
  if (answer.kind === 'refused') return { answer: 'refused', code: answer.refusal.code, params: answer.refusal.params }
  if (answer.kind === 'staged') return { answer: 'staged', update: answer.update, notices: answer.notices }
  if (answer.kind === 'confirm') return { answer: 'confirm', token: answer.token, update: answer.update, notice: answer.notice, notices: answer.notices }
  if (answer.kind === 'discarded') return { answer: 'discarded', version: answer.version }
  return { answer: answer.kind }
}

function statusForm(s: UpdatesStatus): Record<string, unknown> {
  if (s.drive.kind === 'none') return { drive: 'none' }
  const { updatesFolder, staged, notice, inProgress, sweeping } = s.drive
  return { updatesFolder, staged, notice, inProgress, sweeping }
}

/** `expected` without the keys the table states in words (`token: "not T"`, `dialog`), which the runner checks itself. */
function comparable(expected: Record<string, unknown>): Record<string, unknown> {
  const { token: _token, dialog: _dialog, ...rest } = expected
  return rest
}

/** The keys of an answer the runner compares exactly, each where the case gives it (T6.2 review B m-4). */
const EXACT_KEYS: readonly string[] = ['answer', 'code', 'params', 'update', 'notices']

/**
 * The one case whose answers name an `update` of `version` alone, while every answer's `update` is `{ version, issued,
 * summary }` (record §3.5): what it pins is the version the file now holds, and its other two fields are its built file's
 * own. Its `update` alone is compared as a subset (the orchestrator's ruling on T6.2 fix round 1's STOP, 2026-11-27); its
 * other keys, and every other case, exactly.
 */
const UPDATE_AS_SUBSET: ReadonlySet<string> = new Set(['token-redeem-file-now-another-version'])

/**
 * An answer in the table's form against a case's: `answer`, `code`, `params`, `update` and `notices` exactly, each where
 * the case gives it, so a `params: {}` holds no parameter and an `update` no field the case does not name; a status entry
 * and any other key the case gives (`notice`, `version`) as a subset (the table names the fields that matter).
 */
function expectTableAnswer(actual: Record<string, unknown>, expected: Record<string, unknown>, label: string, caseId: string): void {
  const rest = comparable(expected)
  const exact = (key: string): boolean => EXACT_KEYS.includes(key) && !(key === 'update' && UPDATE_AS_SUBSET.has(caseId))
  const exactKeys = Object.keys(rest).filter(exact)
  expect(Object.fromEntries(exactKeys.map((key) => [key, actual[key]])), label).toEqual(Object.fromEntries(exactKeys.map((key) => [key, rest[key]])))
  expect(actual, label).toMatchObject(Object.fromEntries(Object.entries(rest).filter(([key]) => !exact(key))))
}

interface Expect {
  answer?: string
  code?: string
  params?: Record<string, unknown>
  dialog?: boolean | 'closed'
  log?: { line: string } | null
  after?: { staged?: string | null; absent?: string[]; unchanged?: string[]; nothingWritten?: string[] }
  answers?: Array<Record<string, unknown>>
  lines?: string[]
  status?: Record<string, unknown>
  removed?: string[]
  unchanged?: string[]
}

function before(drive: Drive, e: Expect): Map<string, unknown> {
  const trees = new Map<string, unknown>()
  for (const path of [...(e.after?.unchanged ?? []), ...(e.unchanged ?? [])]) trees.set(path, snapshot(drive.at(path)))
  for (const path of e.after?.nothingWritten ?? []) trees.set(path, snapshot(path === '<userData>' ? drive.userData : drive.root))
  return trees
}

function expectAfter(h: Harness, e: Expect, trees: Map<string, unknown>): void {
  const after = e.after ?? {}
  for (const path of [...(after.absent ?? []), ...(e.removed ?? [])]) expect(isAbsent(h.drive.at(path)), `${path} is absent`).toBe(true)
  for (const [path, tree] of trees) {
    const at = path === '<userData>' ? h.drive.userData : path === '<root>' ? h.drive.root : h.drive.at(path)
    expect(snapshot(at), `${path} is unchanged`).toEqual(tree)
  }
  if (after.staged !== undefined) expect(stagedVersions(h.drive)).toEqual(after.staged === null ? [] : [after.staged])
  if (after.nothingWritten !== undefined) {
    // F-21: nothing read or written under the root (or the user-data folder, which the service is never even handed).
    expect({ start: h.start.calls, staging: h.staging.calls, bundle: h.bundle.calls, reads: h.reads, appended: h.appended }).toEqual({ start: [], staging: [], bundle: [], reads: [], appended: [] })
  }
  expectWritesUnderUpdates(h)
}

// ---- the cases the service owns (case-owners.json), each run through the service's API

/** One import call: the dialog picks the built file (or is closed when the case builds none). */
async function runImport(c: ImportCase): Promise<void> {
  const e = c.expect as Expect
  const h = harness(hostOf(c), c.drive ?? [], { build: c.build, dialog: [c.build ? 'file' : 'closed'] })
  const trees = before(h.drive, e)
  const answer = tableForm(await h.service.importFile())
  expectTableAnswer(answer, { answer: e.answer, ...(e.code ? { code: e.code, params: e.params } : {}) }, c.id, c.id)
  expect(h.dialog.opened, `${c.id}: the dialog`).toBe(e.dialog === false ? 0 : 1)
  expect(h.lines()).toEqual(e.log ? [onThisSystem(e.log.line)] : [])
  expectAfter(h, e, trees)
}

/** The start step on the planted drive, then the status it leaves. */
async function runStart(c: ImportCase, folderLink?: FolderLink): Promise<void> {
  const e = c.expect as Expect
  const h = harness(hostOf(c), c.drive ?? [], { folderLink })
  const trees = before(h.drive, e)
  expect(statusForm(await h.service.status())).toMatchObject(e.status!)
  expect(h.lines()).toEqual((e.lines ?? []).map((line) => onThisSystem(line)))
  // `removed: []`: the start removed nothing, and so wrote nothing (the sweep writes only by its removals).
  if (e.removed !== undefined && e.removed.length === 0) expect(h.staging.writes).toEqual([])
  expectAfter(h, e, trees)
  if (hostOf(c).prepared === false) expect({ start: h.start.calls, staging: h.staging.calls, reads: h.reads }).toEqual({ start: [], staging: [], reads: [] })
}

/** One discard call with the case's argument. */
async function runDiscard(c: ImportCase): Promise<void> {
  const e = c.expect as Expect
  const h = harness(hostOf(c), c.drive ?? [])
  const trees = before(h.drive, e)
  const argument = JSON.parse(/^discardStaged\((.*)\)$/.exec(c.calls![0]!)![1]!) as unknown
  expect(tableForm(await h.service.discardStaged(argument))).toEqual({ answer: e.answer, code: e.code, params: e.params })
  expect(h.lines()).toEqual(e.lines ?? [])
  expectAfter(h, e, trees)
  if (hostOf(c).prepared === false) expect({ start: h.start.calls, staging: h.staging.calls, reads: h.reads }).toEqual({ start: [], staging: [], reads: [] })
}

type Step = (h: Harness) => Promise<Record<string, unknown> | null>
/** A run whose answer is checked at the end; `pending` stands for it while it has not answered. */
interface Scripted {
  /** The 10 s wait's timer is faked before the service is built (its timer starts with the sweep). */
  fakeTimeout?: boolean
  options?: (c: ImportCase) => HarnessOptions
  /** The calls of the case, in order; each answers its table form (null for a step that is no channel call). */
  run: (h: Harness, c: ImportCase) => Promise<Array<Record<string, unknown> | null>>
}

const importAnswer = async (h: Harness, argument?: unknown): Promise<Record<string, unknown>> => tableForm(await h.service.importFile(argument))
const statusAnswer = async (h: Harness): Promise<Record<string, unknown>> => ({ status: statusForm(await h.service.status()) })
const tokenOf = (answer: Record<string, unknown>): string => {
  expect(answer.answer, JSON.stringify(answer)).toBe('confirm')
  expect(answer.token).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  return answer.token as string
}
const otherCaseBuild = (id: string): BuildSpec => caseOf(id).build!

const SCRIPTS: Readonly<Record<string, Scripted>> = {
  'pre-repeat-same-refusal-one-line': { run: async (h) => [await importAnswer(h), await importAnswer(h), await importAnswer(h)] },
  'pre-repeat-after-another-refusal-logs-again': {
    run: async (h) => {
      const first = await importAnswer(h)
      setPolicy(h.drive, { install: 'allowed', maxVersion: null })
      mkdirSync(h.drive.at('updates/applying'))
      const second = await importAnswer(h)
      setPolicy(h.drive, { install: 'managed', maxVersion: null })
      return [first, null, second, null, await importAnswer(h)]
    }
  },
  'pre-repeat-with-a-discard-line-between': {
    run: async (h) => [await importAnswer(h), tableForm(await h.service.discardStaged({ version: '1.1.0' })), await importAnswer(h)]
  },
  'pre-repeat-after-same-code-past-the-dialog': {
    options: () => ({ dialog: ['file'] }),
    run: async (h) => {
      const first = await importAnswer(h)
      h.statfs.value = { bsize: 4096, bavail: 16383 }
      return [first, null, await importAnswer(h), await importAnswer(h)]
    }
  },
  'argument-without-own-token-opens-the-dialog': {
    run: async (h) => {
      const answers = [await importAnswer(h, 'x'), await importAnswer(h, { other: 1, path: 'C:/x.hrupdate' }), await importAnswer(h, {})]
      expect(h.dialog.opened).toBe(3)
      return answers
    }
  },
  'pay-issued-365d-1s-confirmed': {
    options: () => ({ dialog: ['file'] }),
    run: async (h) => {
      const first = await importAnswer(h)
      const second = await importAnswer(h, { confirmToken: tokenOf(first) })
      expect(h.dialog.opened, 'the second call opens no dialog').toBe(1)
      return [first, second]
    }
  },
  'token-unknown': {
    run: async (h) => {
      const answers = [await importAnswer(h, { confirmToken: '00000000-0000-4000-8000-000000000000' }), await importAnswer(h, { confirmToken: 7 })]
      expect(h.dialog.opened).toBe(0)
      return answers
    }
  },
  'token-spent-by-early-refusal': {
    options: () => ({ dialog: ['file'] }),
    run: async (h) => {
      const first = await importAnswer(h)
      const token = tokenOf(first)
      mkdirSync(h.drive.at('updates/applying'))
      const second = await importAnswer(h, { confirmToken: token })
      rmdirSync(h.drive.at('updates/applying'))
      return [first, null, second, null, await importAnswer(h, { confirmToken: token })]
    }
  },
  'token-spent-by-dialog-call': {
    options: () => ({ dialog: ['file', 'closed'] }),
    run: async (h) => {
      const first = await importAnswer(h)
      const token = tokenOf(first)
      return [first, await importAnswer(h), await importAnswer(h, { confirmToken: token })]
    }
  },
  'token-redeem-file-no-longer-old': {
    options: () => ({ dialog: ['file'] }),
    run: async (h) => {
      const first = await importAnswer(h)
      vi.setSystemTime(new Date('2026-11-26T10:00:00Z'))
      return [first, null, await importAnswer(h, { confirmToken: tokenOf(first) })]
    }
  },
  'token-redeem-file-now-another-version': {
    options: () => ({ dialog: ['file'] }),
    run: async (h) => {
      const first = await importAnswer(h)
      const token = tokenOf(first)
      writeFileSync(h.file!, buildCaseFile(table, otherCaseBuild('pay-old-file-other-version'), signers).bytes)
      const second = await importAnswer(h, { confirmToken: token })
      expect(tokenOf(second), 'a new token').not.toBe(token)
      return [first, null, second, await importAnswer(h, { confirmToken: token })]
    }
  },
  'cancel-while-checking-before-the-dialog': {
    options: (c) => {
      const inject = c.inject![0] as { code: string; syscall: string }
      return {
        stagingRules: [
          { call: 'open', when: (rel) => rel === 'updates/.write-probe', error: injected(inject.code, inject.syscall), times: 1 },
          { call: 'open', when: (rel) => rel === 'updates/.write-probe', hold: held }
        ]
      }
    },
    run: async (h) => {
      const run = tracked(h.service.importFile())
      await held.reached
      expect((await h.service.status()).import.state).toBe('checking')
      const cancel = tableForm(await h.service.cancel())
      held.release()
      const answer = tableForm(await run.promise)
      expect(h.dialog.opened).toBe(0)
      return [answer, cancel]
    }
  },
  'cancel-while-choosing': {
    options: () => ({ dialog: ['hold'] }),
    run: async (h) => {
      const run = tracked(h.service.importFile())
      await h.dialog.reached
      expect((await h.service.status()).import.state).toBe('choosing')
      const cancel = tableForm(await h.service.cancel())
      // The dialog returns a path (one nothing is at): a cancelled run reads nothing.
      h.dialog.release(join(h.drive.dir, 'download', 'picked.hrupdate'))
      const answer = tableForm(await run.promise)
      expect(h.bundle.calls).toEqual([])
      return [answer, cancel, null]
    }
  },
  'cancel-while-committing': {
    options: () => ({ dialog: ['file'], stagingRules: [{ call: 'readdir', when: (rel) => rel === 'updates/staging', hold: held }] }),
    run: async (h) => {
      const run = tracked(h.service.importFile())
      await held.reached
      expect((await h.service.status()).import.state).toBe('committing')
      const cancel = tableForm(await h.service.cancel())
      held.release()
      return [tableForm(await run.promise), cancel]
    }
  },
  'cancel-idle': {
    options: () => ({ dialog: ['file'] }),
    run: async (h) => {
      const first = await importAnswer(h)
      const token = tokenOf(first)
      return [first, tableForm(await h.service.cancel()), await importAnswer(h, { confirmToken: token })]
    }
  },
  'busy-second-call': {
    options: () => ({ dialog: ['hold'] }),
    run: async (h) => {
      const run = tracked(h.service.importFile())
      await h.dialog.reached
      const second = await importAnswer(h)
      const third = await importAnswer(h, { confirmToken: 'anything' })
      const first = run.settled() ? tableForm(await run.promise) : { answer: 'pending' }
      expect(h.dialog.opened, 'the busy calls open no dialog').toBe(1)
      h.dialog.release(null)
      expect(tableForm(await run.promise)).toEqual({ answer: 'closed' })
      return [first, second, third]
    }
  },
  'start-applying-stat-fails': {
    options: (c) => {
      const inject = c.inject![0] as { code: string; syscall: string }
      return { startRules: [{ call: 'lstatSync', when: (rel) => rel === 'updates/applying', error: injected(inject.code, inject.syscall), times: 1 }] }
    },
    run: async (h) => [null, await statusAnswer(h), tableForm(await h.service.discardStaged({ version: '1.1.0' }))]
  },
  'start-notice-until-a-commit': {
    options: () => ({ dialog: ['file'] }),
    run: async (h) => [null, await statusAnswer(h), await importAnswer(h), await statusAnswer(h)]
  },
  'start-wait-ends-after-10-s': {
    fakeTimeout: true,
    options: () => ({ stagingRules: [{ call: 'readdir', when: (rel) => rel === 'updates/staging', hold: held }] }),
    run: async (h) => {
      await held.reached // the asynchronous part is in its reads, its 10 s counted from its start
      const waiting = tracked(h.service.status())
      await vi.advanceTimersByTimeAsync(9_999)
      expect(waiting.settled(), 'a call waits while the sweep goes on').toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      const status = { status: statusForm(await waiting.promise) }
      const answers = [status, await importAnswer(h), tableForm(await h.service.discardStaged({ version: '1.1.0' })), tableForm(await h.service.cancel())]
      held.release()
      vi.useRealTimers()
      await vi.waitFor(async () => expect((await h.service.status()).drive).toMatchObject({ sweeping: false }), { timeout: hangBudgetMs(5_000) })
      return [null, ...answers, null, await statusAnswer(h)]
    }
  },
  'discard-while-a-run-goes': {
    options: () => ({ dialog: ['hold'] }),
    run: async (h) => {
      const run = tracked(h.service.importFile())
      await h.dialog.reached
      const discard = tableForm(await h.service.discardStaged({ version: '1.1.0' }))
      const first = run.settled() ? tableForm(await run.promise) : { answer: 'pending' }
      h.dialog.release(null)
      await run.promise
      return [first, discard]
    }
  }
}
/** The hold a script's rule and its run share (a fresh one per case, set before the harness is built). */
let held: Gate = gate()

async function runCalls(c: ImportCase): Promise<void> {
  const script = SCRIPTS[c.id]!
  const e = c.expect as Expect
  held = gate()
  if (script.fakeTimeout) {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  }
  const options = { build: c.build, ...script.options?.(c) }
  const h = harness(hostOf(c), c.drive ?? [], options)
  const trees = before(h.drive, e)
  const answers = await script.run(h, c)
  expect(answers.length, `${c.id}: one entry per step of calls`).toBe(c.calls!.length)
  const channelAnswers = answers.filter((a): a is Record<string, unknown> => a !== null)
  expect(channelAnswers.length).toBe(e.answers!.length)
  e.answers!.forEach((expected, i) => {
    expectTableAnswer(channelAnswers[i]!, expected, `${c.id}: answer ${i}`, c.id)
    if (expected.dialog === false) expect(h.dialog.opened).toBe(0)
  })
  expect(h.lines()).toEqual(e.lines!.map((line) => onThisSystem(line)))
  expectAfter(h, e, trees)
}

const SERVICE_CASES = table.cases.filter((c) => OWNERS[c.id] === 'service')

async function runCase(c: ImportCase): Promise<void> {
  if (c.kind === 'calls') return runCalls(c)
  if (c.kind === 'start') return runStart(c)
  if (c.kind === 'discard') return runDiscard(c)
  return runImport(c)
}

describe('the cases the service owns (case-owners.json; cases.json; record §3.5, §3.6, §4.5)', () => {
  it('runs exactly the ids case-owners.json gives the service: 33, each with its runner (and the fixture gives every case one owner)', () => {
    expect(Object.keys(OWNERS).sort()).toEqual(table.cases.map((c) => c.id).sort())
    expect(new Set(Object.values(OWNERS))).toEqual(new Set(['bundle', 'staging', 'service']))
    expect(SERVICE_CASES.length).toBe(33)
    const unrunnable = SERVICE_CASES.filter((c) => (c.kind === 'calls' ? SCRIPTS[c.id] === undefined : !['import', 'start', 'discard'].includes(c.kind ?? 'import')))
    expect(unrunnable.map((c) => c.id)).toEqual([])
    expect(Object.keys(SCRIPTS).filter((id) => OWNERS[id] !== 'service')).toEqual([])
  })

  it.each(SERVICE_CASES.map((c) => [c.id, c] as const))('%s', async (_id, c) => {
    await runCase(c)
  })

  // The start step's real-folder test of updates/ (the links row) with every folder link this machine can make.
  const links = FOLDER_LINKS.filter(([, , can]) => can).slice(1)
  if (links.length > 0) {
    it.each(links.map(([label, make]) => [label, make] as const))('start-updates-not-real with %s', async (_label, make) => {
      await runStart(caseOf('start-updates-not-real'), make)
    })
  } else {
    it.skip('no other kind of folder link can be made on this machine', () => undefined)
  }
})

// ---- the golden update file on a real drive (contract item 2; F-5, F-11, F-16)

interface GoldenStaged {
  file: string
  envelope: { size: number; sha256: string }
  version: string
  issued: string
  membersInFileOrder: Array<{ name: string; size: number; sha256: string }>
  stagedTxt: string
  stagedJson: string
}
const F5 = JSON.parse(readFileSync(join(IMPORT_FIXTURES, 'f5-staged.json'), 'utf8')) as { staged: GoldenStaged[] }
const GOLDEN = F5.staged.find((s) => s.file === 'golden.hrupdate')!
const GOLDEN_KEYS = keySet((JSON.parse(readFileSync(join(UPDATES_FIXTURES, 'golden-keys.json'), 'utf8')) as { keys: string[] }).keys)
const IMPORT_VECTORS = (
  JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'readers', 'f11-update-log', 'vectors-import.json'), 'utf8')) as {
    emit: { vectors: Array<{ name: string; line: string }> }
  }
).emit.vectors
const vector = (name: string): string => IMPORT_VECTORS.find((v) => v.name === name)!.line
/** The golden's own summaries (its payload, read here from member 0's bytes), for the answer's `summary`. */
const GOLDEN_SUMMARY = (() => {
  const bytes = readFileSync(join(UPDATES_FIXTURES, 'golden.hrupdate'))
  const envelope = JSON.parse(bytes.subarray(512, 512 + GOLDEN.envelope.size).toString('utf8')) as { payload: string }
  return (JSON.parse(Buffer.from(envelope.payload, 'base64').toString('utf8')) as { summary: Record<string, string> }).summary
})()
/** Vector i56 ("a plain staged update") with the golden's version and member count: the line one import of it writes. */
const goldenStagedLine = (staleDrive = 'no'): string =>
  vector('i56')
    .replace('version=1.1.0', `version=${GOLDEN.version}`)
    .replace('stale_drive_version=no', `stale_drive_version=${staleDrive}`)
    .replace('files=5', `files=${GOLDEN.membersInFileOrder.length}`)

/** A source folder on another folder than the drive, in Cyrillic with `&` and `%` (the brief core). */
const SOURCE_FOLDER = '\u{41E}\u{431}\u{43D}\u{43E}\u{432}\u{43B}\u{435}\u{43D}\u{438}\u{435} & 100%'

function goldenHarness(host: Host, options: HarnessOptions = {}): Harness & { source: string } {
  const dir = mkdtempSync(join(tmpdir(), 'hr-updates-service-golden-'))
  const drive = makeDrive(host, dir)
  const source = join(dir, SOURCE_FOLDER, 'golden.hrupdate')
  mkdirSync(dirname(source))
  writeFileSync(source, readFileSync(join(UPDATES_FIXTURES, 'golden.hrupdate')))
  const h = harness(host, [], { keys: GOLDEN_KEYS, drive, dialog: [{ path: source }], ...options })
  return { ...h, source }
}

describe('one import of the golden update file on a real scratch drive (contract item 2; F-5, F-11, F-16)', () => {
  const hosts: Array<[string, Host]> = [
    ['win32', WIN32],
    ['darwin, in German', { ...hostOf({ id: 'darwin', host: 'darwin' }), uiLanguage: 'de' }],
    ['linux', hostOf({ id: 'linux', host: 'linux' })]
  ]
  it.each(hosts)('on %s: F-5\u{2019}s bytes staged, the F-11 line written, no path and no file name in any line', async (_label, host) => {
    const h = goldenHarness(host)
    const answer = await h.service.importFile()
    expect(answer).toEqual({
      kind: 'staged',
      update: { version: GOLDEN.version, issued: GOLDEN.issued, summary: GOLDEN_SUMMARY[host.uiLanguage] ?? GOLDEN_SUMMARY.en },
      notices: []
    })
    const dir = h.drive.at(`updates/staging/${GOLDEN.version}`)
    expect(readdirSync(h.drive.at('updates/staging'))).toEqual([GOLDEN.version])
    expect(readdirSync(dir).sort()).toEqual(['files', 'hilbertraum-release.dsse.json', 'staged.json', 'staged.txt'])
    expect(readFileSync(join(dir, 'staged.txt'), 'latin1')).toBe(GOLDEN.stagedTxt)
    expect(readFileSync(join(dir, 'staged.json'), 'latin1')).toBe(GOLDEN.stagedJson)
    const envelope = readFileSync(join(dir, 'hilbertraum-release.dsse.json'))
    expect({ size: envelope.length, sha256: sha256(envelope) }).toEqual({ size: GOLDEN.envelope.size, sha256: GOLDEN.envelope.sha256 })
    expect(readdirSync(join(dir, 'files')).sort()).toEqual(GOLDEN.membersInFileOrder.map((m) => m.name).sort())
    for (const m of GOLDEN.membersInFileOrder) expect(sha256(readFileSync(join(dir, 'files', m.name))), m.name).toBe(m.sha256)
    expect(stagedVersions(h.drive)).toEqual([GOLDEN.version])
    const lines = h.lines()
    expect(lines).toHaveLength(1)
    // Every line, scanned: no part of the scratch path (in either separator, any case) and no file or folder name.
    const forbidden = [
      h.drive.dir,
      h.drive.dir.split(sep).join('/'),
      ...h.drive.dir.split(/[\\/]/).filter((part) => part.length > 3),
      SOURCE_FOLDER,
      'golden',
      '.hrupdate',
      'hilbertraum-release',
      'staged.',
      ...GOLDEN.membersInFileOrder.map((m) => m.name)
    ]
    for (const line of lines) {
      expect(line, 'ASCII only').toMatch(/^[\x20-\x7e]+$/)
      for (const text of forbidden) expect(line.toLowerCase().includes(text.toLowerCase()), `${line} holds ${text}`).toBe(false)
    }
    expect(lines).toEqual([onThisSystem(goldenStagedLine())])
    expectWritesUnderUpdates(h)
  })
})

// ---- the payload check's input as the service builds it once per import (CF-50) and the reads it rests on

describe('the payload check\u{2019}s input: the host, the policy\u{2019}s cap and the drive record, read once per import (CF-50; record §2.5, §2.10, §3.6)', () => {
  // Expected values by hand from record §2.10's parameters and the golden payload (version 1.2.0; requires win32
  // 10.0.19045, linux 2.31), with §4.5's events for the line.
  const rows: Array<[string, Host, Record<string, unknown>, string]> = [
    [
      'a policy cap below the update: UPD-ABOVE-MAX-VERSION with the cap\u{2019}s text',
      { ...WIN32, policy: { install: 'allowed', maxVersion: '1.1.0' } },
      { kind: 'refused', refusal: { code: 'UPD-ABOVE-MAX-VERSION', params: { version: '1.2.0', maxVersion: '1.1.0' } } },
      'r1-app win32 import-refused code=UPD-ABOVE-MAX-VERSION version=1.2.0 stale_drive_version=no t=2026-11-27T10:00:00Z'
    ],
    [
      // T7.9 part B (recorded; _Was:_ `HilbertRaum-1.3.0-portable.exe`, this system's app): this system's app above the
      // running version makes the run older than the drive, refused at step (0) before the payload check
      // (updates-handoff.test.ts `otd-later-import-call`); the version rule counts a root app of any system, so the
      // drive's version is carried here by another system's app.
      'the drive\u{2019}s app_version ahead, carried by a root app: UPD-SAME-OR-OLDER with the drive\u{2019}s version',
      { ...WIN32, driveAppVersion: '1.3.0', rootApps: ['HilbertRaum-1.3.0.AppImage'] },
      { kind: 'refused', refusal: { code: 'UPD-SAME-OR-OLDER', params: { version: '1.2.0', runningVersion: '1.0.0', driveVersion: '1.3.0' } } },
      'r1-app win32 import-refused code=UPD-SAME-OR-OLDER version=1.2.0 stale_drive_version=no t=2026-11-27T10:00:00Z'
    ],
    [
      'the drive\u{2019}s app_version ahead and carried by no root app: stale, so staged, with stale_drive_version=yes',
      { ...WIN32, driveAppVersion: '1.3.0' },
      { kind: 'staged' },
      goldenStagedLine('yes')
    ],
    [
      'Windows below the floor: UPD-OS-TOO-OLD with the host\u{2019}s version as the host gave it',
      { ...WIN32, osVersion: '10.0.19044' },
      { kind: 'refused', refusal: { code: 'UPD-OS-TOO-OLD', params: { runningVersion: '1.0.0', system: 'win32', floor: '10.0.19045', hostVersion: '10.0.19044' } } },
      'r1-app win32 import-refused code=UPD-OS-TOO-OLD stale_drive_version=no t=2026-11-27T10:00:00Z'
    ],
    [
      'Linux below the floor: UPD-OS-TOO-OLD with the runtime glibc',
      { ...hostOf({ id: 'linux', host: 'linux' }), glibc: '2.30' },
      { kind: 'refused', refusal: { code: 'UPD-OS-TOO-OLD', params: { runningVersion: '1.0.0', system: 'linux', floor: '2.31', hostVersion: '2.30' } } },
      'r1-app linux import-refused code=UPD-OS-TOO-OLD stale_drive_version=no t=2026-11-27T10:00:00Z'
    ]
  ]
  it.each(rows)('%s', async (_label, host, answer, line) => {
    const h = goldenHarness(host)
    expect(await h.service.importFile()).toMatchObject(answer)
    expect(h.lines()).toEqual([onThisSystem(line, host.os)])
    // T7.9 part B (recorded; _Was:_ `['policy', 'driveRelease', 'rootApps']`): still one read each, but the root's one
    // listing is the call's step (0) (record §4.5 "Order of an import": the service's own check at this call, before the
    // key set), and the payload check takes that listing.
    expect(h.reads.filter((r) => r !== 'kitSupport')).toEqual(['rootApps', 'policy', 'driveRelease'])
  })

  // The root could not be listed: without that evidence the drive's floor stays (record §2.5; version.ts
  // checkVersionRule), never the "stale" of the row above, whose root was listed and holds no app of that version.
  it('the drive\u{2019}s app_version ahead on a root that cannot be listed (EIO): UPD-SAME-OR-OLDER with the drive\u{2019}s version, nothing staged', async () => {
    const h = goldenHarness(
      { ...WIN32, driveAppVersion: '1.3.0' },
      {
        reads: (base) => ({
          ...base,
          rootApps: () => {
            throw injected('EIO', 'scandir')
          }
        })
      }
    )
    expect(await h.service.importFile()).toEqual({ kind: 'refused', refusal: { code: 'UPD-SAME-OR-OLDER', params: { version: '1.2.0', runningVersion: '1.0.0', driveVersion: '1.3.0' } } })
    expect(h.lines()).toEqual([onThisSystem('r1-app win32 import-refused code=UPD-SAME-OR-OLDER version=1.2.0 stale_drive_version=no t=2026-11-27T10:00:00Z')])
    expect(stagedVersions(h.drive)).toEqual([])
  })
})

// ---- the order of an import (contract item 4; record §4.5 "Order of an import", §3.6)

describe('the order of an import (record §4.5 "Order of an import", §3.6; contract item 4)', () => {
  it('before the key set: a call that redeems a token answers expired even when the build embeds no key; then UPD-NOT-AVAILABLE, logged', async () => {
    const h = harness(WIN32, [], { keys: [] })
    expect(await h.service.importFile({ confirmToken: 'x' })).toEqual({ kind: 'expired' })
    expect(h.lines()).toEqual([])
    expect(await h.service.importFile()).toEqual({ kind: 'refused', refusal: { code: 'UPD-NOT-AVAILABLE', params: {} } })
    expect(h.lines()).toEqual([onThisSystem(vector('i1'))])
    // T7.9 part B (recorded; _Was:_ `reads: []`): the second call's step (0) lists the root before the key set (record
    // §4.5 "Order of an import": (0), the service's own check at this call, then the empty key set); the expired call
    // read nothing. Nothing else is read and no dialog opens.
    expect({ reads: h.reads, dialog: h.dialog.opened }).toEqual({ reads: ['rootApps'], dialog: 0 })
  })

  it('a sweep that outlasts the wait answers busy before anything, an empty key set included', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    held = gate()
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }], { keys: [], stagingRules: [{ call: 'readdir', when: (rel) => rel === 'updates/staging', hold: held }] })
    await held.reached
    const answer = tracked(h.service.importFile())
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await answer.promise).toEqual({ kind: 'busy' })
    held.release()
    vi.useRealTimers()
    await vi.waitFor(async () => expect((await h.service.status()).drive).toMatchObject({ sweeping: false }), { timeout: hangBudgetMs(5_000) })
    expect(await h.service.importFile()).toEqual({ kind: 'refused', refusal: { code: 'UPD-NOT-AVAILABLE', params: {} } })
  })

  it('updates/applying/ present: UPD-IN-PROGRESS before the dialog opens, and nothing is read', async () => {
    const h = harness(WIN32, [{ dir: 'updates/applying' }], { build: caseOf('pay-issued-365d-1s-confirmed').build, dialog: ['file'] })
    expect(await h.service.importFile()).toEqual({ kind: 'refused', refusal: { code: 'UPD-IN-PROGRESS', params: {} } })
    expect({ dialog: h.dialog.opened, bundle: h.bundle.calls }).toEqual({ dialog: 0, bundle: [] })
  })

  it('the checks before the data pass come before the old-file stop: an old file under the free-space formula is refused, never asked', async () => {
    // Record §4.5's order; the numbers as space-order-before-old-file states them for this file and drive.
    const h = harness({ ...WIN32, statfs: { bsize: 4096, bavail: 16389 } }, [], { build: caseOf('pay-issued-365d-1s-confirmed').build, dialog: ['file'] })
    expect(await h.service.importFile()).toEqual({ kind: 'refused', refusal: { code: 'UPD-DRIVE-FULL', params: { requiredBytes: 67133440, freeBytes: 67129344 } } })
    expect(h.lines()).toEqual([onThisSystem('r1-app win32 import-refused code=UPD-DRIVE-FULL version=1.1.0 stale_drive_version=no t=2026-11-27T10:00:00Z')])
  })

  it('a re-import replaces the version\u{2019}s staging folder and clears its failed mark (record §4.5 "The cleared line", CF-53)', async () => {
    const replaced = caseOf('accept-replaces-staged-same-version').expect as { after: { stagedJson: string; stagedTxt: string } }
    const append = (JSON.parse(readFileSync(join(IMPORT_FIXTURES, 'last-result.json'), 'utf8')) as { append: { pattern: string } }).append
    const marked = '\nfallback 1.1.0 0123456789abcdef\n'
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'win-only' }, { file: 'updates/last-result.txt', data: { text: marked } }], {
      build: caseOf('accept-replaces-staged-same-version').build,
      dialog: ['file']
    })
    expect((await h.service.status()).drive).toMatchObject({ staged: { version: '1.1.0' } })
    expect(await h.service.importFile()).toMatchObject({ kind: 'staged', update: { version: '1.1.0' } })
    expect(readFileSync(h.drive.at('updates/staging/1.1.0/staged.json'), 'latin1')).toBe(replaced.after.stagedJson)
    expect(readFileSync(h.drive.at('updates/staging/1.1.0/staged.txt'), 'latin1')).toBe(replaced.after.stagedTxt)
    const lastResult = readFileSync(h.drive.at('updates/last-result.txt'), 'latin1')
    expect(lastResult.startsWith(marked)).toBe(true)
    expect(lastResult.slice(marked.length)).toMatch(new RegExp(append.pattern.replace('<v>', '1\\.1\\.0')))
    expect(h.lines()).toEqual([onThisSystem(vector('i56'))])
  })
})

// ---- the start step (contract item 5; record §4.5 "The start step", §3.5 "The service and its start")

describe('the start step: a synchronous part of lstats, then the sweep on a later turn, and one wait for it (record §4.5 "The start step")', () => {
  it('the synchronous part lists the root and lstats updates/ and updates/applying/ only; the sweep\u{2019}s calls come after it returned', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }])
    expect(h.start.calls).toEqual(['readdirSync .', 'lstatSync updates', 'lstatSync updates/applying'])
    expect(h.staging.calls, 'nothing of the sweep before the start step returned').toEqual([])
    expect(statusForm(await h.service.status())).toMatchObject({ staged: { version: '1.1.0' }, sweeping: false })
    expect(h.staging.calls.length).toBeGreaterThan(0)
  })

  // T7.1 (rulings Q5; record §5.4 "Step (1)'s place in the start step"): the hook is step (1), a decision in the
  // synchronous part and a removal awaited first in the later part; step (2)'s lstat then decides the sweep.
  it('P7\u{2019}s place runs after the test of updates/ and before step (2) and the sweep: a hook that removes updates/applying/ lets the sweep run (CF-54)', async () => {
    const startCalls: string[] = []
    const order: string[] = []
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }, { dir: 'updates/applying' }], {
      startCalls,
      startHook: {
        decide: ({ root, updatesDir }) => {
          order.push(...startCalls, 'decide')
          const plan = { decides: 'finished', reason: 'done', version: '1.1.0', root, updatesDir, applyingDir: join(updatesDir, 'applying'), started: { kind: 'absent' } } as const
          return { kind: 'remove', plan }
        },
        remove: async (plan) => {
          order.push('remove')
          rmdirSync(plan.applyingDir)
          return { kind: 'removed' }
        }
      }
    })
    expect(order).toEqual(['readdirSync .', 'lstatSync updates', 'decide'])
    expect(h.start.calls, 'the removal and step (2) wait for the later part').toEqual(['readdirSync .', 'lstatSync updates'])
    expect(statusForm(await h.service.status())).toMatchObject({ staged: { version: '1.1.0' }, inProgress: false })
    expect(order).toEqual(['readdirSync .', 'lstatSync updates', 'decide', 'remove'])
    // The final lstat after the removal is awaited, through staging's file system (T7.1 A1 review A-8): the start
    // recorder's next calls are status's own.
    expect(h.start.calls.slice(0, 3)).toEqual(['readdirSync .', 'lstatSync updates', 'readdirSync .'])
    expect(h.staging.calls[0], 'the final lstat, awaited').toBe('lstat updates/applying')
    expect(h.appended).toEqual(['applying-removed'])
    expect(h.lines()).toHaveLength(1)
    expect(h.lines()[0]).toMatch(/ applying-removed version=1\.1\.0 reason=done t=\S+$/)
    const none: string[] = []
    const missing = harness(WIN32, [], {
      startHook: {
        decide: () => (none.push('decide'), { kind: 'absent' }),
        remove: async () => (none.push('remove'), { kind: 'removed' })
      }
    })
    await missing.service.status()
    expect(none, 'no updates/: nothing more of the start step runs').toEqual([])
  })

  // Record §5.4 "Step (1)'s place in the start step": after the removal, step (2)'s own lstat decides, not what the
  // removal answered (a script may take the folder meanwhile, or a name may stay).
  it('after step (1)\u{2019}s removal its own lstat decides: a folder left is held with no line and no sweep, a folder gone is logged and swept', async () => {
    const remove = (what: (applyingDir: string) => 'removed' | 'stayed'): UpdateServiceDeps['startHook'] => ({
      decide: ({ root, updatesDir }) => ({
        kind: 'remove',
        plan: { decides: 'finished', reason: 'done', version: '1.1.0', root, updatesDir, applyingDir: join(updatesDir, 'applying'), started: { kind: 'absent' } }
      }),
      remove: async (plan) => ({ kind: what(plan.applyingDir) })
    })
    const kept = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }, { dir: 'updates/applying' }], { startHook: remove(() => 'removed') })
    expect(statusForm(await kept.service.status())).toMatchObject({ staged: null, inProgress: true, sweeping: false })
    expect(kept.appended).toEqual([])
    const gone = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }, { dir: 'updates/applying' }], {
      startHook: remove((applyingDir) => (rmdirSync(applyingDir), 'stayed'))
    })
    expect(statusForm(await gone.service.status())).toMatchObject({ staged: { version: '1.1.0' }, inProgress: false, sweeping: false })
    expect(gone.appended).toEqual(['applying-removed'])
  })

  it('a call made while the sweep goes on waits for its end when it comes before 10 s, then answers current', async () => {
    held = gate()
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }], { stagingRules: [{ call: 'readdir', when: (rel) => rel === 'updates/staging', hold: held }] })
    await held.reached
    const status = tracked(h.service.status())
    await turns(20)
    expect(status.settled()).toBe(false)
    held.release()
    expect(statusForm(await status.promise)).toMatchObject({ staged: { version: '1.1.0' }, notice: null, sweeping: false })
  })

  it('the drive part is read at most once per 250 ms; staged, notice and sweeping are current; a commit and a discard end the reads', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }], { build: caseOf('accept-replaces-staged-same-version').build, dialog: ['file'] })
    const policyReads = (): number => h.reads.filter((r) => r === 'policy').length
    const policy = async (): Promise<unknown> => {
      const drive = (await h.service.status()).drive
      return drive.kind === 'prepared' ? drive.policy : null
    }
    expect(await policy()).toEqual({ install: 'allowed', maxVersion: null, file: 'unreadable' })
    setPolicy(h.drive, { install: 'allowed', maxVersion: '9.9.9' })
    h.mono.value += 249
    expect(await policy(), 'inside 250 ms: the last reads').toEqual({ install: 'allowed', maxVersion: null, file: 'unreadable' })
    expect(policyReads()).toBe(1)
    h.mono.value += 1
    expect(await policy()).toEqual({ install: 'allowed', maxVersion: '9.9.9', file: 'read' })
    expect(policyReads()).toBe(2)
    // A discard ends the reads, and staged is current at once.
    setPolicy(h.drive, { install: 'allowed', maxVersion: null })
    expect(await h.service.discardStaged({ version: '1.1.0' })).toEqual({ kind: 'discarded', version: '1.1.0' })
    const afterDiscard = (await h.service.status()).drive
    expect(afterDiscard).toMatchObject({ staged: null, policy: { install: 'allowed', maxVersion: null, file: 'unreadable' } })
    expect(policyReads()).toBe(3)
    // While a run goes, the policy is the run's own read, however old the reads it took at its start are.
    seams.beforeStage = async () => {
      setPolicy(h.drive, { install: 'allowed', maxVersion: '9.9.9' })
      h.mono.value += 250
      expect(await policy(), 'the run\u{2019}s own read').toEqual({ install: 'allowed', maxVersion: null, file: 'unreadable' })
    }
    expect(await h.service.importFile()).toMatchObject({ kind: 'staged' })
    // A commit ends the reads: the file changed again, and the clock has not moved since the last read.
    setPolicy(h.drive, { install: 'allowed', maxVersion: '9.9.8' })
    const afterCommit = (await h.service.status()).drive
    expect(afterCommit).toMatchObject({ staged: { version: '1.1.0' }, policy: { install: 'allowed', maxVersion: '9.9.8', file: 'read' } })
  })
})

// ---- what the service hands the reader, and what it does with the checked file (contract item 3; T6.1 review m-3, m-5)

const STD_BUILD = (): BuildSpec => caseOf('accept-replaces-staged-same-version').build!
const STD_TOTAL = STD_FILES.reduce((sum, f) => sum + f.size, 0)

describe('the hooks handed to the reader never throw, and the checked file is staged once before it is closed (T6.1 review m-3, m-5)', () => {
  it('progress shows while copying; a status write that fails inside progress is caught there; cancelled() never throws', async () => {
    const h = harness(WIN32, [], { build: STD_BUILD(), dialog: ['file'] })
    const copying = gate()
    seams.beforeStage = () => copying.hit()
    const run = tracked(h.service.importFile())
    await copying.reached
    const { cancelled, progress } = seams.files[0]!.options!
    expect(seams.reads[0]!.cancelled()).toBe(false)
    progress(100)
    expect((await h.service.status()).import).toEqual({
      state: 'copying',
      done: 100,
      total: STD_TOTAL,
      update: { version: '1.1.0', issued: '2026-11-20T08:00:00Z', summary: null },
      notices: []
    })
    const hostile = { valueOf: () => { throw new Error('a status write that fails') } } as unknown as number
    expect(() => progress(hostile)).not.toThrow()
    expect(cancelled()).toBe(false)
    copying.release()
    expect(await run.promise).toMatchObject({ kind: 'staged' })
    expect(() => progress(5)).not.toThrow()
    expect(() => cancelled()).not.toThrow()
    expect((await h.service.status()).import).toEqual({ state: 'idle' })
  })

  // Each end of a run: the answer, its one line (record §4.5's events, by hand), how often the checked file was staged
  // and closed, and every handle of the update file closed once.
  interface End {
    build?: () => BuildSpec
    host?: Host
    options?: () => HarnessOptions
    during?: (h: Harness) => Promise<void>
    answer: Record<string, unknown>
    line: string | null
    stage: number
    checked: boolean
  }
  const CANT_WRITE = { kind: 'refused', refusal: { code: 'UPD-CANT-WRITE-DRIVE', params: {} } }
  /** The answer and the line a golden case gives. */
  const endOf = (id: string): Pick<End, 'answer' | 'line'> => {
    const { code, params, log } = caseOf(id).expect as Expect
    return { answer: { kind: 'refused', refusal: { code, params } }, line: log!.line }
  }
  const isProbe = (rel: string): boolean => rel === 'updates/.write-probe'
  const ends: Array<[string, End]> = [
    ['staged', { answer: { kind: 'staged' }, line: vector('i56'), stage: 1, checked: true }],
    [
      'refused before the data pass (the free-space formula)',
      {
        host: { ...WIN32, statfs: { bsize: 4096, bavail: 16385 } },
        answer: { kind: 'refused', refusal: { code: 'UPD-DRIVE-FULL' } },
        line: 'r1-app win32 import-refused code=UPD-DRIVE-FULL version=1.1.0 stale_drive_version=no t=2026-11-27T10:00:00Z',
        stage: 0,
        checked: true
      }
    ],
    [
      'the old-file stop',
      {
        build: () => caseOf('pay-issued-365d-1s-confirmed').build!,
        answer: { kind: 'confirm' },
        line: 'r1-app win32 import-refused code=UPD-OLD-FILE version=1.1.0 stale_drive_version=no t=2026-11-27T10:00:00Z',
        stage: 0,
        checked: true
      }
    ],
    [
      'cancelled after the read, before the data pass',
      {
        options: () => ({ stagingRules: [{ call: 'statfs', when: () => true, hold: held, times: 1 }, { call: 'statfs', when: () => true, hold: held2 }] }),
        during: async (h) => {
          held.release() // the margin before the dialog
          await held2.reached // free space before the data pass
          expect(await h.service.cancel()).toEqual({ kind: 'stopping' })
          held2.release()
        },
        answer: { kind: 'cancelled' },
        line: vector('i68'),
        stage: 0,
        checked: true
      }
    ],
    [
      'refused in the data pass (a member\u{2019}s write fails EIO)',
      {
        options: () => ({ bundleRules: [{ call: 'write', when: (rel) => rel.startsWith('updates/staging/.incoming-'), error: injected('EIO', 'write'), times: 1 }] }),
        answer: CANT_WRITE,
        line: 'r1-app win32 import-refused code=UPD-CANT-WRITE-DRIVE version=1.1.0 stale_drive_version=no err=EIO syscall=write t=2026-11-27T10:00:00Z',
        stage: 1,
        checked: true
      }
    ],
    [
      'cancelled in the data pass',
      {
        options: () => ({ bundleRules: [{ call: 'open', when: (rel) => rel.startsWith('updates/staging/.incoming-'), hold: held }] }),
        during: async (h) => {
          await held.reached
          expect(await h.service.cancel()).toEqual({ kind: 'stopping' })
          held.release()
        },
        answer: { kind: 'cancelled' },
        line: vector('i68'),
        stage: 1,
        checked: true
      }
    ],
    [
      'refused at the commit (the rename of staged.json.tmp fails EIO)',
      {
        options: () => ({ stagingRules: [{ call: 'rename', when: (rel) => rel === 'updates/staging/1.1.0/staged.json.tmp', error: injected('EIO', 'rename') }] }),
        answer: CANT_WRITE,
        line: 'r1-app win32 import-refused code=UPD-CANT-WRITE-DRIVE version=1.1.0 stale_drive_version=no err=EIO syscall=rename t=2026-11-27T10:00:00Z',
        stage: 1,
        checked: true
      }
    ],
    [
      'staged with the warning for a file issued more than 24 hours ahead (shown and logged)',
      {
        build: () => ({ payload: 'issued-24h-1s', members: 'std' }),
        answer: { kind: 'staged', notices: [{ code: 'UPD-ISSUED-IN-FUTURE', params: { issued: payloadOf('issued-24h-1s').issued } }] },
        line: 'r1-app win32 import-staged version=1.1.0 stale_drive_version=no files=5 old_file=no issued_in_future=yes other_floors=no t=2026-11-27T10:00:00Z',
        stage: 1,
        checked: true
      }
    ],
    [
      'staged with the warning about the floor of another system the drive carries (shown and logged)',
      {
        host: { ...WIN32, rootApps: ['HilbertRaum-1.0.0-portable.exe', 'HilbertRaum-1.0.0-mac-arm64.app.zip'] },
        build: () => ({ payload: 'darwin-floor', members: 'std' }),
        answer: { kind: 'staged', notices: [{ code: 'UPD-OTHER-SYSTEM-FLOOR', params: { floors: [{ system: 'darwin', floor: payloadOf('darwin-floor').requires!.darwin }] } }] },
        line: 'r1-app win32 import-staged version=1.1.0 stale_drive_version=no files=5 old_file=no issued_in_future=no other_floors=yes t=2026-11-27T10:00:00Z',
        stage: 1,
        checked: true
      }
    ],
    [
      'refused by the reader with a version of 25 to 64 bytes: logged as unknown',
      {
        host: { ...WIN32, driveAppVersion: null },
        build: () => ({ payload: 'ver-long-older', members: 'std' }),
        answer: { kind: 'refused', refusal: { code: 'UPD-SAME-OR-OLDER', params: { version: payloadOf('ver-long-older').version, runningVersion: '1.0.0', driveVersion: null } } },
        line: 'r1-app win32 import-refused code=UPD-SAME-OR-OLDER version=unknown stale_drive_version=no t=2026-11-27T10:00:00Z',
        stage: 0,
        checked: false
      }
    ],
    [
      'refused before the dialog by a listing that fails: the link and the error logged (vector i108)',
      {
        options: () => ({ stagingRules: [{ call: 'readdir', when: (rel) => rel === 'updates', error: injected('EIO', 'scandir') }] }),
        answer: CANT_WRITE,
        line: vector('i108'),
        stage: 0,
        checked: false
      }
    ],
    // `err` and `syscall` stand in the line for each code an I/O error gives, not for UPD-CANT-WRITE-DRIVE and
    // UPD-CANT-READ-FILE alone (record §4.5's events). updates-staging.test.ts (the two probe cases) and
    // updates-bundle.test.ts (data-efbig) run these cases too, but compare the refusal's facts, not the line written here.
    [
      'refused before the dialog, the probe\u{2019}s open EROFS: the error logged (pre-probe-erofs)',
      { options: () => ({ stagingRules: [{ call: 'open', when: isProbe, error: injected('EROFS', 'open') }] }), ...endOf('pre-probe-erofs'), stage: 0, checked: false }
    ],
    [
      'refused before the dialog, the probe\u{2019}s write ENOSPC: the error logged (pre-probe-enospc)',
      { options: () => ({ stagingRules: [{ call: 'write', when: isProbe, error: injected('ENOSPC', 'write') }] }), ...endOf('pre-probe-enospc'), stage: 0, checked: false }
    ],
    [
      'refused in the data pass, a member\u{2019}s write EFBIG: the error logged (data-efbig)',
      {
        options: () => ({ bundleRules: [{ call: 'write', when: (rel) => rel.startsWith('updates/staging/.incoming-'), error: injected('EFBIG', 'write'), times: 1 }] }),
        ...endOf('data-efbig'),
        stage: 1,
        checked: true
      }
    ],
    [
      'refused at the data pass\u{2019}s start (the mkdir of .incoming-<v>/ fails EIO): nothing staged, the error logged',
      {
        options: () => ({ stagingRules: [{ call: 'mkdir', when: (rel) => rel === 'updates/staging/.incoming-1.1.0', error: injected('EIO', 'mkdir') }] }),
        answer: CANT_WRITE,
        line: 'r1-app win32 import-refused code=UPD-CANT-WRITE-DRIVE version=1.1.0 stale_drive_version=no err=EIO syscall=mkdir t=2026-11-27T10:00:00Z',
        stage: 0,
        checked: true
      }
    ],
    [
      'refused by the reader once the payload is accepted: the version logged (helper-missing-on-win32)',
      { build: () => caseOf('helper-missing-on-win32').build!, ...endOf('helper-missing-on-win32'), stage: 0, checked: false }
    ],
    [
      'refused by the reader (signed by a key the build does not embed)',
      {
        build: () => caseOf('m0-unknown-signer').build!,
        answer: { kind: 'refused', refusal: { code: 'UPD-UNKNOWN-SIGNER', params: { runningVersion: '1.0.0' } } },
        line: 'r1-app win32 import-refused code=UPD-UNKNOWN-SIGNER t=2026-11-27T10:00:00Z',
        stage: 0,
        checked: false
      }
    ],
    [
      'refused by the reader (the open fails ENOENT: the file went away after the dialog)',
      {
        options: () => ({ bundleRules: [{ call: 'open', when: (rel) => rel.endsWith('update.hrupdate'), error: injected('ENOENT', 'open') }] }),
        answer: { kind: 'refused', refusal: { code: 'UPD-CANT-READ-FILE', params: {} } },
        line: 'r1-app win32 import-refused code=UPD-CANT-READ-FILE err=ENOENT syscall=open t=2026-11-27T10:00:00Z',
        stage: 0,
        checked: false
      }
    ],
    [
      'cancelled while the reader runs (after the open, before the payload is known)',
      {
        options: () => ({ bundleRules: [{ call: 'open', when: (rel) => rel.endsWith('update.hrupdate'), hold: held }] }),
        during: async (h) => {
          await held.reached
          expect(await h.service.cancel()).toEqual({ kind: 'stopping' })
          held.release()
        },
        answer: { kind: 'cancelled' },
        line: vector('i69'),
        stage: 0,
        checked: false
      }
    ],
    [
      'cancelled while the reader runs, once the payload is known: the version logged',
      {
        // The reader's reads in order: the first header, member 0 (the payload is checked right after it), then the walk.
        options: () => {
          let reads = 0
          return { bundleRules: [{ call: 'read', when: (rel) => rel.endsWith('update.hrupdate') && ++reads === 3, hold: held }] }
        },
        during: async (h) => {
          await held.reached
          expect(await h.service.cancel()).toEqual({ kind: 'stopping' })
          held.release()
        },
        answer: { kind: 'cancelled' },
        line: vector('i68'),
        stage: 0,
        checked: false
      }
    ]
  ]
  let held2: Gate = gate()
  it.each(ends)('%s', async (_label, end) => {
    held = gate()
    held2 = gate()
    const h = harness(end.host ?? WIN32, [], { build: (end.build ?? STD_BUILD)(), dialog: ['file'], ...end.options?.() })
    const run = tracked(h.service.importFile())
    await end.during?.(h)
    expect(await run.promise).toMatchObject(end.answer)
    expect(h.lines()).toEqual(end.line === null ? [] : [onThisSystem(end.line)])
    if (end.checked) {
      expect(seams.files).toHaveLength(1)
      const calls = seams.files[0]!
      expect({ stage: calls.stage, close: calls.close }).toEqual({ stage: end.stage, close: 1 })
      expect(calls.order.at(-1), 'closed last').toBe('close')
    } else expect(seams.files).toEqual([])
    expect(h.bundle.updateFiles.map((f) => f.closed), 'every handle of the update file closed once').toEqual(h.bundle.updateFiles.map(() => 1))
    if (end.answer.kind !== 'staged') {
      expect(isAbsent(h.drive.at('updates/staging/1.1.0')), '<v>/ is not left').toBe(true)
      expect(isAbsent(h.drive.at('updates/staging/.incoming-1.1.0')), '.incoming-<v>/ is not left').toBe(true)
    }
    expectWritesUnderUpdates(h)
  })

  // link-version-is-a-file, its drive planted after the start step as the case's note says (the sweep takes the file off).
  it('refused by the folder checks after the dialog (a plain file at <v>/): the link logged, the file left as it is (link-version-is-a-file)', async () => {
    const c = caseOf('link-version-is-a-file')
    const h = harness(WIN32, [], { build: c.build, dialog: ['file'] })
    await h.service.status()
    plant(h.drive, c.drive!)
    const tree = snapshot(h.drive.at('updates/staging'))
    const end = endOf(c.id)
    expect(await h.service.importFile()).toEqual(end.answer)
    expect(h.lines()).toEqual([onThisSystem(end.line!)])
    expect(snapshot(h.drive.at('updates/staging'))).toEqual(tree)
    expect({ stage: seams.files[0]!.stage, close: seams.files[0]!.close }).toEqual({ stage: 0, close: 1 })
  })
})

// ---- rows of their own (record §3.5)

describe('the service\u{2019}s other answers (record §3.5 "The channels\u{2019} values")', () => {
  it('a root that is no prepared drive, and a failure state with no layout: drive none, UPD-NOT-A-DRIVE, the support block V5\u{2019}s, nothing read (F-21)', async () => {
    for (const h of [harness({ ...WIN32, prepared: false }), harness(WIN32, [], { noLayout: true })]) {
      expect((await h.service.status()).drive).toEqual({ kind: 'none' })
      expect(await h.service.importFile()).toEqual({ kind: 'refused', refusal: { code: 'UPD-NOT-A-DRIVE', params: { runningVersion: '1.0.0' } } })
      expect(await h.service.discardStaged({ version: '1.1.0' })).toEqual({ kind: 'refused', refusal: { code: 'UPD-NOT-A-DRIVE', params: { runningVersion: '1.0.0' } } })
      expect(await h.service.cancel()).toEqual({ kind: 'idle' })
      // Record §5.9 V5: Reference, App version and System as anywhere; the other twelve fields `not a prepared drive`.
      expect(await h.service.supportDetails({ reference: 'UPD-NOT-A-DRIVE' })).toEqual({
        kind: 'details',
        text: [FORM.firstLine, 'Reference: UPD-NOT-A-DRIVE', 'App version: 1.0.0', `System: win32 10.0.26300 ${process.arch}`, ...FORM.labels.slice(3).map((label) => `${label}: ${FORM.notAPreparedDrive}`)].join('\n') + '\n'
      })
      expect({ start: h.start.calls, staging: h.staging.calls, bundle: h.bundle.calls, reads: h.reads, appended: h.appended, dialog: h.dialog.opened }).toEqual({
        start: [],
        staging: [],
        bundle: [],
        reads: [],
        appended: [],
        dialog: 0
      })
    }
  })

  it('status carries the running version, whether a key is embedded, the build date and the support end (absent, a month, unreadable)', async () => {
    // Record §3.5 updates:status; supportEnd is readKitSupport's answer, a damaged stamp shown as unreadable (§5.9).
    const h = harness(WIN32)
    const status = await h.service.status()
    expect({ runningVersion: status.runningVersion, available: status.available, buildDate: status.buildDate }).toEqual({ runningVersion: '1.0.0', available: true, buildDate: BUILD_DATE })
    const supportEnd = async (): Promise<unknown> => {
      h.mono.value += 250
      const drive = (await h.service.status()).drive
      return drive.kind === 'prepared' ? drive.supportEnd : null
    }
    expect(await supportEnd()).toEqual({ state: 'absent' })
    writeFileSync(h.drive.at('config/kit-support.txt'), '2027-06\n')
    expect(await supportEnd()).toEqual({ state: 'month', month: '2027-06' })
    writeFileSync(h.drive.at('config/kit-support.txt'), 'June 2027\n')
    expect(await supportEnd()).toEqual({ state: 'unreadable' })
    expect((await harness(WIN32, [], { keys: [] }).service.status()).available).toBe(false)
  })

  it('updates/ that stops being a real folder: status says not-real and shows no staged update (record §3.5 "updatesFolder")', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }])
    expect(statusForm(await h.service.status())).toMatchObject({ updatesFolder: 'real', staged: { version: '1.1.0' } })
    mkdirSync(h.drive.at('<outside>/moved'))
    renameSync(h.drive.at('updates'), h.drive.at('<outside>/moved/updates'))
    JUNCTION_OR_LINK(h.drive.at('<outside>/moved/updates'), h.drive.at('updates'))
    h.mono.value += 250
    expect(statusForm(await h.service.status())).toMatchObject({ updatesFolder: 'not-real', staged: null, inProgress: false })
  })

  it('a dialog that cannot open counts as closed: nothing read, no line', async () => {
    const h = harness(WIN32, [], { build: STD_BUILD(), dialog: ['throw'] })
    expect(await h.service.importFile()).toEqual({ kind: 'closed' })
    expect({ bundle: h.bundle.calls, lines: h.lines() }).toEqual({ bundle: [], lines: [] })
  })

  it('the audit hook hears update_staged once per commit, never a refusal; one that throws changes no answer; none is set in a failure state', async () => {
    const heard: unknown[] = []
    const h = harness(WIN32, [], { build: STD_BUILD(), dialog: ['file', 'file'] })
    await h.service.importFile() // no hook yet: the failure state's case
    h.service.setAuditHook((event) => (heard.push(event), 'written'))
    expect(await h.service.importFile()).toMatchObject({ kind: 'staged' })
    expect(heard).toEqual([{ event: 'update_staged', version: '1.1.0' }])
    setPolicy(h.drive, { install: 'managed', maxVersion: null })
    await h.service.importFile()
    expect(heard).toHaveLength(1)
    const throwing = harness(WIN32, [], { build: STD_BUILD(), dialog: ['file'] })
    throwing.service.setAuditHook(() => {
      throw new Error('the audit log is gone')
    })
    expect(await throwing.service.importFile()).toMatchObject({ kind: 'staged' })
    expect(throwing.lines()).toEqual([onThisSystem(vector('i56'))])
  })

  it('a discard occupies the service: an import and a second discard answer busy until it ends', async () => {
    held = gate()
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }], { stagingRules: [{ call: 'unlink', when: (rel) => rel === 'updates/staging/1.1.0/staged.json', hold: held }] })
    expect((await h.service.status()).drive).toMatchObject({ staged: { version: '1.1.0' } })
    const discard = tracked(h.service.discardStaged({ version: '1.1.0' }))
    await held.reached
    expect(await h.service.importFile()).toEqual({ kind: 'busy' })
    expect(await h.service.discardStaged({ version: '1.1.0' })).toEqual({ kind: 'busy' })
    held.release()
    expect(await discard.promise).toEqual({ kind: 'discarded', version: '1.1.0' })
    expect(h.lines()).toEqual([onThisSystem(vector('i83'))])
  })
})

// ---- fix round 1 of the T6.2 reviews (impl/p6/T6.2/review-disposition.md F1, F2, F7, F9, F11): what the service says
// after a run or a discard that may have removed the staged update, the cancel after the data pass, the repeated-refusal
// memory, and the branches review B found without a row. Expected values from the record row each names.

const stagedOf = async (h: Harness): Promise<unknown> => {
  const drive = (await h.service.status()).drive
  return drive.kind === 'prepared' ? drive.staged : 'none'
}
const policyOf = async (h: Harness): Promise<unknown> => {
  const drive = (await h.service.status()).drive
  return drive.kind === 'prepared' ? drive.policy : 'none'
}
const CANT_WRITE_ANSWER = { kind: 'refused', refusal: { code: 'UPD-CANT-WRITE-DRIVE', params: {} } }

describe('staged is null from the moment a run or a discard may have removed it (record §3.5 updates:status `staged`; T6.2 review M-1 of both lenses)', () => {
  it('a re-import of the staged version cancelled at its first member\u{2019}s move: cancelled, nothing staged on the drive, and status says so (review B P2)', async () => {
    held = gate()
    let second = false
    const h = harness(WIN32, [], {
      build: STD_BUILD(),
      dialog: ['file', 'file'],
      bundleRules: [{ call: 'rename', when: (rel) => second && rel.startsWith('updates/staging/.incoming-1.1.0/'), hold: held }]
    })
    expect(await h.service.importFile()).toMatchObject({ kind: 'staged' })
    expect(await stagedOf(h)).toEqual({ version: '1.1.0' })
    const supportEnd = async (): Promise<unknown> => {
      const drive = (await h.service.status()).drive
      return drive.kind === 'prepared' ? drive.supportEnd : 'none'
    }
    expect(await supportEnd()).toEqual({ state: 'absent' })
    writeFileSync(h.drive.at('config/kit-support.txt'), '2027-06\n')
    second = true
    const run = tracked(h.service.importFile())
    await held.reached
    // While a run goes nothing of the drive is read (record §3.5 updates:status, T6.2p): its answers carry the reads it
    // took at its start, from before kit-support.txt changed, however old they are; staged is null from its data pass on.
    h.mono.value += 250
    expect(await supportEnd(), 'the reads the run took at its start').toEqual({ state: 'absent' })
    expect(await stagedOf(h), 'null from the data pass of the staged version on').toBeNull()
    expect(await h.service.cancel()).toEqual({ kind: 'stopping' })
    held.release()
    expect(await run.promise).toEqual({ kind: 'cancelled' })
    expect(stagedVersions(h.drive)).toEqual([])
    expect(await stagedOf(h)).toBeNull()
    expect(await supportEnd(), 'the run ended: the next answer read the drive again').toEqual({ state: 'month', month: '2027-06' })
    expect(await h.service.discardStaged({ version: '1.1.0' })).toEqual({ kind: 'not-staged' })
    expect(await stagedOf(h)).toBeNull()
    expect(h.lines()).toEqual([onThisSystem(vector('i56')), onThisSystem(vector('i68'))])
  })

  it('a re-import of a version equal to the staged one after the folder-name fold (1.1.0-rc1 for 1.1.0-RC1) refused in its data pass: staged null', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0-RC1', bundle: 'std' }], {
      build: otherCaseBuild('accept-case-only-version-replaces'),
      dialog: ['file'],
      bundleRules: [{ call: 'write', when: (rel) => rel.startsWith('updates/staging/.incoming-1.1.0-rc1/'), error: injected('EIO', 'write'), times: 1 }]
    })
    expect(await stagedOf(h)).toEqual({ version: '1.1.0-RC1' })
    expect(await h.service.importFile()).toEqual(CANT_WRITE_ANSWER)
    // On a file system that folds case the data pass removed 1.1.0-RC1/; on one that does not it is another folder and
    // stays, and staged is null all the same (the safe direction, §3.5).
    expect(await stagedOf(h)).toBeNull()
  })

  it('another version\u{2019}s commit refused after its removal step: refused, nothing staged on the drive, and status says so (review B P3)', async () => {
    const h = harness(WIN32, [], {
      build: STD_BUILD(),
      dialog: ['file'],
      stagingRules: [{ call: 'rename', when: (rel) => rel === 'updates/staging/1.1.0-rc1/staged.json.tmp', error: injected('EIO', 'rename') }]
    })
    expect(await h.service.importFile()).toMatchObject({ kind: 'staged' })
    expect(await stagedOf(h)).toEqual({ version: '1.1.0' })
    h.dialog.queue.push({ path: writeBuild(h.drive, otherCaseBuild('accept-case-only-version-replaces'), 'rc.hrupdate') })
    expect(await h.service.importFile()).toEqual(CANT_WRITE_ANSWER)
    expect(stagedVersions(h.drive)).toEqual([])
    expect(await stagedOf(h)).toBeNull()
    expect(h.lines()).toEqual([
      onThisSystem(vector('i56')),
      onThisSystem('r1-app win32 import-refused code=UPD-CANT-WRITE-DRIVE version=1.1.0-rc1 stale_drive_version=no err=EIO syscall=rename t=2026-11-27T10:00:00Z')
    ])
  })

  it('a commit refused at its first step (its listing fails) is a commit that ended refused: staged null although the drive still holds it, the safe direction', async () => {
    let armed = false
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }], {
      build: otherCaseBuild('accept-case-only-version-replaces'),
      dialog: ['file'],
      stagingRules: [{ call: 'readdir', when: (rel) => armed && rel === 'updates/staging', error: injected('EIO', 'scandir') }]
    })
    expect(await stagedOf(h)).toEqual({ version: '1.1.0' })
    seams.beforeStage = async () => {
      armed = true
    }
    expect(await h.service.importFile()).toEqual(CANT_WRITE_ANSWER)
    expect(stagedVersions(h.drive)).toEqual(['1.1.0'])
    expect(await stagedOf(h)).toBeNull()
  })

  it('a discard of the staged version answered not-staged (its folder went meanwhile): staged null; one that names another version, or none, leaves it', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }])
    expect(await stagedOf(h)).toEqual({ version: '1.1.0' })
    for (const request of [{ version: '1.0.9' }, undefined, {}, { version: 7 }]) {
      expect(await h.service.discardStaged(request), JSON.stringify(request)).toEqual({ kind: 'not-staged' })
      expect(await stagedOf(h), JSON.stringify(request)).toEqual({ version: '1.1.0' })
      expect(stagedVersions(h.drive), JSON.stringify(request)).toEqual(['1.1.0'])
    }
    renameSync(h.drive.at('updates/staging/1.1.0'), h.drive.at('<outside>/gone'))
    expect(await h.service.discardStaged({ version: '1.1.0' })).toEqual({ kind: 'not-staged' })
    expect(await stagedOf(h)).toBeNull()
    expect(h.lines()).toEqual([])
  })

  // F9 too (review B m-3): a refused discard through the service writes no line and ends the cached drive reads.
  it('a discard refused UPD-CANT-WRITE-DRIVE (a member\u{2019}s unlink fails EIO): staged null, no line, the drive read again', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }], {
      stagingRules: [{ call: 'unlink', when: (rel) => rel === 'updates/staging/1.1.0/files/notes.txt', error: injected('EIO', 'unlink') }]
    })
    expect(await policyOf(h)).toEqual({ install: 'allowed', maxVersion: null, file: 'unreadable' })
    setPolicy(h.drive, { install: 'allowed', maxVersion: '9.9.9' })
    expect(await h.service.discardStaged({ version: '1.1.0' })).toEqual({ kind: 'refused', refusal: { code: 'UPD-CANT-WRITE-DRIVE', params: {} } })
    expect(await stagedOf(h)).toBeNull()
    expect(await policyOf(h), 'the clock has not moved: read again after the discard').toEqual({ install: 'allowed', maxVersion: '9.9.9', file: 'read' })
    expect(h.lines()).toEqual([])
  })

  it('a discard refused UPD-IN-PROGRESS (updates/applying/ appeared) removes nothing: staged kept, no line, the drive read again', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }])
    expect((await h.service.status()).drive).toMatchObject({ staged: { version: '1.1.0' }, inProgress: false })
    mkdirSync(h.drive.at('updates/applying'))
    expect(await h.service.discardStaged({ version: '1.1.0' })).toEqual({ kind: 'refused', refusal: { code: 'UPD-IN-PROGRESS', params: {} } })
    expect((await h.service.status()).drive, 'the clock has not moved: read again after the discard').toMatchObject({ staged: { version: '1.1.0' }, inProgress: true })
    expect(stagedVersions(h.drive)).toEqual(['1.1.0'])
    expect(h.lines()).toEqual([])
  })
})

// The record's `offer` row (§5.7): "computed when asked, from reads under §3.5's 250 ms rule, and the reads are held
// while a run, a discard or a hand-off goes"; `staged` is the service's own state, current in every answer (T7.1 A1
// review m3, m4).
describe('status.offer: held only while it agrees with the service\u{2019}s own state, and read again where the drive reads end (T7.1 A1 review m3, m4)', () => {
  const offerOf = async (h: Harness): Promise<unknown> => {
    const drive = (await h.service.status()).drive
    return drive.kind === 'prepared' ? drive.offer : 'none'
  }
  const lastResultReads = (h: Harness): number => h.staging.calls.filter((call) => call === 'lstat updates/last-result.txt').length

  it('m3: a re-import of the staged version held in its data pass: staged null, and offer null with it', async () => {
    held = gate()
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }], {
      build: STD_BUILD(),
      dialog: ['file'],
      stagingRules: [{ call: 'mkdir', when: (rel) => rel.startsWith('updates/staging/.incoming-'), hold: held }]
    })
    expect(await offerOf(h)).toEqual({ kind: 'ready', version: '1.1.0' })
    const run = tracked(h.service.importFile())
    await held.reached
    const drive = (await h.service.status()).drive
    expect(drive).toMatchObject({ staged: null, offer: null })
    held.release()
    expect(await run.promise).toMatchObject({ kind: 'staged' })
  })

  it('m3: a continue offer, then updates/applying/ gone before an import that is held: offer null while the run\u{2019}s reads show no folder', async () => {
    held = gate()
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }], {
      build: STD_BUILD(),
      dialog: ['file'],
      stagingRules: [{ call: 'mkdir', when: (rel) => rel.startsWith('updates/staging/.incoming-'), hold: held }]
    })
    await h.service.status()
    mkdirSync(h.drive.at('updates/applying'))
    h.mono.value += 250
    expect(await offerOf(h), 'no handoff.txt: an offer that names no version').toEqual({ kind: 'continue', version: null, mode: 'forward', to: null })
    rmSync(h.drive.at('updates/applying'), { recursive: true })
    h.mono.value += 250
    const run = tracked(h.service.importFile())
    await held.reached
    expect((await h.service.status()).drive).toMatchObject({ inProgress: false, offer: null })
    held.release()
    expect(await run.promise).toMatchObject({ kind: 'staged' })
  })

  it('m4: two status calls inside 250 ms read last-result.txt once; one 250 ms later reads it again', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }])
    expect(await offerOf(h)).toEqual({ kind: 'ready', version: '1.1.0' })
    expect(lastResultReads(h)).toBe(1)
    h.mono.value += 249
    expect(await offerOf(h)).toEqual({ kind: 'ready', version: '1.1.0' })
    expect(lastResultReads(h), 'inside 250 ms: the last offer').toBe(1)
    h.mono.value += 1
    expect(await offerOf(h)).toEqual({ kind: 'ready', version: '1.1.0' })
    expect(lastResultReads(h), '250 ms later: read again').toBe(2)
  })

  it('m4: a commit inside 250 ms is followed by a new read (a re-import clears the mark: the offer is back at once)', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }], { build: STD_BUILD(), dialog: ['file'] })
    writeFileSync(h.drive.at('updates/last-result.txt'), '\nfallback 1.1.0 271828182845\n')
    expect(await offerOf(h), 'the last line holds 1.1.0 back').toBeNull()
    expect(await h.service.importFile()).toMatchObject({ kind: 'staged' })
    expect(readFileSync(h.drive.at('updates/last-result.txt'), 'latin1')).toMatch(/\ncleared 1\.1\.0 [0-9a-f]{16}\n$/)
    const reads = lastResultReads(h)
    expect(await offerOf(h), 'the clock has not moved: read again after the commit').toEqual({ kind: 'ready', version: '1.1.0' })
    expect(lastResultReads(h)).toBeGreaterThan(reads)
  })

  it('m4: a run that ends with its dialog closed is followed by a new read (a hold-back written meanwhile ends the offer at once)', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }], { dialog: ['closed'] })
    expect(await offerOf(h)).toEqual({ kind: 'ready', version: '1.1.0' })
    writeFileSync(h.drive.at('updates/last-result.txt'), '\nfallback 1.1.0 271828182845\n')
    expect((await h.service.importFile()).kind).not.toBe('staged')
    expect(await offerOf(h), 'the clock has not moved: read again after the run').toBeNull()
  })

  it('m4: a discard of a version not staged is followed by a new read (a hold-back written meanwhile ends the offer at once)', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }])
    expect(await offerOf(h)).toEqual({ kind: 'ready', version: '1.1.0' })
    writeFileSync(h.drive.at('updates/last-result.txt'), '\nfallback 1.1.0 271828182845\n')
    expect(await h.service.discardStaged({ version: '1.2.0' })).toEqual({ kind: 'not-staged' })
    expect(await offerOf(h), 'the clock has not moved: read again after the discard').toBeNull()
  })

  it('m4: a hand-off call is followed by a new read (a hold-back written meanwhile: the call answers none, the offer ends at once)', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }])
    expect(await offerOf(h)).toEqual({ kind: 'ready', version: '1.1.0' })
    writeFileSync(h.drive.at('updates/last-result.txt'), '\nfallback 1.1.0 271828182845\n')
    expect(await h.service.handoff({ action: 'restart', version: '1.1.0' })).toEqual({ kind: 'none' })
    expect(await offerOf(h), 'the clock has not moved: read again after the call').toBeNull()
  })
})

// T7.9 part A (record §5.7 "`updates:status`'s PR-7b fields": `outcome` and `lastAttempt` "computed when asked, from reads
// under §3.5's 250 ms rule, and the reads are held while a run, a discard or a hand-off goes"; brief item 2: from the
// offer's one read of last-result.txt). The values themselves are tests/fixtures/updates/notices/outcome.json's
// (updates-outcome.test.ts); these rows hold how they are read.
describe('status.outcome and status.lastAttempt: the offer\u{2019}s one read, held while a run goes, null after a counted close (T7.9 part A)', () => {
  const lastResultReads = (h: Harness): number => h.staging.calls.filter((call) => call === 'lstat updates/last-result.txt').length
  const notices = async (h: Harness): Promise<Record<string, unknown>> => {
    const drive = (await h.service.status()).drive
    if (drive.kind !== 'prepared') return { drive: 'none' }
    return { offer: drive.offer, outcome: drive.outcome, lastAttempt: drive.lastAttempt }
  }
  /** A helper-blocked line of the stand-in's computer and boot (handoffStandIn: win32's host, boot 1,700,000,000). */
  const HELPER_BLOCKED = { file: 'updates/last-result.txt', data: { text: '\nhelper-blocked 1.1.0 aaaaaaaaaaaaaaa1 os=win32 boot=1700000000\n' } }

  it('ready: the offer, the outcome and the last attempt from one lstat of last-result.txt per status call, and none more inside 250 ms', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }, HELPER_BLOCKED])
    expect(await notices(h)).toEqual({
      offer: { kind: 'ready', version: '1.1.0' },
      outcome: { code: 'UPD-HELPER-BLOCKED', version: '1.1.0', params: { retry: true } },
      lastAttempt: { code: 'helper-blocked', version: '1.1.0', mode: 'forward', to: null }
    })
    expect(lastResultReads(h)).toBe(1)
    h.mono.value += 249
    await notices(h)
    expect(lastResultReads(h), 'inside 250 ms: the last reads').toBe(1)
    h.mono.value += 1
    await notices(h)
    expect(lastResultReads(h), '250 ms later: one read again').toBe(2)
  })

  it('continue: the offer\u{2019}s count and the outcome from the same one read of last-result.txt', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }])
    await h.service.status()
    mkdirSync(h.drive.at('updates/applying'))
    writeFileSync(h.drive.at('updates/last-result.txt'), '\ntimeout 1.1.0 271828182845\n')
    h.mono.value += 250
    const reads = lastResultReads(h)
    expect(await notices(h)).toEqual({
      offer: { kind: 'continue', version: null, mode: 'forward', to: null },
      outcome: { code: 'UPD-TIMEOUT', version: '1.1.0', params: {} },
      lastAttempt: { code: 'timeout', version: '1.1.0', mode: 'forward', to: null }
    })
    expect(lastResultReads(h) - reads).toBe(1)
  })

  it('held while a run goes: the reads its start found, none of the drive meanwhile; read again once it ended', async () => {
    held = gate()
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }, { file: 'updates/last-result.txt', data: { text: '\nincomplete 1.0.5 161803398874\n' } }], {
      build: STD_BUILD(),
      dialog: ['file'],
      stagingRules: [{ call: 'mkdir', when: (rel) => rel.startsWith('updates/staging/.incoming-'), hold: held }]
    })
    const before = { outcome: { code: 'UPD-INCOMPLETE', version: '1.0.5', params: {} }, lastAttempt: { code: 'incomplete', version: '1.0.5' } }
    expect(await notices(h)).toMatchObject(before)
    const run = tracked(h.service.importFile())
    await held.reached
    appendFileSync(h.drive.at('updates/last-result.txt'), '\nio-error 1.1.0 271828182845\n')
    h.mono.value += 1_000
    const reads = lastResultReads(h)
    expect(await notices(h), 'held: the last reads').toMatchObject(before)
    expect(lastResultReads(h), 'nothing read while the run goes').toBe(reads)
    held.release()
    expect(await run.promise).toMatchObject({ kind: 'staged' })
    // The commit cleared the mark the io-error line set (record §4.5 "The cleared line"): no outcome, the attempt stays.
    expect(await notices(h)).toMatchObject({ outcome: null, lastAttempt: { code: 'io-error', version: '1.1.0' } })
  })

  it('null for the rest of the process once a closed of it counted, whatever the file holds later; the last attempt stays', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }, { file: 'updates/last-result.txt', data: { text: '\nfallback 1.1.0 271828182845\n' } }])
    expect(await notices(h)).toMatchObject({ outcome: { code: 'UPD-FALLBACK', version: '1.1.0', params: {} } })
    expect(await h.service.notice({ event: 'shown', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    expect(await h.service.notice({ event: 'closed', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    expect(await notices(h)).toMatchObject({ outcome: null, lastAttempt: { code: 'fallback', version: '1.1.0' } })
    appendFileSync(h.drive.at('updates/last-result.txt'), '\nio-error 1.1.0 314159265358\n')
    h.mono.value += 1_000
    expect(await notices(h)).toMatchObject({ outcome: null, lastAttempt: { code: 'io-error', version: '1.1.0' } })
  })

  // ---- T7.9 part A fix round 1 (impl/p7/T7.9/A/review/disposition.md R-2, R-3; lens A's probe rows s1, s2)

  const INCOMPLETE_105 = { file: 'updates/last-result.txt', data: { text: '\nincomplete 1.0.5 161803398874\n' } }
  const holdAtIncoming = (): HarnessOptions => ({
    build: STD_BUILD(),
    dialog: ['file'],
    stagingRules: [{ call: 'mkdir', when: (rel) => rel.startsWith('updates/staging/.incoming-'), hold: held }]
  })

  // R-2 (lens A F1; record §5.7 "The outcome notices' buttons"): `retry` stands for the offer the same answer carries.
  it('while a re-import of the staged version goes, UPD-HELPER-BLOCKED\u{2019}s retry follows the offer of the same answer: none, so no button (R-2, s1)', async () => {
    held = gate()
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }, HELPER_BLOCKED], holdAtIncoming())
    expect(await notices(h)).toMatchObject({ offer: { kind: 'ready', version: '1.1.0' }, outcome: { code: 'UPD-HELPER-BLOCKED', params: { retry: true } } })
    const run = tracked(h.service.importFile())
    await held.reached
    expect(await notices(h), 'the re-import may have removed the staged update: no offer').toEqual({
      offer: null,
      outcome: { code: 'UPD-HELPER-BLOCKED', version: '1.1.0', params: { retry: false } },
      lastAttempt: { code: 'helper-blocked', version: '1.1.0', mode: 'forward', to: null }
    })
    held.release()
    expect(await run.promise).toMatchObject({ kind: 'staged' })
  })

  // R-3 (lens A F2, lens B B-1): the notice reads are taken at the start of each held state when none is kept, where its
  // other drive reads are taken (a redeemed `confirm` is updates-handoff.test.ts's ground: this file's questions refuse
  // it).
  const heldStates: Array<[string, { options: () => HarnessOptions; go: (h: Harness) => Promise<unknown>; answer: Record<string, unknown> }]> = [
    ['a run (held at its .incoming- folder)', { options: holdAtIncoming, go: (h) => h.service.importFile(), answer: { kind: 'staged' } }],
    [
      'a discard (held at its unlink of staged.json)',
      {
        options: () => ({ stagingRules: [{ call: 'unlink', when: (rel) => rel === 'updates/staging/1.1.0/staged.json', hold: held }] }),
        go: (h) => h.service.discardStaged({ version: '1.1.0' }),
        answer: { kind: 'discarded', version: '1.1.0' }
      }
    ],
    [
      'a hand-off call (held at its synced-folder check)',
      {
        options: () => ({ handoff: (base) => ({ ...base, driveApp: () => true, syncedFolder: () => held.hit().then(() => true) }) }),
        go: (h) => h.service.handoff({ action: 'restart', version: '1.1.0' }),
        answer: { kind: 'refused', refusal: { code: 'UPD-SYNCED-FOLDER', params: {} } }
      }
    ]
  ]
  it.each(heldStates)('%s that starts before any status call: every answer while it goes carries the notice reads of its start (R-3, s2)', async (_label, state) => {
    held = gate()
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }, INCOMPLETE_105], state.options())
    const task = tracked(state.go(h))
    await held.reached
    expect(await notices(h)).toMatchObject({ outcome: { code: 'UPD-INCOMPLETE', version: '1.0.5', params: {} }, lastAttempt: { code: 'incomplete', version: '1.0.5' } })
    held.release()
    expect(await task.promise).toMatchObject(state.answer)
  })

  // T7.9 part B fix round 1, the orchestrator's row (its mutant: `holdsReads()` without the hand-off call passed every
  // file): the reads stay held to the state's end even when `last-result.txt` changes while it goes, so a status in
  // between answers the start's outcome, never a fresh read.
  it.each(heldStates)('%s: a line written to last-result.txt while it goes changes no answer before it ends (R-3)', async (_label, state) => {
    held = gate()
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }, INCOMPLETE_105], state.options())
    const task = tracked(state.go(h))
    await held.reached
    writeFileSync(h.drive.at('updates/last-result.txt'), '\nincomplete 1.0.5 161803398874\nincomplete 1.0.6 271828182845\n')
    h.mono.value += 250 // past the 250 ms rule: a status that reads the drive would read it now
    expect(await notices(h)).toMatchObject({ outcome: { code: 'UPD-INCOMPLETE', version: '1.0.5', params: {} }, lastAttempt: { code: 'incomplete', version: '1.0.5' } })
    held.release()
    expect(await task.promise).toMatchObject(state.answer)
  })

  // R-3's commit: the run still goes after it (the checked file's close); the kept reads stay, the outcome null when the
  // commit appended a `cleared` line (record §4.5 "The cleared line"; `lastAttempt` skips it).
  it.each([
    ['a commit that appended a cleared line: no outcome, the last attempt stays', 'incomplete 1.1.0 161803398874', { outcome: null, lastAttempt: { code: 'incomplete', version: '1.1.0', mode: 'forward', to: null } }],
    [
      'a commit that appended none: the outcome and the last attempt stay',
      'incomplete 1.0.5 161803398874',
      { outcome: { code: 'UPD-INCOMPLETE', version: '1.0.5', params: {} }, lastAttempt: { code: 'incomplete', version: '1.0.5', mode: 'forward', to: null } }
    ]
  ] as const)('after the commit, while the run still goes: %s (R-3)', async (_label, line, during) => {
    const closing = gate()
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }, { file: 'updates/last-result.txt', data: { text: `\n${line}\n` } }], { build: STD_BUILD(), dialog: ['file'] })
    await h.service.status()
    seams.beforeClose = () => closing.hit()
    const run = tracked(h.service.importFile())
    await closing.reached
    expect(readFileSync(h.drive.at('updates/last-result.txt'), 'latin1').includes('\ncleared 1.1.0 '), 'the commit\u{2019}s cleared line').toBe(during.outcome === null)
    const { outcome, lastAttempt } = await notices(h)
    expect({ outcome, lastAttempt }).toEqual(during)
    closing.release()
    expect(await run.promise).toMatchObject({ kind: 'staged' })
  })
})

describe('a cancel after the data pass, and the reads after a run (record §3.5 updates:cancel, updates:status; T6.2 review B M-2, m-5)', () => {
  it('a cancel answered stopping while the last member is moved is honoured: cancelled, nothing staged, import-cancelled (review B P1)', async () => {
    held = gate()
    let moves = 0
    const h = harness(WIN32, [], {
      build: STD_BUILD(),
      dialog: ['file'],
      bundleRules: [{ call: 'rename', when: (rel) => rel.startsWith('updates/staging/.incoming-1.1.0/') && ++moves === STD_FILES.length, hold: held }]
    })
    const run = tracked(h.service.importFile())
    await held.reached
    expect((await h.service.status()).import.state).toBe('copying')
    expect(await h.service.cancel()).toEqual({ kind: 'stopping' })
    held.release()
    expect(await run.promise).toEqual({ kind: 'cancelled' })
    expect(h.lines()).toEqual([onThisSystem(vector('i68'))])
    expect(isAbsent(h.drive.at('updates/staging/1.1.0'))).toBe(true)
    expect(isAbsent(h.drive.at('updates/staging/.incoming-1.1.0'))).toBe(true)
    expect(await stagedOf(h)).toBeNull()
  })

  it('a run that ends without a commit ends the cached drive reads: the next status reads the policy again (review B m-5)', async () => {
    const h = harness(WIN32, [], {
      build: STD_BUILD(),
      dialog: ['file'],
      bundleRules: [{ call: 'write', when: (rel) => rel.startsWith('updates/staging/.incoming-'), error: injected('EIO', 'write'), times: 1 }]
    })
    // The clock never moves: the reads the run took at its start hold the run's own policy and are still younger than
    // 250 ms after it, so only the run's end can make the next status read the drive again (T6.2p: no read while it goes).
    seams.beforeStage = async () => {
      setPolicy(h.drive, { install: 'allowed', maxVersion: '9.9.9' })
      expect(await policyOf(h), 'the run\u{2019}s own read').toEqual({ install: 'allowed', maxVersion: null, file: 'unreadable' })
    }
    expect(await h.service.importFile()).toMatchObject(CANT_WRITE_ANSWER)
    expect(await policyOf(h), 'the clock has not moved since the run took its reads').toEqual({ install: 'allowed', maxVersion: '9.9.9', file: 'read' })
  })
})

describe('while a run or a discard goes, status reads nothing of the drive (record §3.5 updates:status; T6.2p)', () => {
  // T6.2p measured one status read holding the main process 97.5 ms on a USB 2 stick, behind the data pass's own writes.
  // The drive reads of status (§3.5, "the drive part"): the calls of the start file system, the policy and support-end
  // hooks, and the root's listing (older than the drive, T7.9 part B). The run or the discard takes them once when it
  // starts, and every answer while it goes carries those.
  const driveReads = (h: Harness): { start: number; policy: number; kitSupport: number; rootApps: number } => ({
    start: h.start.calls.length,
    policy: h.reads.filter((read) => read === 'policy').length,
    kitSupport: h.reads.filter((read) => read === 'kitSupport').length,
    rootApps: h.reads.filter((read) => read === 'rootApps').length
  })
  const supportEndOf = (status: UpdatesStatus): unknown => (status.drive.kind === 'prepared' ? status.drive.supportEnd : 'none')

  interface Going {
    items?: ReadonlyArray<Record<string, unknown>>
    options: () => HarnessOptions
    go: (h: Harness) => Promise<unknown>
    /** Where it holds (the shared `held` gate when not given), and how it is let go. */
    reached?: (h: Harness) => Promise<void>
    release?: (h: Harness) => void
    state: string
    answer: Record<string, unknown>
  }
  const runs = (h: Harness): Promise<unknown> => h.service.importFile()
  const goings: Array<[string, Going]> = [
    [
      'a run checking before the dialog (its probe held)',
      { options: () => ({ dialog: ['closed'], stagingRules: [{ call: 'open', when: (rel) => rel === 'updates/.write-probe', hold: held }] }), go: runs, state: 'checking', answer: { kind: 'closed' } }
    ],
    [
      'a run choosing (the dialog open)',
      { options: () => ({ dialog: ['hold'] }), go: runs, reached: (h) => h.dialog.reached, release: (h) => h.dialog.release(null), state: 'choosing', answer: { kind: 'closed' } }
    ],
    [
      'a run checking the file (its open held)',
      { options: () => ({ dialog: ['file'], bundleRules: [{ call: 'open', when: (rel) => rel.endsWith('update.hrupdate'), hold: held }] }), go: runs, state: 'checking', answer: { kind: 'staged' } }
    ],
    [
      'a run copying (a member\u{2019}s open held)',
      { options: () => ({ dialog: ['file'], bundleRules: [{ call: 'open', when: (rel) => rel.startsWith('updates/staging/.incoming-'), hold: held }] }), go: runs, state: 'copying', answer: { kind: 'staged' } }
    ],
    [
      'a run committing (its listing of updates/staging held)',
      { options: () => ({ dialog: ['file'], stagingRules: [{ call: 'readdir', when: (rel) => rel === 'updates/staging', hold: held }] }), go: runs, state: 'committing', answer: { kind: 'staged' } }
    ],
    [
      'a discard (its unlink of staged.json held)',
      {
        items: [{ staged: '1.1.0', bundle: 'std' }],
        options: () => ({ stagingRules: [{ call: 'unlink', when: (rel) => rel === 'updates/staging/1.1.0/staged.json', hold: held }] }),
        go: (h) => h.service.discardStaged({ version: '1.1.0' }),
        state: 'idle',
        answer: { kind: 'discarded', version: '1.1.0' }
      }
    ]
  ]
  it.each(goings)('%s: no poll reads the drive, each carries the reads taken at its start, and the next status after its end reads again', async (_label, going) => {
    held = gate()
    const h = harness(WIN32, going.items ?? [], { build: STD_BUILD(), ...going.options() })
    expect(supportEndOf(await h.service.status())).toEqual({ state: 'absent' })
    const task = going.go(h)
    await (going.reached?.(h) ?? held.reached)
    const taken = driveReads(h)
    writeFileSync(h.drive.at('config/kit-support.txt'), '2027-06\n')
    for (let poll = 0; poll < 3; poll++) {
      h.mono.value += 1_000
      const status = await h.service.status()
      expect({ state: status.import.state, supportEnd: supportEndOf(status) }, `poll ${poll}`).toEqual({ state: going.state, supportEnd: { state: 'absent' } })
    }
    expect(driveReads(h), 'no drive read while it goes').toEqual(taken)
    if (going.release) going.release(h)
    else held.release()
    expect(await task).toMatchObject(going.answer)
    const ended = driveReads(h)
    expect(supportEndOf(await h.service.status()), 'the next status after its end reads the drive again').toEqual({ state: 'month', month: '2027-06' })
    expect(driveReads(h).kitSupport).toBe(ended.kitSupport + 1)
  })

  it.each([
    ['a run whose last reads are 249 ms old takes none at its start', 'run', 249, false, false],
    ['a run whose last reads are 250 ms old takes them at its start', 'run', 250, false, true],
    ['a run whose last reads a discard ended takes them at its start, the clock not moved', 'run', 0, true, true],
    ['a discard whose last reads are 249 ms old takes none at its start', 'discard', 249, false, false],
    ['a discard whose last reads are 250 ms old takes them at its start', 'discard', 250, false, true]
  ] as const)('%s', async (_label, kind, age, endedFirst, takes) => {
    held = gate()
    const h = harness(
      WIN32,
      [{ staged: '1.1.0', bundle: 'std' }],
      kind === 'run' ? { dialog: ['hold'] } : { stagingRules: [{ call: 'unlink', when: (rel) => rel === 'updates/staging/1.1.0/staged.json', hold: held }] }
    )
    expect(supportEndOf(await h.service.status())).toEqual({ state: 'absent' })
    if (endedFirst) expect(await h.service.discardStaged({ version: '1.0.9' })).toEqual({ kind: 'not-staged' })
    writeFileSync(h.drive.at('config/kit-support.txt'), '2027-06\n')
    h.mono.value += age
    const before = driveReads(h)
    const task = kind === 'run' ? h.service.importFile() : h.service.discardStaged({ version: '1.1.0' })
    await (kind === 'run' ? h.dialog.reached : held.reached)
    const after = driveReads(h)
    expect({ start: after.start > before.start, kitSupport: after.kitSupport - before.kitSupport }, 'the reads at its start').toEqual({ start: takes, kitSupport: takes ? 1 : 0 })
    h.mono.value += 1_000
    expect(supportEndOf(await h.service.status()), 'what every answer while it goes carries').toEqual(takes ? { state: 'month', month: '2027-06' } : { state: 'absent' })
    if (kind === 'run') h.dialog.release(null)
    else held.release()
    expect(await task).toMatchObject(kind === 'run' ? { kind: 'closed' } : { kind: 'discarded', version: '1.1.0' })
  })

  // The reads a run or a discard takes for status are not the run's own: one that throws (a handed hook; main's own never
  // throw) leaves the run and the discard answering as they did before they took any.
  it('a drive read for status that throws (a monotonic clock that throws) never fails the run or the discard that takes it', async () => {
    const h = harness(WIN32, [], { build: STD_BUILD(), dialog: ['file'] })
    Object.defineProperty(h.mono, 'value', {
      get: () => {
        throw new Error('a monotonic clock that throws')
      }
    })
    expect(await h.service.importFile()).toMatchObject({ kind: 'staged', update: { version: '1.1.0' } })
    expect(await h.service.discardStaged({ version: '1.1.0' })).toEqual({ kind: 'discarded', version: '1.1.0' })
  })
})

describe('the repeated-refusal memory counts only a line the appender wrote (record §4.5 N-7 "the last import line this process wrote"; T6.2 review B m-1)', () => {
  it('a first refusal the appender cannot write (updates is a plain file), then the same code from staging, which it can: that line is written (review B P5)', async () => {
    const h = harness(WIN32)
    writeFileSync(h.drive.at('updates'), 'a plain file')
    expect(await h.service.importFile()).toEqual(CANT_WRITE_ANSWER)
    expect(h.lines()).toEqual([])
    unlinkSync(h.drive.at('updates'))
    mkdirSync(h.drive.at('updates'))
    writeFileSync(h.drive.at('updates/staging'), 'a plain file')
    expect(await h.service.importFile()).toEqual(CANT_WRITE_ANSWER)
    expect(h.lines()).toEqual([onThisSystem(vector('i44'))])
  })

  it('an appender that throws changes no answer and is no line written: the same refusal is handed on again (review B m-3)', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
    try {
      let throws = true
      const h = harness({ ...WIN32, policy: { install: 'managed', maxVersion: null } }, [], {
        beforeAppend: () => {
          if (!throws) return
          throws = false
          throw Object.assign(new Error('an appender that throws'), { code: 'EIO' })
        }
      })
      const managed = { kind: 'refused', refusal: { code: 'UPD-POLICY-MANAGED', params: {} } }
      expect(await h.service.importFile()).toEqual(managed)
      expect(warn).toHaveBeenCalledWith('Update service: an update.log line could not be handed on', { code: 'EIO', syscall: null })
      expect(await h.service.importFile()).toEqual(managed)
      expect(h.appended).toEqual(['import-refused', 'import-refused'])
      expect(h.lines()).toEqual([onThisSystem(vector('i3'))])
    } finally {
      warn.mockRestore()
    }
  })
})

describe('the start step\u{2019}s branches without a row before (record §4.5 "The start step", "Links under updates/"; T6.2 review B m-3)', () => {
  it('an error that ends the sweep: staged null, no notice, sweeping false, app.log the code only, and the next import runs', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
    try {
      let reads = 0
      const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }, { dir: 'updates/staging/.incoming-1.2.0' }], {
        build: STD_BUILD(),
        dialog: ['file'],
        // The sweep's first step reads the host's system: a read that throws there ends the sweep.
        host: (base) =>
          Object.defineProperty({ ...base }, 'platform', {
            enumerable: true,
            get: () => {
              if (reads++ === 0) throw Object.assign(new Error('C:\\Users\\someone\\a secret path'), { code: 'EIO' })
              return base.platform
            }
          })
      })
      expect(statusForm(await h.service.status())).toMatchObject({ staged: null, notice: null, sweeping: false })
      expect(isAbsent(h.drive.at('updates/staging/.incoming-1.2.0'))).toBe(false)
      expect(warn).toHaveBeenCalledWith('Update service: the start-up sweep failed', { code: 'EIO', syscall: null })
      expect(JSON.stringify(warn.mock.calls)).not.toContain('secret')
      expect(await h.service.importFile()).toMatchObject({ kind: 'staged' })
    } finally {
      warn.mockRestore()
    }
  })

  it('a start hook that throws (P7\u{2019}s place): the service is built, no sweep, sweeping false, app.log the code only (CF-54)', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
    try {
      const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }, { dir: 'updates/staging/.incoming-1.2.0' }], {
        startHook: {
          decide: () => {
            throw Object.assign(new Error('C:\\Users\\someone\\a secret path'), { code: 'EIO' })
          },
          remove: async () => ({ kind: 'removed' })
        }
      })
      expect(h.start.calls, 'step (2) never ran').toEqual(['readdirSync .', 'lstatSync updates'])
      expect(statusForm(await h.service.status())).toMatchObject({ staged: null, notice: null, sweeping: false })
      // No sweep: no staging call but status's own read of last-result.txt for `outcome` and `lastAttempt` (T7.9 part A,
      // a recorded changed assertion: `[]` before, when status read the file only for an offer of a staged version), and
      // since T7.5b "Go back"'s test of updates/previous/ (record 6.10 "When it is offered", 5.8 "F-20 (P8 adds)"; a
      // recorded changed assertion: the one lstat before).
      expect(h.staging.calls).toEqual(['lstat updates/last-result.txt', 'lstat updates/previous'])
      expect(isAbsent(h.drive.at('updates/staging/.incoming-1.2.0'))).toBe(false)
      expect(warn).toHaveBeenCalledWith('Update service: the start step failed', { code: 'EIO', syscall: null })
      expect(JSON.stringify(warn.mock.calls)).not.toContain('secret')
    } finally {
      warn.mockRestore()
    }
  })

  it.runIf(isWindows)('a case variant Updates/ on a file system that folds case is updates/: one listing and three lstats, then the sweep finds the staged update', async () => {
    const drive = makeDrive(WIN32)
    plantStaged(drive, '1.1.0', 'std')
    renameSync(drive.at('updates'), join(drive.root, 'Updates'))
    const h = harness(WIN32, [], { drive })
    expect(h.start.calls).toEqual(['readdirSync .', 'lstatSync updates', 'lstatSync Updates', 'lstatSync Updates/applying'])
    expect(statusForm(await h.service.status())).toMatchObject({ updatesFolder: 'real', staged: { version: '1.1.0' }, sweeping: false })
  })

  it.each([
    ['two entries equal to updates after the fold', (names: string[]) => [...names.filter((name) => name !== 'updates'), 'Updates', 'UPDATES']],
    ['no such entry while an lstat of updates finds one (a race)', (names: string[]) => names.filter((name) => name !== 'updates')]
  ])('a root listing with %s proves nothing: updates/ is no real folder, no sweep, status not-real', async (_label, rename) => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }], { startListing: (rel, names) => (rel === '.' ? rename(names) : names) })
    expect(statusForm(await h.service.status())).toMatchObject({ updatesFolder: 'not-real', staged: null, sweeping: false })
    expect(h.staging.calls).toEqual([])
  })

  // Record §2.10 and CF-50: release 1 ships for three systems; any other is checked as Linux is (`systemOf`).
  it('a host system outside the three is checked as Linux is: the runtime glibc against the linux floor', async () => {
    const h = goldenHarness({ ...hostOf({ id: 'linux', host: 'linux' }), glibc: '2.30' }, { host: (base) => ({ ...base, platform: 'freebsd' }) })
    expect(await h.service.importFile()).toEqual({
      kind: 'refused',
      refusal: { code: 'UPD-OS-TOO-OLD', params: { runningVersion: '1.0.0', system: 'linux', floor: '2.31', hostVersion: '2.30' } }
    })
  })

  // Record §3.5's 250 ms rule by a monotonic clock: a clock that answers NaN never keeps a read.
  it('a monotonic clock that answers NaN keeps no drive read: each answer reads the drive again', async () => {
    const h = harness(WIN32)
    h.mono.value = Number.NaN
    await h.service.status()
    await h.service.status()
    expect(h.reads.filter((read) => read === 'policy')).toHaveLength(2)
  })

  it('an argument whose confirmToken cannot be read answers expired and opens no dialog; a dialog that answers no path is closed', async () => {
    const h = harness(WIN32, [], { dialog: [{ path: '' }] })
    const hostile = Object.defineProperty({}, 'confirmToken', {
      enumerable: true,
      get: () => {
        throw new Error('a getter that throws')
      }
    })
    expect(await h.service.importFile(hostile)).toEqual({ kind: 'expired' })
    expect(h.dialog.opened).toBe(0)
    expect(await h.service.importFile()).toEqual({ kind: 'closed' })
    expect({ dialog: h.dialog.opened, bundle: h.bundle.calls, lines: h.lines() }).toEqual({ dialog: 1, bundle: [], lines: [] })
  })
})

// ---- fix round 1 of the T6.9 reviews (impl/p6/T6.9/review-disposition.md F5, F6, F7): the confirmation token in every
// branch of a cancel, its bounds the case table holds no case for, and two orders of answers no row held. Expected values
// from the record row each names, and the case table's lines.

/** The case table's old file (issued 365 days and one second before the clock), version 1.1.0, and its line. */
const OLD_CASE = 'pay-issued-365d-1s-confirmed'
const OLD_FILE_LINE = (): string => onThisSystem((caseOf(OLD_CASE).expect as Expect).lines![0]!)
const confirmTokenOf = (answer: Awaited<ReturnType<UpdateService['importFile']>>): string => {
  expect(answer.kind, JSON.stringify(answer)).toBe('confirm')
  return answer.kind === 'confirm' ? answer.token : ''
}

describe('every updates:cancel spends the live confirmation token (record §3.5 updates:cancel, "The old-file confirmation"; T6.9 lens 3 m-1, m-2)', () => {
  // Lens 3 probe A: the run has passed its last check point and minted the token; the cancel lands while the checked file
  // is closed, so the run answers confirm all the same, with a token the cancel spent.
  it('a cancel while the checked file is closed after the old-file stop: stopping, the run answers confirm, and its token answers expired', async () => {
    const h = harness(WIN32, [], { build: caseOf(OLD_CASE).build, dialog: ['file'] })
    let atCancel: unknown = null
    seams.beforeClose = async () => {
      seams.beforeClose = null
      atCancel = { state: (await h.service.status()).import.state, answer: await h.service.cancel() }
    }
    const token = confirmTokenOf(await h.service.importFile())
    expect(atCancel).toEqual({ state: 'checking', answer: { kind: 'stopping' } })
    expect(await h.service.importFile({ confirmToken: token })).toEqual({ kind: 'expired' })
    expect({ dialog: h.dialog.opened, staged: stagedVersions(h.drive), lines: h.lines() }).toEqual({ dialog: 1, staged: [], lines: [OLD_FILE_LINE()] })
  })

  // Lens 3 probe B: a later run cancelled before its dialog (its probe held) leaves no earlier confirmation to redeem.
  it('a cancel of a later run before its dialog: stopping, that run answers cancelled, and the earlier token answers expired', async () => {
    let arm = false
    const probe = gate()
    const h = harness(WIN32, [], {
      build: caseOf(OLD_CASE).build,
      dialog: ['file', 'file'],
      stagingRules: [{ call: 'open', when: (rel) => arm && rel === 'updates/.write-probe', hold: probe }]
    })
    const token = confirmTokenOf(await h.service.importFile())
    arm = true
    const second = tracked(h.service.importFile())
    await probe.reached
    expect((await h.service.status()).import.state).toBe('checking')
    expect(await h.service.cancel()).toEqual({ kind: 'stopping' })
    probe.release()
    expect(await second.promise).toEqual({ kind: 'cancelled' })
    arm = false
    expect(await h.service.importFile({ confirmToken: token })).toEqual({ kind: 'expired' })
    expect({ dialog: h.dialog.opened, staged: stagedVersions(h.drive), lines: h.lines() }).toEqual({ dialog: 1, staged: [], lines: [OLD_FILE_LINE()] })
  })
})

describe('the confirmation token\u{2019}s bounds the case table holds no case for (record §3.5 "The old-file confirmation", §4.5 "Order of an import"; T6.9 lens 3 g-1, g-2, g-3)', () => {
  // g-1, §4.5's order: "busy (no code, no line; a confirmToken in that call is not looked at and stays as it was)". The
  // case table's busy-second-call hands a token while none is live.
  it('a live token handed to a call answered busy (a discard goes) stays live: once the discard ends it redeems, staged', async () => {
    let arm = false
    const discarding = gate()
    const h = harness(WIN32, [], {
      build: caseOf(OLD_CASE).build,
      dialog: ['file'],
      stagingRules: [{ call: 'readdir', when: (rel) => arm && rel === '.', hold: discarding }]
    })
    const token = confirmTokenOf(await h.service.importFile())
    arm = true
    const discard = tracked(h.service.discardStaged({ version: '1.1.0' }))
    await discarding.reached
    expect(await h.service.importFile({ confirmToken: token })).toEqual({ kind: 'busy' })
    arm = false
    discarding.release()
    expect(await discard.promise).toEqual({ kind: 'not-staged' })
    expect(await h.service.importFile({ confirmToken: token })).toMatchObject({ kind: 'staged' })
    expect({ dialog: h.dialog.opened, staged: stagedVersions(h.drive) }).toEqual({ dialog: 1, staged: ['1.1.0'] })
  })

  // g-2: the token is "bound in main to the picked file and to the payload's version and issued text"; the case table's
  // token-redeem-file-now-another-version holds the version. Here the version stays and the issued text changes.
  it('the picked file swapped for one of the same version and another issued: a new confirm with a new token, never staged', async () => {
    const h = harness(WIN32, [], { build: caseOf(OLD_CASE).build, dialog: ['file'] })
    const token = confirmTokenOf(await h.service.importFile())
    const issued = '2025-06-01T00:00:00Z'
    const payload = (table.payloads['issued-365d-1s'] as string).replace('"issued":"2025-11-27T09:59:59Z"', `"issued":"${issued}"`)
    expect(payload).toContain(`"issued":"${issued}"`)
    writeFileSync(h.file!, buildCaseFile({ ...table, payloads: { ...table.payloads, 'issued-older': payload } }, { payload: 'issued-older', members: 'std' }, signers).bytes)
    const second = await h.service.importFile({ confirmToken: token })
    expect(confirmTokenOf(second), 'a new token').not.toBe(token)
    expect(second).toMatchObject({ kind: 'confirm', update: { version: '1.1.0', issued }, notice: { code: 'UPD-OLD-FILE', params: { issued } } })
    expect({ dialog: h.dialog.opened, staged: stagedVersions(h.drive) }).toEqual({ dialog: 1, staged: [] })
  })

  // g-3: "A token that is not live (spent, replaced, unknown, not a string) answers expired"; such a call redeems nothing,
  // so the live token stays. The case table's token-unknown hands 7 while none is live.
  it('the live token inside an array ({ confirmToken: [T] }) answers expired and spends nothing: T then redeems, staged', async () => {
    const h = harness(WIN32, [], { build: caseOf(OLD_CASE).build, dialog: ['file'] })
    const token = confirmTokenOf(await h.service.importFile())
    expect(await h.service.importFile({ confirmToken: [token] })).toEqual({ kind: 'expired' })
    expect(await h.service.importFile({ confirmToken: token })).toMatchObject({ kind: 'staged' })
    expect({ dialog: h.dialog.opened, staged: stagedVersions(h.drive) }).toEqual({ dialog: 1, staged: ['1.1.0'] })
  })
})

describe('two orders of answers no row held (record §3.5 updates:discardStaged, §4.5\u{2019}s events; T6.9 lens 2 m-5 S1, S9)', () => {
  // S1: "The first answer that applies: a root that is no prepared drive → refused UPD-NOT-A-DRIVE; a run going … → busy".
  // Off a prepared drive an import is inside the service within one turn of the event loop only, so the calls are made in
  // the same turn: the second import's busy shows that the first was going when the discard answered.
  it('off a prepared drive, a discard while an import is inside the service answers UPD-NOT-A-DRIVE, never busy', async () => {
    const h = harness({ ...WIN32, prepared: false })
    const notADrive = { kind: 'refused', refusal: { code: 'UPD-NOT-A-DRIVE', params: { runningVersion: '1.0.0' } } }
    const [first, discard, second] = await Promise.all([h.service.importFile(), h.service.discardStaged({ version: '1.1.0' }), h.service.importFile()])
    expect({ first, discard, second }).toEqual({ first: notADrive, discard: notADrive, second: { kind: 'busy' } })
    expect({ start: h.start.calls, staging: h.staging.calls, reads: h.reads, appended: h.appended }).toEqual({ start: [], staging: [], reads: [], appended: [] })
  })

  // S9: §4.5's events give `err` and `syscall` to the lines of the codes an I/O error gives only. No refusal of another
  // code carries a cause from the reader or staging today; this one is handed on with one (the reader's seam above), so the
  // line shows the service's own rule: the case's line as the table writes it, without err and syscall.
  it('a refusal of a code no I/O error gives, handed on with a cause, writes its line without err and syscall', async () => {
    const c = caseOf('m0-checksum-off-by-one')
    const h = harness(hostOf(c), c.drive ?? [], { build: c.build, dialog: ['file'] })
    seams.refusalCause = { code: 'EIO', syscall: 'read' }
    expect(await h.service.importFile()).toEqual({ kind: 'refused', refusal: { code: 'UPD-FILE-DAMAGED', params: {} } })
    expect(h.lines()).toEqual([onThisSystem((c.expect as Expect).log!.line)])
  })
})

// ---- updates:supportDetails (record §5.9 "Copy details for support": V2, V5, V7, the `Staged update` row; T6.10a): the
// service's fifth method over the builder (support-details.ts, whose field rows are updates-support-details.test.ts).
// Expected values from the record's rows and the form golden (support-block-form.json).

const detailsOf = async (h: Harness, argument?: unknown): Promise<string> => {
  const answer = await h.service.supportDetails(argument)
  expect(answer.kind).toBe('details')
  return answer.text
}
/** A field of one value, by its label. */
const fieldOf = (text: string, label: string): string | undefined =>
  text
    .split('\n')
    .find((line) => line.startsWith(`${label}: `))
    ?.slice(label.length + 2)
const probesOf = (h: Harness): number => h.staging.calls.filter((call) => call === 'open updates/.write-probe').length
const countOf = (h: Harness, read: string): number => h.reads.filter((r) => r === read).length
const blockReads = (h: Harness): Record<string, number> => ({ probes: probesOf(h), rootApps: countOf(h, 'rootApps'), driveRelease: countOf(h, 'driveRelease') })
const NOT_CHECKED_WHILE_BUSY = ['Apps on the drive', 'Drive release record', 'Drive writable']
const STAGED_ONE = [{ staged: '1.1.0', bundle: 'std' }]

describe('updates:supportDetails: the Reference, and one block at a time, the drive read at most once per 250 ms (record §5.9 V2, V7; T6.10a (c), (d))', () => {
  it('only an own data property `reference` equal to a listed code is copied: every other argument gives Reference: none, the blocks differ in that line only', async () => {
    const h = harness(WIN32, [{ dir: 'updates' }])
    const path = 'C:\\Users\\Zorbaq\\secret-folder\\a.txt'
    const throwing = Object.defineProperty({}, 'reference', {
      enumerable: true,
      get: () => {
        throw new Error('a getter that throws')
      }
    })
    const cases: Array<[string, unknown, string]> = [
      ['no argument', undefined, 'none'],
      ['null', null, 'none'],
      ['an empty object', {}, 'none'],
      ['a bare string', 'UPD-DRIVE-FULL', 'none'],
      ['a listed code', { reference: 'UPD-DRIVE-FULL' }, 'UPD-DRIVE-FULL'],
      ['UPD-MAC-CACHE-COPY, never listed', { reference: 'UPD-MAC-CACHE-COPY' }, 'none'],
      ['a path', { reference: path }, 'none'],
      ['a listed code in another case', { reference: 'upd-drive-full' }, 'none'],
      ['a listed code with a trailing space', { reference: 'UPD-DRIVE-FULL ' }, 'none'],
      ['an array holding a code', ['UPD-DRIVE-FULL'], 'none'],
      ['a reference that is an array holding a code', { reference: ['UPD-DRIVE-FULL'] }, 'none'],
      ['an inherited reference', Object.create({ reference: 'UPD-DRIVE-FULL' }) as object, 'none'],
      ['a getter that throws', throwing, 'none'],
      ['a listed code with extra fields', { reference: 'UPD-OLD-FILE', other: path, confirmToken: path }, 'UPD-OLD-FILE']
    ]
    const rest = new Set<string>()
    for (const [label, argument, reference] of cases) {
      const lines = (await detailsOf(h, argument)).split('\n')
      expect(lines[1], label).toBe(`Reference: ${reference}`)
      expect(lines.join('\n'), label).not.toMatch(/Zorbaq|secret-folder/)
      rest.add(lines.filter((_, at) => at !== 1).join('\n'))
    }
    expect(rest.size, 'every block equal but for its Reference line').toBe(1)
  })

  it('D1: twenty calls at one clock value read the drive for one block: one probe, one root listing, one release read; each answer has its own Reference', async () => {
    const h = harness(WIN32, [{ dir: 'updates' }])
    const codes = SUPPORT_REFERENCE_CODES.slice(0, 20)
    const references: string[] = []
    for (const code of codes) references.push((await detailsOf(h, { reference: code })).split('\n')[1]!)
    expect(references).toEqual(codes.map((code) => `Reference: ${code}`))
    expect(blockReads(h)).toEqual({ probes: 1, rootApps: 1, driveRelease: 1 })
  })

  it('D2: a block 249 ms old is answered again though the drive changed; at 250 ms the drive is read anew (two probes in all)', async () => {
    const h = harness(WIN32, [{ dir: 'updates' }])
    const first = await detailsOf(h)
    expect(fieldOf(first, 'Unconfirmed')).toBe('none')
    writeFileSync(h.drive.at('updates/unconfirmed.txt'), '1.1.0 0123456789abcdef\n')
    h.mono.value += 249
    expect(await detailsOf(h)).toBe(first)
    h.mono.value += 1
    expect(fieldOf(await detailsOf(h), 'Unconfirmed')).toBe('1.1.0')
    expect(probesOf(h)).toBe(2)
  })

  // T6.10a fix round 1 (review m2 (a); record §5.9 V7 as built: "The block's fields are kept with the monotonic time
  // their reads began"): a build held 200 ms by a slow read is kept from the time its reads began, not from its end.
  it('D2: a clock that moves while a block is built: the next build is decided by the time the block\u{2019}s reads began', async () => {
    let arm = false
    const reading = gate()
    const h = harness(WIN32, [{ dir: 'updates' }], { stagingRules: [{ call: 'lstat', when: (rel) => arm && rel === 'updates/unconfirmed.txt', hold: reading }] })
    await h.service.status()
    arm = true
    const details = tracked(h.service.supportDetails())
    await reading.reached
    h.mono.value += 200
    reading.release()
    const first = (await details.promise).text
    h.mono.value += 49
    expect(await detailsOf(h), '249 ms after the reads began: the kept block').toBe(first)
    expect(probesOf(h)).toBe(1)
    h.mono.value += 1
    await detailsOf(h)
    expect(probesOf(h), '250 ms after the reads began, 50 ms after the build ended: a new block').toBe(2)
  })

  it('D3: three calls made together build one block and answer three, each with its own Reference', async () => {
    const h = harness(WIN32, [{ dir: 'updates' }])
    const answers = await Promise.all([h.service.supportDetails({ reference: 'UPD-DRIVE-FULL' }), h.service.supportDetails(), h.service.supportDetails({ reference: 'UPD-OLD-FILE' })])
    expect(answers.map((answer) => answer.text.split('\n')[1])).toEqual(['Reference: UPD-DRIVE-FULL', 'Reference: none', 'Reference: UPD-OLD-FILE'])
    expect(blockReads(h)).toEqual({ probes: 1, rootApps: 1, driveRelease: 1 })
  })

  it('D4: while its probe goes, importFile and discardStaged answer busy and status shows no run; a live confirmation token still redeems after it', async () => {
    let arm = false
    const probe = gate()
    const h = harness(WIN32, [{ dir: 'updates' }], {
      build: caseOf(OLD_CASE).build,
      dialog: ['file'],
      stagingRules: [{ call: 'open', when: (rel) => arm && rel === 'updates/.write-probe', hold: probe }]
    })
    const token = confirmTokenOf(await h.service.importFile())
    arm = true
    const details = tracked(h.service.supportDetails())
    await probe.reached
    expect(await h.service.importFile({ confirmToken: token })).toEqual({ kind: 'busy' })
    expect(await h.service.discardStaged({ version: '1.1.0' })).toEqual({ kind: 'busy' })
    expect((await h.service.status()).import).toEqual({ state: 'idle' })
    expect(details.settled()).toBe(false)
    probe.release()
    expect(fieldOf((await details.promise).text, 'Drive writable')).toBe('yes')
    expect(await h.service.importFile({ confirmToken: token })).toMatchObject({ kind: 'staged' })
    expect({ dialog: h.dialog.opened, staged: stagedVersions(h.drive) }).toEqual({ dialog: 1, staged: ['1.1.0'] })
  })

  it.each([
    ['a run (its dialog open)', 'run'],
    ['a discard (its unlink of staged.json held)', 'discard']
  ] as const)('D5: while %s goes, Apps on the drive, Drive release record and Drive writable read not checked, none of their reads is made, and the policy and support end are status\u{2019}s', async (_label, kind) => {
    held = gate()
    const h = harness(
      WIN32,
      [{ staged: '1.1.0', bundle: 'std' }],
      kind === 'run' ? { dialog: ['hold'] } : { stagingRules: [{ call: 'unlink', when: (rel) => rel === 'updates/staging/1.1.0/staged.json', hold: held }] }
    )
    await h.service.status()
    // The clock has not moved: status's reads are still young when the run or the discard takes them at its start; the run
    // reads its own policy (record §3.5 updates:status, T6.2p).
    setPolicy(h.drive, { install: 'allowed', maxVersion: '9.9.9' })
    const task = kind === 'run' ? h.service.importFile() : h.service.discardStaged({ version: '1.1.0' })
    await (kind === 'run' ? h.dialog.reached : held.reached)
    writeFileSync(h.drive.at('config/kit-support.txt'), '2027-06\n')
    h.mono.value += 1_000
    const before = blockReads(h)
    const text = await detailsOf(h)
    expect(NOT_CHECKED_WHILE_BUSY.map((label) => fieldOf(text, label))).toEqual(['not checked', 'not checked', 'not checked'])
    expect(blockReads(h)).toEqual(before)
    expect({ policy: fieldOf(text, 'Update policy'), supportEnd: fieldOf(text, 'Support end') }, 'the reads held for it, the run\u{2019}s own policy').toEqual({
      policy: kind === 'run' ? 'max 9.9.9' : 'unreadable',
      supportEnd: 'absent'
    })
    expect(await policyOf(h), 'status shows the same policy').toEqual({ install: 'allowed', maxVersion: kind === 'run' ? '9.9.9' : null, file: kind === 'run' ? 'read' : 'unreadable' })
    if (kind === 'run') h.dialog.release(null)
    else held.release()
    expect(await task).toMatchObject(kind === 'run' ? { kind: 'closed' } : { kind: 'discarded', version: '1.1.0' })
  })

  it('D5: a discard that begins while the block reads the drive: the block\u{2019}s probe does not run, Drive writable reads not checked', async () => {
    let arm = false
    const reading = gate()
    const discarding = gate()
    const h = harness(WIN32, STAGED_ONE, {
      stagingRules: [
        { call: 'lstat', when: (rel) => arm && rel === 'updates/unconfirmed.txt', hold: reading },
        { call: 'unlink', when: (rel) => rel === 'updates/staging/1.1.0/staged.json', hold: discarding }
      ]
    })
    await h.service.status()
    arm = true
    const details = tracked(h.service.supportDetails())
    await reading.reached
    const discard = tracked(h.service.discardStaged({ version: '1.1.0' }))
    await discarding.reached
    reading.release()
    expect(fieldOf((await details.promise).text, 'Drive writable')).toBe('not checked')
    expect(probesOf(h)).toBe(0)
    discarding.release()
    expect(await discard.promise).toEqual({ kind: 'discarded', version: '1.1.0' })
  })

  it('D5: while the start step\u{2019}s sweep goes past the 10 s wait, the same three read not checked, none of their reads is made, and Staged update reads not checked', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    held = gate()
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }], { stagingRules: [{ call: 'readdir', when: (rel) => rel === 'updates/staging', hold: held }] })
    await held.reached
    const details = tracked(h.service.supportDetails())
    await vi.advanceTimersByTimeAsync(10_000)
    const text = (await details.promise).text
    expect([...NOT_CHECKED_WHILE_BUSY, 'Staged update'].map((label) => fieldOf(text, label))).toEqual(['not checked', 'not checked', 'not checked', 'not checked'])
    expect(blockReads(h)).toEqual({ probes: 0, rootApps: 0, driveRelease: 0 })
    held.release()
    vi.useRealTimers()
    await vi.waitFor(async () => expect((await h.service.status()).drive).toMatchObject({ sweeping: false }), { timeout: hangBudgetMs(5_000) })
  })

  it('D6: a call writes no update.log line, tells the audit hook nothing, and leaves the drive as it found it (the probe file gone)', async () => {
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }])
    writeFileSync(h.drive.at('updates/update.log'), 'r1-app win32 startup version=1.0.0 t=2026-11-27T09:00:00Z\n')
    const heard: unknown[] = []
    h.service.setAuditHook((event) => (heard.push(event), 'written'))
    await h.service.status()
    const tree = snapshot(h.drive.root)
    const [appended, writes] = [h.appended.length, h.staging.writes.length]
    expect(fieldOf(await detailsOf(h), 'Drive writable')).toBe('yes')
    expect({ appended: h.appended.slice(appended), heard, tree: snapshot(h.drive.root), writes: [...new Set(h.staging.writes.slice(writes))] }).toEqual({
      appended: [],
      heard: [],
      tree,
      writes: ['updates/.write-probe']
    })
  })
})

describe('updates:supportDetails: Staged update, `none` only when this start\u{2019}s sweep proved the staged state and nothing set staged to null since (record §5.9 `Staged update`)', () => {
  const stagedField = async (h: Harness): Promise<string | undefined> => {
    h.mono.value += 250
    return fieldOf(await detailsOf(h), 'Staged update')
  }
  const STAGED = STAGED_ONE

  it('a start that finds updates/applying/ beside a whole updates/staging/1.1.0/: not checked', async () => {
    expect(await stagedField(harness(WIN32, [...STAGED, { dir: 'updates/applying' }]))).toBe('not checked')
  })

  it('a sweep that throws: not checked', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
    try {
      let reads = 0
      const h = harness(WIN32, STAGED, {
        // The sweep's first step reads the host's system: a read that throws there ends the sweep.
        host: (base) =>
          Object.defineProperty({ ...base }, 'platform', {
            enumerable: true,
            get: () => {
              if (reads++ === 0) throw Object.assign(new Error('the sweep\u{2019}s first read'), { code: 'EIO' })
              return base.platform
            }
          })
      })
      expect(await stagedField(h)).toBe('not checked')
      expect(warn).toHaveBeenCalledWith('Update service: the start-up sweep failed', { code: 'EIO', syscall: null })
    } finally {
      warn.mockRestore()
    }
  })

  const sweepRows: Array<{ label: string; items: ReadonlyArray<Record<string, unknown>>; rule: Rule | null; expected: string }> = [
    {
      label: 'a whole staged 1.1.0 whose staged.json open fails EIO at the start',
      items: STAGED,
      rule: { call: 'open', when: (rel) => rel === 'updates/staging/1.1.0/staged.json', error: injected('EIO', 'open'), times: 1 },
      expected: 'not checked'
    },
    {
      label: 'a listing of updates/staging/ that fails',
      items: STAGED,
      rule: { call: 'readdir', when: (rel) => rel === 'updates/staging', error: injected('EIO', 'scandir'), times: 1 },
      expected: 'not checked'
    },
    { label: 'a missing updates/staging/ that a listing of updates/ that succeeded found missing', items: [{ dir: 'updates' }], rule: null, expected: 'none' },
    {
      label: 'a listing of updates/ that fails ENOENT in the sweep, updates/ a real folder at the call',
      items: [{ dir: 'updates' }],
      rule: { call: 'readdir', when: (rel) => rel === 'updates', error: injected('ENOENT', 'scandir'), times: 1 },
      expected: 'not checked'
    },
    { label: 'a sweep that proved nothing staged (updates/staging/ a real, empty folder), no run or discard since', items: [{ dir: 'updates/staging' }], rule: null, expected: 'none' }
  ]
  it.each(sweepRows.map((row) => [`${row.label}: ${row.expected}`, row] as const))('%s', async (_title, { items, rule, expected }) => {
    const h = harness(WIN32, items, { stagingRules: rule === null ? [] : [rule] })
    expect(await stagedField(h)).toBe(expected)
  })

  it('a staged 1.1.0 and an import of another version whose commit ends refused (its listing fails): not checked', async () => {
    let armed = false
    const h = harness(WIN32, STAGED, {
      build: otherCaseBuild('accept-case-only-version-replaces'),
      dialog: ['file'],
      stagingRules: [{ call: 'readdir', when: (rel) => armed && rel === 'updates/staging', error: injected('EIO', 'scandir') }]
    })
    expect(await stagedField(h)).toBe('1.1.0')
    seams.beforeStage = async () => {
      armed = true
    }
    expect(await h.service.importFile()).toEqual(CANT_WRITE_ANSWER)
    armed = false
    expect(await stagedField(h)).toBe('not checked')
  })

  it('a staged 1.1.0, an import of another version that answers staged (the field shows it), then a discard of it answered discarded: not checked', async () => {
    const h = harness(WIN32, STAGED, { build: otherCaseBuild('accept-case-only-version-replaces'), dialog: ['file'] })
    expect(await stagedField(h)).toBe('1.1.0')
    expect(await h.service.importFile()).toMatchObject({ kind: 'staged', update: { version: '1.1.0-rc1' } })
    expect(await stagedField(h)).toBe('1.1.0-rc1')
    expect(await h.service.discardStaged({ version: '1.1.0-rc1' })).toEqual({ kind: 'discarded', version: '1.1.0-rc1' })
    expect(await stagedField(h)).toBe('not checked')
  })

  // The other places where staged goes to null (record §3.5 updates:status `staged`), one row each.
  it('a re-import of the staged version refused in its data pass: not checked', async () => {
    const h = harness(WIN32, STAGED, {
      build: STD_BUILD(),
      dialog: ['file'],
      bundleRules: [{ call: 'write', when: (rel) => rel.startsWith('updates/staging/.incoming-1.1.0/'), error: injected('EIO', 'write'), times: 1 }]
    })
    expect(await stagedField(h)).toBe('1.1.0')
    expect(await h.service.importFile()).toEqual(CANT_WRITE_ANSWER)
    expect(await stagedField(h)).toBe('not checked')
  })

  it('a discard of the staged version answered not-staged (its folder went meanwhile): not checked', async () => {
    const h = harness(WIN32, STAGED)
    expect(await stagedField(h)).toBe('1.1.0')
    renameSync(h.drive.at('updates/staging/1.1.0'), h.drive.at('<outside>/gone'))
    expect(await h.service.discardStaged({ version: '1.1.0' })).toEqual({ kind: 'not-staged' })
    expect(await stagedField(h)).toBe('not checked')
  })

  it('a discard refused UPD-CANT-WRITE-DRIVE (a member\u{2019}s unlink fails EIO): not checked', async () => {
    const h = harness(WIN32, STAGED, { stagingRules: [{ call: 'unlink', when: (rel) => rel === 'updates/staging/1.1.0/files/notes.txt', error: injected('EIO', 'unlink') }] })
    expect(await stagedField(h)).toBe('1.1.0')
    expect(await h.service.discardStaged({ version: '1.1.0' })).toEqual({ kind: 'refused', refusal: { code: 'UPD-CANT-WRITE-DRIVE', params: {} } })
    expect(await stagedField(h)).toBe('not checked')
  })
})

describe('updates:supportDetails: the clock, the redaction roots and a drive that drops out (record §5.9 V7, V8; T6.10a Q6, Q12, Q17)', () => {
  it('a monotonic clock that answers NaN keeps no block (two calls, two probes); one that throws answers a block from fresh reads and keeps none (Q12)', async () => {
    const h = harness(WIN32, [{ dir: 'updates' }])
    h.mono.value = Number.NaN
    await detailsOf(h)
    await detailsOf(h)
    expect(probesOf(h)).toBe(2)
    const t = harness(WIN32, [{ dir: 'updates' }])
    setPolicy(t.drive, { install: 'allowed', maxVersion: '9.9.9' })
    Object.defineProperty(t.mono, 'value', {
      get: () => {
        throw new Error('a monotonic clock that throws')
      }
    })
    const text = await detailsOf(t)
    expect(text.startsWith(`${FORM.firstLine}\nReference: none\nApp version: 1.0.0\n`)).toBe(true)
    expect(fieldOf(text, 'Update policy'), 'a fresh read for the call').toBe('max 9.9.9')
    await detailsOf(t)
    expect(probesOf(t)).toBe(2)
  })

  it('the drive\u{2019}s lines pass the redaction with the roots registered at the call (Q6): the drive root reads <drive>', async () => {
    const previous = logRedactionRoots()
    try {
      const h = harness(WIN32, [{ dir: 'updates' }])
      writeFileSync(h.drive.at('updates/update.log'), `r1-app win32 import-refused code=UPD-CANT-READ-FILE note=${h.drive.at('updates/x.txt')} t=2026-11-27T10:00:00Z\n`)
      setLogRedactionRoots({ driveRoot: h.drive.root })
      const text = await detailsOf(h)
      expect(text).toContain(`\n  r1-app win32 import-refused code=UPD-CANT-READ-FILE note=<drive>${sep}updates${sep}x.txt t=2026-11-27T10:00:00Z\n`)
      expect(text).not.toContain(h.drive.root)
    } finally {
      setLogRedactionRoots(previous)
    }
  })

  // Q17: the block is a snapshot of the call, and findUpdates' three-way answer is the folder row's source: a root whose
  // own listing answers ENOENT (a drive that dropped out) reads as updates/ missing; the other fields show it.
  it('a drive that dropped out after the start (its root gone) reads as updates/ missing; every field as measured (Q17)', async () => {
    const h = harness(WIN32, STAGED_ONE)
    expect(fieldOf(await detailsOf(h), 'Staged update')).toBe('1.1.0')
    renameSync(h.drive.root, join(h.drive.dir, 'pulled'))
    h.mono.value += 250
    expect(await detailsOf(h)).toBe(
      [
        FORM.firstLine,
        'Reference: none',
        'App version: 1.0.0',
        `System: win32 10.0.26300 ${process.arch}`,
        'Apps on the drive: not read',
        'Start files: not checked',
        'Drive release record: absent',
        'Support end: absent',
        'Update policy: allowed',
        'Staged update: none',
        'Update in progress: no',
        'Unconfirmed: none',
        'Last update results: none',
        'Update log (last 40 lines): none',
        'Free space: unknown',
        'Drive writable: not checked (no updates folder)'
      ].join('\n') + '\n'
    )
  })
})

// ---- T6.9b fix round (impl/p6/T6.9b/disposition.md, part F2): the method's edges no row held.
describe('updates:supportDetails: a getter, a build that rejects, and updates/ tested again before the probe (record §3.5, §5.9 V7; T6.9b)', () => {
  // Lens 2 m-5 (record §3.5 `updates:supportDetails`: "by its property descriptor: a getter is never called"): the row
  // above holds a getter that throws; this one a getter that would answer a listed code, which a call would copy.
  it('a `reference` getter that would answer a listed code is never called: Reference: none', async () => {
    const h = harness(WIN32, [{ dir: 'updates' }])
    let calls = 0
    const getter = Object.defineProperty({}, 'reference', { enumerable: true, get: () => (calls++, 'UPD-DRIVE-FULL') })
    expect((await detailsOf(h, getter)).split('\n')[1]).toBe('Reference: none')
    expect(calls).toBe(0)
  })

  // Lens 2 m-4 (record §3.5 `updates:supportDetails`, "never rejects", and what it rests on): main's own reads answer
  // their types, so no build rejects; a handed read that answers another type (here `rootApps` answering null) makes
  // the build reject. The call then rejects (the channel's fixed error), no unhandled rejection is raised, and the
  // build is not left behind: the next call builds again.
  it('a build that rejects rejects its call, raises no unhandled rejection, and the next call builds again', async () => {
    let broken = true
    const h = harness(WIN32, [{ dir: 'updates' }], {
      // A narrow named cast, not `as never` (the F-41 ratchet): the wrong type is the point of the row.
      reads: (base) => ({
        ...base,
        rootApps: (root) => (broken ? (null as unknown as ReturnType<typeof base.rootApps>) : base.rootApps(root))
      })
    })
    const unhandled: unknown[] = []
    const heard = (reason: unknown): void => void unhandled.push(reason)
    process.on('unhandledRejection', heard)
    try {
      await expect(h.service.supportDetails()).rejects.toThrow(TypeError)
      await turns(5)
      expect(unhandled).toEqual([])
      broken = false
      const text = await detailsOf(h)
      expect({ first: text.split('\n')[0], listings: countOf(h, 'rootApps') }, 'a new block, its root listed once').toEqual({ first: FORM.firstLine, listings: 1 })
    } finally {
      process.off('unhandledRejection', heard)
    }
  })

  // Lens 5 L-2 (record §5.9 V7, `Drive writable`): the block takes status's reads (younger than 250 ms here), and the
  // probe tests updates/ again right before it writes. updates/ replaced by a link between the two (a junction on
  // Windows, which Node's lstat reads as a link; a symbolic link on macOS and Linux, read the same): Drive writable reads
  // not checked, and the folder the link reaches keeps every entry, a leftover at the probe's name included.
  it('updates/ replaced by a link between the status read and the probe: Drive writable not checked, nothing written or removed there', async () => {
    const h = harness(WIN32, [{ dir: 'updates' }])
    expect(statusForm(await h.service.status())).toMatchObject({ updatesFolder: 'real' })
    mkdirSync(h.drive.at('<outside>/moved'))
    renameSync(h.drive.at('updates'), h.drive.at('<outside>/moved/updates'))
    writeFileSync(h.drive.at('<outside>/moved/updates/.write-probe'), 'another program\u{2019}s file')
    JUNCTION_OR_LINK(h.drive.at('<outside>/moved/updates'), h.drive.at('updates'))
    const reached = snapshot(h.drive.at('<outside>/moved/updates'))
    const writes = h.staging.writes.length
    expect(fieldOf(await detailsOf(h), 'Drive writable')).toBe('not checked')
    expect({ reached: snapshot(h.drive.at('<outside>/moved/updates')), writes: h.staging.writes.slice(writes), probes: probesOf(h) }).toEqual({ reached, writes: [], probes: 0 })
  })
})

// ---- the start confirmation's part in the service (T7.5a part A2; record §5.7 "`UPD-UPDATED`", "The confirmation
// module", §8.6 `update_applied`): `status.drive.updated`, the once-per-process latch, `update_applied` written or kept
// and handed over once at the first onUnlocked (`workspaceUnlocked`), `update_staged` never kept, and the confirmation
// counted in no `occupied()`. The confirmation's drive rows are tests/integration/updates-confirm.test.ts's (the golden).

/** The drive's own app (the stand-in answers no, and the confirmation runs only for the drive's app, Q6). */
const DRIVE_APP: HarnessOptions = { handoff: (base) => ({ ...base, driveApp: () => true }) }
/** `unconfirmed.txt` naming the running 1.0.0 (WIN32's host); the drive's one root app is win32's 1.0.0. */
const NAMES_RUNNING = { file: 'updates/unconfirmed.txt', data: { text: '1.0.0 271828182845\n' } }
const MARKER = 'updates/confirmed/1.0.0_win32'
const updatedOf = (status: UpdatesStatus): unknown => (status.drive.kind === 'prepared' ? status.drive.updated : 'no prepared drive')
/** A sink that writes only while `admits.value` holds, answering as updateAuditHook does. */
function auditSink(admits: { value: boolean }): { heard: UpdateAuditEvent[]; hook: UpdateAuditHook } {
  const heard: UpdateAuditEvent[] = []
  return { heard, hook: (event) => (admits.value ? (heard.push(event), 'written') : 'dropped') }
}
/** `updates/applied/1.0.0.dsse.json` (the apply's copy, J5) over a payload with these fields, signed by `sign`. */
const appliedItem = (fields: Record<string, unknown>, sign: 'test' | 'other' = 'test'): Record<string, unknown> => {
  const payload = { format: 1, product: 'hilbertraum', kind: 'release', channel: 'stable', issued: '2026-11-20T08:00:00Z', files: [], ...fields }
  return { file: 'updates/applied/1.0.0.dsse.json', data: { hex: envelopeBytes(Buffer.from(JSON.stringify(payload)), { sign }, signers).toString('hex') } }
}

describe('the start confirmation in the service: status.drive.updated, the latch, update_applied (T7.5a part A2)', () => {
  it('status.drive.updated: null before the window-up call; { version, summary } once this start newly made the marker, and from then on in the process', async () => {
    const h = harness(WIN32, [NAMES_RUNNING], DRIVE_APP)
    expect(updatedOf(await h.service.status())).toBeNull()
    await h.service.confirmAtWindowUp()
    expect(isAbsent(h.drive.at(MARKER)), 'the marker made').toBe(false)
    expect(updatedOf(await h.service.status())).toEqual({ version: '1.0.0', summary: null })
    h.mono.value += 1_000
    expect(updatedOf(await h.service.status())).toEqual({ version: '1.0.0', summary: null })
  })

  it('status.drive.updated stays null in a start that found the marker there: it confirms (the counts reset), and shows nothing new', async () => {
    const h = harness(WIN32, [NAMES_RUNNING, { file: MARKER, data: { text: '' } }, { file: 'updates/launch-count.txt', data: { text: '1 1.0.0\n' } }], DRIVE_APP)
    await h.service.confirmAtWindowUp()
    expect(isAbsent(h.drive.at('updates/launch-count.txt')), 'the counts reset').toBe(true)
    expect(updatedOf(await h.service.status())).toBeNull()
  })

  it('the summary: the kept envelope\u{2019}s `summary` map, only the ten UI languages with a valid value; null for an envelope no embedded key verifies', async () => {
    const summary = {
      en: 'Faster start.',
      de: 'Schnellerer Start.',
      es: 'Inicio m\u{E1}s r\u{E1}pido.',
      fr: '',
      it: 42,
      nl: 'Snellere start.',
      pl: 'x'.repeat(401),
      tr: 'Daha h\u{131}zl\u{131} ba\u{15F}lang\u{131}\u{E7}.',
      ru: '\u{411}\u{44B}\u{441}\u{442}\u{440}\u{435}\u{435}.',
      uk: '\u{428}\u{432}\u{438}\u{434}\u{448}\u{435}.',
      pt: 'In\u{ED}cio mais r\u{E1}pido.',
      EN: 'Shouted.'
    }
    const h = harness(WIN32, [NAMES_RUNNING, appliedItem({ version: '1.0.0', summary })], DRIVE_APP)
    await h.service.confirmAtWindowUp()
    expect(updatedOf(await h.service.status())).toEqual({
      version: '1.0.0',
      summary: { en: summary.en, de: summary.de, es: summary.es, nl: summary.nl, tr: summary.tr, ru: summary.ru, uk: summary.uk }
    })
    const other = harness(WIN32, [NAMES_RUNNING, appliedItem({ version: '1.0.0', summary }, 'other')], DRIVE_APP)
    await other.service.confirmAtWindowUp()
    expect(updatedOf(await other.service.status())).toEqual({ version: '1.0.0', summary: null })
  })

  it('once per process: a second window-up call is the first one\u{2019}s run, and reads nothing of a drive changed since', async () => {
    const h = harness(WIN32, [NAMES_RUNNING], DRIVE_APP)
    const first = h.service.confirmAtWindowUp()
    expect(h.service.confirmAtWindowUp()).toBe(first)
    await first
    rmSync(h.drive.at(MARKER))
    writeFileSync(h.drive.at('updates/unconfirmed.txt'), '1.0.0 271828182845\n')
    const calls = h.staging.calls.length
    await h.service.confirmAtWindowUp()
    expect({ calls: h.staging.calls.slice(calls), marker: isAbsent(h.drive.at(MARKER)) }).toEqual({ calls: [], marker: true })
  })

  it('update_applied: written at the confirmation when the workspace admits work; else kept, one, and handed over once at the first onUnlocked', async () => {
    const open = harness(WIN32, [NAMES_RUNNING], DRIVE_APP)
    const written = auditSink({ value: true })
    open.service.setAuditHook(written.hook)
    await open.service.confirmAtWindowUp()
    expect(written.heard).toEqual([{ event: 'update_applied', version: '1.0.0' }])
    open.service.workspaceUnlocked()
    expect(written.heard, 'nothing kept once it was written').toHaveLength(1)

    const admits = { value: false }
    const h = harness(WIN32, [NAMES_RUNNING], DRIVE_APP)
    const kept = auditSink(admits)
    h.service.setAuditHook(kept.hook)
    await h.service.confirmAtWindowUp()
    expect(kept.heard).toEqual([])
    admits.value = true
    h.service.workspaceUnlocked()
    expect(kept.heard).toEqual([{ event: 'update_applied', version: '1.0.0' }])
    h.service.workspaceUnlocked()
    expect(kept.heard, 'handed over once').toHaveLength(1)
  })

  it('a kept update_applied is handed over at the first onUnlocked alone: dropped again there, it is gone, and a later onUnlocked hands nothing over', async () => {
    const admits = { value: false }
    const h = harness(WIN32, [NAMES_RUNNING], DRIVE_APP)
    const sink = auditSink(admits)
    h.service.setAuditHook(sink.hook)
    await h.service.confirmAtWindowUp()
    h.service.workspaceUnlocked()
    admits.value = true
    h.service.workspaceUnlocked()
    expect(sink.heard).toEqual([])
  })

  it('a hook that throws at the confirmation: reported, nothing kept, and the next onUnlocked calls it no second time (A2 review lens B, B-2)', async () => {
    const h = harness(WIN32, [NAMES_RUNNING], DRIVE_APP)
    const heard: UpdateAuditEvent[] = []
    let calls = 0
    h.service.setAuditHook((event) => {
      calls += 1
      if (calls === 1) throw new Error('the audit log is gone')
      heard.push(event)
      return 'written'
    })
    await h.service.confirmAtWindowUp()
    expect(isAbsent(h.drive.at(MARKER)), 'the marker made').toBe(false)
    expect(updatedOf(await h.service.status())).toEqual({ version: '1.0.0', summary: null })
    h.service.workspaceUnlocked()
    expect({ calls, heard }).toEqual({ calls: 1, heard: [] })
  })

  it('update_staged is never kept: dropped while the workspace admits no work, and the first onUnlocked hands nothing over (\u{394}-105)', async () => {
    const admits = { value: false }
    const h = harness(WIN32, [], { build: STD_BUILD(), dialog: ['file'] })
    const sink = auditSink(admits)
    h.service.setAuditHook(sink.hook)
    expect(await h.service.importFile()).toMatchObject({ kind: 'staged' })
    admits.value = true
    h.service.workspaceUnlocked()
    expect(sink.heard).toEqual([])
  })

  it('the confirmation is no run: while it goes, an import is not refused busy (Q12)', async () => {
    held = gate()
    const h = harness(WIN32, [NAMES_RUNNING], { ...DRIVE_APP, stagingRules: [{ call: 'mkdir', when: (rel) => rel === 'updates/confirmed', hold: held }] })
    const confirmation = h.service.confirmAtWindowUp()
    await held.reached
    expect(await h.service.importFile()).toEqual({ kind: 'closed' })
    held.release()
    await confirmation
    expect(isAbsent(h.drive.at(MARKER)), 'the marker made').toBe(false)
  })

  // T7.9 part A, rulings Q11 (record §5.7 "`updates:status`'s PR-7b fields", its ruling clause): a status call made while
  // the confirmation runs answers once it has ended, so a window that reads once at mount sees `updated`; but it waits at
  // most START_WAIT_MS from the call (the confirmation's own file calls have no bound: A2 review lens B, B-3). Both rows
  // hold the confirmation where the Q12 row does, at `mkdir updates/confirmed`.
  it('a status call made while the confirmation runs answers once it has ended, with updated set (Q11)', async () => {
    held = gate()
    const h = harness(WIN32, [NAMES_RUNNING], { ...DRIVE_APP, stagingRules: [{ call: 'mkdir', when: (rel) => rel === 'updates/confirmed', hold: held }] })
    const confirmation = h.service.confirmAtWindowUp()
    await held.reached
    const answer = tracked(h.service.status())
    await turns(3)
    expect(answer.settled(), 'status waits for the confirmation').toBe(false)
    held.release()
    await confirmation
    expect(updatedOf(await answer.promise)).toEqual({ version: '1.0.0', summary: null })
  })

  it('a confirmation that does not end holds a status call START_WAIT_MS from the call, no longer: it answers then, updated null (Q11)', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    held = gate()
    const h = harness(WIN32, [NAMES_RUNNING], { ...DRIVE_APP, stagingRules: [{ call: 'mkdir', when: (rel) => rel === 'updates/confirmed', hold: held }] })
    const confirmation = h.service.confirmAtWindowUp()
    await held.reached
    const answer = tracked(h.service.status())
    await vi.advanceTimersByTimeAsync(START_WAIT_MS - 1)
    expect(answer.settled(), 'status waits while the confirmation goes').toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(updatedOf(await answer.promise)).toBeNull()
    held.release()
    vi.useRealTimers()
    await confirmation
    expect(updatedOf(await h.service.status()), 'the confirmation ended: updated from then on').toEqual({ version: '1.0.0', summary: null })
  })

  // ---- T7.9 part A fix round 1 (impl/p7/T7.9/A/review/disposition.md R-4, R-5, R-6; lens A's probe rows s3, s4). Main
  // tells the service that a confirmation comes at window up before the window's page loads (index.ts, pinned in
  // backend-start-wiring.test.ts); a status call made after that waits for it as for one that runs.
  const confirmationHeld = (at: Gate): Rule => ({ call: 'mkdir', when: (rel) => rel === 'updates/confirmed', hold: at })
  const sweepHeld = (at: Gate): Rule => ({ call: 'readdir', when: (rel) => rel === 'updates/staging', hold: at })

  it('told that a confirmation comes, a status call made during the start step, before window up, answers once the confirmation has ended, with updated set (R-4, s4)', async () => {
    held = gate()
    const sweep = gate()
    const h = harness(WIN32, [NAMES_RUNNING, { staged: '1.1.0', bundle: 'std' }], { ...DRIVE_APP, stagingRules: [confirmationHeld(held), sweepHeld(sweep)] })
    h.service.expectConfirmationAtWindowUp()
    const early = tracked(h.service.status())
    await sweep.reached
    const confirmation = h.service.confirmAtWindowUp()
    await held.reached
    sweep.release()
    expect(await h.service.cancel(), 'the start step has ended').toEqual({ kind: 'idle' })
    await turns(3)
    expect(early.settled(), 'it waits for the confirmation').toBe(false)
    held.release()
    await confirmation
    expect(updatedOf(await early.promise)).toEqual({ version: '1.0.0', summary: null })
  })

  it('a service never told that a confirmation comes (a failed start, a test) answers a status call at once while none runs (R-4)', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const h = harness(WIN32, [NAMES_RUNNING], DRIVE_APP)
    const answer = tracked(h.service.status())
    await until(() => answer.settled(), 'a status answer with no fake time passing')
    expect(updatedOf(await answer.promise)).toBeNull()
  })

  it('once a status call waited its full START_WAIT_MS with the confirmation still going, a later call does not wait; updated comes once it ends (R-5, s3)', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    held = gate()
    const h = harness(WIN32, [NAMES_RUNNING], { ...DRIVE_APP, stagingRules: [confirmationHeld(held)] })
    const confirmation = h.service.confirmAtWindowUp()
    await held.reached
    const first = tracked(h.service.status())
    const second = tracked(h.service.status())
    await vi.advanceTimersByTimeAsync(START_WAIT_MS - 1)
    expect([first.settled(), second.settled()]).toEqual([false, false])
    await vi.advanceTimersByTimeAsync(1)
    expect([updatedOf(await within(first.promise, 'the first answer')), updatedOf(await within(second.promise, 'the second answer'))]).toEqual([null, null])
    const third = tracked(h.service.status())
    await until(() => third.settled(), 'a later answer with no fake time passing')
    expect(updatedOf(await third.promise)).toBeNull()
    held.release()
    vi.useRealTimers()
    await confirmation
    expect(updatedOf(await h.service.status()), 'the confirmation ended: updated from then on').toEqual({ version: '1.0.0', summary: null })
  })

  it('a status call made while the start step and the confirmation both go waits START_WAIT_MS from the call for the two together, no longer (R-6)', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    held = gate()
    const sweep = gate()
    const h = harness(WIN32, [NAMES_RUNNING, { staged: '1.1.0', bundle: 'std' }], { ...DRIVE_APP, stagingRules: [confirmationHeld(held), sweepHeld(sweep)] })
    await sweep.reached
    const confirmation = h.service.confirmAtWindowUp()
    await held.reached
    const answer = tracked(h.service.status())
    await vi.advanceTimersByTimeAsync(START_WAIT_MS - 1)
    expect(answer.settled(), 'both still go').toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(updatedOf(await within(answer.promise, 'the answer START_WAIT_MS after the call'))).toBeNull()
    sweep.release()
    held.release()
    vi.useRealTimers()
    await confirmation
  })
})

// ---- T7.9 part B, fix round 1 (S-2, A-4; impl/p7/T7.9/B/review/disposition.md; lens A's probe rows r2, r2c, r3, r4): a
// call in flight asks the kept "yes" again, in memory only (no new listing): an import when its file dialog answers and
// right before its commit, a discard right before its first removal. Each answers UPD-OLDER-THAN-DRIVE with no update.log
// line, as step (0)'s refusal (record §5.7 "Later in a run"). The "yes" comes from one of main's moments
// (`checkOlderThanDrive()`) once a newer win32 artifact is on the root.

describe('older than the drive: a yes kept while an import or a discard goes (T7.9 part B, fix round 1)', () => {
  const NEWER_APP = 'HilbertRaum-9.9.0-portable.exe'
  const REFUSED = { kind: 'refused', refusal: { code: 'UPD-OLDER-THAN-DRIVE', params: { version: '9.9.0', runningVersion: '1.0.0' } } }
  const yes = (h: Harness): void => {
    writeFileSync(h.drive.at(NEWER_APP), 'app')
    expect(h.service.checkOlderThanDrive(), 'the moment\u{2019}s check').toEqual({ version: '9.9.0' })
  }
  const staging = (h: Harness): string[] => (isAbsent(h.drive.at('updates/staging')) ? [] : readdirSync(h.drive.at('updates/staging')).sort())
  const notices = async (h: Harness): Promise<Record<string, unknown>> => {
    const drive = (await h.service.status()).drive
    if (drive.kind !== 'prepared') return { drive: 'none' }
    return { offer: drive.offer, outcome: drive.outcome, lastAttempt: drive.lastAttempt, olderThanDrive: drive.olderThanDrive }
  }
  const INCOMPLETE_105 = { file: 'updates/last-result.txt', data: { text: '\nincomplete 1.0.5 161803398874\n' } }
  const KEPT = { outcome: { code: 'UPD-INCOMPLETE', version: '1.0.5', params: {} }, lastAttempt: { code: 'incomplete', version: '1.0.5', mode: 'forward', to: null } }
  const holdAtIncoming = (): HarnessOptions => ({
    build: STD_BUILD(),
    dialog: ['file'],
    stagingRules: [{ call: 'mkdir', when: (rel) => rel.startsWith('updates/staging/.incoming-'), hold: held }]
  })

  // r2: the check when the file dialog answers. The file is never read and nothing is written: the commit point's own
  // check (the row after the next) would refuse too, but only after the read and the data pass.
  it('an import whose file dialog is open: refused when the dialog answers; the file is not read, nothing written, no line (r2)', async () => {
    const h = harness(WIN32, [], { build: STD_BUILD(), dialog: ['hold'] })
    const run = tracked(h.service.importFile())
    await h.dialog.reached
    yes(h)
    const at = { reads: seams.reads.length, writes: h.staging.writes.length, lines: h.lines().length }
    h.dialog.release(h.file)
    expect(await run.promise).toEqual(REFUSED)
    expect({ reads: seams.reads.length - at.reads, writes: h.staging.writes.slice(at.writes), lines: h.lines().slice(at.lines), staged: stagedVersions(h.drive) }).toEqual({
      reads: 0,
      writes: [],
      lines: [],
      staged: []
    })
  })

  // r2c, the control: the "yes" kept before the call refuses at step (0), before the dialog.
  it('the control: a yes kept before the import call is refused at step (0); no dialog opens, no line (r2c)', async () => {
    const h = harness(WIN32, [], { build: STD_BUILD(), dialog: ['file'] })
    yes(h)
    expect(await h.service.importFile()).toEqual(REFUSED)
    expect({ dialogs: h.dialog.opened, lines: h.lines(), staged: stagedVersions(h.drive) }).toEqual({ dialogs: 0, lines: [], staged: [] })
  })

  // The check right before the commit: the run is held at its `.incoming-` folder, the "yes" comes, the data pass ends,
  // and the run's ordinary refusal path removes its own `.incoming-` folder.
  it('an import held at its .incoming- folder: refused before the commit; nothing staged, no line, the .incoming- folder gone', async () => {
    held = gate()
    const h = harness(WIN32, [], holdAtIncoming())
    const run = tracked(h.service.importFile())
    await held.reached
    yes(h)
    const lines = h.lines().length
    held.release()
    expect(await run.promise).toEqual(REFUSED)
    expect(seams.files.at(-1)?.stage, 'the data pass ran').toBe(1)
    const made = h.staging.calls.filter((call) => /^mkdir updates\/staging\/\.incoming-[^/]+$/.test(call))
    expect({ made: made.length, lines: h.lines().slice(lines), staged: stagedVersions(h.drive), staging: staging(h) }).toEqual({ made: 1, lines: [], staged: [], staging: [] })
  })

  // r3 (A-4): the first "yes" while a run holds its reads ends the offer's cache only once no held state goes; the
  // answers meanwhile keep `outcome` and `lastAttempt` (Q9 (d)), the offer goes.
  it('a yes while a run holds its reads: the answers meanwhile keep the outcome and the last attempt; the offer goes (r3)', async () => {
    held = gate()
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }, INCOMPLETE_105], holdAtIncoming())
    expect(await notices(h)).toEqual({ offer: { kind: 'ready', version: '1.1.0' }, ...KEPT, olderThanDrive: null })
    const run = tracked(h.service.importFile())
    await held.reached
    yes(h)
    expect(await notices(h), 'the yes kept, the run still held').toEqual({ offer: null, ...KEPT, olderThanDrive: { version: '9.9.0' } })
    held.release()
    expect(await run.promise).toEqual(REFUSED)
    h.mono.value += 1_000
    expect(await notices(h), 'after the run: read again').toEqual({ offer: null, ...KEPT, olderThanDrive: { version: '9.9.0' } })
  })

  // r4, its hold moved: the check is made in the discard's first removal call, before the call reaches the drive, so the
  // row holds the discard at its last read before that removal (the lstat of the folder's staged.json); a hold inside
  // the removal call (lens A's r4) comes after the check. The rule is armed only once the start step has ended.
  it('a discard held at its last read before its first removal: refused, nothing removed, no line (r4)', async () => {
    held = gate()
    const at = { armed: false }
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }], {
      stagingRules: [{ call: 'lstat', when: (rel) => at.armed && rel === 'updates/staging/1.1.0/staged.json', hold: held }]
    })
    await h.service.status()
    at.armed = true
    const tree = snapshot(h.drive.at('updates/staging'))
    const run = tracked(h.service.discardStaged({ version: '1.1.0' }))
    await held.reached
    yes(h)
    const lines = h.lines().length
    const calls = h.staging.calls.length
    held.release()
    expect(await run.promise).toEqual(REFUSED)
    expect({
      lines: h.lines().slice(lines),
      removals: h.staging.calls.slice(calls).filter((call) => /^(unlink|rmdir|rename) /.test(call)),
      staging: snapshot(h.drive.at('updates/staging')),
      staged: stagedVersions(h.drive)
    }).toEqual({ lines: [], removals: [], staging: tree, staged: ['1.1.0'] })
  })

  // The other side of r4: the kept "yes" is asked at the first removal call alone. staged.json is gone by then, so a stop
  // at a later call would leave half a staged update behind and say that nothing was removed.
  it('a yes that comes once the removal has begun (its second unlink held): the discard goes through to its end', async () => {
    held = gate()
    let unlinks = 0
    const at = { armed: false }
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }], { stagingRules: [{ call: 'unlink', when: () => at.armed && ++unlinks === 2, hold: held }] })
    await h.service.status()
    at.armed = true
    const run = tracked(h.service.discardStaged({ version: '1.1.0' }))
    await held.reached
    expect(isAbsent(h.drive.at('updates/staging/1.1.0/staged.json')), 'the removal has begun').toBe(true)
    yes(h)
    held.release()
    expect(await run.promise).toEqual({ kind: 'discarded', version: '1.1.0' })
    expect({ lines: h.lines().map((line) => line.replace(/ t=\S+$/, '')), staging: staging(h) }).toEqual({ lines: [`r1-app ${process.platform} staging-discarded version=1.1.0`], staging: [] })
  })

  // The control for r4: the same hold with no "yes" discards as in any run.
  it('the control: the same discard with no yes removes the staged update', async () => {
    held = gate()
    const at = { armed: false }
    const h = harness(WIN32, [{ staged: '1.1.0', bundle: 'std' }], {
      stagingRules: [{ call: 'lstat', when: (rel) => at.armed && rel === 'updates/staging/1.1.0/staged.json', hold: held }]
    })
    await h.service.status()
    at.armed = true
    const run = tracked(h.service.discardStaged({ version: '1.1.0' }))
    await held.reached
    held.release()
    expect(await run.promise).toEqual({ kind: 'discarded', version: '1.1.0' })
    expect({ lines: h.lines().map((line) => line.replace(/ t=\S+$/, '')).slice(-1), staged: stagedVersions(h.drive) }).toEqual({
      lines: [`r1-app ${process.platform} staging-discarded version=1.1.0`],
      staged: []
    })
  })
})
