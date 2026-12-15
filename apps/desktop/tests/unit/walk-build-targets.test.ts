import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse as parseYaml } from 'yaml'
import { REPO_ROOT, repoText } from '../helpers/repo-files'

// App-update P11a T11.1b (plan W-35; entry decisions A1, rows 2 and 23; CF-49): the walk builds of the three systems
// (scripts/release/walk-build.mjs `walkTarget`). Each target names the Electron zip the offline build needs a checksum for,
// and the file the walk puts at a root. A name the start files and the apply script do not look for builds green and
// fails only later, on a runner, after the build: the names are held here against the product's own suffixes
// (apply.sh's HRA_APP_SUF_*) and the lockfile's checksums, against this checkout's electron-builder.yml.

interface TargetPlan {
  zip: string
  args: string[]
  artifact: string
  unpacked: string
  asar: string[]
  app: string[] | null
  named: string[]
}
interface WalkBuildTargets {
  WALK_TARGETS: readonly string[]
  walkTarget(target: string, config: unknown, version: string): TargetPlan
  buildWalkApps(o: Record<string, unknown>): Promise<unknown>
}
const walkBuild = async (): Promise<WalkBuildTargets> =>
  (await import(pathToFileURL(join(REPO_ROOT, 'scripts', 'release', 'walk-build.mjs')).href)) as WalkBuildTargets

const config = (): Record<string, unknown> => parseYaml(repoText('apps', 'desktop', 'electron-builder.yml')) as Record<string, unknown>
const checksums = (): Record<string, string> => JSON.parse(repoText('node_modules', 'electron', 'checksums.json')) as Record<string, string>
/** apply.sh's name suffix of a system's root artifact (`HRA_APP_SUF_<os>='…'`). */
const applySuffix = (os: 'darwin' | 'linux'): string => {
  const m = new RegExp(`^HRA_APP_SUF_${os}='([^']+)'$`, 'm').exec(repoText('launchers', 'apply', 'apply.sh'))
  if (m === null) throw new Error(`apply.sh has no HRA_APP_SUF_${os}`)
  return m[1]!
}

describe('walk-build targets: what each system builds and where it lands (P11a T11.1b; CF-49)', () => {
  it('builds the root artifact each system’s start file and apply script look for, from an Electron zip the lockfile has a checksum for', async () => {
    const { WALK_TARGETS, walkTarget } = await walkBuild()
    expect([...WALK_TARGETS]).toEqual(['win-x64', 'mac-arm64', 'linux-x64'])
    const c = config()
    const sums = checksums()
    const plans = Object.fromEntries(WALK_TARGETS.map((t) => [t, walkTarget(t, c, '0.1.66-e2e')]))
    for (const [t, plan] of Object.entries(plans)) expect(sums[plan.zip], `${t}: ${plan.zip} in checksums.json`).toMatch(/^[0-9a-f]{64}$/)
    // Windows as T7.7a built it: the portable exe, no architecture argument.
    expect(plans['win-x64']).toMatchObject({ zip: `electron-v${String(c.electronVersion)}-win32-x64.zip`, args: ['--win', 'portable'], artifact: 'HilbertRaum-0.1.66-e2e-portable.exe' })
    // macOS: release.yml's build-mac form, the .app in release/mac-arm64, zipped after the build (ditto), the name apply.sh
    // and the .command's glob take (HilbertRaum-<v> + HRA_APP_SUF_darwin).
    expect(plans['mac-arm64']).toMatchObject({ zip: `electron-v${String(c.electronVersion)}-darwin-arm64.zip`, artifact: `HilbertRaum-0.1.66-e2e${applySuffix('darwin')}`, unpacked: 'mac-arm64', app: ['HilbertRaum.app'] })
    expect(plans['mac-arm64']!.asar).toEqual(['HilbertRaum.app', 'Contents', 'Resources', 'app.asar'])
    expect(plans['mac-arm64']!.args).toEqual(expect.arrayContaining(['--mac', 'dir', '--arm64']))
    // Linux: the AppImage under electron-builder's default name on x64 (no arch), the name apply.sh takes.
    expect(plans['linux-x64']).toMatchObject({ zip: `electron-v${String(c.electronVersion)}-linux-x64.zip`, artifact: `HilbertRaum-0.1.66-e2e${applySuffix('linux')}`, unpacked: 'linux-unpacked', app: null })
    expect(plans['linux-x64']!.args).toEqual(expect.arrayContaining(['--linux', 'AppImage', '--x64']))
    // electron-builder names the artifact and the unpacked folder (macOS: the unpacked folder only; the zip is made after).
    expect(plans['mac-arm64']!.named).toEqual(['mac-arm64'])
    expect(plans['linux-x64']!.named).toEqual([`HilbertRaum-0.1.66-e2e${applySuffix('linux')}`, 'linux-unpacked'])
  })

  it('refuses an unknown target, and a Linux config whose own artifact name would move the AppImage off the name the apply takes', async () => {
    const { walkTarget } = await walkBuild()
    expect(() => walkTarget('mac-x64', config(), '0.1.66-e2e')).toThrow('walk-build: the target is not one of win-x64, mac-arm64, linux-x64')
    for (const key of ['linux', 'appImage']) {
      const c = config()
      c[key] = { ...((c[key] as object | undefined) ?? {}), artifactName: '${productName}-${version}-${arch}.${ext}' }
      expect(() => walkTarget('linux-x64', c, '0.1.66-e2e'), key).toThrow("walk-build: the copy's electron-builder.yml does not build the portable app into release; nothing built")
    }
  })

  it.skipIf(process.platform === 'darwin')('refuses the macOS build on another system before anything is read or written (codesign and ditto are macOS programs)', async () => {
    const { buildWalkApps } = await walkBuild()
    await expect(buildWalkApps({ repo: REPO_ROOT, dir: join(REPO_ROOT, 'no-such-copy'), apps: [{ version: '0.1.66' }], target: 'mac-arm64' })).rejects.toThrow('walk-build: the macOS walk build runs on macOS only (codesign, ditto); nothing built')
  })
})
