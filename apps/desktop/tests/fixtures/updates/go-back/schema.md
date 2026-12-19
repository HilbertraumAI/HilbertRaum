# How to read the "Go back" cases (T7.5b: F-6, F-13, F-14, F-19, F-20 P8 adds)

Data only. The shared words are `../handoff/schema.md`'s (the hand-off channel's calls and answers, `justBeforeTheSpawn`,
`sameBytesAs`, `lastResult`, `window`) and `../owned-hashes/schema.md`'s (the P8 drive entries); this file adds what
is new. Every expected value comes from the record row the case's `why` names (`docs/app-updates.md` at
`b41b1f61`: 6.10 "P8's \"Go back\" values", 8.5 "When \"Go back\" writes, and what", 5.4 "After a failed spawn" and
5.8 "F-20 (P8 adds)").

The host is a packaged app of version 1.1.0, the drive's app, on a prepared drive; `<t>`, the target, is 1.0.0. The
bundle is `../owned-hashes/world.json`'s (`apply/apply.cmd`, `apply/apply.sh` among it). `bases.json` holds the two
drive states, `ready` and `back-folder`, and the record's exact bytes before and after a "Go back".

## Calls

`{ action: "back" }` takes no other argument (6.10 "The channel"); `confirm` and `abort` finish it with the dialog's
token, as for `restart`. `event.calls` lists the calls in order; `event.call` is one call.

## The expected end P8 adds

| Key | Meaning |
|---|---|
| `offered` (`offered.json`) | the window shows "Go back to version {n}" (`updates.goBack.button`), with `version` its `{n}`; read from `updates:status`'s `drive.goBack` (`{ version }` when offered, null when not; record 5.7, T7.5b STOP 1) |
| `window.keys`, `window.lead`, `window.reference`, `window.keysOf` | the keys a refusal shows; `lead`: the lead line above it (`updates.goBack.refusedLead`, or `false`: none); `reference`: the reference code shown; `keysOf`: words naming the approved message whose keys it shows |
| `window.dialog`, `window.box` | the dialog's keys; main's native box's keys |
| `log` | the P8 lines and the hand-off lines the event appends, in order (a `back` call's hand-off lines name the running version, 1.1.0) |
| `justBeforeTheSpawn` | the drive just before the spawn (shared schema), with P8's entries |
| `lockBefore` | these paths are written after the teardown and the lock (6.10 "The order") |
| `contentRestored` | the four counts of the `content-restored` line (its `version` is `<t>`, 1.0.0) |
| `ga19`'s `cases` | variants of one case: each its own `host`, `set`, `faults`, and the `code` or `answer` the first applying check gives |
