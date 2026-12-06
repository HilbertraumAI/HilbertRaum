// apply.cmd against the journal goldens of lock-args.json, part 1 of 2: 12 rows (app-update P7, T7.10's harness; record
// 5.5 "Arguments", the locks, "A cut script does nothing"), the cmd twin on Windows. READY since T7.2 turned the rows
// on; ROW_FILES in tests/helpers/apply-harness-rows.ts says which rows this file holds and how a row builds, runs and
// judges, apply-script.test.ts the budget (T7.10b rebalanced the parts by measured times).
import { registerRows } from '../helpers/apply-harness-rows'

const READY = true

registerRows('apply-script.cmd.lock-args.test.ts', READY)
