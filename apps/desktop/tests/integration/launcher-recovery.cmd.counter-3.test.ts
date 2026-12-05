// Start HilbertRaum.cmd against the start-file goldens of counter.json, part 3 of 8 (app-update P7, T7.10's harness;
// record 5.6 "The counter", counter (i), (ii), (iii); CE-F5). One row per case, pending until T7.4a gives launchers/Start
// HilbertRaum.cmd the update rules and sets READY in the same commit; tests/helpers/apply-harness-rows.ts says how.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('launcher-recovery.cmd.counter-3.test.ts', READY)
