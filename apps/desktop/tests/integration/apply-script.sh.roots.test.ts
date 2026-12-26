// apply.sh against the hostile root names of roots.json: 428 rows (app-update P7, T7.10's harness; T7.0b review M-2; CI
// a fixed subset, the full product box-only), the sh twin on Linux, the command twin on macOS. READY since T7.3 turned
// the rows on; ROW_FILES in tests/helpers/apply-harness-rows.ts says which rows this file holds and how a row builds,
// runs and judges, apply-script.test.ts the budget (T7.10b rebalanced the parts by measured times).
import { registerRows } from '../helpers/apply-harness-rows'

const READY = true

registerRows('apply-script.sh.roots.test.ts', READY)
