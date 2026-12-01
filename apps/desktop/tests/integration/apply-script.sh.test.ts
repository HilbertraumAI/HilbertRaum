// apply.sh against the journal goldens of states.json and cross-os.json (app-update P7, T7.10's harness; record 5.5):
// the sh twin on Linux, the command twin on macOS. One row per case, pending until T7.3 adds launchers/apply/apply.sh and
// sets READY in the same commit; tests/helpers/apply-harness-rows.ts says how a row builds, runs and judges.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('apply-script.sh.test.ts', READY)
