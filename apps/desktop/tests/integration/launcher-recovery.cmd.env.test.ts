// Start HilbertRaum.cmd against the start-file goldens of roots-env.json's inherited-environment cases (app-update P7,
// T7.10's harness; record 5.6: COPYCMD, a missing ComSpec, DATE, TIME and RANDOM set; since T7.0e round 5 a cmd with
// delayed expansion on from its start, in a root holding !). One row per case, pending until T7.4a gives
// launchers/Start HilbertRaum.cmd the update rules and sets READY in the same commit.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = true

registerRows('launcher-recovery.cmd.env.test.ts', READY)
