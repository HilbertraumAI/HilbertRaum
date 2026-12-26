import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse } from 'yaml'
import { tempRoot } from '../helpers/db-fixtures'
import { rawManifest, sha256, writeManifest } from '../helpers/manifest-fixtures'
import { filesUnder, REPO_ROOT } from '../helpers/repo-files'

// #1087: the drift check a maintainer runs by hand before every release tag (docs/model-policy.md "Re-verifying the catalog
// against upstream"). It answers one question, "does every live address still serve the pinned file?", so what these rows
// guard is a wrong yes: an address it never asked for, a file judged by another file's pin, a failure read as a match.
// Every answer comes from a stand-in `fetch`; nothing here reaches the network.

const SCRIPT = join(REPO_ROOT, 'scripts', 'check-catalog-drift.mjs')
type Answer = () => Response
interface Io {
  fetch(url: string, init: RequestInit): Promise<Response>
  print(line: string): void
  wait(ms: number): Promise<void>
}
const { checkCatalogDrift } = (await import(pathToFileURL(SCRIPT).href)) as {
  checkCatalogDrift(dir: string, io: Io): Promise<number>
}

/** Hugging Face's answer for a stored file: a redirect to its CDN, with the file's own hash and size on it. */
const serves = (sha: string, size: number): Answer => () =>
  new Response(null, {
    status: 302,
    headers: { location: 'https://cdn.example.test/x?signature=1', etag: '"not-the-hash"', 'x-linked-etag': `"${sha}"`, 'x-linked-size': String(size) }
  })
const status = (code: number): Answer => () => new Response(null, { status: code })
const noAnswer: Answer = () => {
  throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
}

/** Runs the check over `dir`; an address with no stand-in answer is a 500, which never reads as a match. */
async function run(dir: string, answers: Map<string, Answer>) {
  const requests: Array<{ url: string; init: RequestInit }> = []
  const lines: string[] = []
  const code = await checkCatalogDrift(dir, {
    fetch: async (url, init) => {
      requests.push({ url, init })
      return (answers.get(url) ?? status(500))()
    },
    print: (line) => void lines.push(line),
    wait: async () => {}
  })
  return { code, requests, lines, line: (part: string) => lines.filter((l) => l.includes(part)).join('\n') }
}

const REPO = 'https://huggingface.co/publisher/model-GGUF/resolve'
const pin = (name: string, revision = 'main') => ({ url: `${REPO}/${revision}/${name}?download=true`, sha256: sha256(name), size_bytes: name.length })
const single = (name: string, download: Record<string, unknown>) =>
  rawManifest({ id: name, local_path: `models/chat/${name}.gguf`, sha256: download.sha256, download })

const SHARDS = [1, 2, 3].map((n) => `big-0000${n}-of-00003.gguf`)
const SHARD_2 = pin(SHARDS[1])
const DEAD = { ...pin('dead.gguf'), withdrawn: '2026-08-20: the publisher removed the file (HTTP 404).' }

/** A catalog of one three-part model and one withdrawn model, and the answers of a day on which nothing is wrong. */
function shardedCatalog() {
  const dir = tempRoot('catalog-drift')
  const [first, ...rest] = SHARDS.map((name) => ({ local_path: `models/chat/${name}`, sha256: sha256(name), download: pin(name) }))
  writeManifest(dir, 'big.yaml', rawManifest({ id: 'big', ...first, files: rest }))
  writeManifest(dir, 'dead.yaml', single('dead', DEAD))
  const answers = new Map<string, Answer>(SHARDS.map((name) => [pin(name).url, serves(sha256(name), name.length)]))
  answers.set(DEAD.url, status(404))
  return { dir, answers }
}

describe.skipIf(!process.features.typescript)('check-catalog-drift.mjs (#1087)', () => {
  it('asks once, by a HEAD that follows no redirect, for every Hugging Face address the committed catalog holds, and names the rest', async () => {
    // Read without the tool's list of places: any mapping that holds an address and a hash. So a new kind of file in a
    // manifest that the tool does not know fails here instead of staying unchecked.
    interface Pin { url: string; sha256: string; size_bytes?: number; withdrawn?: string }
    const pinsIn = (node: unknown): Pin[] => {
      if (typeof node !== 'object' || node === null) return []
      const own = 'url' in node && 'sha256' in node ? [node as Pin] : []
      return [...own, ...Object.values(node).flatMap(pinsIn)]
    }
    const dir = join(REPO_ROOT, 'model-manifests')
    const pins = filesUnder(dir, /\.ya?ml$/i).flatMap((path) => pinsIn(parse(readFileSync(path, 'utf8'))))
    const asked = pins.filter((p) => new URL(p.url).host === 'huggingface.co')
    const others = pins.filter((p) => !asked.includes(p))
    expect(asked.length).toBeGreaterThan(0)
    expect(others.length).toBeGreaterThan(0)

    const day = await run(dir, new Map(asked.map((p) => [p.url, p.withdrawn ? status(404) : serves(p.sha256, p.size_bytes!)])))
    expect(day.lines.join('\n')).toContain('OK: every live model address serves the file its manifest pins.')
    expect(day.code).toBe(0)
    const committed = new Set(asked.map((p) => p.url))
    expect(day.requests.map((r) => r.url).filter((url) => committed.has(url)).sort()).toEqual([...committed].sort())
    for (const { url, init } of day.requests) {
      expect(new URL(url).host, url).toBe('huggingface.co')
      expect({ method: init.method, redirect: init.redirect, headers: init.headers }, url).toEqual({
        method: 'HEAD',
        redirect: 'manual',
        headers: { 'user-agent': 'check-catalog-drift' }
      })
    }
    expect(day.lines.filter((l) => l.startsWith('other host'))).toHaveLength(others.length)
  })

  it.each<[string, string, Answer, string, number]>([
    ['another file under the same name', SHARD_2.url, serves(sha256('new upload'), SHARD_2.size_bytes), 'REPLACED', 1],
    ['the pinned file, but another size than the manifest says', SHARD_2.url, serves(SHARD_2.sha256, 999), 'WRONG SIZE', 1],
    ['404 on a live address', SHARD_2.url, status(404), 'GONE', 1],
    ['401, the answer for a deleted repository', SHARD_2.url, status(401), 'GONE', 1],
    ['no answer', SHARD_2.url, noAnswer, 'NOT CHECKED', 3],
    ['a server error', SHARD_2.url, status(503), 'NOT CHECKED', 3],
    ['200 without the hash and size headers', SHARD_2.url, status(200), 'NOT CHECKED', 3],
    ['no answer on a withdrawn address (it is not known to be gone)', DEAD.url, noAnswer, 'NOT CHECKED', 3]
  ])('%s: that file alone is named, with its own exit code', async (_what, url, answer, state, code) => {
    const { dir, answers } = shardedCatalog()
    answers.set(url, answer)
    const day = await run(dir, answers)
    const files = new Map(day.lines.slice(0, 4).map((l) => [l.split(/ {2,}/)[2].split(':')[0], l.split(/ {2,}/)[0]]))
    const healthy = new Map([...SHARDS.map((name): [string, string] => [name, 'ok']), ['dead.gguf', 'withdrawn']])
    expect(files).toEqual(healthy.set(url === DEAD.url ? 'dead.gguf' : SHARDS[1], state))
    expect(day.code).toBe(code)
  })

  it('says for an address with a fixed revision what main serves today, and never judges by it', async () => {
    const revision = '4ca720788d1e01f1bff70c033e0d0028fd02e502'
    const held = pin('held.gguf', revision)
    const dir = tempRoot('catalog-drift')
    writeManifest(dir, 'held.yaml', single('held', held))
    const answers = new Map<string, Answer>([[held.url, serves(held.sha256, held.size_bytes)]])
    const main = pin('held.gguf').url
    for (const [answer, news] of [
      [serves(sha256('new upload'), 5), 'main has moved on to another file'],
      [serves(held.sha256, held.size_bytes), 'main still serves the same file'],
      [noAnswer, 'main could not be read']
    ] as Array<[Answer, string]>) {
      const day = await run(dir, answers.set(main, answer))
      expect(day.line('held.gguf')).toMatch(/^ok /)
      expect(day.line('held.gguf')).toContain(news)
      expect(day.code, news).toBe(0)
    }
  })

  it('a manifest the app refuses and a weight on another host are named and never pass, and neither hides a replaced file', async () => {
    const { dir, answers } = shardedCatalog()
    mkdirSync(join(dir, 'chat'))
    writeFileSync(join(dir, 'chat', 'broken.yml'), 'id: broken\n')
    const elsewhere = { ...pin('elsewhere.gguf'), url: 'https://files.example.test/elsewhere.gguf' }
    writeManifest(dir, 'elsewhere.yaml', single('elsewhere', elsewhere))
    const day = await run(dir, answers)
    expect(day.line('chat/broken.yml')).toMatch(/^NOT CHECKED /)
    expect(day.line('elsewhere.gguf')).toMatch(/^NOT CHECKED .*files\.example\.test/)
    expect(day.requests.map((r) => r.url)).not.toContain(elsewhere.url)
    expect(day.code).toBe(3)
    expect((await run(dir, answers.set(SHARD_2.url, serves(sha256('new upload'), 5)))).code).toBe(1)
  })

  it('runs as a program: an argument it does not know is a usage error, not a silent pass', () => {
    const cli = spawnSync(process.execPath, [SCRIPT, '--unknown'], { encoding: 'utf8', windowsHide: true, timeout: 60_000 })
    expect(cli.status).toBe(2)
    expect(cli.stderr).toContain('usage: node --no-warnings scripts/check-catalog-drift.mjs')
  })
})
