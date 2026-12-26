# How to read the owned-hash and reconcile cases (F-29)

Data only: nothing here is run. The shared words (a case, `id`, `why`, `host`, `drive` with `base` and `set`, the
placeholders, `expect` with `log`, `after`, `paths`, `rest`) are `../handoff/schema.md`'s. This file adds what is new
for PR-8a's folders: `../owned-hashes/`, `../overlay/`, `../after-update/`, `../hook/` and `../go-back/` read their
cases with these words too. Every expected value comes from the record row the case's `why` names
(`docs/app-updates.md` at `b41b1f61`).

## The world (`world.json`)

- `texts`: named file contents. Each has `text` (the exact bytes as a JSON string; a CR is written `\r`), `sha256`
  (of those bytes) and `bytes`. A drive or bundle entry `{"t": "<name>"}` is a regular file with that text's bytes.
  Manifests are written by one template (the shape of `../../readers/f23-manifests/single/a01-base.yaml`); every
  manifest of P8's folders is held whole as text, so no template needs to be applied. Every hash in a manifest is a
  lower-case hex string that holds a letter: 64 digits alone would read as a YAML number (T8.0g round 3).
- `tables`: the owned-hash tables, each as `text` (the exact bytes of `owned-hashes.txt`, a TAB written `\t`).
- `bundle`: `<process.resourcesPath>` (record 6.2 "The bundled files"): a path under it and the text name of its
  bytes; `{script:apply.cmd}` and `{script:apply.sh}` the running version's own scripts (any bytes, kept byte for byte);
  `{table:golden}` the golden table's text. The running version is 1.1.0.
- `sourceOf`: the bundle file `S` of an owned drive path `P`.

## A case's own keys

| Key | Meaning |
|---|---|
| `host.running` | the app's version; **1.1.0 in P8's folders** unless a case names another |
| `host.packaged` | `app.isPackaged`; default `true` |
| `host.os` | as the shared schema; **`win32` in `../hook/`** unless a case names one (the macOS cache prune's line is no case there) |
| `table` | which table `<resources>/owned-hashes.txt` holds: `golden` (default), `renamed`, `none` (no file), `other-header` |
| `bundle` | changes to `world.json`'s bundle: a path and a text name, `{"text": ...}`, `{"tableOf": "golden", "header": ...}` (the golden table with another first line) or `null` (no file there) |
| `drive.base` | a base of this folder's `reconcile.json` `bases`, or of another file as `<file>#<name>` (`../confirm/cases.json#bases.updated`: that file's base) |
| `event.faults` | as the shared schema (`op`, `path`, `code`, `syscall`); `op` may be `chmod`, `rename`, `readdir`, `spawn` |

## Drive entries P8 adds

- `{"t": "<name>"}`: `world.json`'s text; `{"t": ..., "mode": "0755"}` in `after`: that text, and the file's mode
  0755 (`stat` mode & 0o777).
- `{"repeat": "<one character>", "bytes": <n>}`: a regular file of that byte repeated `n` times.
- `{"envelope": {"version", "signer", "lists"}}`: `updates/applied/<version>.dsse.json` as the apply keeps it: a DSSE
  envelope whose payload names `version` and whose `files[]` hold, for each root path of `lists`, that path and the
  sha256 of the bytes the base gives it (before the case's `set`). `signer: "embedded"`: it verifies under a key the
  build under test embeds; `"unknown"`: under none. The harness makes the key pair at test time; no file here holds a
  key, a signature or a seed.
- `{"record": {...}}`: `config/drive-release.json` as a record whose fields are these (`files` in words, or
  `filesPaths`: the `files` entries' paths in order); `keysInOrder`: its keys in this order.
- `{"lines": [...], "eol": "lf"}` as the shared schema: these lines in this order, each followed by its LF (also for
  `updates/after-update.txt` and `updates/previous/content/added.txt`, record 6.9 and 6.10 as settled by the T8.0g STOP
  points S5 and S11).
- `{"bundle": "<path under resources>"}`: a byte copy of that bundle file. `{"hardLinkOf": "<path>", "t": ...}`: a
  second name of the file at that path.
- `{"link": "<path>"}`, `{"junction": "<path>"}`: as the shared schema.
- In `after.paths`, a string is that word: `"absent"`, `"unchanged"`.

## The expected end P8 adds

| Key | Meaning |
|---|---|
| `log` | the `update.log` lines of the event, in order, without the time field, as the shared schema; `{os}` the platform |
| `order` | the paths the reconcile wrote or removed, in the order it did so |
| `noTmpLeft` | no `<P>.tmp` stands after the run |
| `hookLog` | in `../hook/`: the lines of P8's hook events (`reverified`, `content-saved`, `reconciled`, `release-written`, `cache-pruned`) the start appends, in order, and no other line of those events; other events' lines are not asserted |
| `hookLogIncludes`, `hookLogHead`, `logHead` | these lines appear in this order (`Head`: as the first ones); others of the events are not asserted |
| `noLinesOf` | no line of these events |
| `sameAs` | the case's drive or end is that case's |
| `then` | what a later event meets (words) |
| `<n>` | in a line: a count the record leaves to the task that builds it (`../hook/order.json` `or05`, its `open`); the rest of the line is asserted |

## This folder's files

| File | Holds |
|---|---|
| `world.json` | the texts, the two tables and the bundle every P8 folder builds on |
| `table.json` | the table's format and its reader: bytes -> the lines it takes (`[path, sha256, version, shipped]`) or `table: "none"`; `padTo`: the text, then one line of the byte `a` and one LF, so the file is exactly that many bytes |
| `owned-paths.json` | which drive paths are owned, which the reconcile never writes, the chat group, shipped and retired by the golden table, the owned paths of (a) with no usable table |
| `reconcile.json` | the reconcile per path: the drive before (`bases`, `set`), the table and bundle, the drive after, the `reconciled` line |
