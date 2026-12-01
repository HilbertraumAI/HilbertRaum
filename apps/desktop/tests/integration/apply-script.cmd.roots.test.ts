// apply.cmd under the hostile root names of journal-states/roots.json (app-update P7, T7.10's harness; T7.0b review M-2):
// each scenario in a root folder of that name ends as under the plain root. CI runs a fixed subset (every root once,
// every scenario at least once); the full product is box-only (HILBERTRAUM_APPLY_BOX=1). Pending until T7.2 adds
// launchers/apply/apply.cmd and sets READY in the same commit.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('apply-script.cmd.roots.test.ts', READY)
