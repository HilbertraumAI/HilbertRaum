# The golden release payload (app-update wave, T5.1; plan C14)

Written on 2026-11-28 by the implementer of T5.1 (Opus 5.5), against the record `docs/app-updates.md` at `73f9917d`
(§2.4, the payload table and the members' row that T5.1 adds; §2.6; §4.3; §4.4; §5.10), **before
`scripts/release/make-payload.mjs` existed and without running it**: `expected-payload.json` is not the output of the
code it judges. `release-tooling-payload.test.ts` runs the tool on a throw-away git repository made from these files and
compares its output with `expected-payload.json` byte for byte. Locked by `../../golden-fixtures.sha256`.

| File | What it is | Source of its bytes |
|---|---|---|
| `artifacts/HilbertRaum-1.2.0-portable.exe`, `artifacts/HilbertRaum-1.2.0-mac-arm64.app.zip`, `artifacts/HilbertRaum-1.2.0.AppImage` | stand-ins for the three apps of version 1.2.0 (one line of text each; none is a program or an archive) | written by a stand-in writer of the task (its bytes stated in it, kept with the wave's working papers, `impl/p5/T5.1/`) |
| `apply/apply.cmd`, `apply/apply.sh` | stand-ins for the two apply scripts (CR LF and LF; they do nothing) | the same writer |
| `launchers/start-hilbertraum.cmd`, `launchers/start-hilbertraum.command`, `launchers/start-hilbertraum.sh`, `launchers/read-me-first.txt` | stand-ins for the checkout's `launchers/Start HilbertRaum.cmd`, `Start HilbertRaum.command`, `start-hilbertraum.sh` and `READ ME FIRST.txt` (the manifest's path rule holds no space, so the test copies each to its root name) | the same writer |
| `desktop-package.json` | the checkout's `apps/desktop/package.json`: version `1.2.0` | by hand |
| `runtime-sources.yaml` | the checkout's `model-manifests/runtime-sources.yaml`: made-up pins `b13000`, `v1.9.0`, `3.9.0` and an `ocr` block (language data, no engine) in the shape the app's validator reads | by hand |
| `inputs.json` | the release's inputs file: `min_upgrade_from`, the three floors, a test summary in `en` and `de` (no product text), `engine_min`; its keys in another order than the payload's on purpose | by hand |
| `expected-payload.json` | the payload: one line of UTF-8, no byte-order mark, no newline at the end | by hand, below |

## How `expected-payload.json` was written

By hand, field by field, in the order and form of record §2.4 (T5.1's rows): `format` 1, `product` `hilbertraum`,
`kind` `release`, `channel` `stable` (§2.4 "Later writers: the fixed values"); `version` from `desktop-package.json`;
`issued` `2027-03-15T09:30:00Z`, the committer date the test gives its commit (`2027-03-15T10:30:00+01:00`) in UTC to
the second (§2.4 `issued`, §5.10); `min_upgrade_from`, `requires` (in the order `win32`, `darwin`, `linux`) and
`summary` (in release 1's code order, `en` first) from `inputs.json`; `engines` from `runtime-sources.yaml`'s three
engine families and `engine_min` from `inputs.json`, both in the order `llama_cpp`, `whisper_cpp`, `kiwix_tools`
(§2.4 `engines`, `engine_min`); `files` sorted by name, each entry `name`, `size`, `sha256`, then `group` where the
member has one, `role`, then `install_as` where the root name is no member name (§2.4, the members' row; §4.4).

Each size was read with `wc -c` and each sha256 with `sha256sum` over the stand-in files (two of them, `start-hilbertraum.cmd`
and `apply.sh`, again with Windows' `certutil -hashfile … SHA256`): none was computed by the tool.

## Who reads these files

`tests/integration/release-tooling-payload.test.ts` (T5.1's rows: the golden, determinism, `issued`, the members, the reader's
acceptance, the writer duties). The stand-ins are not P6's goldens (`../updates/`), and no P5 tool makes a golden.
