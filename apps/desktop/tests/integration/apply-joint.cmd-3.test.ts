// Start HilbertRaum.cmd's rule 1 handing over to apply.cmd, the joint rows, part 3 of 4: 4 rows (app-update P7, T7.13;
// record 5.5, 5.6 "Rule 1"; plan P7 "Tests": a start file delegates to the real apply and the drive converges, the
// kill-point matrix's second half, the cross-OS resume), the cmd twin on Windows under Node 24. JOINT_FILES in
// tests/helpers/apply-harness-rows.ts says which rows this file holds and what it measured; apply-harness.ts "The joint
// rows" how each one's expected end is composed from the goldens; apply-script.test.ts holds the files' own checks.
import { registerJointRows } from '../helpers/apply-harness-rows'

registerJointRows('apply-joint.cmd-3.test.ts')
