import { describe, it, expect, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, delimiter, join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildPolicyJson } from '../../src/main/services/drive'
import { engineFamilyHasHostBuild, hostRuntimeArch, hostRuntimeOs } from '../../src/main/services/runtime-download'
import { REPO_ROOT, modelManifestDocs, repoText } from '../helpers/repo-files'
import { SCRIPT_LEGS, downloadEnv, extractScriptArray, isolatedScripts, outputOf, scriptRoot, type RunOptions } from '../helpers/script-legs'
import { sha256, writeDriveFile } from '../helpers/manifest-fixtures'
import { testBudgetMs } from '../helpers/hang-budget'

// What prepare-drive and build-commercial-drive hand their child scripts, in which order, and where they stop (#769).
// Every pipeline is a dry run on a `scriptRoot()` (a space and a `[` in its name, #767) seeded with committed manifests and
// the committed runtime pin, so the children read no repo file and nothing is downloaded. A pipeline still costs a second
// or two on PowerShell and Linux and ~25 s on Git Bash, hence a file of its own: vitest shards by file.

const HEAVY_MS = testBudgetMs(240_000)
vi.setConfig({ testTimeout: testBudgetMs(300_000) })

// The canonical gate the builders run last (#233); `npm run build` writes it. Without it the gate half of a row is skipped.
const GATE_TOOL = join(REPO_ROOT, 'apps', 'desktop', 'out', 'tools', 'assert-commercial-drive.mjs')
const gateBuilt = existsSync(GATE_TOOL)

const APP_VERSION = (JSON.parse(repoText('apps', 'desktop', 'package.json')) as { version: string }).version
const MANIFEST_DOCS = modelManifestDocs()
const DEFAULT_IDS = extractScriptArray(repoText('scripts', 'prepare-drive.ps1'), '$DefaultModelIds = @(')
const approved = (doc: Record<string, unknown>): boolean =>
  (doc.license_review as { status?: string } | undefined)?.status === 'approved'
/** What every Kit's policy adds to the DIY posture (the F-8 golden's `writers.kit`, U1 (b)). */
const F8_KIT = (
  JSON.parse(repoText('apps', 'desktop', 'tests', 'fixtures', 'readers', 'f8-policy', 'vectors.json')) as {
    writers: { kit: { updates: Record<string, unknown> } }
  }
).writers.kit
/** The policy.json bytes each twin wrote with no posture flag and with the dev flag before the update keys existed (R1-4). */
const POLICY_BYTES = JSON.parse(repoText('apps', 'desktop', 'tests', 'fixtures', 'prepare-drive-policy-bytes.json')) as Record<
  'ps1' | 'sh',
  Record<'diy' | 'dev', string>
>
/** A Kit's support end five years ahead (W-17): every run without the verify-only flag needs one, a dry run too (T3.3b). */
const SUPPORT_YEAR = new Date().getUTCFullYear() + 5
const SUPPORT_END = `${SUPPORT_YEAR}-06`
/** A committed model outside the default set: --with-assets must leave it alone. */
const OTHER_ID = String(MANIFEST_DOCS.find((d) => !DEFAULT_IDS.includes(String(d.doc.id)) && d.doc.download)!.doc.id)
/** One model of the Kit's bundled set (#766), so the builder's step 2 plans a fetch and passes. */
const BUNDLED_ID = String(MANIFEST_DOCS.find((d) => d.doc.bundled_on_preconfigured_drive === true && approved(d.doc))!.doc.id)

/** Copies committed manifests, each in its own folder, and the runtime pin onto `root`. */
function seed(root: string, ids: string[], edit: (id: string, text: string) => string = (_id, text) => text): void {
  for (const id of ids) {
    const doc = MANIFEST_DOCS.find((d) => d.doc.id === id)
    if (!doc) throw new Error(`no committed manifest for ${id}`)
    const rel = relative(join(REPO_ROOT, 'model-manifests'), doc.path).split(sep).join('/')
    writeDriveFile(root, `model-manifests/${rel}`, edit(id, doc.text))
  }
  writeDriveFile(root, 'model-manifests/runtime-sources.yaml', repoText('model-manifests', 'runtime-sources.yaml'))
}

/** The note prepare-drive's whisper.cpp step prints on a computer the pin lists no build for, and its failure line (T5.14). */
const WHISPER_NOTE = 'whisper.cpp runtime not provisioned (runtime-sources.yaml lists no whisper.cpp build for this computer)'
const WHISPER_FAILED = 'fetch-runtime (whisper.cpp) failed.'
/** Whether the committed pin lists a whisper.cpp build for this computer, as the app reads it. */
const WHISPER_FOR_HOST = engineFamilyHasHostBuild(join(REPO_ROOT, 'model-manifests'), 'whisper_cpp')

/** One whisper.cpp build in the pin's spelling, for this computer's processor; with no `sha256` the fetch scripts refuse it. */
function whisperBuild(o: { os: string; sha256?: string; url?: string }): string {
  return [
    `    - os: ${o.os}`,
    `      arch: ${hostRuntimeArch()}`,
    '      backend: cpu',
    `      url: ${o.url ?? 'https://example.invalid/whisper-cli.tar.gz'}`,
    ...(o.sha256 === undefined ? [] : [`      sha256: ${o.sha256}`]),
    `      extract_to: runtime/whisper.cpp/${o.os}`,
    ''
  ].join('\n')
}

/** The committed runtime pin with the builds of its whisper_cpp block replaced by `builds`. */
function withWhisperBuilds(builds: string): string {
  const yaml = repoText('model-manifests', 'runtime-sources.yaml')
  const start = yaml.indexOf('\nwhisper_cpp:\n') + 1
  const end = yaml.indexOf('\n\n', start)
  if (start === 0 || end < 0) throw new Error('the committed pin has no whisper_cpp block')
  return `${yaml.slice(0, start)}whisper_cpp:\n  version: v1.8.6\n  builds:\n${builds}${yaml.slice(end + 1)}`
}

/** A `file://` source holding `content`, outside the drive root (curl reads a `[` in a URL as a glob). */
function sourceFile(content: string): string {
  const file = join(mkdtempSync(join(tmpdir(), 'hilbertraum-orch-src-')), 'whisper-cli.tar.gz')
  writeFileSync(file, content)
  return file
}

/**
 * A drive whose five default models, llama.cpp build and OCR file are present and current, so a --with-assets run that
 * is no dry run downloads one thing: the whisper.cpp build at `whisperUrl`, pinned to a sha256 its bytes do not have.
 * Keys in the order the scripts' flat parsers read.
 */
function offlineDrive(whisperUrl: string): string {
  const root = scriptRoot('orch-whisper-download-')
  const os = hostRuntimeOs()
  const arch = hostRuntimeArch()
  for (const id of DEFAULT_IDS) {
    const local = `models/chat/${id}.gguf`
    const sha = writeDriveFile(root, local, `${id} weight bytes`)
    const manifest = [
      `id: ${id}`,
      `display_name: ${id}`,
      'family: t',
      'role: chat',
      'format: gguf',
      'runtime: llama_cpp',
      'license: test',
      'size_on_disk_gb: 0.000001',
      'recommended_min_ram_gb: 1',
      'recommended_ram_gb: 1',
      'recommended_context_tokens: 2048',
      `local_path: ${local}`,
      `sha256: ${sha}`,
      'license_review:',
      '  status: approved',
      '  reviewed_by: test',
      "  reviewed_at: '2026-11-29'",
      '  notes: test fixture',
      'download:',
      `  url: https://example.invalid/${id}.gguf`,
      `  sha256: ${sha}`,
      ''
    ]
    writeDriveFile(root, `model-manifests/chat/${id}.yaml`, manifest.join('\n'))
  }
  const exe = os === 'win' ? '.exe' : ''
  writeDriveFile(root, `runtime/llama.cpp/${os}/llama-server${exe}`, 'llama-server bytes')
  writeDriveFile(root, `runtime/llama.cpp/${os}/.hilbertraum-runtime.json`, JSON.stringify({ version: 'b9585', backend: 'cpu', os, arch }))
  const ocr = writeDriveFile(root, 'ocr/deu.traineddata.gz', 'ocr bytes')
  const pin = [
    'llama_cpp:',
    '  version: b9585',
    '  builds:',
    `    - os: ${os}`,
    `      arch: ${arch}`,
    '      backend: cpu',
    '      url: https://example.invalid/llama-server.zip',
    `      sha256: ${sha256('llama archive')}`,
    `      extract_to: runtime/llama.cpp/${os}`,
    'whisper_cpp:',
    '  version: v1.8.6',
    '  builds:',
    whisperBuild({ os, url: whisperUrl, sha256: sha256('the pinned whisper archive') }),
    'ocr:',
    '  version: test',
    '  files:',
    '    - lang: deu',
    '      url: https://example.invalid/deu.traineddata.gz',
    `      sha256: ${ocr}`,
    '      dest: ocr/deu.traineddata.gz',
    ''
  ]
  writeDriveFile(root, 'model-manifests/runtime-sources.yaml', pin.join('\n'))
  return root
}

/** Reopens the first default model's license review. */
function pendingFirst(id: string, text: string): string {
  if (id !== DEFAULT_IDS[0]) return text
  const pending = text.replace(/^(\s+status:\s*)approved\b/m, '$1pending')
  if (pending === text) throw new Error(`${id}: no approved review to reopen`)
  return pending
}

for (const leg of SCRIPT_LEGS) {
  describe.skipIf(leg.skip)(`prepare-drive — ${leg.name}`, () => {
    const preparer = `prepare-drive.${leg.ext}`
    const f = leg.flag

    it('a dry run on a fresh path creates nothing', () => {
      const parent = scriptRoot('orch-dry-')
      const r = leg.run(preparer, [f('Target'), join(parent, 'drive'), f('DryRun')])
      expect(r.status, outputOf(r)).toBe(0)
      expect(outputOf(r)).toContain('dry run')
      expect(readdirSync(parent)).toEqual([])
    })

    it('the dev flag writes the developer policy, buildPolicyJson({ dev: true })', () => {
      const root = scriptRoot('orch-dev-')
      const r = leg.run(preparer, [f('Target'), root, f('Dev')])
      expect(r.status, outputOf(r)).toBe(0)
      expect(JSON.parse(readFileSync(join(root, 'config', 'policy.json'), 'utf8'))).toEqual(buildPolicyJson({ dev: true }))
    })

    // F-8, U1 (b): the Kit switch adds exactly the Kit's updates block, whatever the posture (O-15); without it no posture
    // writes one, so a DIY drive's policy.json is the one it was before the key existed. Only the Kit builders pass the
    // switch (script-drift.test.ts).
    it.each<[string, string[], { dev?: boolean; kit?: boolean }]>([
      ['no posture flag writes the DIY policy, buildPolicyJson(), with no updates block', [], {}],
      ['the Kit flag writes buildPolicyJson({ kit: true }): the DIY policy plus the Kit block', ['Kit'], { kit: true }],
      ['the dev and Kit flags together write buildPolicyJson({ dev: true, kit: true })', ['Dev', 'Kit'], { dev: true, kit: true }]
    ])('%s', (_title, flags, posture) => {
      const root = scriptRoot('orch-kit-')
      const r = leg.run(preparer, [f('Target'), root, ...flags.map(f)])
      expect(r.status, outputOf(r)).toBe(0)
      const written = JSON.parse(readFileSync(join(root, 'config', 'policy.json'), 'utf8')) as Record<string, unknown>
      expect(written).toStrictEqual(buildPolicyJson(posture))
      expect('updates' in written).toBe(posture.kit === true)
      if (posture.kit) expect(written.updates).toStrictEqual(F8_KIT.updates)
    })

    // F-8 (the T3.1 review, R1-4): without the Kit switch each twin writes the very bytes it wrote before the update keys
    // existed (tests/fixtures/prepare-drive-policy-bytes.json, from the twins of 7c969583). The parsed-JSON rows above
    // cannot see a change of whitespace, key order or the final newline; this one can.
    it.each<[string, string[], 'diy' | 'dev']>([
      ['no posture flag writes the DIY policy.json byte for byte as before the update keys', [], 'diy'],
      ['the dev flag writes the dev policy.json byte for byte as before the update keys', ['Dev'], 'dev']
    ])('%s', (_title, flags, posture) => {
      const root = scriptRoot('orch-bytes-')
      const r = leg.run(preparer, [f('Target'), root, ...flags.map(f)])
      expect(r.status, outputOf(r)).toBe(0)
      // latin1 gives one character per byte, so this is a byte compare whose failure diffs as text.
      const written = readFileSync(join(root, 'config', 'policy.json')).toString('latin1')
      expect(written).toBe(Buffer.from(POLICY_BYTES[leg.ext][posture], 'utf8').toString('latin1'))
    })

    // M22: the .ps1 writes its config through .NET, which resolves a relative path against the PROCESS directory, and that
    // does not follow Set-Location. So the defect shows only from a shell whose location moved; the files tell, not the exit.
    // The command first sets 5.1's own module path, as SCRIPT_LEGS does for a -File run (a CI runner exports PowerShell 7's).
    it('a relative target lands under the shell location, config included (M22)', () => {
      const location = scriptRoot('orch-rel-')
      const elsewhere = mkdtempSync(join(tmpdir(), 'hilbertraum-orch-cwd-'))
      const modules = [
        join(process.env.ProgramFiles ?? 'C:\\Program Files', 'WindowsPowerShell', 'Modules'),
        join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'Modules')
      ].join(';')
      const r =
        leg.ext === 'ps1'
          ? spawnSync(
              'powershell.exe',
              [
                '-NoProfile',
                '-NonInteractive',
                '-ExecutionPolicy',
                'Bypass',
                '-Command',
                `$env:PSModulePath = '${modules}'; Set-Location -LiteralPath '${location}'; ` +
                  `& '${join(REPO_ROOT, 'scripts', preparer)}' -Target rel-drive`
              ],
              { encoding: 'utf8', cwd: elsewhere, windowsHide: true, timeout: testBudgetMs(60_000) }
            )
          : leg.run(preparer, [f('Target'), 'rel-drive'], { cwd: location })
      for (const rel of ['workspace', 'model-manifests/runtime-sources.yaml', 'config/drive.json', 'config/policy.json']) {
        expect(existsSync(join(location, 'rel-drive', ...rel.split('/'))), `${rel}\n${outputOf(r)}`).toBe(true)
      }
      expect(readdirSync(elsewhere)).toEqual([])
    })

    // F-05: the OCR files were once fetched by the builder only. The other model must stay out: one call per default id.
    it('--with-assets --dry-run fetches each default model by id, then llama.cpp, whisper.cpp and the OCR files (F-05)', () => {
      const root = scriptRoot('orch-assets-')
      seed(root, [...DEFAULT_IDS, OTHER_ID], pendingFirst)
      const r = leg.run(preparer, [f('Target'), root, f('WithAssets'), f('DryRun'), f('AcceptLicense')], { timeoutMs: HEAVY_MS })
      const out = outputOf(r)
      expect(r.status, out).toBe(0)
      // The license flag reached fetch-models: the reopened review is accepted, not blocked.
      expect(out).toContain(`note   ${DEFAULT_IDS[0]}:`)
      expect(out).not.toContain(`fetch  ${OTHER_ID}`)
      // stdout alone keeps the order: the .sh twins print their notes on stderr.
      const lines = r.stdout.replace(/\\/g, '/').split(/\r?\n/)
      const lineOf = (what: string, test: (line: string) => boolean): number => {
        const i = lines.findIndex(test)
        expect(i, `${what}\n${out}`).toBeGreaterThanOrEqual(0)
        return i
      }
      const order = [
        ...DEFAULT_IDS.map((id) => lineOf(`fetch ${id}`, (l) => l.trim().startsWith(`fetch  ${id}`))),
        lineOf('the llama.cpp build', (l) => /into:.*\/runtime\/llama\.cpp\//.test(l)),
        // T5.14: the pin lists a whisper.cpp build for Windows x64, macOS arm64 and Linux x64. A host it lists fetches its
        // build; only another host (an Intel Mac, Linux arm64) gets the note.
        WHISPER_FOR_HOST
          ? lineOf('the whisper.cpp build', (l) => /into:.*\/runtime\/whisper\.cpp\//.test(l))
          : lineOf('the whisper.cpp note', (l) => l.includes(WHISPER_NOTE)),
        lineOf('the OCR files', (l) => l.includes('Fetch OCR language files'))
      ]
      expect(order).toEqual([...order].sort((a, b) => a - b))
      for (const dir of ['models', 'runtime', 'ocr']) expect(existsSync(join(root, dir)), dir).toBe(false)
    })

    // T5.14 (the sheet's table 1, row 10): the whisper.cpp step tolerates exactly one miss, a pin with no build for this
    // computer, which is a note; the run goes on to the OCR files, as before.
    it('a computer the pin lists no whisper.cpp build for gets the note, and the run goes on to the OCR files (T5.14)', () => {
      const root = scriptRoot('orch-whisper-none-')
      seed(root, DEFAULT_IDS)
      writeDriveFile(root, 'model-manifests/runtime-sources.yaml', withWhisperBuilds(whisperBuild({ os: 'plan9', sha256: 'a'.repeat(64) })))
      const r = leg.run(preparer, [f('Target'), root, f('WithAssets'), f('DryRun'), f('AcceptLicense')], { timeoutMs: HEAVY_MS })
      const out = outputOf(r)
      expect(r.status, out).toBe(0)
      expect(out).toContain(`No runtime build for os=${hostRuntimeOs()}`)
      expect(out).toContain(WHISPER_NOTE)
      expect(out).not.toContain(WHISPER_FAILED)
      const lines = r.stdout.split(/\r?\n/)
      expect(lines.findIndex((l) => l.includes(WHISPER_NOTE)), out).toBeLessThan(lines.findIndex((l) => l.includes('Fetch OCR language files')))
    })

    // T5.14: anything else ends the run as a failed llama.cpp fetch does. The note once swallowed every failure ("no
    // prebuilt build for this host"), which a project-hosted build turns into a lie: a download whose bytes are not the
    // pin's, and a build the fetch script refuses with the exit "no build" has too (2). The download row really downloads,
    // offline (a `file://` source, a dead proxy), from a scripts copy with no repo catalog beside it; the drive's models,
    // llama.cpp and OCR files are present and current, so whisper.cpp is the one thing it fetches.
    it.each<[string, string, () => { root: string; args: string[]; opts: RunOptions }]>([
      [
        'a whisper.cpp build the fetch script refuses (no sha256: exit 2, as for no build)',
        "is missing 'sha256'",
        () => {
          const root = scriptRoot('orch-whisper-refused-')
          seed(root, DEFAULT_IDS)
          writeDriveFile(root, 'model-manifests/runtime-sources.yaml', withWhisperBuilds(whisperBuild({ os: hostRuntimeOs() })))
          return { root, args: [f('DryRun'), f('AcceptLicense')], opts: { timeoutMs: HEAVY_MS } }
        }
      ],
      [
        'a whisper.cpp download whose bytes are not the pin (exit 1)',
        'archive checksum mismatch',
        () => {
          const root = offlineDrive(pathToFileURL(sourceFile('not the pinned archive')).href)
          return { root, args: [], opts: { timeoutMs: HEAVY_MS, scriptsDir: isolatedScripts(), env: downloadEnv() } }
        }
      ]
    ])('%s fails the run: "fetch-runtime (whisper.cpp) failed.", exit 1, before the OCR files (T5.14)', (_title, cause, make) => {
      const { root, args, opts } = make()
      const r = leg.run(preparer, [f('Target'), root, f('WithAssets'), ...args], opts)
      const out = outputOf(r)
      expect(r.status, out).toBe(1)
      expect(out, 'the whisper.cpp fetch failed for the reason this row sets up').toContain(cause)
      expect(out).toContain(WHISPER_FAILED)
      expect(out).not.toContain(WHISPER_NOTE)
      expect(out).not.toContain('Fetch OCR language files')
    })

    it('a default model whose review is pending stops the run before any runtime: "fetch-models failed.", exit 1', () => {
      const root = scriptRoot('orch-pending-')
      seed(root, DEFAULT_IDS, pendingFirst)
      const r = leg.run(preparer, [f('Target'), root, f('WithAssets'), f('DryRun')], { timeoutMs: HEAVY_MS })
      const out = outputOf(r)
      expect(r.status, out).toBe(1)
      expect(out).toContain(`BLOCK  ${DEFAULT_IDS[0]}`)
      expect(out).toContain('fetch-models failed.')
      expect(out).not.toMatch(/Fetch (runtime|OCR)/)
    })
  })

  describe.skipIf(leg.skip)(`build-commercial-drive dry pipeline — ${leg.name}`, () => {
    const builder = `build-commercial-drive.${leg.ext}`
    const f = leg.flag
    const step = (n: number): RegExp => new RegExp(`^\\[${n}\\] `, 'm')
    /** A Kit target holding the committed runtime pin and one bundled model, so steps 1-3 stay small. */
    function kitTarget(prefix: string): string {
      const root = scriptRoot(prefix)
      seed(root, [BUNDLED_ID])
      return root
    }
    const dry = (root: string, extra: string[], supportEnd: string[] = [f('SupportEnd'), SUPPORT_END]) =>
      leg.run(builder, [f('Target'), root, f('DryRun'), ...supportEnd, ...extra], { timeoutMs: HEAVY_MS })

    // A dry run's verdict on a drive with no app is NOT SELLABLE (exit 1); what matters is that the run got there.
    it('skipping the package step still reaches the final check [7], with no missing-app notice', () => {
      const r = dry(kitTarget('orch-skip-'), [f('SkipPackage')])
      const out = outputOf(r)
      expect(r.status, out).toBe(1)
      expect(out).toMatch(step(7))
      expect(out).toContain(`${f('SkipPackage')} set: skipping packaging`)
      expect(out).not.toContain(`No ${f('AppArtifact')} supplied`)
    })

    // The artifact was checked only at step 4, after steps 1-3 had downloaded every weight and runtime.
    it('a missing app artifact is refused before step 1', () => {
      const artifact = join(mkdtempSync(join(tmpdir(), 'hilbertraum-orch-art-')), 'gone', `HilbertRaum-${APP_VERSION}-portable.exe`)
      const r = dry(kitTarget('orch-missing-'), [f('AppArtifact'), artifact])
      const out = outputOf(r)
      expect(r.status, out).toBe(1)
      expect(out).toContain(`AppArtifact not found: ${artifact}`)
      expect(out).not.toMatch(step(1))
    })

    // The control of script-execution's refusal row: the incoming build's own name at the root is where it is copied to.
    // Two platforms' artifacts in each twin's documented spelling: a comma list in the .ps1, which it did not split (under
    // -File the list arrived as one path), a repeated flag in the .sh.
    it('artifacts for two platforms, one already at the root under its own name, are each copied at step 4', () => {
      const root = kitTarget('orch-same-')
      const name = `HilbertRaum-${APP_VERSION}-portable.exe`
      writeFileSync(join(root, name), 'old')
      const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-orch-art-'))
      const artifacts = [join(dir, name), join(dir, `HilbertRaum-${APP_VERSION}-mac-arm64.app.zip`)]
      for (const a of artifacts) writeFileSync(a, 'new')
      const flags = leg.ext === 'ps1' ? [f('AppArtifact'), artifacts.join(',')] : artifacts.flatMap((a) => [f('AppArtifact'), a])
      const out = outputOf(dry(root, [...flags, f('Platforms'), 'win-x64,mac-arm64']))
      expect(out).not.toContain('Refusing to proceed')
      expect(out).toMatch(step(4))
      for (const a of artifacts) expect(out).toContain(`copy ${a} -> `)
    })

    // The comma split above must not break one artifact whose own path holds a comma (a "v0.1.64, signed" folder).
    it.runIf(leg.ext === 'ps1')('one artifact whose path holds a comma is copied whole', () => {
      const dir = join(mkdtempSync(join(tmpdir(), 'hilbertraum-orch-art-')), 'v1, signed')
      mkdirSync(dir)
      const artifact = join(dir, `HilbertRaum-${APP_VERSION}-portable.exe`)
      writeFileSync(artifact, 'new')
      const out = outputOf(dry(kitTarget('orch-comma-'), [f('AppArtifact'), artifact]))
      expect(out).not.toContain('AppArtifact not found')
      expect(out).toContain(`copy ${artifact} -> `)
    })

    // 10.12 (app-update wave T2.10, W-62 (b), sheet decision 8): the builder's step 2 and the canonical gate judge a Kit
    // target holding a manifest its own app cannot use alike. Step 2 skips it with one line and counts it, the gate names
    // the same file, and neither counts its weight as bundled. (The verify-only rows of script-execution.test.ts hold
    // verify-models --kit and the gate to the same refusal on a drive whose weights are there.)
    const newerCopyOf = (text: string, id: string): string => `${text.replace(/^id: .*$/m, `id: ${id}`)}min_app_version: 99999.0.0\n`
    const gate = (root: string) =>
      spawnSync(process.execPath, [GATE_TOOL, '--target', root, '--platforms', 'win-x64', '--app-version', APP_VERSION], {
        encoding: 'utf8',
        timeout: testBudgetMs(60_000)
      })

    it('a bundled manifest for a newer HilbertRaum beside the bundled one: step 2 skips and counts it, the gate names the same file', () => {
      const root = kitTarget('orch-newer-')
      const doc = MANIFEST_DOCS.find((d) => d.doc.id === BUNDLED_ID)!
      writeDriveFile(root, 'model-manifests/chat/newer-copy.yaml', newerCopyOf(doc.text, 'newer-copy'))
      const out = outputOf(dry(root, []))
      expect(out).toContain('SKIP   newer-copy: needs a newer HilbertRaum (min_app_version 99999.0.0')
      expect(out).toContain(`fetch  ${BUNDLED_ID}`)
      expect(out).toContain('| for a newer HilbertRaum 1')
      expect(out).not.toContain('fetch  newer-copy')
      expect(out).toMatch(step(7))
      if (gateBuilt) expect(out).toMatch(/model manifest for a newer HilbertRaum: .*newer-copy\.yaml/)
    })

    it('the only bundled manifest needs a newer HilbertRaum: step 2 counts nothing bundled and stops the run, as the gate counts nothing', () => {
      const root = scriptRoot('orch-only-newer-')
      seed(root, [BUNDLED_ID], (id, text) => newerCopyOf(text, id))
      const r = dry(root, [])
      const out = outputOf(r)
      expect(r.status, out).toBe(1)
      expect(out).toContain(`SKIP   ${BUNDLED_ID}: needs a newer HilbertRaum`)
      expect(out).toContain('No bundled model (bundled_on_preconfigured_drive: true) with a download block')
      expect(out).not.toMatch(step(3))
      if (gateBuilt) {
        const g = gate(root)
        expect(g.status, outputOf(g)).toBe(1)
        expect(g.stdout).toContain('no bundled model (bundled_on_preconfigured_drive: true)')
        const file = basename(MANIFEST_DOCS.find((d) => d.doc.id === BUNDLED_ID)!.path)
        expect(g.stdout).toMatch(new RegExp(`model manifest for a newer HilbertRaum: .*${file.replace(/\./g, '\\.')}`))
      }
    })

    // #339 P8-4, a copyleft duty: no kiwix-tools binary reaches a Kit without its corresponding source.
    it('a kiwix source dir without the archives is refused before any kiwix-tools fetch (exit 1)', () => {
      const r = dry(kitTarget('orch-kiwix-'), [f('KiwixSourceDir'), mkdtempSync(join(tmpdir(), 'hilbertraum-orch-kiwix-'))])
      const out = outputOf(r)
      expect(r.status, out).toBe(1)
      expect(out).toContain('missing source archive')
      expect(out).toContain('refusing to fetch kiwix-tools binaries without their source')
      expect(out.replace(/\\/g, '/')).not.toMatch(/into:.*\/runtime\/kiwix-tools\//)
      expect(out).not.toMatch(step(4))
    })

    // App-update W-17, W-20 (T3.3b): a Kit's support end is required and checked before step 1, a dry run included (a
    // rehearsal fails where the run would), and echoed in words; the build's last writes are the stamp, then the release
    // record, un-numbered between step 6 and the final check. A dry run plans both and writes neither.
    it('the support end is echoed before step 1, and the dry run plans the stamp, then the record, between [6] and [7]', () => {
      const root = kitTarget('orch-record-')
      const r = dry(root, [f('SkipPackage')])
      const out = outputOf(r)
      expect(r.status, out).toBe(1) // NOT SELLABLE: a dry target holds no app
      const lines = r.stdout.split(/\r?\n/)
      const lineOf = (what: string, test: (line: string) => boolean): number => {
        const i = lines.findIndex(test)
        expect(i, `${what}\n${out}`).toBeGreaterThanOrEqual(0)
        return i
      }
      const order = [
        lineOf('the echo', (l) => l.trim() === `kit-support.txt: support ends June ${SUPPORT_YEAR} (${SUPPORT_END})`),
        lineOf('[1]', (l) => l.startsWith('[1] ')),
        lineOf('[6]', (l) => l.startsWith('[6] ')),
        lineOf('the stamp', (l) => l.trim() === `would write config/kit-support.txt: ${SUPPORT_END}`),
        lineOf('the record', (l) => l.trim() === 'would write config/drive-release.json'),
        lineOf('[7]', (l) => l.startsWith('[7] '))
      ]
      expect(order).toEqual([...order].sort((a, b) => a - b))
      for (const name of ['kit-support.txt', 'drive-release.json']) expect(existsSync(join(root, 'config', name)), name).toBe(false)
    })

    const notAMonth = 'kit-support.txt: the support end must be a month as YYYY-MM'
    it.each<[string, string[], string]>([
      ['no support end', [], `${f('SupportEnd')} <YYYY-MM> is required: the month this Kit's support ends`],
      ['month 13', [f('SupportEnd'), `${SUPPORT_YEAR}-13`], notAMonth],
      ['a two-digit year', [f('SupportEnd'), '31-12'], notAMonth],
      ['a trailing space', [f('SupportEnd'), `${SUPPORT_END} `], notAMonth],
      ['a past month', [f('SupportEnd'), '2020-01'], 'kit-support.txt: the support end 2020-01 is before this month']
    ])('%s: refused before step 1 with exit 2', (_title, supportEnd, line) => {
      const r = dry(kitTarget('orch-support-'), [], supportEnd)
      const out = outputOf(r)
      expect(r.status, out).toBe(2)
      expect(out).toContain(line)
      expect(out).not.toMatch(step(1))
    })

    it.each<[string, string[]]>([
      ['without a support end', []],
      ['with one, which it ignores', [f('SupportEnd'), SUPPORT_END]]
    ])('the verify-only flag %s writes neither file and reaches the final check [7]', (title, supportEnd) => {
      const root = kitTarget('orch-verify-')
      const r = leg.run(builder, [f('Target'), root, f('VerifyOnly'), ...supportEnd], { timeoutMs: HEAVY_MS })
      const out = outputOf(r)
      expect(r.status, out).toBe(1) // NOT SELLABLE: an empty target
      expect(out).toMatch(step(7))
      expect(out).not.toMatch(step(1))
      expect(out).not.toContain('is required')
      if (supportEnd.length > 0) expect(out).toContain(`(verify only -- ${f('SupportEnd')} ignored: nothing is written)`)
      else expect(out).not.toContain(`${f('SupportEnd')} ignored`)
      for (const name of ['kit-support.txt', 'drive-release.json']) expect(existsSync(join(root, 'config', name)), `${title}: ${name}`).toBe(false)
    })

    // Written once per Kit (W-17, record §8.4): a stamp of another month is refused before any download; unsold stock is
    // re-stamped by deleting the file on purpose. The same month is kept, so a re-run goes on.
    it('a target whose stamp holds another month is refused before step 1 (exit 1), naming both months', () => {
      const root = kitTarget('orch-stamp-other-')
      const other = `${SUPPORT_YEAR + 1}-11`
      writeDriveFile(root, 'config/kit-support.txt', `${other}\n`)
      const r = dry(root, [])
      const out = outputOf(r)
      expect(r.status, out).toBe(1)
      expect(out).toContain(`kit-support.txt: this drive's support end is already ${other}; refusing to change it to ${SUPPORT_END}.`)
      expect(out).not.toMatch(step(1))
      expect(readFileSync(join(root, 'config', 'kit-support.txt'), 'latin1')).toBe(`${other}\n`)
    })

    it('a target whose stamp holds the same month goes on to the final check, and the echo says so', () => {
      const root = kitTarget('orch-stamp-same-')
      writeDriveFile(root, 'config/kit-support.txt', `${SUPPORT_END}\n`)
      const r = dry(root, [f('SkipPackage')])
      const out = outputOf(r)
      expect(out).toContain(`kit-support.txt: support ends June ${SUPPORT_YEAR} (${SUPPORT_END}, already on this drive)`)
      expect(out).toMatch(step(7))
    })
  })
}

// release.yml runs this on a tag build and appends its output to the release notes. The sh leg only, as the workflow does.
const shLeg = SCRIPT_LEGS.find((l) => l.ext === 'sh')!

describe.skipIf(shLeg.skip)('release-issues-section.sh against a stub gh (#769)', () => {
  // What gh's own -q filters would print, unsorted and with repeats: sha1 -> PR 10, sha2 -> PRs 9 and 10, sha3 -> PR 11.
  // PRs 10 and 11 both close issue 100.
  const stubDir = mkdtempSync(join(tmpdir(), 'hilbertraum-orch-gh-'))
  writeFileSync(
    join(stubDir, 'gh'),
    [
      '#!/bin/sh',
      'case "$1 $2" in',
      '  "release view") [ -n "${GH_STUB_PREV:-}" ] || exit 1; echo "$GH_STUB_PREV" ;;',
      "  \"api --paginate\") printf 'sha1\\nsha2\\nsha3\\n' ;;",
      '  "api repos/"*)',
      '    case "$2" in',
      '      */sha1/pulls) [ "${GH_STUB_FAIL:-}" != sha1 ] || exit 1; echo 10 ;;',
      "      */sha2/pulls) printf '9\\n10\\n' ;;",
      '      */sha3/pulls) [ "${GH_STUB_FAIL:-}" != sha3 ] || exit 1; echo 11 ;;',
      '    esac ;;',
      '  "api graphql")',
      '    for a in "$@"; do',
      '      case "$a" in',
      "        pr=9) [ \"${GH_STUB_FAIL:-}\" != pr9 ] || exit 1; printf '99\\tNine\\n' ;;",
      "        pr=10) printf '100\\tTen\\n' ;;",
      "        pr=11) printf '100\\tTen\\n101\\tEleven\\n' ;;",
      '      esac',
      '    done ;;',
      '  *) echo "unexpected gh call: $*" >&2; exit 9 ;;',
      'esac',
      ''
    ].join('\n'),
    { mode: 0o755 }
  )
  const section = (env: NodeJS.ProcessEnv) =>
    shLeg.run('release-issues-section.sh', ['owner/repo', 'v2'], {
      env: { PATH: `${stubDir}${delimiter}${process.env.PATH ?? ''}`, GH_STUB_PREV: '', GH_STUB_FAIL: '', ...env }
    })

  it('lists each closed issue once, in numeric order (#99 before #100), however many PRs close it', () => {
    const r = section({ GH_STUB_PREV: 'v1' })
    expect(r.status, outputOf(r)).toBe(0)
    expect(r.stdout).toBe('## Issues resolved\n\n- #99 — Nine\n- #100 — Ten\n- #101 — Eleven\n\n')
  })

  it.each<[string, NodeJS.ProcessEnv]>([
    ['no published release', {}],
    ['a re-run after this tag published', { GH_STUB_PREV: 'v2' }]
  ])('%s: no section, exit 0', (_title, env) => {
    const r = section(env)
    expect(r.status, outputOf(r)).toBe(0)
    expect(r.stdout).toBe('')
  })

  // The workflow turns a non-zero exit into a warning. A `$( … )` subshell does not inherit `set -e` (Bash 3.2 has no
  // inherit_errexit), so each loop's status was its LAST call's: an earlier failure was swallowed and the section came out
  // short, an issue silently missing from the release notes.
  it.each([
    ["the last commit's PR lookup", 'sha3'],
    ["an earlier commit's PR lookup", 'sha1'],
    ["an earlier PR's issue lookup", 'pr9']
  ])('a failure in %s ends the run with exit 1 and no section', (_title, fail) => {
    const r = section({ GH_STUB_PREV: 'v1', GH_STUB_FAIL: fail })
    expect(r.status, outputOf(r)).toBe(1)
    expect(r.stdout).toBe('')
  })
})
