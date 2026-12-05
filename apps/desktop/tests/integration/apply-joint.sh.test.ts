// start-hilbertraum.sh's and Start HilbertRaum.command's rule 1 handing over to apply.sh, the joint rows: 34 rows (app-update
// P7, T7.13; record 5.5, 5.6 "Rule 1"; plan P7 "Tests": a start file delegates to the real apply and the drive converges,
// the kill-point matrix's second half, the cross-OS resume), 17 for the sh twin and 17 for the command twin. The sh rows
// run on Linux only (the ubuntu leg; WSL on the box) and the command rows on macOS only, as apply.sh's own rows do
// (journal-states/schema.md "Where a twin runs"): ubuntu runs 17 and skips 17, macOS runs 17 and skips 17, Windows skips
// all 34. JOINT_FILES in tests/helpers/apply-harness-rows.ts, and apply-harness.ts "The joint rows", say the rest.
import { registerJointRows } from '../helpers/apply-harness-rows'

registerJointRows('apply-joint.sh.test.ts')
