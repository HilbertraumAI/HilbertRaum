// Start HilbertRaum.cmd under the hostile root names of start-file-cases/roots-env.json, part 2 of 2 (app-update P7,
// T7.10's harness; record 5.6, CF-17), and (T7.0e) under a subst letter root: each scenario in a root folder of that name,
// or at the letter's root, ends as under the plain root. CI runs a fixed subset (every root once, every scenario at least
// once; T7.10b round 9 split it in two by CI row); the full product is box-only (HILBERTRAUM_APPLY_BOX=1). Pending until
// T7.4a gives launchers/Start HilbertRaum.cmd the update rules and sets READY in the same commit.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('launcher-recovery.cmd.roots-2.test.ts', READY)
