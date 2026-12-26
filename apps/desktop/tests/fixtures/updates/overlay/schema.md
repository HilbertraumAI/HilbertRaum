# How to read the overlay cases (F-28)

Data only. The shared words are `../handoff/schema.md`'s and `../owned-hashes/schema.md`'s; this file adds what is
new. Every expected value comes from the record row the case's `why` names (`docs/app-updates.md` at `b41b1f61`,
6.2 "P8's G-3 values" and 6.11 F-23). Manifests are held whole as text (`{"text": ...}`).

## `discovery.json`

A case calls `discoverModelManifests({ bundled, overlay })` with two folders the harness makes:

- `bundled`: the bundle folder's files (a path relative to the folder and its bytes), or `null` (no bundle).
- `overlay`: the overlay folder's files, or `null` (no overlay), or one of: `{"missing": true}` (the path names
  nothing), `{"isFile": "<bytes>"}` (a regular file stands at the path), `{"linkTo": {...files}}` (a link at the
  overlay's own path to a folder holding these files: a junction on `win32`, a symbolic link elsewhere).
- `faults`: as the shared schema; `<overlay>` names the overlay folder.
- `running`: the app version F-23's minimum is compared with (default: the file's `running`).

`expect` is the answer: `manifests` and `unsupported` as `{ id, from, file }` (`from`: `bundled` or `overlay`; `file`:
the path inside that folder), in order; `errors` as `{ from, file }`; `shadowed` as `{ id, file }` (overlay files).
How the build spells an entry (the parsed manifest, an absolute path) is its own: the case asserts the id, the folder
and the file of each, and the order where the record states it.

## `sources.json`

Inputs: `packaged` (`app.isPackaged`), `driveApp` (`isDriveApp`), `env` (the value of `HILBERTRAUM_MANIFESTS_DIR`:
`null` unset, `""` set and empty), `os`, `given` (words). `expect`: `{ bundled, overlay }` as folders, each with the
placeholders `<resources>` (`process.resourcesPath`), `<root>` (the drive root the app finds by itself), `<checkout>` (a
dev checkout), `<cwd>` (the working folder `path.resolve` uses), or `null`. Whether an overlay can be used is
`discovery.json`'s, not this file's.

## `skills.json`

Inputs as `sources.json`, `given` naming what lies where; `expect` names the app-skills folder the app reads
(`appSkillsDir`), whether a skill folder only the drive holds is listed, and what P8 writes there.
