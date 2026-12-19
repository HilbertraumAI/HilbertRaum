# How to read the post-update hook cases (F-22 P8 adds)

Data only. The shared words are `../handoff/schema.md`'s and `../owned-hashes/schema.md`'s (the P8 drive entries,
`hookLog` and its kin, the `<n>` mark); this file adds what is new. Every expected value comes from the record row
the case's `why` names (`docs/app-updates.md` at `b41b1f61`: 6.9 "P8's post-update values", 6.10 "The previous
content set", "Who saves it, and when", 8.5 "P8's in-app writes").

The host is a packaged app of version 1.1.0 on `win32` unless a case names otherwise; the bundle is
`../owned-hashes/world.json`'s. `bases.json` holds the drive states; `updated-p8` extends
`../confirm/cases.json`'s base `updated` (a base of another file is named `<file>#<path to it>`).

## The event

`event.start: true`: the app starts on the drive and its first window comes up; the confirmation (F-22, as built)
runs, and the hook after it in the same run of `confirm()` when its trigger holds. `during`: what happens while the
hook runs, with the step it comes after (`(2a)` the re-verification, `(2b)` `after-update.txt` and the previous
content set, `(2c)` the reconcile, `(6)` the record write; the record's numbering, 6.9 "The order").

## The expected end

| Key | Meaning |
|---|---|
| `hook` | the hook runs in this start (its trigger holds) |
| `perDrive` | its per-drive part, (2a) to (2c) and (6), runs (`true`), is done (`"done"`: it does not run) |
| `hookLog`, `hookLogIncludes`, `noLinesOf` | `../owned-hashes/schema.md` |
| `contentSaved` | a `content-saved` line given as `line` with `then` keys (as the shared schema's `then`) and its `open` points (values the record leaves to T8.3; `PROVENANCE.md`) |
| `events` | the window events main broadcasts (`models:afterUpdateChanged`, no payload) |
| `status` | fields of the next `updates:status` answer's drive part (`appDamaged`, `outcome`) |
| `while` | what holds at a moment of the run: `goBackOffered` (`updates:status`'s `drive.goBack` is not null; record 5.7, T7.5b STOP 1), the answer of a `back` call |
| `killedAfter` (`rerun.json`) | the step after which the earlier start was killed; the case's drive is what that kill left |

`reverify.json` `notice` gives the notice the re-verification raises, once for the file; its cases give the
`reverified` line (`line`) and `status.drive.appDamaged` (`appDamaged`).
