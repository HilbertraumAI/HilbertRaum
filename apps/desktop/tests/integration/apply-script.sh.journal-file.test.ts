// apply.sh against the journal goldens of journal-file.json (app-update P7, T7.10's harness; record 5.3 "An open
// journal"). One row per case, pending until T7.3 adds launchers/apply/apply.sh and sets READY in the same commit;
// tests/helpers/apply-harness-rows.ts says how a row builds, runs and judges.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('apply-script.sh.journal-file.test.ts', READY)
