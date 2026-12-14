// App-update T7.9 part B (F-19; docs/app-updates.md §5.7 "Older than the drive", "Which systems 'have a root artifact'"):
// the older-than-drive check, one pure function. The start calls it through the deps module (update-service-deps.ts,
// one listing of the root for the start and the update service's step (0)), and the update service calls it at its
// later moments from what it has (`reads.rootApps`, `runningVersion`). It reads nothing and writes nothing; its golden
// is tests/fixtures/updates/offers/older-than-drive.json `check`.

import type { RootArtifact } from './drive-release'
import { compareSemver, parseSemver, type Semver } from './version'

/** What the check reads: this process's system, its own version, and the drive root's apps as `rootApps` lists them. */
export interface OlderThanDriveInput {
  readonly platform: NodeJS.Platform
  readonly runningVersion: Semver
  readonly rootApps: readonly RootArtifact[]
}

/** The check's "yes": the drive's version, the highest a root artifact of this system carries. */
export interface OlderThanDrive {
  readonly version: string
}

/**
 * The highest version, in F-4's order (SemVer 2.0.0 precedence), that a root artifact of this system carries, when it is
 * above the running version; else null. The globs and their case rule are `rootArtifactOf`'s (win32 after an ASCII
 * fold, darwin and linux byte for byte; a link is no artifact; a hidden Windows file counts). A root `*.app` folder
 * carries no version and a name whose version part is no SemVer carries none either: neither ever counts. A system
 * other than win32 and darwin reads as linux, as the update service's own `systemOf` does. Equal versions are not above
 * (build metadata takes no part in the order).
 */
export function olderThanDrive(input: OlderThanDriveInput): OlderThanDrive | null {
  const system = input.platform === 'win32' || input.platform === 'darwin' ? input.platform : 'linux'
  let highest: Semver | null = null
  for (const app of input.rootApps) {
    if (app.system !== system || app.version === null) continue
    const version = parseSemver(app.version)
    if (version !== null && (highest === null || compareSemver(version, highest) > 0)) highest = version
  }
  return highest !== null && compareSemver(highest, input.runningVersion) > 0 ? { version: highest.text } : null
}
