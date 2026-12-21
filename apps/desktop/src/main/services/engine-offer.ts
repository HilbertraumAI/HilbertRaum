// App-update §6.5 "P8's engine values after an update" (T8.5a): the engine status as the window reads it, with the two
// facts the offer needs (`afterUpdate`, `interrupted`), and the pin folder's damage (§6.6 "The lookup"). The offer needs
// no file of its own: it is worked out live at every read (`registerEngineIpc`'s `engine:status`, read again after every
// engine job and at each mount of a screen that shows it), so the hook's step (3) writes nothing (§6.9).

import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { EngineStatus } from '../../shared/types'
import { damagedPinProgram, engineInstallInterrupted, engineStageCleanupSettled, previousAppState } from './engine-pins'
import { engineProblemFor, reportDamagedEngineFiles } from './runtime/engine-load'
import { engineStatus } from './runtime-download'
import { readUnconfirmed } from './updates/confirm'
import { rootApps, rootSystems } from './updates/drive-release'
import { NODE_STAGING_FS } from './updates/staging'

/** The families whose damaged-files problem (#1012, #1028) the verdict store holds (`EngineProblemFamily`). */
const PROBLEM_FAMILIES = ['llama_cpp', 'whisper_cpp'] as const

/** The running app's version (`app.getVersion()`), set once at the start by the composition root (the #847
 *  `setManifestAppVersion` pattern); unset, no offer stands. */
let offerRunningVersion = ''

export function setEngineOfferRunningVersion(version: string): void {
  offerRunningVersion = version
}

async function entryAt(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch {
    return false
  }
}

/**
 * `afterUpdate` (§6.5 "When the offer stands", its first two conditions): for this system the trigger holds
 * (`updates/confirmed/<running>_<system>` exists, or no `updates/unconfirmed.txt` names the running version; no entry at
 * `updates/applying`) and `updates/previous/` holds an app (the first arm of §6.6's pin-folder mode). An unconfirmed file
 * that cannot be read just now counts as naming it (nothing offered on a guess). Never throws.
 */
export async function engineAfterUpdate(rootPath: string, runningVersion: string, platform: NodeJS.Platform = process.platform): Promise<boolean> {
  if (runningVersion === '') return false
  try {
    const updatesDir = join(rootPath, 'updates')
    if (await entryAt(join(updatesDir, 'applying'))) return false
    if (!(await entryAt(join(updatesDir, 'confirmed', `${runningVersion}_${platform}`)))) {
      const read = await readUnconfirmed({ root: rootPath, platform, fs: NODE_STAGING_FS }, updatesDir)
      if (read.kind === 'read-failed' || (read.kind === 'version' && read.version === runningVersion)) return false
    }
    // T8.8 E15: an app it read; a folder that cannot be read now offers nothing (pin-folder mode counts it as one).
    return previousAppState(rootPath) === 'app'
  } catch {
    return false
  }
}

/**
 * §6.5 "The consent" (T8.5b): whether the drive's root holds an app of this system and of at least one other
 * (`rootSystems`, by the root globs: the drive's apps decide, never its engine folders), so the consent says the engine
 * is installed for this system only. A root that cannot be listed holds none. Never throws.
 */
export function engineRootHoldsOtherSystems(rootPath: string, platform: NodeJS.Platform = process.platform): boolean {
  try {
    const systems: readonly string[] = rootSystems(rootApps(rootPath))
    return systems.includes(platform) && systems.some((system) => system !== platform)
  } catch {
    return false
  }
}

/**
 * The engine status as the window reads it (§6.6 "The lookup", §6.5 "When the offer stands", "A cut-off install"): a pin
 * folder that is a real folder, not complete, and holds a damaged marker or one at `<P>` with a recorded file gone is
 * reported as the damaged-files problem as built (#1012, #1028), unless the family already holds a problem, so the window
 * shows that notice with its reinstall in place of the offer; then `engineStatus` (read from the chosen folders), with
 * `afterUpdate` and `interrupted`.
 */
export async function readEngineStatus(input: {
  readonly rootPath: string
  readonly manifestsDir: string | null
  /** Default: the version the composition root set ({@link setEngineOfferRunningVersion}). */
  readonly runningVersion?: string
  readonly platform?: NodeJS.Platform
  readonly arch?: string
}): Promise<EngineStatus> {
  const runningVersion = input.runningVersion ?? offerRunningVersion
  const platform = input.platform ?? process.platform
  const arch = input.arch ?? process.arch
  for (const family of PROBLEM_FAMILIES) {
    const damaged = damagedPinProgram(input.rootPath, family, { platform, arch, bundledDir: input.manifestsDir })
    // T8.8 E13: a verdict about the pin folder (its notice, its file way, its "Check again").
    if (damaged !== null && engineProblemFor(family) === null) reportDamagedEngineFiles(family, damaged, platform, { pinFolder: true })
  }
  const status = engineStatus(input.rootPath, input.manifestsDir, platform, arch)
  const afterUpdate = await engineAfterUpdate(input.rootPath, runningVersion, platform)
  // T8.8 E7: `interrupted` is set by the start's cleanup, so it is read once that cleanup has ended (as every job waits).
  await engineStageCleanupSettled()
  return { ...status, afterUpdate, interrupted: engineInstallInterrupted() }
}
