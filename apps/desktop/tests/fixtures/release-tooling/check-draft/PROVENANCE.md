# check-draft's recorded answers (app-update wave, T5.3; plan Δ-79 row 38)

Recorded on 2026-11-28 by the implementer of T5.3 (Opus 5.5) with gh 2.96.0 on Windows 11, against the public
repository `HilbertraumAI/HilbertRaum`. Only read-only gh commands ran (`gh release view`, `gh run list`, `gh api` GETs);
nothing was created, changed, uploaded or run on GitHub, and nothing else went to the network. The recorder is kept with
the wave's working papers (`impl/p5/T5.3/record/record-gh.mjs`, with its log). Each answer is reduced to the fields
`scripts/release/check-draft.mjs` reads; the reductions keep no account login or name (none of the kept fields holds
one, so none had to be replaced by `example-user`). Locked by `../../golden-fixtures.sha256`.
`tests/integration/release-tooling-check-draft.test.ts` (and the mirror rows of `release-tooling-archive.test.ts`,
through `tests/helpers/release-tooling-scenarios.ts`) read these files only: no test goes to the network.

| File | Command (all with `--repo HilbertraumAI/HilbertRaum`, or the `repos/HilbertraumAI/HilbertRaum` path) | Kept |
|---|---|---|
| `gh-answers/release-view-v0.1.66.json` | `gh release view v0.1.66 --json tagName,isDraft,isPrerelease,publishedAt,assets` | `tagName`, `isDraft`, `isPrerelease`, `publishedAt`; each asset's `name`, `size`, `digest`, `state` (dropped: `apiUrl`, `contentType`, `createdAt`, `downloadCount`, `id`, `label`, `updatedAt`, `url`) |
| `gh-answers/releases-latest.json` | `gh api repos/…/releases/latest` (the Latest pointer) | `tag_name`, `draft`, `prerelease`; each asset's `name`, `size`, `digest`, `state` (dropped: `author` and every asset's `uploader`, which name accounts, the URLs, ids, dates, the notes) |
| `gh-answers/releases-list.json` | `gh api --paginate repos/…/releases?per_page=100` (one page of 16) | each release's `tag_name`, `draft`, `prerelease` (no draft was listed when recorded; the recorder refuses one) |
| `gh-answers/commit-v0.1.66.json` | `gh api repos/…/commits/refs/tags/v0.1.66` | `sha` |
| `gh-answers/run-list-release-v0.1.66.json` | `gh run list --workflow release.yml --commit <that sha> --json databaseId,status,conclusion,headSha,workflowName,event` | as answered (one green `release` run): the shape of a green run, since `update-walk.yml` does not exist before P11a |
| `gh-answers/run-list-update-walk-missing.json` | `gh run list --workflow update-walk.yml --commit <that sha> --json …` | gh's exit status (1), its standard output (empty) and its error line (HTTP 404: the workflow does not exist yet) |
| `gh-answers/run-list-update-walk-49436639116.json` | `gh run list --workflow update-walk.yml --commit dc8d8a4b17c0902e32cb5a201ba08b87fb15f250 --json databaseId,status,conclusion,headSha,workflowName,event`, gh's answer on 2026-12-15, taken by the P11a orchestrator once run `49436639116` (the push of `walk/p11a-1`, T11.1's first hosted walk) had ended; added by T11.1's fix round 1 (review S3-7) | byte for byte as gh printed it (one run, `completed`, `failure`, `push`, `update-walk`): the real shape of this workflow's runs. A failed walk is no walk: it serves the refused row, its commit made the tag's |

What these answers are, on 2026-11-28: v0.1.66 is the Latest release, a DIY release published without pre-release and
without an envelope (`hilbertraum-release.dsse.json`): the GAP-38 state, which the post-publish check refuses for a DIY
release from release 1 on. `releases/latest/download/hilbertraum-release.dsse.json` was **not** fetched (no network
beyond gh): the rows that need its answer use a status-only stand-in (HTTP 404), which is what GitHub answers for an
asset name the Latest release does not carry.

Rows that need a draft, a Kit release or an update-walk run (none existed on 2026-11-28; on 2026-12-15 one failed run,
recorded above, and no green one) take these answers' shapes and change only the values a scenario names (the tag, the
flags, the assets' names, sizes and digests, a run's commit, conclusion or event), field for field in the recorded form.
A green walk run is release.yml's recorded run with the walk run's workflow name and event.

## `authenticode/node-24.13.0-certificate-table.der`

The certificate table (the PE security directory's bytes: one `WIN_CERTIFICATE`, revision 2.0, type 2, a PKCS#7
SignedData) of the Windows program `node.exe` of Node.js v24.13.0 for Windows x64 as installed on this box (the
program's sha256 `d14ba95cdce1ef7dc9ad3ac74949ca5db38b27378ee30f30a23cf26f9e875a11`, 89,953,280 bytes; the table at offset
89,937,408, 15,872 bytes), cut out byte for byte by `impl/p5/T5.3/record/extract-authenticode.mjs`. It holds public
certificates, signed attributes and signatures only, no private key and no program code. Its signer carries an RFC 3161
timestamp (1.3.6.1.4.1.311.3.3.1) from "Microsoft Public RSA Time Stamping Authority", genTime 2026-01-12T18:54:58Z, the
timestamp authority Microsoft's Artifact Signing uses. The RFC 3161 rows wrap it in a minimal PE stand-in made at test
time (no program) and change single bytes of it to make each refusal.
