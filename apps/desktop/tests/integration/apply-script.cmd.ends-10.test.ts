// apply.cmd against the journal goldens of ends.json, part 10 of 12: 5 rows (app-update P7, T7.10's harness; record
// 5.5, table B.5's ends), the cmd twin on Windows. READY since T7.2 turned the rows on; ROW_FILES in
// tests/helpers/apply-harness-rows.ts says which rows this file holds and how a row builds, runs and judges,
// apply-script.test.ts the budget (T7.10b, then T7.15's fix round, rebalanced the parts by measured times).
import { registerRows } from '../helpers/apply-harness-rows'

const READY = true

registerRows('apply-script.cmd.ends-10.test.ts', READY)
