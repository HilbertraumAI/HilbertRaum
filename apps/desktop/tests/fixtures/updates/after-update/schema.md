# How to read the "After the update" cases (F-32)

Data only. The shared words are `../handoff/schema.md`'s and `../owned-hashes/schema.md`'s; this file adds what is
new. Every expected value comes from the record row the case's `why` names (`docs/app-updates.md` at `b41b1f61`:
6.4 "W-74's rule", 6.9 "`updates/after-update.txt`, the card's facts", "The \"After the update\" card", "W-32's
lines"). A golden names catalog keys and codes, never a text.

## `world.json`

The state at the hook's step (2b) of a start of 1.1.0, before the reconcile's first write: `bundle`
(`<process.resourcesPath>/model-manifests`: a path and its exact bytes), `mirror` (the drive's
`<root>/model-manifests`), `models` (the files under the drive's `models/`), `table` (`owned-hashes.txt`), and
`sizes` (each id's download sizes summed, for reading the cases).

## `facts.json`

A case is `world.json` with `world` changes: for `bundle`, `mirror` and `models`, `{"only": [paths]}` keeps those
paths, `{"folder": "missing"}` removes the folder, and an object replaces the value (`{}`: nothing). `expect.lines`
with `eol: "lf"`: `updates/after-update.txt` after (2b) is these lines in this order, each followed by LF (one LF at the
end).

## `facts-file.json`

`read`: `bytes` (`text`, or `hex`, or `text` with `padTo`) -> `facts`: the fact lines the reader takes, in file order,
each in its normal form (`<bytes>` as a decimal number without leading zeros: `0400` is taken as `400`), or `"none"`
(no facts). `running` is 1.1.0 unless a vector names one. `crLines`: vectors whose bytes hold a CR (as hex).

## `channel.json`

A case gives `file` (the bytes of `updates/after-update.txt` at the call, or `null`; `{"text", "padTo"}`: padded as
`facts-file.json`'s `padding` says), `models` (files under `models/` added to the world's) and the channel's `answer`.
The running version is 1.1.0. Compare `newModels` and `changes` as sets.

## `card.json`

A case gives the window's inputs: `updated` (`status.drive.updated` names the running version), `afterUpdate` (the
channel's answer), `stored` (the profile's value under the storage key, as text; a list: each value alone), `slot`
(what the place's notice slot shows: `none` or a code; a list: each alone), `gate` (`allowed`, `policy`: the policy
forbids downloads, `switch`: the internet switch is off), `place` (`Home`, `AI Model`, `Settings > Updates`) and
`event` (words). Expected: `shows` (the card stands), `parts` (each with `part`, its keys: `keys`, `help`, `title`,
`items` with the parameters `name` and `sizeBytes`, `lines`, `then`; `reference` and `copyButton` for part (1)) or
`partsInOrder` (the part numbers only), `part3Then`, `buttons` (each by key, with what it `opens`), `afterX` (what an x
press does: `noticeCall`, `stored` afterwards, where it hides the card), `storedAfter`, `slotShows`.
