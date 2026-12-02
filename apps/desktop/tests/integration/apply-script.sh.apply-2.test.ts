// apply.sh against the journal goldens of apply.json, part 2 of 3: 65 rows (app-update P7, T7.10's harness; record 5.5
// "Move order", "Start files", "J5's records", "Synced folders"), the sh twin on Linux, the command twin on macOS.
// READY since T7.3 turned the rows on; ROW_FILES in tests/helpers/apply-harness-rows.ts says which rows this file holds
// and how a row builds, runs and judges, apply-script.test.ts the budget (T7.10b rebalanced the parts by measured
// times).
import { registerRows } from '../helpers/apply-harness-rows'

const READY = true

registerRows('apply-script.sh.apply-2.test.ts', READY)
