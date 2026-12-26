# Provenance of P8's addendum: `writes-p8.json`

An addendum to this folder (F-13 P8 adds): one new file; `vectors.json`, `expected-record.json`, `kit-support.json` and
their `PROVENANCE.md` stand unchanged. Written from the record alone by the wave's golden writer (Opus 5.5, task T8.0g,
Delta-140, 2026-12-18), before any of PR-8a's code existed: `docs/app-updates.md` on `feat/updates-drive-content`,
begun at `14f6a7eb`, first finished at `c57dbdcc` (that commit changed no row used here) and settled at **`b41b1f61`**
(c57dbdcc and the orchestrator's 21 edits tagged "T8.0g STOP Sn" / "T8.0g Q1/Q3/Q4", among them 8.5 "What it logs",
tagged "T8.0g STOP S3"; `impl/p8/T8.0g/stop-rulings.md`). No code was read.

## The rows behind it

8.5 "P8's in-app writes", every row: "When the hook writes", "What the hook writes" (format, app_version by
`chooseAppVersion`, systems, files; then the existing record's other own fields in `JSON.parse`'s order; a fresh
record puts `highest_version_seen` last), "`highest_version_seen`" (the higher in SemVer precedence of the running
version and a valid existing value; equal in precedence but not byte for byte: the existing one stays; invalid or
absent counts as none), "The hook by the reader's kind" (absent or damaged not-json/empty/not-an-object: a fresh
record, `replaced=damaged`; damaged not-a-file and a `config/` that is not a real folder: not written), "When \"Go
back\" writes, and what" (only a record with a valid `app_version` other than `<t>`; `highest_version_seen` and every
other field kept as they stand), "How both write" (`config/drive-release.json.tmp`, a file or link there removed first,
flushed, renamed over; `config/kit-support.txt` never touched), "What it logs" (`release-written version= seen= by=
result=`, `replaced=damaged`, `reason=`, `err=<E> syscall=<C>` on a failed call). The tree, the apps and the files' hashes
are `vectors.json`'s golden tree with its running app 0.2.0; the record's bytes are `expected-record.json`'s form
(`JSON.stringify(object, null, 2)` and one LF).

## Readings this addendum takes

- P12/P13: `chooseAppVersion` as 8.5 cites it: "else the existing value a root app still carries", "else omitted"; an
  omitted `app_version` logs `version=none`.
- G02 to G05: "\"Go back\" logs a line only when it writes or fails", so a record that needs no write logs nothing.
- P15's failed call is the rename; its fields are `err=EPERM` and `syscall=rename`.

## Open point: none (S3 resolved)

**S3: resolved** at `b41b1f61` (8.5 "What it logs", tagged "T8.0g STOP S3"): the failed call's error code is written
`err=<E>`, as in every earlier event (`code=` stays an `UPD-*` reference; reading (b)). P15 asserts `err=EPERM`; the
F-11 lines are `../f11-update-log/vectors-p8.json`'s `p23` to `p25`.

## Not asserted here

The reasons `too-large` and `read-back` (they would need the reader's size limit, which 8.5 does not restate), a read
that fails just now (`unreadable`), and "Go back"'s refusals before the lock (`../../updates/go-back/answers.json`).
