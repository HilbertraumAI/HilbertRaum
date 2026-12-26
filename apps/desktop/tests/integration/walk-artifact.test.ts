import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { makeUstarFile, ustarMember } from '../helpers/archives'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs } from '../helpers/hang-budget'
import { REPO_ROOT } from '../helpers/repo-files'
import { readMultiInput } from '../helpers/update-walk'

// App-update P11a T11.1b (entry decisions A3 and row 23; G-4's note of 2026-12-15): the owner's macOS and Linux test drives,
// made from a POSIX walk job's builds by scripts/release/walk-artifact.mjs and uploaded for one day. `pack` makes the
// Kit-shaped drive folder (the start files executable, the vA app, config/drive.json, no updates/) and the vB file into
// one .tar.gz (upload-artifact keeps no execute bit), with SHA256SUMS.txt, and proves from the vB file's own payload that
// it carries the start files (spike 3: the macOS apply opens the new Start HilbertRaum.command). `check` is the gate
// before the upload: the artifact is public for its day, so no private-key material, no link and nothing from a walk run
// folder (where the walk key's process ran) may be in it. The tar is read back here by a reader of this file's own.
// Fix round 1 (T11.1b review 1): the tar's members as strictly as the folder (S2-2), pack's paths inside the run's builds
// folder (S2-2), the other three DER prefixes and the link row unconditional on POSIX (S3-4), the attempt in the name
// (S3-11 (c)).
// App-update P11b T11.6 round 4 (MS-C; rulings 3 T6-O4: "the extra macOS and Linux uploads (vAp, vB) get a digest line;
// walk-artifact.mjs checks each new artifact"): `builds` puts part 0's vB and vAp apps and a builds.json of their names,
// hashes and the box key they embed into a folder the box part 0 reads as one system's input for U-F (update-walk.ts's
// `readMultiInput`, read here on the folder itself), with SHA256SUMS.txt; uploaded after part 0, before any row.
// App-update P11b T11.0b (the visit kit, A1; lists.md §3 day 3, §5): the macOS tar also holds vAp's Kit-shaped drive,
// `test-drive-vAp-<vAp>/` (vAp's app and model manifests), checked as vA's is; the Linux tar stays as it was.

const SCRIPT = join(REPO_ROOT, 'scripts', 'release', 'walk-artifact.mjs')
const START_FILES = ['Start HilbertRaum.cmd', 'Start HilbertRaum.command', 'start-hilbertraum.sh', 'READ ME FIRST.txt']
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')

function run(args: string[]): { code: number | null; out: string; err: string } {
  const res = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', timeout: hangBudgetMs(60_000), windowsHide: true })
  return { code: res.status, out: String(res.stdout ?? ''), err: String(res.stderr ?? '') }
}

/** A ustar stream's members: name (prefix joined), type flag, mode, data. */
function readTar(bytes: Buffer): Array<{ name: string; type: string; mode: number; data: Buffer }> {
  const out: Array<{ name: string; type: string; mode: number; data: Buffer }> = []
  let at = 0
  while (at + 512 <= bytes.length) {
    const h = bytes.subarray(at, at + 512)
    if (h.every((b) => b === 0)) break
    const field = (from: number, len: number): string => h.subarray(from, from + len).toString('latin1').replace(/\0.*$/s, '')
    const size = parseInt(field(124, 12).trim() || '0', 8)
    const prefix = field(345, 155)
    const name = prefix === '' ? field(0, 100) : `${prefix}/${field(0, 100)}`
    out.push({ name, type: field(156, 1) || '0', mode: parseInt(field(100, 8).trim() || '0', 8), data: bytes.subarray(at + 512, at + 512 + size) })
    at += 512 + Math.ceil(size / 512) * 512
  }
  return out
}

/** A walk update file: member 0 a DSSE envelope whose payload lists `members`, then the members. */
function updateFile(members: Array<{ name: string; data: Buffer; group?: string; role: string; install_as?: string }>): Buffer {
  const files = members.map((m) => ({ name: m.name, size: m.data.length, sha256: sha(m.data), ...(m.group ? { group: m.group } : {}), role: m.role, ...(m.install_as ? { install_as: m.install_as } : {}) }))
  const payload = Buffer.from(JSON.stringify({ format: 1, version: '0.1.67-e2e', files }))
  const envelope = Buffer.from(JSON.stringify({ payloadType: 'application/vnd.hilbertraum.release+json', payload: payload.toString('base64'), signatures: [] }))
  return makeUstarFile({ members: [ustarMember({ name: 'hilbertraum-release.dsse.json' }, envelope), ...members.map((m) => ustarMember({ name: m.name }, m.data))] })
}

/** What builds.json may name outside the run's builds folder (review S2-2: pack checks that each lies inside it; round 4:
 *  `builds` the same for vB's and vAp's apps; T11.0b: pack on macOS the same for vAp's app and model manifests). */
type Outside = 'vA' | 'U-B' | 'launchers' | 'manifests' | 'vB' | 'vAp' | 'manifestsAp'

/** The box part 0's public key as a bash part 0 records it (`multiKey`: the SPKI DER's base64). */
const BOX_KEY = (generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }) as Buffer).toString('base64')

/** A temp folder holding one walk run folder with part 0's builds of `os` (small stand-ins for the apps); `outside`: that
 *  one copied to a folder beside the run folder and named there by builds.json, its bytes unchanged. Round 4: vB's and
 *  vAp's apps beside vA's, and the box key the builds embed (`multiKey`, default BOX_KEY; null: no multi-key.pub in the
 *  checkout, `multi` then MS NOT WALKED's reason); `noVap`: a builds.json from before P11b T11.6. */
function fakeRun(
  os: 'darwin' | 'linux',
  opts: { dropStart?: string; outside?: Outside; multiKey?: string | null; noVap?: boolean } = {}
): { temp: string; app: string; name: string; buildsName: string; vbApp: string; vapApp: string } {
  const temp = tempRoot('walk-artifact')
  const builds = join(temp, 'hr-walk-0123456789ab', 'builds')
  mkdirSync(join(builds, 'vA'), { recursive: true })
  writeFileSync(join(temp, 'hr-walk-0123456789ab', 'hr-walk-run.json'), '{"run":"0123456789ab"}\n')
  const app = os === 'darwin' ? 'HilbertRaum-0.1.66-e2e-mac-arm64.app.zip' : 'HilbertRaum-0.1.66-e2e.AppImage'
  const vbApp = os === 'darwin' ? 'HilbertRaum-0.1.67-e2e-mac-arm64.app.zip' : 'HilbertRaum-0.1.67-e2e.AppImage'
  const vapApp = os === 'darwin' ? 'HilbertRaum-0.1.65-e2e-mac-arm64.app.zip' : 'HilbertRaum-0.1.65-e2e.AppImage'
  const appBytes = Buffer.from(`stand-in vA app for ${os}\n`)
  writeFileSync(join(builds, 'vA', app), appBytes)
  const vbBytes = Buffer.from(`stand-in vB app for ${os}\n`)
  const vapBytes = Buffer.from(`stand-in vAp app for ${os}\n`)
  mkdirSync(join(builds, 'vB'))
  writeFileSync(join(builds, 'vB', vbApp), vbBytes)
  mkdirSync(join(builds, 'vAp'))
  writeFileSync(join(builds, 'vAp', vapApp), vapBytes)
  mkdirSync(join(builds, 'launchers'))
  for (const n of START_FILES) copyFileSync(join(REPO_ROOT, 'launchers', n), join(builds, 'launchers', n))
  mkdirSync(join(builds, 'model-manifests', 'chat'), { recursive: true })
  writeFileSync(join(builds, 'model-manifests', 'chat', 'one.json'), '{"id":"one"}\n')
  // vAp's model manifests: the checkout's, with VAP_YAML_REV's runtime-sources.yaml (a stand-in here).
  mkdirSync(join(builds, 'model-manifests-vAp', 'chat'), { recursive: true })
  writeFileSync(join(builds, 'model-manifests-vAp', 'chat', 'one.json'), '{"id":"one"}\n')
  writeFileSync(join(builds, 'model-manifests-vAp', 'runtime-sources.yaml'), 'stand-in: b9849\n')
  const start = (n: string): Buffer => readFileSync(join(REPO_ROOT, 'launchers', n))
  const members = [
    { name: vbApp, data: Buffer.from(`stand-in vB app for ${os}\n`), group: os, role: 'app' },
    { name: 'apply.sh', data: Buffer.from('#!/bin/bash\n'), group: 'posix', role: 'apply' },
    { name: 'start-hilbertraum.command', data: start('Start HilbertRaum.command'), group: 'darwin', role: 'start', install_as: 'Start HilbertRaum.command' },
    { name: 'start-hilbertraum.sh', data: start('start-hilbertraum.sh'), group: 'linux', role: 'start' },
    { name: 'read-me-first.txt', data: start('READ ME FIRST.txt'), role: 'doc', install_as: 'READ ME FIRST.txt' }
  ].filter((m) => m.name !== opts.dropStart)
  const ub = updateFile(members)
  mkdirSync(join(builds, 'U-B'))
  const ubFile = join(builds, 'U-B', 'HilbertRaum_Update_0.1.67-e2e.hrupdate')
  writeFileSync(ubFile, ub)
  const paths: Record<Outside, string> = {
    vA: join(builds, 'vA', app),
    'U-B': ubFile,
    launchers: join(builds, 'launchers'),
    manifests: join(builds, 'model-manifests'),
    vB: join(builds, 'vB', vbApp),
    vAp: join(builds, 'vAp', vapApp),
    manifestsAp: join(builds, 'model-manifests-vAp')
  }
  if (opts.outside !== undefined) {
    const moved = join(temp, 'elsewhere', opts.outside, basename(paths[opts.outside]))
    mkdirSync(dirname(moved), { recursive: true })
    cpSync(paths[opts.outside], moved, { recursive: true })
    paths[opts.outside] = moved
  }
  const manifest = {
    run: '0123456789ab',
    os,
    arch: os === 'darwin' ? 'arm64' : 'x64',
    vA: { version: '0.1.66-e2e', exe: paths.vA, sha256: sha(appBytes) },
    vB: { version: '0.1.67-e2e', exe: paths.vB, sha256: sha(vbBytes) },
    launchers: paths.launchers,
    manifests: paths.manifests,
    updates: { 'U-B': { file: paths['U-B'], sha256: sha(ub) } },
    ...(opts.noVap === true
      ? {}
      : {
          vAp: { version: '0.1.65-e2e', exe: paths.vAp, sha256: sha(vapBytes) },
          manifestsAp: paths.manifestsAp,
          multiKey: opts.multiKey === undefined ? BOX_KEY : opts.multiKey,
          multi: opts.multiKey === null ? 'MS NOT WALKED: no multi-key file in this checkout' : 'the box part 0\u{2019}s key trusted'
        })
  }
  writeFileSync(join(builds, 'builds.json'), JSON.stringify(manifest, null, 2))
  // Review S3-11 (c): the run's id and its attempt, so a job re-run never meets the first attempt's artifact name.
  const system = `${os === 'darwin' ? 'macos' : 'linux'}-${manifest.arch}`
  const name = `walk-${system}-vA-0.1.66-e2e-vB-0.1.67-e2e-run-4242-1`
  const buildsName = `walk-builds-${system}-vB-0.1.67-e2e-vAp-0.1.65-e2e-run-4242-1`
  return { temp, app, name, buildsName, vbApp, vapApp }
}

describe('walk-artifact.mjs pack: the owner’s test drive and the vB file, ready to copy (A3, row 23)', () => {
  // T11.0b (A1): on macOS vAp's drive `test-drive-vAp-0.1.65-e2e/` beside vA's, the same shape with vAp's app and model
  // manifests; on Linux none.
  it.each(['darwin', 'linux'] as const)('%s: one .tar.gz holding the Kit-shaped vA drive (start files executable, no updates/), the vB file and on macOS vAp’s drive, its SHA256SUMS.txt printed', (os) => {
    const f = fakeRun(os)
    const out = join(f.temp, 'artifact')
    const res = run(['pack', '--temp', f.temp, '--out', out, '--name', f.name])
    expect(res.err).toBe('')
    expect(res.code).toBe(0)
    expect(readdirSync(out).sort()).toEqual([`${f.name}.tar.gz`, 'SHA256SUMS.txt'].sort())
    const gz = readFileSync(join(out, `${f.name}.tar.gz`))
    const members = readTar(gunzipSync(gz))
    const files = members.filter((m) => m.type === '0')
    const vapDrive = 'test-drive-vAp-0.1.65-e2e'
    const vapFiles = os === 'darwin' ? [...START_FILES.map((n) => `${vapDrive}/${n}`), `${vapDrive}/${f.vapApp}`, `${vapDrive}/config/drive.json`, `${vapDrive}/model-manifests/chat/one.json`, `${vapDrive}/model-manifests/runtime-sources.yaml`] : []
    expect(files.map((m) => m.name).sort()).toEqual(
      [...START_FILES.map((n) => `test-drive/${n}`), `test-drive/${f.app}`, 'test-drive/config/drive.json', 'test-drive/model-manifests/chat/one.json', 'HilbertRaum_Update_0.1.67-e2e.hrupdate', ...vapFiles].sort()
    )
    const drives = os === 'darwin' ? ['test-drive', vapDrive] : ['test-drive']
    expect(members.filter((m) => m.type === '5' && !m.name.replace(/\/$/, '').includes('/')).map((m) => m.name.replace(/\/$/, ''))).toEqual(drives)
    for (const d of drives) expect(members.some((m) => m.type === '5' && m.name.replace(/\/$/, '') === `${d}/models`), d).toBe(true)
    expect(members.some((m) => m.name.includes('updates'))).toBe(false)
    const mode = (n: string): number => members.find((m) => m.name === n)!.mode & 0o777
    const data = (n: string): Buffer => files.find((m) => m.name === n)!.data
    for (const d of drives) {
      expect(mode(`${d}/Start HilbertRaum.command`), d).toBe(0o755)
      expect(mode(`${d}/start-hilbertraum.sh`), d).toBe(0o755)
      expect(data(`${d}/config/drive.json`).toString(), d).toBe('{}')
      expect(data(`${d}/Start HilbertRaum.command`).equals(readFileSync(join(REPO_ROOT, 'launchers', 'Start HilbertRaum.command'))), d).toBe(true)
    }
    expect(mode(`test-drive/${f.app}`)).toBe(os === 'linux' ? 0o755 : 0o644)
    if (os === 'darwin') {
      // vAp's own app and model manifests (VAP_YAML_REV's runtime-sources.yaml), never vA's.
      expect(data(`${vapDrive}/${f.vapApp}`).toString()).toBe('stand-in vAp app for darwin\n')
      expect(data(`${vapDrive}/model-manifests/runtime-sources.yaml`).toString()).toBe('stand-in: b9849\n')
      expect(res.out).toContain(`the tar also holds ${vapDrive}/, vAp 0.1.65-e2e's test drive`)
    } else expect(res.out).not.toContain('vAp')
    // SHA256SUMS.txt: every file of the tar and the tar.gz itself, in sha256sum's form, and the same lines in the log.
    const sums = readFileSync(join(out, 'SHA256SUMS.txt'), 'utf8').trim().split('\n')
    expect(sums.sort()).toEqual([...files.map((m) => `${sha(m.data)}  ${m.name}`), `${sha(gz)}  ${f.name}.tar.gz`].sort())
    for (const line of sums) expect(res.out).toContain(line)
    expect(res.out).toContain('the vB file carries start-hilbertraum.command (Start HilbertRaum.command), start-hilbertraum.sh')
  })

  it('refuses a vB file without the macOS start file (spike 3: the macOS apply opens it), a name that is not the run’s, and the builds changed since part 0', () => {
    const noCommand = fakeRun('darwin', { dropStart: 'start-hilbertraum.command' })
    const res = run(['pack', '--temp', noCommand.temp, '--out', join(noCommand.temp, 'artifact'), '--name', noCommand.name])
    expect(res.code).toBe(1)
    expect(res.err).toContain('walk-artifact: the vB file does not carry start-hilbertraum.command as Start HilbertRaum.command for darwin')
    const f = fakeRun('linux')
    const nameRule = 'walk-artifact: the name is not walk-linux-x64-vA-0.1.66-e2e-vB-0.1.67-e2e-run-<run id>-<attempt>'
    const wrong = run(['pack', '--temp', f.temp, '--out', join(f.temp, 'artifact'), '--name', f.name.replace('linux-x64', 'macos-arm64')])
    expect(wrong.code).toBe(1)
    expect(wrong.err).toContain(nameRule)
    // Review S3-11 (c): the run id alone is refused (a re-run of the job would meet the first attempt's name).
    const noAttempt = run(['pack', '--temp', f.temp, '--out', join(f.temp, 'artifact'), '--name', f.name.replace(/-1$/, '')])
    expect(noAttempt.code).toBe(1)
    expect(noAttempt.err).toContain(nameRule)
    writeFileSync(join(f.temp, 'hr-walk-0123456789ab', 'builds', 'vA', f.app), 'changed')
    const changed = run(['pack', '--temp', f.temp, '--out', join(f.temp, 'artifact2'), '--name', f.name])
    expect(changed.code).toBe(1)
    expect(changed.err).toContain('walk-artifact: the vA app is not the one part 0 built')
  })

  // Review S2-2: what pack uploads comes from builds.json, which part 0 wrote; each path it names must lie in the run's own
  // builds folder, so "only part 0's builds are uploaded" is checked, not assumed (the bytes below are part 0's own).
  it.each([
    ['vA', 'the vA app'],
    ['U-B', 'the vB file'],
    ['launchers', 'the start files'],
    ['manifests', 'the model manifests']
  ] as const)('refuses a builds.json whose %s lies outside the run’s builds folder', (outside, what) => {
    const f = fakeRun('linux', { outside })
    const out = join(f.temp, 'artifact')
    const res = run(['pack', '--temp', f.temp, '--out', out, '--name', f.name])
    expect(res.code).toBe(1)
    expect(res.err).toContain(`walk-artifact: builds.json names ${what} outside the run's builds folder`)
    expect(existsSync(out)).toBe(false)
  })

  // T11.0b (A1): vAp's drive is checked as vA's: its app part 0's, it and its model manifests in the run's builds folder;
  // a builds.json from a part 0 that made no vAp is refused on macOS.
  it.each([
    ['a builds.json without vAp (a part 0 before P11b T11.6)', () => fakeRun('darwin', { noVap: true }), "walk-artifact: the run's builds.json names no vAp or no vAp model manifests (manifestsAp)"],
    [
      'a vAp changed since part 0',
      () => {
        const f = fakeRun('darwin')
        writeFileSync(join(f.temp, 'hr-walk-0123456789ab', 'builds', 'vAp', f.vapApp), 'changed')
        return f
      },
      'walk-artifact: the vAp app is not the one part 0 built'
    ],
    ['vAp’s app outside the run’s builds folder', () => fakeRun('darwin', { outside: 'vAp' }), "walk-artifact: builds.json names the vAp app outside the run's builds folder"],
    ['vAp’s model manifests outside the run’s builds folder', () => fakeRun('darwin', { outside: 'manifestsAp' }), "walk-artifact: builds.json names vAp's model manifests outside the run's builds folder"]
  ] as const)('macOS: refuses %s, packing nothing', (_label, make, said) => {
    const f = make()
    const out = join(f.temp, 'artifact')
    const res = run(['pack', '--temp', f.temp, '--out', out, '--name', f.name])
    expect(res.code).toBe(1)
    expect(res.err).toContain(said)
    expect(existsSync(out)).toBe(false)
  })

  // T11.R L5 (the exit code review): only the start files' folder is judged by its real path above, so a start file that
  // is a link in it would hand pack bytes from outside the run's builds folder. On macOS and Linux, where the jobs that
  // upload run, a file link to a file outside; on Windows, where a file link needs a right this box lacks (EPERM), a
  // junction, which needs none (Node's lstat calls both a link).
  it('refuses a start file that is a link, packing nothing', () => {
    const f = fakeRun('linux')
    const start = join(f.temp, 'hr-walk-0123456789ab', 'builds', 'launchers', 'READ ME FIRST.txt')
    const elsewhere = join(f.temp, 'elsewhere')
    mkdirSync(elsewhere)
    writeFileSync(join(elsewhere, 'READ ME FIRST.txt'), 'bytes from outside the run\u{2019}s builds folder\n')
    rmSync(start)
    if (process.platform === 'win32') symlinkSync(elsewhere, start, 'junction')
    else symlinkSync(join(elsewhere, 'READ ME FIRST.txt'), start, 'file')
    const out = join(f.temp, 'artifact')
    const res = run(['pack', '--temp', f.temp, '--out', out, '--name', f.name])
    expect(res.err).toContain('walk-artifact: the start file READ ME FIRST.txt is a link')
    expect(res.code).toBe(1)
    expect(existsSync(out)).toBe(false)
  })
})

describe('walk-artifact.mjs builds: vB and vAp for the box’s U-F, each with a digest line (P11b T11.6 round 4; MS-C, T6-O4)', () => {
  const build = (f: ReturnType<typeof fakeRun>, name = f.buildsName): { res: ReturnType<typeof run>; out: string } => {
    const out = join(f.temp, 'builds-out')
    return { res: run(['builds', '--temp', f.temp, '--out', out, '--name', name]), out }
  }

  // The contract is the box's: its part 0 reads the downloaded folder as `<run>\multi-in\<system>\` (readMultiInput).
  it.each(['darwin', 'linux'] as const)('%s: a folder the box part 0 reads as this system’s input (vB, vAp, the key they embed), its SHA256SUMS.txt printed, and the gate passes it', (os) => {
    const f = fakeRun(os)
    const { res, out } = build(f)
    expect(res.err).toBe('')
    expect(res.code).toBe(0)
    expect(readdirSync(out).sort()).toEqual(['SHA256SUMS.txt', 'builds.json', 'vAp', 'vB'])
    const read = readMultiInput(out, os, BOX_KEY)
    expect(read).toEqual({ input: { system: os, vB: { file: join(out, 'vB', f.vbApp), sha256: sha(Buffer.from(`stand-in vB app for ${os}\n`)) }, vAp: { file: join(out, 'vAp', f.vapApp), sha256: sha(Buffer.from(`stand-in vAp app for ${os}\n`)) } } })
    // Nothing of the run folder's paths leaves the runner: builds.json names each app by its file name only. The box key
    // (base64, `multiKey`) is taken out first: about half of all keys hold a '/' (T11.6 fix 6 found the flake).
    const written = readFileSync(join(out, 'builds.json'), 'utf8')
    expect(written).toContain(BOX_KEY)
    expect(written.split(BOX_KEY).join('<key>')).not.toMatch(/hr-walk-|[\\/]/)
    const files = ['builds.json', `vB/${f.vbApp}`, `vAp/${f.vapApp}`]
    const sums = readFileSync(join(out, 'SHA256SUMS.txt'), 'utf8').trim().split('\n')
    expect(sums.sort()).toEqual(files.map((n) => `${sha(readFileSync(join(out, ...n.split('/'))))}  ${n}`).sort())
    for (const line of sums) expect(res.out).toContain(line)
    expect(res.out).toContain('the box part 0\u{2019}s key trusted')
    expect(run(['check', out]).code).toBe(0)
  })

  it('packs the builds of a checkout without the box’s key, which the box then reads as MS NOT WALKED with the reason', () => {
    const f = fakeRun('linux', { multiKey: null })
    const { res, out } = build(f)
    expect(res.code).toBe(0)
    expect(res.out).toContain('MS NOT WALKED: no multi-key file in this checkout')
    expect(readMultiInput(out, 'linux', BOX_KEY)).toEqual({ problem: 'linux: its builds do not embed this part 0\u{2019}s key (multiKey null: that checkout had no box key)' })
  })

  it.each([
    ['a name that is not the run’s', (f: ReturnType<typeof fakeRun>) => build(f, f.buildsName.replace('vAp-0.1.65', 'vAp-0.1.64')), 'walk-artifact: the name is not walk-builds-linux-x64-vB-0.1.67-e2e-vAp-0.1.65-e2e-run-<run id>-<attempt>'],
    ['a vAp changed since part 0', (f: ReturnType<typeof fakeRun>) => (writeFileSync(join(f.temp, 'hr-walk-0123456789ab', 'builds', 'vAp', f.vapApp), 'changed'), build(f)), 'walk-artifact: the vAp app is not the one part 0 built'],
    ['a vB changed since part 0', (f: ReturnType<typeof fakeRun>) => (writeFileSync(join(f.temp, 'hr-walk-0123456789ab', 'builds', 'vB', f.vbApp), 'changed'), build(f)), 'walk-artifact: the vB app is not the one part 0 built']
  ] as const)('refuses %s, writing nothing', (_label, make, said) => {
    const f = fakeRun('linux')
    const { res, out } = make(f)
    expect(res.code).toBe(1)
    expect(res.err).toContain(said)
    expect(existsSync(out)).toBe(false)
  })

  it.each([
    ['vB', 'the vB app'],
    ['vAp', 'the vAp app']
  ] as const)('refuses a builds.json whose %s lies outside the run’s builds folder', (outside, what) => {
    const { res, out } = build(fakeRun('linux', { outside }))
    expect(res.code).toBe(1)
    expect(res.err).toContain(`walk-artifact: builds.json names ${what} outside the run's builds folder`)
    expect(existsSync(out)).toBe(false)
  })

  it('refuses the builds of a part 0 that made no vAp (before P11b T11.6)', () => {
    const { res, out } = build(fakeRun('linux', { noVap: true }))
    expect(res.code).toBe(1)
    expect(res.err).toContain("walk-artifact: the run's builds.json names no vAp or no box key line (multiKey, multi)")
    expect(existsSync(out)).toBe(false)
  })
})

describe('walk-artifact.mjs check: nothing private in what is uploaded (G-4’s note; C8, C15)', () => {
  const clean = (): string => {
    const f = fakeRun('linux')
    const out = join(f.temp, 'artifact')
    expect(run(['pack', '--temp', f.temp, '--out', out, '--name', f.name]).code).toBe(0)
    return out
  }
  const { privateKey } = generateKeyPairSync('ed25519')
  const pem = Buffer.from(privateKey.export({ format: 'pem', type: 'pkcs8' }) as string)
  const der = privateKey.export({ format: 'der', type: 'pkcs8' }) as Buffer
  const jwk = Buffer.from(JSON.stringify(privateKey.export({ format: 'jwk' })))
  /** A .tar.gz of `members` (ustar), with its two end blocks unless `end` says otherwise. */
  const tarGz = (members: Buffer[], end: 'two' | 'none' = 'two'): Buffer => gzipSync(makeUstarFile({ members, end }))
  const file = (name: string, data: Buffer = Buffer.from('x')): Buffer => ustarMember({ name }, data)

  it('passes the packed artifact', () => {
    const res = run(['check', clean()])
    expect(res.err).toBe('')
    expect(res.code).toBe(0)
    expect(res.out).toContain('walk-artifact: no private-key material, no link, nothing from a walk run folder')
  })

  it.each([
    ['a PEM private key in a file', (dir: string) => writeFileSync(join(dir, 'notes.txt'), Buffer.concat([Buffer.from('x'.repeat(70_000)), pem])), 'private-key material (PEM) in notes.txt'],
    ['a PKCS#8 DER private key in a file', (dir: string) => writeFileSync(join(dir, 'blob.bin'), Buffer.concat([Buffer.alloc(100), der])), 'private-key material (PKCS#8 DER) in blob.bin'],
    ['a JWK private key in a file', (dir: string) => writeFileSync(join(dir, 'k.json'), jwk), 'private-key material (JWK) in k.json'],
    ['a PEM private key inside a tar.gz member', (dir: string) => writeFileSync(join(dir, 'more.tar.gz'), tarGz([file('drive/x.txt', pem)])), 'private-key material (PEM) in more.tar.gz: drive/x.txt'],
    ['a key file by its name', (dir: string) => writeFileSync(join(dir, 'walk.pem'), 'public only'), 'a key file by its name: walk.pem'],
    // Review S2-2: everything the owner gets is inside the one .tar.gz, so the gate reads its members as strictly as the
    // folder: a link member (its size is 0, so no byte scan sees it), a key file's name, a member named outside the
    // tar's own folders or from a walk run folder, a tar that stops before its end blocks or goes on after a zero block
    // (a tar reader stops there, so those bytes would go unread), and a folder of the artifact named like a run folder.
    [
      'a symbolic link member inside a tar.gz',
      (dir: string) => writeFileSync(join(dir, 'more.tar.gz'), tarGz([file('drive/x.txt'), ustarMember({ name: 'drive/link', typeflag: '2', linkname: '../../SHA256SUMS.txt' }, Buffer.alloc(0))])),
      'a member that is no plain file or folder (type "2") in more.tar.gz: drive/link'
    ],
    ['a key file by its name inside a tar.gz', (dir: string) => writeFileSync(join(dir, 'more.tar.gz'), tarGz([file('drive/walk.pem', Buffer.from('public only'))])), 'a key file by its name: more.tar.gz: drive/walk.pem'],
    ['a tar.gz member with an absolute name', (dir: string) => writeFileSync(join(dir, 'more.tar.gz'), tarGz([file('/etc/x.txt')])), 'a member named outside its tar (absolute, or a .. part) in more.tar.gz: /etc/x.txt'],
    ['a tar.gz member with a .. part', (dir: string) => writeFileSync(join(dir, 'more.tar.gz'), tarGz([file('drive/../x.txt')])), 'a member named outside its tar (absolute, or a .. part) in more.tar.gz: drive/../x.txt'],
    ['a tar.gz member from a walk run folder', (dir: string) => writeFileSync(join(dir, 'more.tar.gz'), tarGz([file('drive/hr-walk-0123456789ab/x.txt')])), 'a member from a walk run folder in more.tar.gz: drive/hr-walk-0123456789ab/x.txt'],
    ['a tar.gz cut before its end blocks', (dir: string) => writeFileSync(join(dir, 'more.tar.gz'), tarGz([file('drive/x.txt')], 'none')), 'more.tar.gz holds no complete tar (it ends before its two end blocks)'],
    [
      'a tar.gz with data after its end blocks',
      (dir: string) => writeFileSync(join(dir, 'more.tar.gz'), gzipSync(Buffer.concat([makeUstarFile({ members: [file('drive/x.txt')], end: 'two' }), Buffer.from('more')]))),
      'more.tar.gz holds data after its end blocks'
    ],
    [
      'a tar.gz with a lone zero block before more members',
      (dir: string) => writeFileSync(join(dir, 'more.tar.gz'), gzipSync(Buffer.concat([file('drive/x.txt'), Buffer.alloc(512), file('drive/y.txt'), Buffer.alloc(1024)]))),
      'more.tar.gz holds a lone zero block before more members'
    ],
    [
      'a folder of the artifact named like a walk run folder',
      (dir: string) => {
        mkdirSync(join(dir, 'hr-walk-0123456789ab'))
        writeFileSync(join(dir, 'hr-walk-0123456789ab', 'x.txt'), 'x')
      },
      'an entry named like a walk run folder: hr-walk-0123456789ab'
    ]
  ] as const)('fails on %s, naming it', (_label, plant, said) => {
    const dir = clean()
    plant(dir)
    const res = run(['check', dir])
    expect(res.code).toBe(1)
    expect(res.err).toContain(said)
  })

  // Review S3-4: the DER scan's other three PKCS#8 prefixes (Ed25519's is the row above), each in a key of its own type.
  it.each([
    ['Ed448', () => generateKeyPairSync('ed448').privateKey],
    ['EC (P-256)', () => generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey],
    ['RSA', () => generateKeyPairSync('rsa', { modulusLength: 1024 }).privateKey]
  ] as const)('fails on a PKCS#8 DER %s private key in a file, naming it', (_label, make) => {
    const dir = clean()
    writeFileSync(join(dir, 'blob.bin'), Buffer.concat([Buffer.alloc(100), make().export({ format: 'der', type: 'pkcs8' }) as Buffer]))
    const res = run(['check', dir])
    expect(res.code).toBe(1)
    expect(res.err).toContain('private-key material (PKCS#8 DER) in blob.bin')
  })

  // Review S3-4: unconditional. A link to a folder: a symbolic link on macOS and Linux, where the jobs that upload run, and
  // a junction on Windows, which needs no symlink right (Node's lstat calls both a link, as the gate reads them).
  it('fails on a link in the folder', () => {
    const dir = clean()
    mkdirSync(join(dir, 'real'))
    symlinkSync(join(dir, 'real'), join(dir, 'link'), 'junction')
    const res = run(['check', dir])
    expect(res.code).toBe(1)
    expect(res.err).toContain('a link: link')
  })

  it('fails on a folder inside a walk run folder (where the walk key’s process ran)', () => {
    const dir = clean()
    const inRun = join(dir, '..', 'hr-walk-0123456789ab', 'out')
    cpSync(clean(), inRun, { recursive: true })
    const res = run(['check', inRun])
    expect(res.code).toBe(1)
    expect(res.err).toContain('lies in the walk run folder hr-walk-0123456789ab')
  })
})
