# Recorded GitHub job-log heads (app-update wave, T5.7 fix round 1, M-2)

The "Set up job" heads of three real GitHub Actions job logs, the first 21 lines of each, kept byte for byte (LF line
ends; the raw Windows log starts with the byte-order mark GitHub writes; each `gh run view` file holds GitHub's mark after
its first line's job and step, and a second one at the file's start, written by the tool that saved the capture): the inputs of `scripts/release/archive-toolchain.mjs`'s
runner-image reading (record §9.9: "each job's runner image and its version, read from the 'Set up job' block's `Runner
Image` group in the form GitHub writes it"). They were taken by the orchestrator of the app-update wave from the public
repository `HilbertraumAI/HilbertRaum` and named in `impl/p5/T5.7/review-disposition.md` (M-2); this round copied them
here unchanged (their sha256 are the sources'), each under its source's name with the extension `.joblog` for `.txt`:
the repository's byte-order-mark net (`repo-hygiene.test.ts`, TQ-1) walks every `.txt` file under `tests/` and refuses one
that starts with the mark, a trap for text written by a tool; these files are captures whose mark is GitHub's, kept on
purpose, and `.log` is a name `.gitignore` drops. Locked by `../../golden-fixtures.sha256`, and `.gitattributes`'s
`apps/desktop/tests/fixtures/** -text` keeps their bytes on every system.
`tests/integration/release-tooling-archive.test.ts` reads these files only: no test goes to the network.

| File | Source | Form | Its `Runner Image` group |
|---|---|---|---|
| `windows-raw-head.joblog` (source `windows-raw-head.txt`) | job 140944212166 of CI run 46133693749 (a `windows-2025` job) | the raw job log: `<timestamp> <text>`, the byte-order mark kept | `Image: windows-2025-vs2026`, `Version: 20261123.321.1` |
| `linux-ghview-head.joblog` (source `linux-ghview-head.txt`) | run 46290418885, the job "whisper-cli for Linux x64 (ubuntu:22.04, glibc 2.34 at most)" | `gh run view --log`: `<job>\t<step>\t<timestamp> <text>`, the job log's own byte-order mark after the first line's prefix | `Image: ubuntu-24.04`, `Version: 20261122.23.1` |
| `mac-ghview-head.joblog` (source `mac-ghview-head.txt`) | run 46290418885, the job "whisper-cli for macOS arm64" | as the Linux file | `Image: macos-15-arm64`, `Version: 20261123.0558.1` |

Each head holds, before the `Runner Image` group, a `Runner Image Provisioner` group whose own `Version:` line is no
runner image's (`20261111.635`), and an `Operating System` group. The expected values in the table above are the lines as
GitHub wrote them, read here by eye, never by the tool.
