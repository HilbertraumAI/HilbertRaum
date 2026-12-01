// apply.cmd against the journal goldens of lock-args.json (app-update P7, T7.10's harness; record 5.5 "Arguments", "Lock,
// cmd", "A cut script does nothing"). One row per case, pending until T7.2 adds launchers/apply/apply.cmd and sets READY
// in the same commit; tests/helpers/apply-harness-rows.ts says how a row builds, runs and judges.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('apply-script.cmd.lock-args.test.ts', READY)
