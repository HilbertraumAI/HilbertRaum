// Start HilbertRaum.cmd against the start-file goldens of rule1.json, rule2.json and rule3-check.json, part 2 of 2
// (app-update P7, T7.10's harness; record 5.6, F-7). One row per case, pending until T7.4a gives launchers/Start
// HilbertRaum.cmd the update rules and sets READY in the same commit; tests/helpers/apply-harness-rows.ts says how.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('launcher-recovery.cmd.rules-2.test.ts', READY)
