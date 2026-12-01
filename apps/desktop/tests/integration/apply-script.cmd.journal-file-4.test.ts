// apply.cmd against the journal goldens of journal-file.json, part 4 of 4 (app-update P7, T7.10's harness; record 5.3 "An
// open journal"). One row per case, pending until T7.2 adds launchers/apply/apply.cmd and sets READY in the same commit;
// tests/helpers/apply-harness-rows.ts says how a row builds, runs and judges, apply-script.test.ts the budget.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('apply-script.cmd.journal-file-4.test.ts', READY)
