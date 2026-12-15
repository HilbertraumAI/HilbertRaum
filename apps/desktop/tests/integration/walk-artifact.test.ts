import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { copyFileSync, cpSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { makeUstarFile, ustarMember } from '../helpers/archives'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs } from '../helpers/hang-budget'
import { REPO_ROOT } from '../helpers/repo-files'

// App-update P11a T11.1b (entry decisions A3 and row 23; G-4's note of 2026-12-15): the owner's macOS and Linux test drives,
// made from a POSIX walk job's builds by scripts/release/walk-artifact.mjs and uploaded for one day. `pack` makes the
// Kit-shaped drive folder (the start files executable, the vA app, config/drive.json, no updates/) and the vB file into
// one .tar.gz (upload-artifact keeps no execute bit), with SHA256SUMS.txt, and proves from the vB file's own payload that
// it carries the start files (spike 3: the macOS apply opens the new Start HilbertRaum.command). `check` is the gate
// before the upload: the artifact is public for its day, so no private-key material, no link and nothing from a walk run
// folder (where the walk key's process ran) may be in it. The tar is read back here by a reader of this file's own.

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

/** A temp folder holding one walk run folder with part 0's builds of `os` (small stand-ins for the apps). */
function fakeRun(os: 'darwin' | 'linux', opts: { dropStart?: string } = {}): { temp: string; app: string; name: string } {
  const temp = tempRoot('walk-artifact')
  const builds = join(temp, 'hr-walk-0123456789ab', 'builds')
  mkdirSync(join(builds, 'vA'), { recursive: true })
  writeFileSync(join(temp, 'hr-walk-0123456789ab', 'hr-walk-run.json'), '{"run":"0123456789ab"}\n')
  const app = os === 'darwin' ? 'HilbertRaum-0.1.66-e2e-mac-arm64.app.zip' : 'HilbertRaum-0.1.66-e2e.AppImage'
  const vbApp = os === 'darwin' ? 'HilbertRaum-0.1.67-e2e-mac-arm64.app.zip' : 'HilbertRaum-0.1.67-e2e.AppImage'
  const appBytes = Buffer.from(`stand-in vA app for ${os}\n`)
  writeFileSync(join(builds, 'vA', app), appBytes)
  mkdirSync(join(builds, 'launchers'))
  for (const n of START_FILES) copyFileSync(join(REPO_ROOT, 'launchers', n), join(builds, 'launchers', n))
  mkdirSync(join(builds, 'model-manifests', 'chat'), { recursive: true })
  writeFileSync(join(builds, 'model-manifests', 'chat', 'one.json'), '{"id":"one"}\n')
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
  const manifest = {
    run: '0123456789ab',
    os,
    arch: os === 'darwin' ? 'arm64' : 'x64',
    vA: { version: '0.1.66-e2e', exe: join(builds, 'vA', app), sha256: sha(appBytes) },
    vB: { version: '0.1.67-e2e' },
    launchers: join(builds, 'launchers'),
    manifests: join(builds, 'model-manifests'),
    updates: { 'U-B': { file: ubFile, sha256: sha(ub) } }
  }
  writeFileSync(join(builds, 'builds.json'), JSON.stringify(manifest, null, 2))
  const name = `walk-${os === 'darwin' ? 'macos' : 'linux'}-${manifest.arch}-vA-0.1.66-e2e-vB-0.1.67-e2e-run-4242`
  return { temp, app, name }
}

describe('walk-artifact.mjs pack: the owner’s test drive and the vB file, ready to copy (A3, row 23)', () => {
  it.each(['darwin', 'linux'] as const)('%s: one .tar.gz holding the Kit-shaped vA drive (start files executable, no updates/) and the vB file, its SHA256SUMS.txt printed', (os) => {
    const f = fakeRun(os)
    const out = join(f.temp, 'artifact')
    const res = run(['pack', '--temp', f.temp, '--out', out, '--name', f.name])
    expect(res.err).toBe('')
    expect(res.code).toBe(0)
    expect(readdirSync(out).sort()).toEqual([`${f.name}.tar.gz`, 'SHA256SUMS.txt'].sort())
    const gz = readFileSync(join(out, `${f.name}.tar.gz`))
    const members = readTar(gunzipSync(gz))
    const files = members.filter((m) => m.type === '0')
    expect(files.map((m) => m.name).sort()).toEqual(
      [...START_FILES.map((n) => `test-drive/${n}`), `test-drive/${f.app}`, 'test-drive/config/drive.json', 'test-drive/model-manifests/chat/one.json', 'HilbertRaum_Update_0.1.67-e2e.hrupdate'].sort()
    )
    expect(members.some((m) => m.type === '5' && m.name.replace(/\/$/, '') === 'test-drive/models')).toBe(true)
    expect(members.some((m) => m.name.includes('updates'))).toBe(false)
    const mode = (n: string): number => members.find((m) => m.name === n)!.mode & 0o777
    expect(mode('test-drive/Start HilbertRaum.command')).toBe(0o755)
    expect(mode('test-drive/start-hilbertraum.sh')).toBe(0o755)
    expect(mode(`test-drive/${f.app}`)).toBe(os === 'linux' ? 0o755 : 0o644)
    expect(files.find((m) => m.name === 'test-drive/config/drive.json')!.data.toString()).toBe('{}')
    expect(files.find((m) => m.name === 'test-drive/Start HilbertRaum.command')!.data.equals(readFileSync(join(REPO_ROOT, 'launchers', 'Start HilbertRaum.command')))).toBe(true)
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
    const wrong = run(['pack', '--temp', f.temp, '--out', join(f.temp, 'artifact'), '--name', f.name.replace('linux-x64', 'macos-arm64')])
    expect(wrong.code).toBe(1)
    expect(wrong.err).toContain('walk-artifact: the name is not walk-linux-x64-vA-0.1.66-e2e-vB-0.1.67-e2e-run-<run id>')
    writeFileSync(join(f.temp, 'hr-walk-0123456789ab', 'builds', 'vA', f.app), 'changed')
    const changed = run(['pack', '--temp', f.temp, '--out', join(f.temp, 'artifact2'), '--name', f.name])
    expect(changed.code).toBe(1)
    expect(changed.err).toContain('walk-artifact: the vA app is not the one part 0 built')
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
    ['a PEM private key inside a tar.gz member', (dir: string) => writeFileSync(join(dir, 'more.tar.gz'), gzipSync(makeUstarFile({ members: [ustarMember({ name: 'drive/x.txt' }, pem)] }))), 'private-key material (PEM) in more.tar.gz: drive/x.txt'],
    ['a key file by its name', (dir: string) => writeFileSync(join(dir, 'walk.pem'), 'public only'), 'a key file by its name: walk.pem']
  ] as const)('fails on %s, naming it', (_label, plant, said) => {
    const dir = clean()
    plant(dir)
    const res = run(['check', dir])
    expect(res.code).toBe(1)
    expect(res.err).toContain(said)
  })

  it('fails on a link and on a folder inside a walk run folder (where the walk key’s process ran)', () => {
    const dir = clean()
    let linked = true
    try {
      symlinkSync(join(dir, 'SHA256SUMS.txt'), join(dir, 'link.txt'))
    } catch {
      linked = false // Windows without the symlink right: the link half is the POSIX jobs'
    }
    if (linked) {
      const res = run(['check', dir])
      expect(res.code).toBe(1)
      expect(res.err).toContain('a link: link.txt')
    }
    const inRun = join(dir, '..', 'hr-walk-0123456789ab', 'out')
    cpSync(clean(), inRun, { recursive: true })
    const res = run(['check', inRun])
    expect(res.code).toBe(1)
    expect(res.err).toContain('lies in the walk run folder hr-walk-0123456789ab')
  })
})
