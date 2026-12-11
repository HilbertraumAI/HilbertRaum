// apply.cmd against the journal goldens of duties.json, part 2 of 6: 5 rows (app-update P7, T7.15; record 5.5, the duty
// row "Every later apply script, for A3 and every step-(1) removal": done first, the re-read after the lock, the yield,
// the end at once), the cmd twin on Windows. ROW_FILES in tests/helpers/apply-harness-rows.ts says which rows this file
// holds and how a row builds, runs and judges (a `beforeLock` row: the harness's header), apply-script.test.ts the
// budget.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = true

registerRows('apply-script.cmd.duties-2.test.ts', READY)
