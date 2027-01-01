import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { EngineProblem, EngineProblemFamily, EngineProblemReason } from '../../../shared/types'
import { ENGINE_NOT_STARTED } from '../../../shared/engine-problem'
import { invalidateBinaryVerification } from '../binary-verifier'
import { log } from '../logging'

// Engine load failures (#530; design record: architecture.md "Engine load failures"). An engine
// program can be ON the drive, pass the pre-spawn hash check, and still never run: the operating
// system's loader refuses it before the program prints a line of its own — a system library is
// missing (Linux without `libgomp1`), the system is older than the build, a Windows PC lacks the
// Visual C++ runtime, or code integrity blocks it. Before #530 nothing recognised that, so the
// chat ladder blamed the GPU or the model, the GPU probe recorded "no graphics card", and the
// embedder stored the loader's raw line — absolute drive path included — on every document.
//
// This module holds the four pieces every spawn site shares:
//   1. `classifyLoadFailure` — pure: exit code + signal + stderr → a reason, or null for every
//      failure that is not the loader's (those keep their old handling, byte for byte), but for
//      one engine-files message the program prints itself (#998: `no CPU backend found`);
//   2. `EngineCannotRunError` — the typed, path-free error a spawn site throws instead;
//   3. the session verdict store — in memory only, NEVER persisted (a restart after the fix starts
//      clean), read by `getAppStatus` and cleared by "Check again";
//   4. `noteEngineFileHeld` (#1102) — NOT pure: it recognises a start that failed because another
//      program holds an engine file, drops the copy's kept pre-spawn check result and logs it.
//
// The shapes below were measured, not guessed (2026-10-01, the pinned b11146 / whisper b5130
// archives in stock Ubuntu containers, and llama-server.exe from Node 24 on Windows 11):
//   - Linux, a library missing: exit 127, ONE stderr line
//     `<abs path>/llama-server: error while loading shared libraries: libgomp.so.1: cannot open
//     shared object file: No such file or directory`. ld.so names only the FIRST missing library
//     (Ubuntu 20.04 reports `libssl.so.3`, never `libgomp.so.1`).
//   - Linux, the system too old: exit **1**, several lines
//     `<abs>: /lib/x86_64-linux-gnu/libc.so.6: version `GLIBC_2.34' not found (required by <abs>)`
//     — so the exit code alone can never decide; the text does.
//   - Windows: exit 0xC0000135 (a DLL not found) / 0xC0000139 (an entry point not found), no
//     stderr at all, about 20 ms after the spawn; Node reports the NTSTATUS unsigned.
//   - Windows, a file held or denied (2026-12-26, b11183): a held library exits 0xC0000043, a denied
//     one 0xC0000022, both with no stderr; a held program is the spawn error EBUSY, a denied one EPERM.
//   - macOS (not measured — no Mac in the project): dyld prints `Library not loaded: …` /
//     `Symbol not found: …` and aborts (SIGABRT).

/** A classified load failure — an {@link EngineProblem} before the caller names the family. */
export type LoadFailure = Omit<EngineProblem, 'family'>

export interface LoadFailureInput {
  exitCode: number | null
  signal: string | null
  /** The program's stderr (any length; ANSI-free or not). Never stored — only matched. */
  stderr: string
  /** The OS the program ran on (default `process.platform`) — sets `EngineProblem.os`. */
  platform?: NodeJS.Platform
  /**
   * Windows only: is this DLL present in `%SystemRoot%\System32`? Consulted ONLY after a
   * DLL-shaped NTSTATUS, to tell a missing Visual C++ runtime from damaged engine files.
   * Injected by tests; the default checks the real System32.
   */
  systemDllExists?: (dll: string) => boolean
}

/** Windows NTSTATUS exit codes the loader produces (as Node reports them: unsigned). */
const STATUS_DLL_NOT_FOUND = 0xc0000135
const STATUS_ENTRYPOINT_NOT_FOUND = 0xc0000139
const STATUS_INVALID_IMAGE_FORMAT = 0xc000007b
/** Code integrity / Smart App Control refused an image (seen on the dev box, 2026-09-04). */
const STATUS_CODE_INTEGRITY_BLOCKED = 0xc0e90002
/** #1102: the loader was denied one of the libraries (a file permission, or security software that blocks it). */
const STATUS_ACCESS_DENIED = 0xc0000022
/** #1102: another program holds one of the libraries without sharing it. No refusal: {@link noteEngineFileHeld}. */
const STATUS_SHARING_VIOLATION = 0xc0000043

/**
 * The Microsoft Visual C++ 2015–2022 runtime. Every Windows engine build imports these three
 * (llama.cpp, whisper.cpp and kiwix-tools — measured 2026-10-01) and none of the drive's engine
 * folders carries them; they come with the separately installed Redistributable.
 */
const VC_RUNTIME_DLLS = ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'] as const

/** Libraries the ENGINES ship next to their programs — a missing one means damaged engine files. */
const ENGINE_OWN_LIBRARY = /^(?:lib)?(?:llama|ggml|mtmd|whisper)[\w.+-]*\.(?:so|dylib|dll)\b/i

/**
 * OpenSSL 3 is part of every supported Linux base system (measured present in stock Ubuntu 22.04
 * and 24.04 images), so its absence means a system that predates the engine — not a package to add.
 */
const OPENSSL3_LIBRARY = /^lib(?:ssl|crypto)\.so\.3$/

const LINUX_LOADER_RE = /error while loading shared libraries: ([^:\s]+): ([^\r\n]*)/
const LINUX_VERSION_RE = /version [`'‘]((?:GLIBC|GLIBCXX|CXXABI)_[0-9.]+)[`'’] not found/
const LINUX_SYMBOL_RE = /symbol lookup error: [^\r\n]*undefined symbol: (\S+)/
const DYLD_NOT_LOADED_RE = /Library not loaded:\s*(\S+)/
const DYLD_SYMBOL_RE = /Symbol not found:\s*(\S+)/
const DYLD_EXPECTED_IN_RE = /Expected in:?\s*(\S+)/
const DYLD_OS_TOO_OLD_RE = /which is newer than running OS/i
/** #998: llama.cpp's own line when no `ggml-cpu-*` backend library could be loaded. */
const NO_CPU_BACKEND_RE = /\bno CPU backend found\b/

const ANSI_RE = new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g')

function osOf(platform: NodeJS.Platform): EngineProblem['os'] {
  if (platform === 'win32') return 'win'
  if (platform === 'darwin') return 'mac'
  return 'linux'
}

/** The last path segment of a library path or install name (`@rpath/libggml.dylib` → `libggml.dylib`). */
function fileName(p: string): string {
  const parts = p.split(/[\\/]/)
  return parts[parts.length - 1] || p
}

function defaultSystemDllExists(dll: string): boolean {
  return existsSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', dll))
}

/** How the program ended, for Diagnostics: `exit code 127`, `exit code 0xC0000135`, `signal SIGABRT`. */
export function describeExit(exitCode: number | null, signal: string | null): string {
  if (exitCode != null) {
    const unsigned = exitCode >>> 0
    return unsigned > 0xffff ? `exit code 0x${unsigned.toString(16).toUpperCase()}` : `exit code ${exitCode}`
  }
  return signal ? `signal ${signal}` : 'no exit status'
}

/**
 * Was this a refusal by the operating system's loader, and why? Null for every other failure —
 * a model error, a bind race, a crash, a usage error — so callers keep their existing handling.
 * Pure apart from the injected Windows DLL check; never throws.
 */
export function classifyLoadFailure(input: LoadFailureInput): LoadFailure | null {
  const platform = input.platform ?? process.platform
  const os = osOf(platform)
  const exit = describeExit(input.exitCode, input.signal)
  const text = input.stderr.replace(ANSI_RE, '')
  const failure = (reason: EngineProblemReason, name?: string): LoadFailure =>
    name ? { reason, os, name, exit } : { reason, os, exit }

  // Linux (glibc ld.so). The library ld.so names comes first: it is the one the user can act on.
  const missing = LINUX_LOADER_RE.exec(text)
  if (missing) {
    const library = fileName(missing[1])
    if (ENGINE_OWN_LIBRARY.test(library)) return failure('files-damaged', library)
    if (OPENSSL3_LIBRARY.test(library)) return failure('system-too-old', library)
    // "cannot open shared object file" is the missing case; "file too short" / "wrong ELF class"
    // on a SYSTEM library is a broken system install — still the system's, not the engine's.
    return failure('library-missing', library)
  }
  const version = LINUX_VERSION_RE.exec(text)
  if (version) return failure('system-too-old', version[1])
  // An undefined symbol in a library the ENGINE ships is a mismatched engine install. In a SYSTEM
  // library (a Mesa Vulkan driver that does not match the loader, say) it is no engine fault:
  // null, so the ladder's #312 logic treats it as the device problem it is.
  const symbol = LINUX_SYMBOL_RE.exec(text)
  if (symbol) {
    const referencing = /symbol lookup error: ([^:\r\n]+):/.exec(text)?.[1] ?? ''
    return ENGINE_OWN_LIBRARY.test(fileName(referencing)) ? failure('files-damaged', symbol[1]) : null
  }

  // macOS (dyld) — not measured on hardware; the wording is dyld's documented one.
  const notLoaded = DYLD_NOT_LOADED_RE.exec(text)
  if (notLoaded) {
    const installName = notLoaded[1]
    const library = fileName(installName)
    const engineOwn = installName.startsWith('@') || ENGINE_OWN_LIBRARY.test(library)
    return failure(engineOwn ? 'files-damaged' : 'system-too-old', library)
  }
  const dyldSymbol = DYLD_SYMBOL_RE.exec(text)
  if (dyldSymbol) {
    const expectedIn = DYLD_EXPECTED_IN_RE.exec(text)?.[1] ?? ''
    const engineOwn = expectedIn.startsWith('@') || ENGINE_OWN_LIBRARY.test(fileName(expectedIn))
    return failure(engineOwn ? 'files-damaged' : 'system-too-old', dyldSymbol[1])
  }
  if (DYLD_OS_TOO_OLD_RE.test(text)) return failure('system-too-old')

  // #998: the program started but found none of its CPU backend libraries to load (every
  // `ggml-cpu-*` file gone: an antivirus quarantine, a copy cut short). It is no loader refusal,
  // but it is the engine's own files, never the model: both main rungs failed alike, so without
  // this the ladder blamed the model. Measured on b12110 Windows (exit 1); llama.cpp prints the
  // same line on every system.
  if (NO_CPU_BACKEND_RE.test(text)) return failure('files-damaged')

  // Windows: no text at all — the NTSTATUS exit code is the whole story.
  if (input.exitCode != null) {
    const status = input.exitCode >>> 0
    // #1102: a denied library is the denied program's spawn error EPERM (`classifySpawnError`), one file later. It is
    // not `unreadable`: with a deny-execute permission every file still reads, so "try again in a minute" never ends.
    if (status === STATUS_CODE_INTEGRITY_BLOCKED || status === STATUS_ACCESS_DENIED) return failure('blocked')
    if (
      status === STATUS_DLL_NOT_FOUND ||
      status === STATUS_ENTRYPOINT_NOT_FOUND ||
      status === STATUS_INVALID_IMAGE_FORMAT
    ) {
      const exists = input.systemDllExists ?? defaultSystemDllExists
      let absent: string | undefined
      try {
        absent = VC_RUNTIME_DLLS.find((dll) => !exists(dll))
      } catch {
        absent = undefined
      }
      return absent ? failure('vc-runtime-missing', absent) : failure('files-damaged')
    }
  }
  return null
}

/** Windows spawn errors that mean "Windows would not start this program" (policy, AV, quarantine). */
const WINDOWS_REFUSED_SPAWN_CODES = new Set(['EPERM', 'UNKNOWN', 'EACCES'])

/**
 * Classify a SPAWN error — the program never started at all. On Windows, `CreateProcess` refusals by
 * code integrity, an application-control policy or security software surface from Node as EPERM /
 * `UNKNOWN` / EACCES (synchronously or via the `'error'` event) instead of an exit code: the same
 * "the OS refused the program" class as 0xC0E90002, so `blocked`. Elsewhere (ENOENT, a POSIX EACCES)
 * nothing here can say WHY, so null keeps the old handling. Only an error OF the spawn: a child's
 * `'error'` event also reports a failed `kill()` (`syscall: 'kill'`, EPERM on Windows), which says
 * nothing about whether the program may run (Node 24: a spawn error's syscall is `spawn` or
 * `spawn <path>`, measured).
 */
export function classifySpawnError(err: unknown, platform: NodeJS.Platform = process.platform): LoadFailure | null {
  if (platform !== 'win32') return null
  const { code, syscall } = (err ?? {}) as { code?: unknown; syscall?: unknown }
  if (typeof syscall === 'string' && !syscall.startsWith('spawn')) return null
  if (typeof code !== 'string' || !WINDOWS_REFUSED_SPAWN_CODES.has(code)) return null
  return { reason: 'blocked', os: 'win', exit: `spawn error ${code}` }
}

/**
 * #1102: did a start fail because another program (an antivirus scan, a backup) holds one of the engine's files without
 * sharing it? If so this also ACTS: it drops the copy's kept check result, since the holder may have changed the file
 * (the next attempt reads the copy again), and logs it. `outcome` is the program's exit code, or the spawn error.
 * Windows ends such a start itself: exit 0xC0000043 when a library is held, the spawn error EBUSY when it is the program
 * (measured; architecture.md "Engine load failures" §15). That is the pre-spawn check's `unreadable`, met after the check
 * had said `ok`: the two classifiers above answer null for it, and the spawn site answers as it does for `unreadable`
 * (no verdict, nothing blamed or latched).
 */
export function noteEngineFileHeld(binPath: string, outcome: unknown): boolean {
  const { code, syscall } = (outcome ?? {}) as { code?: unknown; syscall?: unknown }
  const libraryHeld = typeof outcome === 'number' && outcome >>> 0 === STATUS_SHARING_VIOLATION
  const programHeld = code === 'EBUSY' && typeof syscall === 'string' && syscall.startsWith('spawn')
  if (!libraryHeld && !programHeld) return false
  invalidateBinaryVerification(binPath)
  log.warn('Another program is holding a file of an engine, so it did not start (the files are checked again next time)', {
    binPath,
    detail: libraryHeld ? describeExit(outcome, null) : 'spawn error EBUSY'
  })
  return true
}

/** A spawn error's message without the program's absolute path (Node writes `spawn <path> <CODE>`). */
export function pathFreeSpawnError(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code
  if (typeof code === 'string' && code.length > 0) return `spawn ${code}`
  const message = err instanceof Error ? err.message : String(err)
  return message.replace(/^spawn \S+ /, 'spawn ')
}

/** How a program ended before it was ready, as the sidecars write it into their start errors. */
const FAILED_START_STATUS = /exited before becoming healthy \((?:code (-?\d+)|signal (\S+?))\)/

/**
 * #1102: does a stored start error hold the exit code of a held library? Pure, for a `gpuLastError` that a version before
 * the fix wrote: Windows never let the engine run, so nothing was learned about the card. Kept apart from
 * {@link classifyLoadFailureMessage}: a held file is no refusal, and that answer also rewrites failed documents.
 */
export function isHeldEngineFileMessage(message: string): boolean {
  const code = FAILED_START_STATUS.exec(message)?.[1]
  return code != null && Number(code) >>> 0 === STATUS_SHARING_VIOLATION
}

/**
 * Classify a failure from a stored or thrown MESSAGE — the healing path for state written before
 * #530 (a `gpuLastError`, a failed document's `error_message`). Reads the `exited before becoming
 * healthy (code N | signal S)` status the sidecars put in their messages, and the rest as stderr.
 */
export function classifyLoadFailureMessage(
  message: string,
  opts: Pick<LoadFailureInput, 'platform' | 'systemDllExists'> = {}
): LoadFailure | null {
  const status = FAILED_START_STATUS.exec(message)
  const exitCode = status?.[1] != null ? Number(status[1]) : null
  const signal = status?.[2] ?? null
  return classifyLoadFailure({ exitCode, signal, stderr: message, ...opts })
}

/**
 * #1079: did the voice engine die because this computer's processor has no AVX2? The Linux build this project publishes
 * needs it (scripts/build-voice-engine.sh), and a processor without it ends every run with SIGILL. That signal alone is
 * no proof, a broken program can end that way too, so the kernel's own list of what the processor has is read as well.
 * Only both together answer yes. No list to read, or one with no x86 `flags` line, answers no: the failure then keeps
 * its old words. Asked after a failure only, never before a run: a drive may carry a voice engine compiled without AVX2.
 */
export function classifyMissingAvx2(end: { signal: string | null; platform?: NodeJS.Platform }): LoadFailure | null {
  if (end.signal !== 'SIGILL' || (end.platform ?? process.platform) !== 'linux') return null
  let cpuinfo: string
  try {
    cpuinfo = readFileSync('/proc/cpuinfo', 'utf8')
  } catch {
    return null
  }
  const flags = cpuinfo.split('\n').filter((line) => /^flags\s*:/.test(line))
  if (flags.length === 0 || flags.some((line) => /\savx2(\s|$)/.test(line))) return null
  return { reason: 'processor-unsupported', os: 'linux', exit: describeExit(null, end.signal) }
}

const REASON_PHRASE: Record<EngineProblemReason, string> = {
  'library-missing': 'a system library is missing',
  'system-too-old': 'the system is older than the engine needs',
  'files-damaged': "the engine's own files are missing or damaged",
  'vc-runtime-missing': 'the Microsoft Visual C++ runtime is missing',
  blocked: 'Windows refused to start it (code integrity or security software)',
  'processor-unsupported': 'the processor has no AVX2, which the engine needs'
}

/** One path-free English line for logs and error messages: `a system library is missing: libgomp.so.1 (exit code 127)`. */
export function describeLoadFailure(failure: LoadFailure): string {
  return `${REASON_PHRASE[failure.reason]}${failure.name ? `: ${failure.name}` : ''} (${failure.exit})`
}

/**
 * Thrown by a spawn site instead of its usual start error when the loader refused the program.
 * The message is path-free (the raw loader line goes to the log once, at the spawn site), so a
 * caller that persists or shows `err.message` can no longer leak the drive path.
 */
export class EngineCannotRunError extends Error {
  readonly problem: EngineProblem

  constructor(program: string, problem: EngineProblem) {
    super(`${program} cannot run on this computer — ${describeLoadFailure(problem)}`)
    this.name = 'EngineCannotRunError'
    this.problem = problem
  }
}

/**
 * #1012 review R-2: the pre-spawn check could not read a file of the engine copy just now (an antivirus
 * or indexer holding it, a denied read), or the copy changed while it was read. That is neither a tamper
 * nor damage: no verdict is recorded, nothing is cached, and the next attempt reads the files again. A
 * spawn site throws this instead of starting; the start ladder counts it as no evidence about the GPU,
 * the model or the MTP flags (`factory.ts`). The message is path-free. #1102: also thrown when the check passed and
 * Windows then found a file held at the start itself ({@link noteEngineFileHeld}).
 */
export class EngineFilesUnreadableError extends Error {
  constructor(program: string) {
    super(`${program} was not started: a file of the AI engine could not be read just now`)
    this.name = 'EngineFilesUnreadableError'
  }
}

/**
 * Name check as the fallback, as {@link isEngineCannotRunError}. A plain boolean, not a type guard: the
 * class adds no member of its own, so a guard would narrow every other `Error` after it to `never`.
 */
export function isEngineFilesUnreadableError(err: unknown): boolean {
  return err instanceof EngineFilesUnreadableError || (err instanceof Error && err.name === 'EngineFilesUnreadableError')
}

/** `instanceof` across module copies is not guaranteed in tests; the name check is the fallback. */
export function isEngineCannotRunError(err: unknown): err is EngineCannotRunError {
  return (
    err instanceof EngineCannotRunError ||
    (err instanceof Error && err.name === 'EngineCannotRunError' && 'problem' in err)
  )
}

// ---- The session verdict store ---------------------------------------------------------------
//
// Module-level and session-scoped, the `modelLoadLatched` idiom (factory.ts): fed by every spawn
// site that classifies a load failure (first-hand evidence, wherever it happens first), read by
// `getAppStatus`, cleared by "Check again" once the program starts. Never persisted — nothing
// about a system library belongs to the drive, and a wrong verdict must not outlive the process.

interface StoredProblem {
  /** The latest report — what the screens show. */
  problem: EngineProblem
  /**
   * Every program the OS refused since the verdict was recorded (#655). One program was not
   * enough: on a Kit the probe, rungs 1–2 (main build) and rung 3 (`cpu/`) all report, so the main
   * build — the one that runs once the fix is in — was forgotten. A program that never reported — a
   * Windows Kit's `cpu/` build starting beside a damaged main folder — clears nothing.
   */
  reporters: Set<string>
  /** The program that reported last (`problem`'s). */
  lastReporter: string
  /**
   * #670: the program this session's install put on the drive was refused as damaged since the
   * verdict was recorded. On a Kit the ladder then walks on to the `cpu/` net, which the install left
   * as it was and which the same cause refuses too (an outdated Visual C++ runtime): its report, the
   * latest, must not undo what the fresh copy showed. A reinstall helps neither program.
   */
  freshCopyDamaged: boolean
}

/**
 * Why a verdict was dropped (#654). `started`: a program that reported it started (a healthy start,
 * the probe answered). `rechecked`: "Check again" found the engine loads. `installed`: a new copy of
 * the engine replaced it. `gone`: the program left the drive — nothing was healed.
 */
export type EngineVerdictDrop = 'started' | 'rechecked' | 'installed' | 'gone'

/**
 * The chat engine's pure-CPU safety net, `runtime/llama.cpp/<os>/cpu/` (`resolveCpuFallbackServerPath`):
 * the ladder's rung 3, spawned only after the main build's rungs 1–2 failed. Nothing else runs it.
 */
function isSafetyNet(family: EngineProblemFamily, binPath: string): boolean {
  return family === 'llama_cpp' && /[\\/]cpu[\\/][^\\/]+$/.test(binPath)
}

const FAMILY_ORDER: EngineProblemFamily[] = ['llama_cpp', 'whisper_cpp']
const problems = new Map<EngineProblemFamily, StoredProblem>()
const listeners = new Set<() => void>()
const dropListeners = new Set<(family: EngineProblemFamily, why: EngineVerdictDrop) => void>()
/**
 * #532: the programs each family's engine install put on the drive THIS session — fresh copies,
 * checked against their pinned SHA-256 before they were unpacked. A "its own files are damaged"
 * verdict about one of them is marked `afterInstall`: installing it once more would not help (#1026: unless the check
 * before the start found a file of it gone or changed, `shared/engine-problem.ts`). #670:
 * so is every later damaged-files report of that verdict, whichever program it is about. #678: the
 * main build and, when the job replaced it too, the `cpu/` net.
 */
const freshlyInstalled = new Map<EngineProblemFamily, ReadonlySet<string>>()

function sameProblem(a: EngineProblem, b: EngineProblem): boolean {
  return (
    a.reason === b.reason &&
    a.name === b.name &&
    a.exit === b.exit &&
    a.os === b.os &&
    a.afterInstall === b.afterInstall &&
    a.pinFolder === b.pinFolder
  )
}

function notifyListeners(): void {
  for (const listener of [...listeners]) {
    try {
      listener()
    } catch {
      /* a listener must never break a spawn site's error path */
    }
  }
}

/**
 * Record that the program at `binPath` cannot run (first-hand evidence from a spawn). Never throws.
 * #1026: when the program WAS started and its own files are the reason, this also drops the session's kept check result:
 * a file may have gone since that check said `ok`. The next attempt (the ladder's next rung, the next start, "Check
 * again") then reads the copy again and says which case it is: a file gone or changed ({@link reportDamagedEngineFiles}),
 * or a whole copy the loader still refuses. The price is one hash of the copy per such refusal; a healthy start never
 * comes here.
 */
export function reportEngineProblem(problem: EngineProblem, binPath: string): void {
  const previous = problems.get(problem.family)
  const damaged = problem.reason === 'files-damaged'
  if (damaged && problem.exit !== ENGINE_NOT_STARTED) invalidateBinaryVerification(binPath)
  // #532: the classifier never sets `afterInstall`; only the store knows the program is a fresh copy.
  // #670: once that copy was refused as damaged, the verdict keeps saying so until it is dropped.
  // T8.8 E13: a damaged pin folder (`pinFolder`) never says so: its copy was whole and lost a file since (an antivirus
  // removing a program at its first start from a new folder), which another install does repair.
  const pinFolder = problem.pinFolder === true
  const freshCopyDamaged =
    previous?.freshCopyDamaged === true || (damaged && !pinFolder && freshlyInstalled.get(problem.family)?.has(binPath) === true)
  const stored: EngineProblem = damaged && freshCopyDamaged && !pinFolder ? { ...problem, afterInstall: true } : problem
  const reporters = new Set(previous?.reporters)
  reporters.add(binPath)
  problems.set(problem.family, { problem: stored, reporters, lastReporter: binPath, freshCopyDamaged })
  if (!previous || !sameProblem(previous.problem, stored)) notifyListeners()
}

/**
 * #1012: the pre-spawn check found a file that the engine copy's own install marker records missing (an
 * antivirus quarantine, a copy cut short) or changed (code review round 6: a cut-short copy, bit-rot — or
 * a tamper, which the verifier's log line records). No loader refusal, but the same repair as a library
 * the loader could not find or load: the engine's own files are damaged. The spawn site does not start
 * the program — a start that went ahead and ran would drop this verdict at once (`clearEngineProblemFor`),
 * and with it the #532 "Install again" offer — so this records the verdict and returns the typed,
 * path-free error the site throws. `exit` says the program never ran. `about.pinFolder` (T8.8 E13): `binPath` is an
 * update's pin folder's program, which the lookup does not run while that folder is damaged. Never throws.
 */
export function reportDamagedEngineFiles(
  family: EngineProblemFamily,
  binPath: string,
  platform: NodeJS.Platform = process.platform,
  about: { readonly pinFolder?: boolean } = {}
): EngineCannotRunError {
  const problem: EngineProblem = {
    family,
    reason: 'files-damaged',
    os: osOf(platform),
    exit: ENGINE_NOT_STARTED,
    ...(about.pinFolder === true ? { pinFolder: true } : {})
  }
  reportEngineProblem(problem, binPath)
  return new EngineCannotRunError(family === 'llama_cpp' ? 'llama-server' : 'whisper-cli', problem)
}

/**
 * The engine started, was replaced or is gone (`why`): drop its verdict. True when there was one to
 * drop. Never throws.
 */
export function clearEngineProblem(family: EngineProblemFamily, why: EngineVerdictDrop): boolean {
  if (!problems.delete(family)) return false
  notifyListeners()
  for (const listener of [...dropListeners]) {
    try {
      listener(family, why)
    } catch {
      /* a listener must never break a spawn site's start path */
    }
  }
  return true
}

/**
 * This family's engine was just installed (#530, #532): the old binary's verdict no longer
 * describes the new one, so it is dropped — a refusal of the new binary re-reports itself on its
 * next spawn. `binPaths` are the programs the install put on the drive (#678: the `cpu/` net's too),
 * remembered for the session so that such a re-report says {@link EngineProblem.afterInstall}. They
 * join the ones earlier installs put there: a later install of the `cpu/` net alone leaves the main
 * build as fresh as it was. Never throws.
 */
export function engineInstalled(family: EngineProblemFamily, binPaths: readonly string[] = []): void {
  freshlyInstalled.set(family, new Set([...(freshlyInstalled.get(family) ?? []), ...binPaths]))
  clearEngineProblem(family, 'installed')
}

/**
 * The program at `binPath` just started (healthy, or the probe answered): if the family's verdict is
 * about it, the verdict is stale — drop it (an intermittent block that went away, a library installed
 * since). Never throws.
 * - A main build that reported clears it (#655), whatever reported after it: it is the engine
 *   "Check again" checks and an install repairs.
 * - The `cpu/` safety net clears it only as the LAST reporter. Rung 3 starts only after the main
 *   build's rungs 1–2 failed, so a healthy `cpu/` start usually follows a fresh refusal of the main
 *   build, which still stands (review of #655: a damaged main build would lose its verdict and the
 *   #532 reinstall offer).
 * - A program that never reported clears nothing.
 */
export function clearEngineProblemFor(family: EngineProblemFamily, binPath: string): void {
  const stored = problems.get(family)
  if (!stored?.reporters.has(binPath)) return
  if (isSafetyNet(family, binPath) && stored.lastReporter !== binPath) return
  clearEngineProblem(family, 'started')
}

/** Every current verdict, the chat engine first. */
export function engineProblems(): EngineProblem[] {
  return FAMILY_ORDER.flatMap((family) => {
    const stored = problems.get(family)
    return stored ? [stored.problem] : []
  })
}

/** This family's current verdict, or null. */
export function engineProblemFor(family: EngineProblemFamily): EngineProblem | null {
  return problems.get(family)?.problem ?? null
}

/** #678: which of a family's builds a verdict is about. */
export interface EngineProblemBuilds {
  /** The main build reported it (every program but the `cpu/` net: the one each spawn site resolves). */
  main: boolean
  /** The chat engine's `cpu/` safety net reported it (the ladder's rung 3). */
  cpuNet: boolean
}

/**
 * #678: the builds that reported this family's verdict, or null without one. On a Kit the ladder
 * reaches the `cpu/` net only after rungs 1–2 failed, and they can fail for a reason that is not the
 * loader's (a damaged weight file): the verdict is then the `cpu/` net's alone, and the main build
 * that runs fine says nothing about it. The #532 reinstall replaces these builds, and "Check again"
 * checks the `cpu/` net when it is the only one.
 */
export function engineProblemBuilds(family: EngineProblemFamily): EngineProblemBuilds | null {
  const stored = problems.get(family)
  if (!stored) return null
  const reporters = [...stored.reporters]
  return {
    main: reporters.some((p) => !isSafetyNet(family, p)),
    cpuNet: reporters.some((p) => isSafetyNet(family, p))
  }
}

/** Subscribe to verdict changes (a new or different problem, or a cleared one). Returns the unsubscribe. */
export function onEngineProblemsChanged(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Subscribe to dropped verdicts, with the family and why (#654: the chat engine's consumers are
 * re-armed when it runs again). Returns the unsubscribe.
 */
export function onEngineProblemDropped(listener: (family: EngineProblemFamily, why: EngineVerdictDrop) => void): () => void {
  dropListeners.add(listener)
  return () => {
    dropListeners.delete(listener)
  }
}

/** Test reset: forget every verdict, listener and install. */
export function resetEngineProblemsForTest(): void {
  problems.clear()
  listeners.clear()
  dropListeners.clear()
  freshlyInstalled.clear()
}
