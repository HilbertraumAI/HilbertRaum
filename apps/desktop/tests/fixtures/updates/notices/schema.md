# How to read the notice cases (F-20)

Data only. The shared words (a case, the host, the drive, the placeholders, the expected end) are
`../handoff/schema.md`'s, and the drive states are `../handoff/bases.json`'s. This file adds what is new here. Every
expected value comes from the record row the case's `why` names (record 5.3 `last-result.txt` and `last-result.seen`,
5.7 "One notice at a time" and "PR-7b's offer and notice values", 5.8 table B.9). A golden names codes and catalog
keys, never a text.

## The files

| File | Holds |
|---|---|
| `codes.json` | each `last-result.txt` code: the notice release 1 shows for it, its keys, its own buttons, its rank, whether it carries the copy button, whether the version is offered again; the notice channel's code list; "Last update attempt"'s keys |
| `outcome.json` | `status`'s `outcome` and `lastAttempt` for a given `last-result.txt`, `last-result.seen` and drive |
| `channel.json` | the notice channel `updates:notice`: `shown`, `closed`, the `notice` line, the bytes of `last-result.seen` |
| `places.json` | one notice at a time: which notice each place shows when several stand |

## `outcome.json`

- `lines`: `updates/last-result.txt`'s lines, oldest first. A plain string is written as LF, the line, LF (the app's
  and bash's form); `{"crlf": "<line>"}` as CR LF, the line, CR LF (cmd's form, record 5.1 G0). `null`: no file.
- `seen`: `updates/last-result.seen`'s bytes as text, or `null` (no file).
- `drive`: the base the two files lie on (default `staged`: nothing in progress), by its name, or as an object with
  `base` and `set` as in the shared schema.
- `outcome`: the `outcome` field of the next `updates:status` answer: `null`, or `{code, version, params}`.
- `lastAttempt`: the same answer's `lastAttempt`: `null`, or `{code, version}`.

## `channel.json`

A sequence is a list of calls of `updates:notice` on one process, in order; `arg` is the argument as the window sends
it. Each call names its `answer` (`noted` or `ignored`), the `log` lines it appends (shared schema: without the time
field) and, where it writes it, `seen`: the exact bytes of `updates/last-result.seen` afterwards. `seen: "unchanged"`:
the file is as before (absent when it was absent).

## `places.json`

`standing` lists what stands at once: an `outcome` code, the sweep's notice, `UPD-UPDATED`, an `offer`,
`UPD-POLICY-UNREADABLE`, a reminder. `shows` gives, for each place, the code its one notice place shows (`null`:
none).
