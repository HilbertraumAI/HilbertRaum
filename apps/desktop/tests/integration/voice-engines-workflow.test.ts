import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse as parseYaml, stringify } from 'yaml'
import { tempRoot } from '../helpers/db-fixtures'
import { REPO_ROOT, repoText } from '../helpers/repo-files'
import { bashLegSkipped } from '../helpers/script-legs'

// App-update T5.14, commit A (W-78; decisions D5–D8 of impl/p5/T5.14/sheet-decisions.md; docs/app-updates.md §6.8, §9.7):
// the workflow that builds the voice engine for macOS arm64 and Linux x64 and gathers the re-hosted upstream files of the
// files-only engine release, its build script and its re-host tool. The workflow has no PR run (a push to
// `build/voice-engines-**` or a dispatch starts it, asked first), so its wiring and the build script's options and checks
// are read here as text on every PR, and the two programs that need no compiler are run: the re-host tool over stand-in
// answers made here, and the pins job's own program over stand-in job folders made here. The fixed values (the source
// commit, the image digest, the action refs, the file names) are the orchestrator's (T5.14 brief A), stated here, never
// read from the files under test. Nothing reaches the network.

const WORKFLOW = '.github/workflows/voice-engines.yml'
const BUILD_SCRIPT = 'scripts/build-voice-engine.sh'
const REHOST_TOOL = 'scripts/release/rehost-engines.mjs'

const WHISPER_COMMIT = '23ee03506a91ac3d3f0071b40e66a430eebdfa1d'
const WHISPER_TAG = 'v1.8.6'
const CONTAINER_IMAGE = 'ubuntu:22.04@sha256:b000e69a50ff940390233025e7a337fb8469b509e2334fa4d018ac30f3e18cdb'
const ACTIONS = [
  'actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09',
  'actions/download-artifact@37930b1c2abaa49bbe596cd826c3c89aef350131',
  'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38',
  'actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f'
]
const MAC_ARCHIVE = 'whisper-cli-v1.8.6-hr1-macos-arm64.tar.gz'
const LINUX_ARCHIVE = 'whisper-cli-v1.8.6-hr1-linux-x64.tar.gz'
const SOURCE_ARCHIVE = 'whisper.cpp-v1.8.6-source.tar.gz'
const PINS_FILE = 'voice-engines-pins.json'

interface Step {
  name?: string
  run?: string
  uses?: string
  with?: Record<string, unknown>
  env?: Record<string, unknown>
}
interface Job {
  'runs-on'?: unknown
  needs?: string | string[]
  permissions?: unknown
  container?: { image?: unknown } | string
  env?: Record<string, unknown>
  steps?: Step[]
}
interface Workflow {
  on?: unknown
  permissions?: unknown
  env?: Record<string, unknown>
  jobs: Record<string, Job>
}

const workflowText = (): string => repoText(...WORKFLOW.split('/'))
const workflow = (): Workflow => parseYaml(workflowText()) as Workflow
const stepsOf = (job: string): Step[] => workflow().jobs[job]?.steps ?? []
/** A run step's shell lines, trimmed, without blank lines and comments. */
const runLines = (step: Step | undefined): string[] =>
  (step?.run ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'))
/** A shell script's code lines (a line whose first character after the indent is `#` is a comment). */
const codeLines = (text: string): string[] => text.split('\n').filter((l) => !l.trim().startsWith('#'))
const BUILD_JOBS = ['whisper-mac', 'whisper-linux']

describe('voice-engines.yml: when it runs, what it may touch, what it uses (T5.14 D6)', () => {
  it('runs on a push to build/voice-engines-** and on a dispatch, never on a tag', () => {
    expect(workflow().on).toEqual({ push: { branches: ['build/voice-engines-**'] }, workflow_dispatch: {} })
  })

  // C15: the owner publishes. A run an agent's push starts must create no release, no tag and no commit by proxy.
  it('reads the repository and writes nothing: contents read at the top, no job permission, no token, secret, gh, push, tag or release', () => {
    const w = workflow()
    expect(w.permissions).toEqual({ contents: 'read' })
    for (const [name, job] of Object.entries(w.jobs)) expect(job.permissions, `${name} asks for no permission of its own`).toBeUndefined()
    const text = workflowText()
    expect(text).not.toMatch(/secrets\.|github\.token|GITHUB_TOKEN|GH_TOKEN/)
    expect(text).not.toMatch(/softprops|action-gh-release|create-release|upload-release-asset/)
    const runs = Object.values(w.jobs).flatMap((j) => (j.steps ?? []).flatMap((s) => runLines(s)))
    expect(runs.length).toBeGreaterThan(10)
    expect(runs.filter((l) => /(^|[\s;&|(])gh\s|git\s+(push|tag)\b|\/releases\b|api\.github\.com/.test(l))).toEqual([])
    const checkouts = Object.values(w.jobs).flatMap((j) => (j.steps ?? []).filter((s) => (s.uses ?? '').startsWith('actions/checkout@')))
    expect(checkouts.length).toBe(5)
    for (const c of checkouts) expect(c.with?.['persist-credentials'], JSON.stringify(c.with)).toBe(false)
  })

  it('runs every job on a pinned label: macos-15 and ubuntu-24.04, as release.yml', () => {
    expect(Object.fromEntries(Object.entries(workflow().jobs).map(([name, job]) => [name, job['runs-on']]))).toEqual({
      'whisper-mac': 'macos-15',
      'whisper-linux': 'ubuntu-24.04',
      rehost: 'ubuntu-24.04',
      pins: 'ubuntu-24.04'
    })
  })

  it('uses only actions release.yml pins, at the same commits, each with its version comment', () => {
    const uses = Object.values(workflow().jobs).flatMap((j) => (j.steps ?? []).flatMap((s) => (s.uses === undefined ? [] : [s.uses])))
    expect([...new Set(uses)].sort()).toEqual(ACTIONS)
    const release = parseYaml(repoText('.github', 'workflows', 'release.yml')) as Workflow
    const releaseUses = new Set(Object.values(release.jobs).flatMap((j) => (j.steps ?? []).flatMap((s) => (s.uses === undefined ? [] : [s.uses]))))
    for (const u of new Set(uses)) expect(releaseUses.has(u), `${u} is one release.yml uses`).toBe(true)
    const lines = workflowText()
      .split('\n')
      .filter((l) => /^\s*(?:- )?uses:/.test(l))
    expect(lines).toHaveLength(uses.length)
    for (const line of lines) expect(line.trim()).toMatch(/^(?:- )?uses: [a-z-]+\/[a-z-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/)
  })
})

describe('voice-engines.yml: the source, the image, the build and the hand-on (T5.14 D2, D5, D7, D8)', () => {
  it('builds whisper.cpp v1.8.6 at the fixed commit, and each build job fails unless HEAD and the tag are that commit, before the build', () => {
    const w = workflow()
    expect(w.env).toEqual({ WHISPER_TAG, WHISPER_COMMIT })
    for (const job of BUILD_JOBS) {
      const steps = stepsOf(job)
      const source = steps.findIndex((s) => s.with?.repository !== undefined)
      expect(steps[source]?.uses).toBe(ACTIONS[0])
      expect(steps[source]?.with).toEqual({ repository: 'ggml-org/whisper.cpp', ref: '${{ env.WHISPER_COMMIT }}', path: 'whisper.cpp', 'persist-credentials': false })
      const check = steps.findIndex((s) => runLines(s).includes('test "$head" = "$WHISPER_COMMIT"'))
      expect(runLines(steps[check])).toEqual([
        'set -euo pipefail',
        'head=$(git -C whisper.cpp rev-parse HEAD)',
        'echo "whisper.cpp HEAD: $head"',
        'test "$head" = "$WHISPER_COMMIT"',
        'git -C whisper.cpp fetch --depth 1 --no-tags origin "refs/tags/$WHISPER_TAG:refs/tags/$WHISPER_TAG"',
        'tag=$(git -C whisper.cpp rev-parse "refs/tags/$WHISPER_TAG^{commit}")',
        'echo "whisper.cpp $WHISPER_TAG: $tag"',
        'test "$tag" = "$WHISPER_COMMIT"'
      ])
      const build = steps.findIndex((s) => (s.run ?? '').includes('scripts/build-voice-engine.sh'))
      expect(source, job).toBeGreaterThan(-1)
      expect(check, job).toBeGreaterThan(source)
      expect(build, job).toBeGreaterThan(check)
    }
    // Every other 40-hex value in the workflow is an action's commit; the build script names the same source commit.
    const hex = [...workflowText().matchAll(/\b[0-9a-f]{40}\b/g)].map((m) => m[0])
    const actionCommits = ACTIONS.map((a) => a.split('@')[1])
    expect(hex.filter((h) => !actionCommits.includes(h))).toEqual([WHISPER_COMMIT])
    expect(codeLines(repoText(...BUILD_SCRIPT.split('/')))).toContain(`WHISPER_COMMIT=${WHISPER_COMMIT}`)
  })

  it('builds the Linux program in ubuntu:22.04 pinned by digest, with the 2.34 glibc ceiling; the macOS one on the runner', () => {
    const w = workflow()
    expect(w.jobs['whisper-linux']?.container).toEqual({ image: CONTAINER_IMAGE })
    expect(w.jobs['whisper-linux']?.env).toEqual({ HR_CONTAINER_IMAGE: CONTAINER_IMAGE })
    expect(w.jobs['whisper-mac']?.container).toBeUndefined()
    expect([...workflowText().matchAll(/sha256:[0-9a-f]{64}/g)].map((m) => m[0])).toEqual([CONTAINER_IMAGE.split('@')[1], CONTAINER_IMAGE.split('@')[1]])
    const buildLine = (job: string): string[] => stepsOf(job).flatMap((s) => runLines(s)).filter((l) => l.includes('build-voice-engine.sh'))
    expect(buildLine('whisper-linux')).toEqual(['bash scripts/build-voice-engine.sh --os linux --source whisper.cpp --out voice-engine-out --glibc-max 2.34'])
    expect(buildLine('whisper-mac')).toEqual(['bash scripts/build-voice-engine.sh --os mac --source whisper.cpp --out voice-engine-out'])
  })

  it('never names a native target, in the workflow or the build script', () => {
    for (const text of [workflowText(), codeLines(repoText(...BUILD_SCRIPT.split('/'))).join('\n')]) {
      expect(text).not.toMatch(/-march=native|-mcpu=native|GGML_NATIVE=ON/)
    }
    expect(codeLines(repoText(...BUILD_SCRIPT.split('/'))).map((l) => l.trim())).toContain('-DGGML_NATIVE=OFF')
  })

  it('hands every file on as an artifact: two builds and the re-host to the pins job, which uploads the release folder', () => {
    const w = workflow()
    const uploads = Object.entries(w.jobs).flatMap(([job, j]) =>
      (j.steps ?? []).filter((s) => (s.uses ?? '').startsWith('actions/upload-artifact@')).map((s) => ({ job, ...s.with }))
    )
    expect(uploads).toEqual([
      { job: 'whisper-mac', name: 'voice-engine-mac', path: 'voice-engine-out', 'if-no-files-found': 'error' },
      { job: 'whisper-linux', name: 'voice-engine-linux', path: 'voice-engine-out', 'if-no-files-found': 'error' },
      { job: 'rehost', name: 'rehost', path: '${{ runner.temp }}/rehost', 'if-no-files-found': 'error' },
      { job: 'pins', name: 'engine-release', path: '${{ runner.temp }}/engine-release', 'if-no-files-found': 'error' }
    ])
    expect([w.jobs.pins?.needs].flat().sort()).toEqual(['rehost', 'whisper-linux', 'whisper-mac'])
    expect(stepsOf('pins').filter((s) => (s.uses ?? '').startsWith('actions/download-artifact@')).map((s) => s.with)).toEqual([
      { name: 'voice-engine-mac', path: '${{ runner.temp }}/parts/whisper-mac' },
      { name: 'voice-engine-linux', path: '${{ runner.temp }}/parts/whisper-linux' },
      { name: 'rehost', path: '${{ runner.temp }}/parts/rehost' }
    ])
    expect(stepsOf('rehost').flatMap((s) => runLines(s))).toEqual([
      'npm ci --ignore-scripts',
      'node scripts/release/rehost-engines.mjs --checkout . --out "$RUNNER_TEMP/rehost"'
    ])
  })
})

// The build script cannot run here (it needs the compiler of the system it builds for; the WSL trial and the pushed run
// run it), so its options and checks are read as code lines, and its argument handling is run (POSIX legs: bash).
describe('build-voice-engine.sh: the options and the checks (T5.14 D2–D4, D6, D7)', () => {
  const script = (): string[] => codeLines(repoText(...BUILD_SCRIPT.split('/'))).map((l) => l.trim())
  const has = (line: string): boolean => script().some((l) => l.includes(line))

  it('builds whisper-cli alone: Release, static, CPU only with no GPU back-end, no OpenMP, no SDL2, tests or server, a prefix map', () => {
    for (const option of [
      '-DCMAKE_BUILD_TYPE=Release',
      '-DBUILD_SHARED_LIBS=OFF',
      '-DGGML_NATIVE=OFF',
      '-DGGML_OPENMP=OFF',
      '-DGGML_BACKEND_DL=OFF',
      '-DGGML_CPU=ON',
      '-DWHISPER_SDL2=OFF',
      '-DWHISPER_BUILD_TESTS=OFF',
      '-DWHISPER_BUILD_SERVER=OFF',
      '-DWHISPER_COREML=OFF',
      '-DWHISPER_OPENVINO=OFF',
      ...['METAL', 'VULKAN', 'CUDA', 'HIP', 'MUSA', 'SYCL', 'OPENCL', 'WEBGPU', 'RPC', 'OPENVINO'].map((b) => `-DGGML_${b}=OFF`)
    ]) {
      expect(script(), option).toContain(option)
    }
    expect(script().filter((l) => /-D(GGML|WHISPER)_(METAL|VULKAN|CUDA|HIP|MUSA|SYCL|OPENCL|WEBGPU|RPC|OPENVINO|COREML|SDL2|OPENMP|NATIVE)=ON/.test(l))).toEqual([])
    expect(has('cmake --build "$build" --target whisper-cli -j "$JOBS"')).toBe(true)
    expect(has('map="-ffile-prefix-map=$SOURCE=/whisper.cpp -ffile-prefix-map=$build=/build"')).toBe(true)
    expect(has('"-DCMAKE_C_FLAGS=$map" "-DCMAKE_CXX_FLAGS=$map"')).toBe(true)
    // The configure output must name the backends each system's arm names (the next row): no other.
    expect(has('[ "$backends" = "$WANT_BACKENDS" ] || die')).toBe(true)
  })

  /** The arm of the options' `case "$OS"` for `os`: its lines from `<os>)` to `;;` (the arm that adds to CMAKE_OPTIONS). */
  const optionsArm = (os: 'mac' | 'linux'): string[] => {
    const lines = script()
    const arms = lines.flatMap((l, i) => (l === `${os})` ? [lines.slice(i + 1, lines.indexOf(';;', i))] : []))
    const arm = arms.filter((a) => a.includes('CMAKE_OPTIONS+=('))
    expect(arm, `one ${os}) arm adds to CMAKE_OPTIONS`).toHaveLength(1)
    return arm[0]!
  }

  // Q2's ruling (T5.14 A report 1): on macOS ggml's own Apple defaults stay, Apple's Accelerate framework: a system
  // framework under /System, run on the CPU, which the otool check allows. Never Metal or CoreML, never another BLAS.
  it("macOS keeps Apple's Accelerate framework (ggml's Apple defaults), and only it; Linux keeps BLAS and Accelerate off", () => {
    const mac = optionsArm('mac')
    expect(mac).toContain('WANT_BACKENDS="BLAS CPU "')
    expect(mac).toContain('-DGGML_ACCELERATE=ON -DGGML_BLAS=ON -DGGML_BLAS_VENDOR=Apple')
    const linux = optionsArm('linux')
    expect(linux).toContain('WANT_BACKENDS="CPU "')
    expect(linux).toContain('-DGGML_BLAS=OFF -DGGML_ACCELERATE=OFF')
    // Accelerate and BLAS are set in those two arms alone, and Apple is the one BLAS vendor anywhere.
    const set = (l: string): boolean => /-DGGML_(ACCELERATE|BLAS|BLAS_VENDOR)=/.test(l)
    expect(script().filter(set)).toEqual([...mac.filter(set), ...linux.filter(set)])
    expect(script().flatMap((l) => [...l.matchAll(/-DGGML_BLAS_VENDOR=(\S+)/g)].map((m) => m[1]))).toEqual(['Apple'])
    // The configure output must name the Accelerate framework as the BLAS found, alone, and as found for the CPU backend.
    for (const line of [
      '*";"*|"") die "build $n: the BLAS found is [$blas], not the Accelerate framework alone" ;;',
      '[ "${blas##*/}" = Accelerate.framework ] || die "build $n: the BLAS found is [$blas], not the Accelerate framework"',
      'grep -q \'Accelerate framework found\' "$log" || die "build $n: the CPU backend did not find the Accelerate framework"'
    ]) {
      expect(script(), line).toContain(line)
    }
  })

  it('Linux: static libstdc++ and libgcc, stripped, and ggml non-native x64 set written out, with no AVX-512 or AMX', () => {
    expect(script()).toContain('"-DCMAKE_EXE_LINKER_FLAGS=-static-libstdc++ -static-libgcc -s"')
    expect(script()).toContain('-DGGML_SSE42=ON -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_BMI2=ON -DGGML_FMA=ON -DGGML_F16C=ON')
    expect(script()).toContain('-DGGML_AVX_VNNI=OFF -DGGML_AVX512=OFF -DGGML_AVX512_VBMI=OFF -DGGML_AVX512_VNNI=OFF -DGGML_AVX512_BF16=OFF')
    expect(script()).toContain('-DGGML_AMX_TILE=OFF -DGGML_AMX_INT8=OFF -DGGML_AMX_BF16=OFF')
    expect(script()).toContain('for flag in -msse4.2 -mavx -mavx2 -mbmi2 -mfma -mf16c; do')
  })

  // hr1 is published with 12.0, the packaged app's floor while it ran on Electron 43. The app's own floor (Electron's
  // README of the lockfile's electron names it) may rise above that, never fall below it.
  it("macOS: arm64, a deployment target no newer than the packaged app's minimum macOS (Electron's), stripped at link time", () => {
    const electron = JSON.parse(repoText('node_modules', 'electron', 'package.json')) as { version: string }
    expect(electron.version).toMatch(/^45\./)
    const floor = /^\* macOS \((\w+) and up\)/m.exec(repoText('node_modules', 'electron', 'README.md'))?.[1]
    const MACOS = { Monterey: '12.0', Ventura: '13.0', Sonoma: '14.0', Sequoia: '15.0' } as Record<string, string>
    expect(floor, "Electron's README names its macOS floor").toBeDefined()
    expect(script()).toContain('MACOS_DEPLOYMENT_TARGET=12.0')
    expect(Number(MACOS[floor!])).toBeGreaterThanOrEqual(12)
    expect(script()).toContain('-DCMAKE_OSX_ARCHITECTURES=arm64')
    expect(script()).toContain('-DCMAKE_OSX_DEPLOYMENT_TARGET=$MACOS_DEPLOYMENT_TARGET')
    expect(script()).toContain('"-DCMAKE_EXE_LINKER_FLAGS=-Wl,-S -Wl,-x"')
    expect(script().filter((l) => /^strip\b|[;&|]\s*strip\b/.test(l))).toEqual([])
  })

  it('fails the run on each program check: the glibc ceiling, a shared C++ runtime, a library outside glibc; otool, codesign, minos; --help', () => {
    for (const line of [
      'symbols=$(objdump -T "$bin")',
      'die "the program needs GLIBC_$GLIBC_CEILING, above the ceiling $GLIBC_MAX"',
      '[ -z "$shared" ] || die "the program needs a shared C++ runtime or libgcc symbol version: $shared"',
      'linux-vdso.so.1|libc.so.6|libm.so.6|libpthread.so.0|libdl.so.2|librt.so.1|ld-linux-x86-64.so.2) LIBRARIES="$LIBRARIES $lib" ;;',
      '*) die "ldd names $lib, which is not one of glibc\'s own libraries: $line" ;;',
      '/usr/lib/*|/System/*) LIBRARIES="$LIBRARIES $lib" ;;',
      '*) die "otool -L names $lib, outside /usr/lib and /System" ;;',
      'codesign -v "$bin" || die',
      '[ "$MINOS" = "$MACOS_DEPLOYMENT_TARGET" ] || die',
      '(cd "$unpacked/$TOP" && ./whisper-cli --help) > "$WORK/help.txt" 2>&1',
      '[ "$rc" = 0 ] || die "whisper-cli --help exits $rc, not 0"',
      'tar -xzf - -C "$unpacked" < "$archive"'
    ]) {
      expect(has(line), line).toBe(true)
    }
    expect(has('$(ldd "$bin")')).toBe(true)
    expect(has('$(otool -L "$bin" | tail -n +2)')).toBe(true)
  })

  it('fails the run on any ._*, __MACOSX, .DS_Store or link member, and reads the ustar headers back: three members, modes, owner 0, the date', () => {
    for (const line of [
      'names=$(tar -tzf - < "$archive")',
      '*/._*|*/__MACOSX|*/__MACOSX/*|*/.DS_Store|*/.DS_Store/*) die "$ARCHIVE lists $member, which no engine archive may hold" ;;',
      '*) die "$ARCHIVE lists a member that is no file or folder: $line" ;;',
      '*" -> "*|*" link to "*) die "$ARCHIVE lists a link: $line" ;;',
      '$(tar -tvzf - < "$archive")',
      '"1:$TOP/:5") want_mode=493 ;;',
      '"2:$TOP/LICENSE:0") want_mode=420 ;;',
      '"3:$TOP/whisper-cli:0") want_mode=493 ;;',
      '[ "$uid" = 0 ] && [ "$gid" = 0 ] || die "$ARCHIVE\'s member $name is owned by $uid:$gid, not 0:0"',
      '[ "$mtime" = "$COMMIT_EPOCH" ] || die "$ARCHIVE\'s member $name has the date $mtime, not the commit\'s $COMMIT_EPOCH"',
      '[ "$count" = 3 ] || die "$ARCHIVE holds $count members, not 3"'
    ]) {
      expect(has(line), line).toBe(true)
    }
  })

  it('packs one top folder with whisper-cli and LICENSE: ustar, sorted, owner 0 without names, the commit date, gzip -n, no AppleDouble', () => {
    for (const line of [
      'export LC_ALL=C TZ=UTC0 ZERO_AR_DATE=1 COPYFILE_DISABLE=1',
      'chmod 0755 "$stage/$TOP" "$stage/$TOP/whisper-cli"',
      'chmod 0644 "$stage/$TOP/LICENSE"',
      'touch -t "$STAMP" "$stage/$TOP/LICENSE" "$stage/$TOP/whisper-cli"',
      'tar -c -f - --format=ustar --no-recursion --owner=0 --group=0 --numeric-owner "$TOP" "$TOP/LICENSE" "$TOP/whisper-cli" ;;',
      'tar -c -f - --format=ustar --no-recursion --uid 0 --gid 0 --numeric-owner --no-xattrs --no-acls --no-fflags "$TOP" "$TOP/LICENSE" "$TOP/whisper-cli" ;;',
      ') | gzip -n -9 > "$WORK/archive-$n/$ARCHIVE"'
    ]) {
      expect(has(line), line).toBe(true)
    }
  })

  // The names come from the script's own variables: the brief's three names, and `hr1` for the first build of the tag.
  it('names the archives whisper-cli-v1.8.6-hr1-<system>.tar.gz and the source whisper.cpp-v1.8.6-source.tar.gz; builds twice, keeps the first', () => {
    const vars = Object.fromEntries(script().flatMap((l) => {
      const m = /^([A-Z_]+)=([A-Za-z0-9._-]+)$/.exec(l)
      return m === null ? [] : [[m[1], m[2]]]
    }))
    const name = (platform: string): string => `whisper-cli-${vars.WHISPER_VERSION}-${vars.HR_BUILD}-${platform}.tar.gz`
    expect(script()).toContain('TOP="whisper-cli-$WHISPER_VERSION-$HR_BUILD-$PLATFORM"')
    expect(script()).toContain('mac) PLATFORM=macos-arm64; WANT_KERNEL=Darwin; WANT_MACHINE=arm64 ;;')
    expect(script()).toContain('linux) PLATFORM=linux-x64; WANT_KERNEL=Linux; WANT_MACHINE=x86_64 ;;')
    expect([name('macos-arm64'), name('linux-x64')]).toEqual([MAC_ARCHIVE, LINUX_ARCHIVE])
    expect(script()).toContain('SOURCE_ARCHIVE="whisper.cpp-$WHISPER_VERSION-source.tar.gz"')
    expect(`whisper.cpp-${vars.WHISPER_VERSION}-source.tar.gz`).toBe(SOURCE_ARCHIVE)
    const run = script().slice(script().indexOf('build_once 1'))
    expect(run.slice(0, 2)).toEqual(['build_once 1', 'build_once 2'])
    expect(run).toContain('if cmp -s "$WORK/archive-1/$ARCHIVE" "$WORK/archive-2/$ARCHIVE"; then ARCHIVES_MATCH=true; else ARCHIVES_MATCH=false; fi')
    expect(run).toContain('cp "$WORK/archive-1/$ARCHIVE" "$OUT/files/$ARCHIVE"')
    expect(run).toContain('git -C "$SOURCE" archive --format=tar --prefix="whisper.cpp-$WHISPER_VERSION/" "$WHISPER_COMMIT" | gzip -n -9 > "$OUT/files/$SOURCE_ARCHIVE"')
  })

  // The script's text, as read here, goes to bash on stdin, so these rows run the bytes the rows above read.
  const runScript = (args: string[]) =>
    spawnSync('bash', ['-s', '--', ...args], { input: repoText(...BUILD_SCRIPT.split('/')), encoding: 'utf8', timeout: 30_000 })
  it.skipIf(bashLegSkipped)('refuses a usage it does not take (exit 2), and a build for another system than this one (exit 1)', () => {
    expect(runScript(['--os', 'linux', '--source', '.', '--out', 'x']).status).toBe(2)
    expect(runScript(['--os', 'mac', '--source', '.', '--out', 'x', '--glibc-max', '2.34']).status).toBe(2)
    expect(runScript(['--os', 'windows', '--source', '.', '--out', 'x']).status).toBe(2)
    expect(runScript(['--os', 'mac', '--source', '.', '--out']).status).toBe(2)
    const other = process.platform === 'darwin' ? ['--os', 'linux', '--glibc-max', '2.34'] : ['--os', 'mac']
    const r = runScript([...other, '--source', '.', '--out', 'x'])
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/builds on (Linux x86_64|Darwin arm64) only .*: no cross build/)
  })
})

// ---- the re-host tool, over stand-in answers -------------------------------------------------------------------------

interface RehostAnswer {
  status: number
  location?: string | null
  body?: AsyncIterable<Uint8Array> | null
  cancel?: () => Promise<void>
}
interface RehostIo {
  print(line: string): void
  request(url: string): Promise<RehostAnswer>
}
interface RehostModule {
  rehostEngines(options: { checkout: string; out: string }, io: RehostIo): Promise<{ files: number; list: unknown[] }>
  RehostRefusal: new (message: string) => Error
  HELP: string
}
const rehostTool = (await import(pathToFileURL(join(REPO_ROOT, ...REHOST_TOOL.split('/'))).href)) as RehostModule

const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex')
/** Stand-in bytes for an address: a few KiB, so the 1 KiB chunks below make several reads. */
const standIn = (url: string): Buffer => Buffer.from(`stand-in bytes of ${url}\n`.repeat(80))
const CHUNK = 1024

const LLAMA = 'https://llama.example.test/releases/download/b9000/'
const KIWIX = 'https://kiwix.example.test/release/kiwix-tools/'
const URLS = {
  llamaWin: `${LLAMA}llama-b9000-bin-win-vulkan-x64.zip`,
  llamaMac: `${LLAMA}llama-b9000-bin-macos-arm64.tar.gz`,
  llamaLinux: `${LLAMA}llama-b9000-bin-ubuntu-vulkan-x64.tar.gz`,
  llamaLinuxCpu: `${LLAMA}llama-b9000-bin-ubuntu-x64.tar.gz`,
  whisperWin: 'https://whisper.example.test/v1.0/whisper-bin-x64.zip',
  kiwixWin: `${KIWIX}kiwix-tools_win-x86_64-1.0.zip`,
  kiwixMac: `${KIWIX}kiwix-tools_macos-arm64-1.0.tar.gz`,
  kiwixMacIntel: `${KIWIX}kiwix-tools_macos-x86_64-1.0.tar.gz`,
  kiwixLinux: `${KIWIX}kiwix-tools_linux-x86_64-1.0.tar.gz`,
  kiwixSource: `${KIWIX}kiwix-tools-1.0.tar.xz`,
  zimSource: 'https://openzim.example.test/release/libzim/libzim-2.0.tar.xz',
  ocr: 'https://ocr.example.test/deu.traineddata.gz'
}
/** Where the llama macOS address redirects (a host's signed address, with a query). */
const SIGNED = 'https://objects.example.test/signed/llama-mac?sig=1'
/** The files the tool must keep, in the yaml's order: macOS and Linux builds of the two families, then the sources. */
const KEPT = [URLS.llamaMac, URLS.llamaLinux, URLS.llamaLinuxCpu, URLS.kiwixMac, URLS.kiwixMacIntel, URLS.kiwixLinux, URLS.kiwixSource, URLS.zimSource]
const nameOf = (url: string): string => url.split('/').pop()!

/** A runtime-sources.yaml naming every address above, each pinned to its stand-in bytes; `edit` changes it first. */
function sourcesYaml(edit: (doc: Record<string, any>) => void = () => {}): string {
  const pin = (url: string) => ({ url, sha256: sha256(standIn(url)), size_bytes: standIn(url).length })
  const build = (os: string, arch: string, backend: string, url: string, extractTo: string) => ({ os, arch, backend, ...pin(url), extract_to: extractTo })
  const doc: Record<string, any> = {
    llama_cpp: {
      version: 'b9000',
      builds: [
        build('win', 'x64', 'vulkan', URLS.llamaWin, 'runtime/llama.cpp/win'),
        build('mac', 'arm64', 'metal', URLS.llamaMac, 'runtime/llama.cpp/mac'),
        build('linux', 'x64', 'vulkan', URLS.llamaLinux, 'runtime/llama.cpp/linux'),
        build('linux', 'x64', 'cpu', URLS.llamaLinuxCpu, 'runtime/llama.cpp/linux/cpu')
      ]
    },
    whisper_cpp: { version: 'v1.0', builds: [build('win', 'x64', 'cpu', URLS.whisperWin, 'runtime/whisper.cpp/win')] },
    kiwix_tools: {
      version: '1.0',
      optional: true,
      executables: ['kiwix-serve', 'kiwix-manage', 'kiwix-search'],
      source_bundle: {
        dir: 'runtime/kiwix-tools/source',
        files: [
          { component: 'kiwix-tools', version: '1.0', license: 'GPL-3.0-or-later', name: nameOf(URLS.kiwixSource), ...pin(URLS.kiwixSource) },
          { component: 'libzim', version: '2.0', license: 'GPL-2.0-or-later', name: nameOf(URLS.zimSource), ...pin(URLS.zimSource) }
        ]
      },
      builds: [
        build('win', 'x64', 'cpu', URLS.kiwixWin, 'runtime/kiwix-tools/win'),
        build('mac', 'arm64', 'cpu', URLS.kiwixMac, 'runtime/kiwix-tools/mac'),
        build('mac', 'x64', 'cpu', URLS.kiwixMacIntel, 'runtime/kiwix-tools/mac'),
        build('linux', 'x64', 'cpu', URLS.kiwixLinux, 'runtime/kiwix-tools/linux')
      ]
    },
    ocr: { version: '1', files: [{ lang: 'deu', url: URLS.ocr, sha256: sha256(standIn(URLS.ocr)), dest: 'ocr/deu.traineddata.gz' }] }
  }
  edit(doc)
  return stringify(doc)
}

interface RehostWorld {
  checkout: string
  out: string
  answers: Map<string, { status: number; location?: string; bytes?: Buffer }>
}
/** A checkout holding only the yaml, every address answering its stand-in bytes (the llama macOS one via a redirect). */
function rehostWorld(label: string, yaml = sourcesYaml()): RehostWorld {
  const root = tempRoot(`voice-engines-rehost-${label}`)
  const checkout = join(root, 'checkout')
  mkdirSync(join(checkout, 'model-manifests'), { recursive: true })
  writeFileSync(join(checkout, 'model-manifests', 'runtime-sources.yaml'), yaml)
  const answers = new Map<string, { status: number; location?: string; bytes?: Buffer }>()
  for (const url of Object.values(URLS)) answers.set(url, { status: 200, bytes: standIn(url) })
  answers.set(URLS.llamaMac, { status: 302, location: SIGNED })
  answers.set(SIGNED, { status: 200, bytes: standIn(URLS.llamaMac) })
  return { checkout, out: join(root, 'out'), answers }
}
interface RehostRun {
  refusal: string | null
  lines: string[]
  requests: string[]
  /** Per address answered with a body: the bytes the tool pulled, and whether it closed the body. */
  reads: Map<string, { pulled: number; closed: boolean }>
}
async function runRehost(w: RehostWorld, checkout = w.checkout): Promise<RehostRun> {
  const lines: string[] = []
  const requests: string[] = []
  const reads = new Map<string, { pulled: number; closed: boolean }>()
  const io: RehostIo = {
    print: (line) => lines.push(line),
    request: async (url) => {
      requests.push(url)
      const a = w.answers.get(url) ?? { status: 404 }
      if (a.bytes === undefined) return { status: a.status, location: a.location ?? null, body: null }
      const read = { pulled: 0, closed: false }
      reads.set(url, read)
      const bytes = a.bytes
      async function* body(): AsyncGenerator<Uint8Array> {
        try {
          for (let at = 0; at < bytes.length; at += CHUNK) {
            const chunk = bytes.subarray(at, at + CHUNK)
            read.pulled += chunk.length
            yield new Uint8Array(chunk)
          }
        } finally {
          read.closed = true
        }
      }
      return { status: a.status, location: a.location ?? null, body: body() }
    }
  }
  try {
    await rehostTool.rehostEngines({ checkout, out: w.out }, io)
    return { refusal: null, lines, requests, reads }
  } catch (err) {
    if (err instanceof rehostTool.RehostRefusal) return { refusal: err.message, lines, requests, reads }
    throw err
  }
}

const describeTool = describe.skipIf(!process.features.typescript)

describeTool('rehost-engines.mjs keeps the upstream macOS and Linux engine files at their pins (T5.14 D8, D9)', () => {
  it('keeps every macOS and Linux llama.cpp and kiwix-tools file and the kiwix sources, under their upstream names, and lists them', async () => {
    const w = rehostWorld('pass')
    const run = await runRehost(w)
    expect(run.refusal).toBeNull()
    // Never a Windows build, the voice engine's upstream files or the OCR data; the redirect followed by hand.
    expect(run.requests).toEqual([URLS.llamaMac, SIGNED, ...KEPT.slice(1)])
    expect(readdirSync(join(w.out, 'files')).sort()).toEqual(KEPT.map(nameOf).sort())
    for (const url of KEPT) expect(readFileSync(join(w.out, 'files', nameOf(url))).equals(standIn(url)), nameOf(url)).toBe(true)
    const what = [
      'llama_cpp b9000 mac-arm64-metal',
      'llama_cpp b9000 linux-x64-vulkan',
      'llama_cpp b9000 linux-x64-cpu',
      'kiwix_tools 1.0 mac-arm64-cpu',
      'kiwix_tools 1.0 mac-x64-cpu',
      'kiwix_tools 1.0 linux-x64-cpu',
      'kiwix_tools source kiwix-tools 1.0',
      'kiwix_tools source libzim 2.0'
    ]
    const expected = KEPT.map((url, i) => ({ name: nameOf(url), size: standIn(url).length, sha256: sha256(standIn(url)), url, pin: `model-manifests/runtime-sources.yaml: ${what[i]}` }))
    expected.sort((a, b) => (a.name < b.name ? -1 : 1))
    expect(JSON.parse(readFileSync(join(w.out, 'info', 'rehost.json'), 'utf8'))).toEqual({ format: 1, tool: 'rehost-engines', sources: 'model-manifests/runtime-sources.yaml', files: expected })
    expect(readdirSync(w.out).sort()).toEqual(['files', 'info'])
    expect(run.lines).toContain(`rehost-engines:   ${nameOf(URLS.llamaMac)}: llama.example.test redirects to objects.example.test`)
    expect(run.lines[0]).toBe(
      `rehost-engines: 8 files to re-host from model-manifests/runtime-sources.yaml (${KEPT.map(nameOf).join(', ')}), from llama.example.test, kiwix.example.test, openzim.example.test`
    )
  })

  it('refuses a file whose sha256 is not its pin, and leaves nothing behind', async () => {
    const w = rehostWorld('sha')
    const good = standIn(URLS.kiwixLinux)
    const bad = Buffer.from(good)
    bad[bad.length - 2] ^= 0x01
    w.answers.set(URLS.kiwixLinux, { status: 200, bytes: bad })
    const run = await runRehost(w)
    expect(run.refusal).toBe(
      `${URLS.kiwixLinux} does not match its sha256 in model-manifests/runtime-sources.yaml (${sha256(good)}; it is ${sha256(bad)}): a mismatch refuses the run, nothing is kept`
    )
    expect(existsSync(w.out)).toBe(false)
  })

  it('reads an answer longer than its pinned size no further than one chunk past it, refuses it, and leaves nothing behind', async () => {
    const w = rehostWorld('size')
    const pinned = standIn(URLS.llamaLinux)
    w.answers.set(URLS.llamaLinux, { status: 200, bytes: Buffer.concat([pinned, Buffer.alloc(64 * CHUNK, 0x41)]) })
    const run = await runRehost(w)
    expect(run.refusal).toBe(`${URLS.llamaLinux} is larger than its pinned size_bytes ${pinned.length}: the read stopped there, nothing is kept`)
    const read = run.reads.get(URLS.llamaLinux)!
    expect(read.pulled).toBeGreaterThan(pinned.length)
    expect(read.pulled).toBeLessThanOrEqual(pinned.length + CHUNK)
    expect(read.closed).toBe(true)
    expect(existsSync(w.out)).toBe(false)
  })

  it('refuses an address that is not https, in the yaml or as a redirect, and requests no other scheme', async () => {
    const inYaml = rehostWorld('http-yaml', sourcesYaml((d) => (d.kiwix_tools.builds[3].url = URLS.kiwixLinux.replace('https:', 'http:'))))
    const first = await runRehost(inYaml)
    expect(first.refusal).toBe('model-manifests/runtime-sources.yaml is refused by the app\'s validator: kiwix_tools.builds[3].url is required and must be an https:// URL')
    expect(first.requests).toEqual([])
    const hop = rehostWorld('http-hop')
    const cleartext = 'http://objects.example.test/plain/llama-mac'
    hop.answers.set(SIGNED, { status: 301, location: cleartext })
    const second = await runRehost(hop)
    expect(second.refusal).toBe(`${SIGNED} redirects to ${cleartext} is not https: nothing is downloaded over another scheme`)
    expect(second.requests).toEqual([URLS.llamaMac, SIGNED])
    expect(existsSync(hop.out)).toBe(false)
  })

  it('refuses a placeholder pin before any download', async () => {
    const w = rehostWorld('placeholder', sourcesYaml((d) => (d.llama_cpp.builds[2].sha256 = 'REPLACE_WITH_REAL_HASH')))
    const run = await runRehost(w)
    expect(run.refusal).toBe('model-manifests/runtime-sources.yaml gives llama_cpp b9000 linux-x64-vulkan no sha256 (a placeholder or a missing pin): nothing is re-hosted without its pin')
    expect(run.requests).toEqual([])
    expect(existsSync(w.out)).toBe(false)
  })

  it.each<[string, (d: Record<string, any>) => void, string]>([
    [
      'an address whose last segment is no archive',
      (d) => (d.llama_cpp.builds[1].url = `${LLAMA}latest`),
      `model-manifests/runtime-sources.yaml gives llama_cpp b9000 mac-arm64-metal the address ${LLAMA}latest, whose last segment "latest" is no archive name this tool keeps`
    ],
    [
      'a Windows device name',
      (d) => (d.kiwix_tools.builds[1].url = `${KIWIX}con.tar.gz`),
      `model-manifests/runtime-sources.yaml gives kiwix_tools 1.0 mac-arm64-cpu the address ${KIWIX}con.tar.gz, whose last segment "con.tar.gz" is no archive name this tool keeps`
    ],
    [
      'an encoded separator',
      (d) => (d.kiwix_tools.builds[3].url = `${KIWIX}x%2F..%2Fy.tar.gz`),
      `model-manifests/runtime-sources.yaml gives kiwix_tools 1.0 linux-x64-cpu the address ${KIWIX}x%2F..%2Fy.tar.gz, whose last segment "x/../y.tar.gz" is no archive name this tool keeps`
    ],
    [
      'a query',
      (d) => (d.llama_cpp.builds[3].url = `${URLS.llamaLinuxCpu}?raw=1`),
      `model-manifests/runtime-sources.yaml gives llama_cpp b9000 linux-x64-cpu the address ${URLS.llamaLinuxCpu}?raw=1, which carries a query or a fragment`
    ],
    [
      "a source file whose name is not its address's",
      (d) => (d.kiwix_tools.source_bundle.files[1].name = 'libzim-other.tar.xz'),
      `model-manifests/runtime-sources.yaml names the source file libzim-other.tar.xz, but its address ${URLS.zimSource} ends in libzim-2.0.tar.xz`
    ],
    [
      'two files under one name',
      (d) => (d.llama_cpp.builds[3].url = `https://other.example.test/${nameOf(URLS.llamaLinux)}`),
      `model-manifests/runtime-sources.yaml names two files ${nameOf(URLS.llamaLinux)} (llama_cpp b9000 linux-x64-vulkan, llama_cpp b9000 linux-x64-cpu): one name, one file`
    ],
    [
      // P5 exit review B L-5: the app's validator takes a kiwix block without source_bundle; the record's "the kiwix
      // sources travel with the programs" (GPL §6(d)) rests on this refusal alone.
      'kiwix programs for macOS and Linux without their source_bundle (P5 exit review B L-5)',
      (d) => delete d.kiwix_tools.source_bundle,
      'model-manifests/runtime-sources.yaml gives kiwix_tools no source_bundle: its programs are not re-hosted without their corresponding source'
    ]
  ])('refuses %s before any download', async (_what, edit, refusal) => {
    const w = rehostWorld('name', sourcesYaml(edit))
    const run = await runRehost(w)
    expect(run.refusal).toBe(refusal)
    expect(run.requests).toEqual([])
    expect(existsSync(w.out)).toBe(false)
  })

  it('leaves nothing behind when a later file is refused after earlier ones were kept', async () => {
    const w = rehostWorld('late')
    w.answers.set(URLS.zimSource, { status: 404 })
    const run = await runRehost(w)
    expect(run.refusal).toBe(`${URLS.zimSource} answers HTTP 404: nothing is kept (run the job again once the host answers)`)
    expect(run.requests).toEqual([URLS.llamaMac, SIGNED, ...KEPT.slice(1)])
    expect(run.lines.filter((l) => /: \d+ bytes, sha256 /.test(l))).toHaveLength(KEPT.length - 1)
    expect(existsSync(w.out)).toBe(false)
  })

  // P5 exit review B L-5: the refusals no row reached (each row's mutation is in impl/p5/exit/fix/).
  it('follows five redirects and refuses a sixth before it requests the address the sixth names (MAX_REDIRECTS)', async () => {
    const hop = (n: number): string => `https://objects.example.test/hop/${n}`
    /** The llama macOS address redirected `count` times, the last hop to SIGNED (which answers the file's bytes). */
    const chain = (w: RehostWorld, count: number): void => {
      w.answers.set(URLS.llamaMac, { status: 302, location: hop(1) })
      for (let n = 1; n < count; n++) w.answers.set(hop(n), { status: 307, location: n + 1 < count ? hop(n + 1) : SIGNED })
    }
    const five = rehostWorld('redirects-5')
    chain(five, 5)
    const followed = await runRehost(five)
    expect(followed.refusal).toBeNull()
    expect(followed.requests.slice(0, 6)).toEqual([URLS.llamaMac, hop(1), hop(2), hop(3), hop(4), SIGNED])
    const six = rehostWorld('redirects-6')
    chain(six, 6)
    const refused = await runRehost(six)
    expect(refused.refusal).toBe(`${URLS.llamaMac} redirects more than 5 times`)
    expect(refused.requests).toEqual([URLS.llamaMac, hop(1), hop(2), hop(3), hop(4), hop(5)])
    expect(existsSync(six.out)).toBe(false)
  })

  it.each<[string, { status: number; location?: string }, string]>([
    ['a redirect that names no address', { status: 302 }, `${URLS.llamaMac} answers HTTP 302 with no address`],
    ['a hop that carries a credential', { status: 302, location: 'https://owner@objects.example.test/signed/llama-mac' }, `${URLS.llamaMac} redirects to https://owner@objects.example.test/signed/llama-mac carries a credential`],
    ['a hop that names a port', { status: 302, location: 'https://objects.example.test:8443/signed/llama-mac' }, `${URLS.llamaMac} redirects to https://objects.example.test:8443/signed/llama-mac names a port`]
  ])('refuses %s, requests nothing after it, and leaves nothing behind', async (_what, answer, refusal) => {
    const w = rehostWorld('hop')
    w.answers.set(URLS.llamaMac, answer)
    // Where the refused hop leads, the file's own bytes: only the hop's check stands between them and the release.
    if (answer.location !== undefined) w.answers.set(answer.location, { status: 200, bytes: standIn(URLS.llamaMac) })
    const run = await runRehost(w)
    expect(run.refusal).toBe(refusal)
    expect(run.requests).toEqual([URLS.llamaMac])
    expect(existsSync(w.out)).toBe(false)
  })

  it('refuses an out folder that exists before any request, and leaves it as it was', async () => {
    const w = rehostWorld('out-exists')
    mkdirSync(w.out)
    writeFileSync(join(w.out, 'kept.txt'), 'a file of the owner\n')
    const run = await runRehost(w)
    expect(run.refusal).toBe(`the out folder ${w.out} exists already: name a new folder`)
    expect(run.requests).toEqual([])
    expect(readdirSync(w.out)).toEqual(['kept.txt'])
    expect(readFileSync(join(w.out, 'kept.txt'), 'utf8')).toBe('a file of the owner\n')
  })

  it('refuses an answer shorter than its pinned size by the size line, and leaves nothing behind', async () => {
    const w = rehostWorld('short')
    const pinned = standIn(URLS.kiwixMac)
    const short = pinned.subarray(0, pinned.length - CHUNK)
    w.answers.set(URLS.kiwixMac, { status: 200, bytes: short })
    const run = await runRehost(w)
    expect(run.refusal).toBe(`${URLS.kiwixMac} is ${short.length} bytes, not its pinned size_bytes ${pinned.length}: nothing is kept`)
    expect(existsSync(w.out)).toBe(false)
  })

  it('runs as the workflow runs it: --help prints the help (exit 0), a usage it does not take exits 2, a refusal prints its one line (exit 1)', () => {
    // A child process as the rehost job starts it. The refusal comes before any request (the checkout holds no yaml), so
    // nothing reaches the network.
    const tool = join(REPO_ROOT, ...REHOST_TOOL.split('/'))
    const cli = (argv: string[]) => {
      const r = spawnSync(process.execPath, [tool, ...argv], { encoding: 'utf8', windowsHide: true, timeout: 60_000 })
      const lines = (text: string): string[] => text.split(/\r?\n/).filter((l) => l.startsWith('rehost-engines:'))
      return { status: r.status, stdout: r.stdout, out: lines(r.stdout), err: lines(r.stderr) }
    }
    const help = cli(['--help'])
    expect(help.status).toBe(0)
    expect(help.stdout.trim()).toBe(rehostTool.HELP)
    const usage = cli(['--checkout'])
    expect(usage.status).toBe(2)
    expect(usage.err).toEqual(['rehost-engines: usage: node scripts/release/rehost-engines.mjs --checkout <a checkout of this repository> --out <a new folder>'])
    const root = tempRoot('voice-engines-rehost-cli')
    const checkout = join(root, 'checkout')
    mkdirSync(checkout)
    const refused = cli(['--checkout', checkout, '--out', join(root, 'out')])
    expect(refused.status).toBe(1)
    expect(refused.err).toEqual([`rehost-engines: ${join(checkout, 'model-manifests', 'runtime-sources.yaml')} cannot be read (ENOENT); nothing left behind`])
    expect(refused.out).toEqual([])
    expect(existsSync(join(root, 'out'))).toBe(false)
  })

  // D8's count, on the committed yaml (at commit A it names the upstream addresses; the names stay when commit B moves
  // them): every answer is a 404, so the run stops at its first request and leaves nothing.
  it('takes these 11 files from the committed runtime-sources.yaml', async () => {
    const w = rehostWorld('committed')
    w.answers.clear()
    const run = await runRehost(w, REPO_ROOT)
    const names = /^rehost-engines: 11 files to re-host from model-manifests\/runtime-sources\.yaml \((.*)\), from /.exec(run.lines[0] ?? '')?.[1]
    expect(names?.split(', ')).toEqual([
      'llama-b12110-bin-macos-arm64.tar.gz',
      'llama-b12110-bin-ubuntu-vulkan-x64.tar.gz',
      'llama-b12110-bin-ubuntu-x64.tar.gz',
      'kiwix-tools_macos-arm64-3.8.1.tar.gz',
      'kiwix-tools_macos-x86_64-3.8.1.tar.gz',
      'kiwix-tools_linux-x86_64-3.8.1.tar.gz',
      'kiwix-tools-3.8.1.tar.xz',
      'libkiwix-14.1.1.tar.xz',
      'libzim-9.4.0.tar.xz',
      'xapian-core-1.4.23.tar.xz',
      'libmicrohttpd-0.9.76.tar.gz'
    ])
    expect(run.requests).toHaveLength(1)
    expect(run.refusal).toMatch(/ answers HTTP 404: nothing is kept/)
    expect(existsSync(w.out)).toBe(false)
  })
})

// ---- the pins job's own program, over stand-in job folders --------------------------------------------------------------

/** The pins step's node program, cut from the workflow's text (the step runs it as `node --input-type=module -e '…'`). */
function pinsProgram(): string {
  const step = stepsOf('pins').find((s) => (s.run ?? '').includes(`const PINS = "${PINS_FILE}";`))
  const run = step?.run ?? ''
  const open = "node --input-type=module -e '"
  const start = run.indexOf(open)
  const end = run.lastIndexOf("'")
  if (start < 0 || end <= start + open.length) throw new Error('the pins step runs no node program')
  return run.slice(start + open.length, end)
}

interface Parts {
  root: string
  parts: string
  release: string
  summary: string
}
const file = (name: string): Buffer => Buffer.from(`the bytes of ${name}\n`)
const record = (name: string) => ({ name, size: file(name).length, sha256: sha256(file(name)) })
const REHOSTED = ['kiwix-tools-3.8.1.tar.xz', 'llama-b12110-bin-macos-arm64.tar.gz']
/** Each build's info file as build-voice-engine.sh writes it (a few of its keys; the pins job copies the whole). */
const buildInfo = (os: 'mac' | 'linux') => ({
  format: 1,
  os,
  file: record(os === 'mac' ? MAC_ARCHIVE : LINUX_ARCHIVE),
  source_archive: os === 'linux' ? record(SOURCE_ARCHIVE) : null,
  source: { version: WHISPER_TAG, commit: WHISPER_COMMIT, commit_date: 1780314980 },
  runner_image: { os: os === 'mac' ? 'macos15' : 'not set', version: os === 'mac' ? '20261123.1' : 'not set' },
  container_image: os === 'mac' ? 'none' : CONTAINER_IMAGE,
  compiler: os === 'mac' ? 'Apple clang version 17' : 'c++ (Ubuntu 11.4.0-1ubuntu1~22.04) 11.4.0',
  cmake: 'cmake version 3.31.6',
  cpu_features: os === 'mac' ? 'none: the compiler default for the target' : '-msse4.2 -mf16c -mfma -mbmi2 -mavx -mavx2',
  glibc_ceiling: os === 'mac' ? null : '2.34',
  minos: os === 'mac' ? '12.0' : null,
  two_builds_identical: true
})
/** The three jobs' artifacts as download-artifact lays them out; `edit` changes a folder before the run. */
function makeParts(label: string, edit: (parts: string) => void = () => {}): Parts {
  const root = tempRoot(`voice-engines-pins-${label}`)
  const parts = join(root, 'parts')
  const put = (job: string, names: string[], info: string, value: unknown): void => {
    mkdirSync(join(parts, job, 'files'), { recursive: true })
    mkdirSync(join(parts, job, 'info'), { recursive: true })
    for (const name of names) writeFileSync(join(parts, job, 'files', name), file(name))
    writeFileSync(join(parts, job, 'info', info), JSON.stringify(value))
  }
  put('whisper-mac', [MAC_ARCHIVE], 'whisper-mac.json', buildInfo('mac'))
  put('whisper-linux', [LINUX_ARCHIVE, SOURCE_ARCHIVE], 'whisper-linux.json', buildInfo('linux'))
  put('rehost', REHOSTED, 'rehost.json', {
    format: 1,
    tool: 'rehost-engines',
    files: REHOSTED.map((n) => ({ ...record(n), url: `https://upstream.example.test/${n}` }))
  })
  edit(parts)
  return { root, parts, release: join(root, 'engine-release'), summary: join(root, 'summary.md') }
}
function runPins(p: Parts) {
  writeFileSync(p.summary, '')
  return spawnSync(process.execPath, ['--input-type=module', '-e', pinsProgram()], {
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, PARTS: p.parts, RELEASE: p.release, GITHUB_STEP_SUMMARY: p.summary, GITHUB_REPOSITORY: 'owner/repo', GITHUB_SHA: 'c'.repeat(40), GITHUB_REF: 'refs/heads/build/voice-engines-1', GITHUB_RUN_ID: '7', GITHUB_RUN_ATTEMPT: '1' }
  })
}

describe('the pins job gathers the release files and writes voice-engines-pins.json (T5.14 D6, D8)', () => {
  it('puts every file of the three jobs in one folder and writes each file name, size and sha256, and each build as its job recorded it', () => {
    const p = makeParts('pass')
    const r = runPins(p)
    expect(r.status, r.stderr).toBe(0)
    const all = [MAC_ARCHIVE, LINUX_ARCHIVE, SOURCE_ARCHIVE, ...REHOSTED].sort()
    expect(readdirSync(p.release).sort()).toEqual([...all, PINS_FILE].sort())
    for (const name of all) expect(readFileSync(join(p.release, name)).equals(file(name)), name).toBe(true)
    const from = (name: string): string => (name === MAC_ARCHIVE ? 'whisper-mac' : REHOSTED.includes(name) ? 'rehost' : 'whisper-linux')
    expect(JSON.parse(readFileSync(join(p.release, PINS_FILE), 'utf8'))).toEqual({
      format: 1,
      run: { repository: 'owner/repo', commit: 'c'.repeat(40), ref: 'refs/heads/build/voice-engines-1', run_id: '7', run_attempt: '1' },
      files: all.map((name) => ({ ...record(name), from: from(name), ...(REHOSTED.includes(name) ? { url: `https://upstream.example.test/${name}` } : {}) })),
      builds: { mac: buildInfo('mac'), linux: buildInfo('linux') }
    })
    const summary = readFileSync(p.summary, 'utf8')
    for (const name of all) expect(summary).toContain(`| ${name} | ${file(name).length} | \`${sha256(file(name))}\` |`)
    expect(summary).toContain(`| ${LINUX_ARCHIVE} | not set not set, ${CONTAINER_IMAGE} | c++ (Ubuntu 11.4.0-1ubuntu1~22.04) 11.4.0 | cmake version 3.31.6 | ${WHISPER_COMMIT} | 2.34 | - |`)
  })

  it('refuses a file name two jobs made, and a file named like the pins file', () => {
    const twice = makeParts('twice', (parts) => writeFileSync(join(parts, 'rehost', 'files', LINUX_ARCHIVE), 'another file'))
    const r = runPins(twice)
    expect(r.status).toBe(1)
    expect(r.stderr).toContain(`pins: two jobs made a file named ${LINUX_ARCHIVE} (whisper-linux, rehost): one name, one file`)
    const named = makeParts('named', (parts) => writeFileSync(join(parts, 'rehost', 'files', PINS_FILE), '{}'))
    const s = runPins(named)
    expect(s.status).toBe(1)
    expect(s.stderr).toContain(`pins: rehost made a file named ${PINS_FILE}, the name of the pins file`)
  })

  it.each<[string, (parts: string) => void, string]>([
    [
      'a file whose bytes are not what its job recorded',
      (parts) => writeFileSync(join(parts, 'whisper-mac', 'files', MAC_ARCHIVE), 'changed on the way'),
      `pins: whisper-mac recorded ${MAC_ARCHIVE} as ${file(MAC_ARCHIVE).length} bytes, sha256 ${sha256(file(MAC_ARCHIVE))}, which is not what arrived`
    ],
    [
      'a file its job did not record',
      (parts) => writeFileSync(join(parts, 'rehost', 'files', 'extra.tar.gz'), 'not in the list'),
      'pins: rehost made extra.tar.gz, which its job did not record'
    ]
  ])('refuses %s', (_what, edit, line) => {
    const r = runPins(makeParts('record', edit))
    expect(r.status).toBe(1)
    expect(r.stderr).toContain(line)
  })
})
