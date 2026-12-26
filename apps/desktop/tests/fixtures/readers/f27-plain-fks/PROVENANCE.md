# F-27 golden: the foreign keys without an ON DELETE action (app-update wave, P11b T11.7)

Hand-written on 2026-12-21 at commit `5d8af406`, before the row that reads it (tests first), from the record's
section 7.7, first duty of every later writer ("Foreign keys onto release 1's tables never refuse a delete",
`docs/app-updates.md`, W-64, F-27), and a text reading of the schema in `main/services/db.ts` (`SCHEMA`: the keys of
`messages`, `chunks`, `embeddings` and `bank_category_rules` name no `ON DELETE`) and of the statements that clear
their child rows (`ingestion/index.ts` `purgeDocumentDerivatives` and `deleteDocument`, `chat.ts`
`deleteConversation`). The four were then confirmed with `PRAGMA foreign_key_list` on a fresh database opened by that
commit's `openDatabase` (24 foreign keys in 32 tables; the other 20 declare `ON DELETE CASCADE`), a scratch run kept
with T11.7's working papers; no entry was taken from a test's output.

One file, `plain-fks.json`: the four keys (`table`, `from`, `references`, `to`) and the release-1 statement that
clears each child row before its parent is deleted. Release 1's own ordered deletes are what keep these four from
refusing a delete; a key a later version adds onto release 1's rows has no such statement in release 1, so it must
declare `ON DELETE CASCADE` or `SET NULL`. A later version may give one of the four a cascade; it adds no fifth onto
a table release 1 has.

Read by `tests/integration/document-delete-every-table.test.ts` (D2: every foreign key of a fresh database declares
`CASCADE` or `SET NULL`, or is one of these four). Until the release-1 tag every table is one of release 1's, so the
row reads every key. Locked by `../../golden-fixtures.sha256`.
