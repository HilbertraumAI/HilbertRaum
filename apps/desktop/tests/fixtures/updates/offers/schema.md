# How to read the offer cases (F-19)

Data only. The shared words (a case, the host, the drive, the placeholders, the expected end) are
`../handoff/schema.md`'s, and the drive states are `../handoff/bases.json`'s. This file adds what is new here. Every
expected value comes from the record row the case's `why` names (record 5.7, table B.8 and "PR-7b's offer and notice
values").

## The files

| File | Holds |
|---|---|
| `offers.json` | `status`'s `offer` for each state of the drive (the matrix), the two offers' codes, keys and buttons, and where each place shows them |
| `older-than-drive.json` | the older-than-drive check as inputs and answers, the start that answers it, the same answer later in a run, and its notice |

## The matrix (`offers.json` `matrix`)

Each case is the drive when the start step has ended (both parts), and the `offer` field of the next `updates:status`
answer.

- `drive`: as in the shared schema. `lastResult` beside it is short for `updates/last-result.txt`: its lines, oldest
  first, each written as LF, the line, LF; `null`: no file.
- `given`: what else holds (a run state the drive alone does not show).
- `offer`: `null`, `{"kind": "continue", "version": ...}` or `{"kind": "ready", "version": ...}` (record 5.7 `offer`).
- `staged`, `inProgress`: the same answer's fields, where the record states them.
- `card: true`: the prepared update's card still shows, with "Don't install this update", though nothing is offered.

## The older-than-drive check (`older-than-drive.json` `check`)

`platform`, `running` (the running version) and `root` (the entries of the drive root that matter: a name, or an object
with `name` and `kind`: `file` (the default), `link`, `folder`, and `hidden: true` for a hidden Windows file). `answer`
is `null` or `{"version": ...}`.
