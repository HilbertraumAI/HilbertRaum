// apply.cmd against the journal goldens of ends.json, part 2 of 2 (app-update P7, T7.10's harness; record 5.5, table
// B.5's ends). One row per case, pending until T7.2 adds launchers/apply/apply.cmd and sets READY in the same commit;
// tests/helpers/apply-harness-rows.ts says how a row builds, runs and judges, apply-script.test.ts the park list and budget.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('apply-script.cmd.ends-2.test.ts', READY)
