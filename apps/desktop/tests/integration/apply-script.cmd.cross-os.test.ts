// apply.cmd against the journal goldens of cross-os.json (app-update P7, T7.10's harness; record 5.5: one fixture set
// resumed by every twin). One row per case, pending until T7.2 adds launchers/apply/apply.cmd and sets READY in the same
// commit; tests/helpers/apply-harness-rows.ts says how a row builds, runs and judges.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('apply-script.cmd.cross-os.test.ts', READY)
