// apply.sh against the journal goldens of apply.json (app-update P7, T7.10's harness; record 5.5 "Move order", "Start
// files", "J5's records", the inherited environment). One row per case, pending until T7.3 adds launchers/apply/apply.sh
// and sets READY in the same commit; tests/helpers/apply-harness-rows.ts says how a row builds, runs and judges.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('apply-script.sh.apply.test.ts', READY)
