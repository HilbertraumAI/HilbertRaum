# How to read the engine-after-an-update cases (record 6.5)

Data only. The words are `../engine-pins/schema.md`'s; the world, the bases and the archives are
`../engine-pins/world.json`'s. This file adds what is new here. Every expected value comes from the record row
the case's `why` names (`docs/app-updates.md` at `d2d2241b`, 6.5 "P8's engine values after an update"). Nothing here
freezes (6.5: "The offer is the running version's own, so nothing here freezes"). These are the rows T8.5a, T8.5b
and T8.4 build against.

## The files

| File | Holds |
|---|---|
| `offer.json` | when the offer stands, which families it names, the engine status's `afterUpdate` and `interrupted`, and the AI Model screen's engine notice |
| `consent.json` | what `EngineConfirmDialog` shows for each way |
| `file-way.json` | "Install AI engine from a file": the file window, matching by bytes, the copies, the answers and job ends, the window's texts per word, the audit events |
| `definitions.json` | the drive's `model-manifests/runtime-sources.yaml` and `DRIVE-NOTICES.md` after an engine job (T8.4) |

The card's part (2) is `../after-update/card-engine.json`.

## Words added here

| Key | Meaning |
|---|---|
| `window.aiModel` | the AI Model screen's engine notice: `form` `afterUpdate` (its `title` key, `keys` in order, `buttons` by key with `primary`) or `asBuilt` (#516's notice as built); `notKeys`: keys not shown there |
| `expectByOs` | the expectation for each host system |
| `dialog` | `title`, `kind`, `items` (per family, the archives the consent names, by archive key), `keys`, `keysOrder` (pairs, the first above the second), `notKeys`, `confirm` (the confirm button's key) |
| `answer` | the channel's answer: `started`, `cancelled` or `refused` (6.5 "Refusals and failures") |
| `word` | a refusal's closed word |
| `fileWindow` | `not opened`: the system's file window does not open |
| `jobEnd.files`, `jobEnd.missing` | the job's values: the wrong files' base names; the archive names still missing (`{name:<archive key>}`) |
| `ignored` | the job's `ignored` list, in order |
| `window.message` | the job's or the refusal's message, in order: each key with its `params` |
| `window.done`, `window.under` | the done line; what stands under it (`"none"`: nothing does) |
| `progress` | the progress line's key while files are copied |
| `before` | the window before the click: each button with the line under it (`gateLine`) and whether it is enabled |
| `while` | what holds at a named moment of the job (`at`, `path`, `is`) |
| `never` | paths that never exist while the job runs |
| `neverLogged` | names that are written to no log: not to the app's log, not to `updates/update.log`, not into an audit event |
| `audit` | as `../engine-pins/schema.md` says. `messageStarts`: the fixed English message begins with this text |
| `writes` | per path: `none` means no write at all (no `<path>.tmp`, no rename) |
| `noTmpLeft` | no `<path>.tmp` stands after the job |
| `texts` (`file-way.json`) | each word to the key the window shows for it (T8.C's keys; never a text) |
