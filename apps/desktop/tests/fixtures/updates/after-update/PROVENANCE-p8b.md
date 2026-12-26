# Provenance of PR-8b's addendum: `card-engine.json`

An addendum to this folder (F-32's card, its part (2): the engine offer): one new file. Every file PR-8a's golden
writer left here stands unchanged. Written from the record alone by the wave's golden writer (Opus 5.5, task T8.0h,
2026-12-20), before any of PR-8b's code existed: `docs/app-updates.md` at **`d2d2241b`** on `feat/updates-engines`.
No code was read. The keys come from T8.C's key list (`impl/p8/T8.C/keys-en-de.json`), used only for which keys
exist.

## The rows behind it

- 6.5 "Where it shows; one card, one primary": part (2) in the card; the AI Model notice's after-update form when
  the card is not there; never both; all buttons secondary, "Go to AI Model" too.
- 6.5 "The card's part (2): before, during, after": the keys before the consent, `updates.engine.installing` and
  the progress line during, the message and the buttons after a failure, the done line by parts after a success.
- 6.5 "A cut-off install": `updates.engine.interrupted` above the two buttons.
- 6.5 "The file way, the internet switch and the policy": `computeDownloadGate`'s line under the download button
  only.
- 6.5 "When the offer stands": where the offer does not stand, there is no part (2).
- 6.9 "The 'After the update' card": when the card shows; part (1)'s help `helpWithNews` when part (2) shows;
  "Go to AI Model" on Home (Browse models when part (3) shows).

`card.json`'s `notAsserted` says "part (2): left empty by PR-8a (6.9); PR-8b's engine part has no heading of its
own (c57dbdcc)". These cases fill that in, with `title: null`.

## Readings

- After a success the card's part (1) help is `updates.outcome.updated.help`. Part (2) no longer shows and nothing
  else is named (6.9: `helpWithNews` only "when the card names something to download or install").
- After a failure the message stands above the two buttons (6.5: "its message ..., then the two buttons again").

## STOPs: none

No `../notices/` addendum: the engine offer is no F-20 notice and has no `UPD-*` code. No
`../../readers/f24-markers/` addendum: the record adds no marker field (6.6: "The markers are F-24's, as built").

Locked by `../../golden-fixtures.sha256`.
