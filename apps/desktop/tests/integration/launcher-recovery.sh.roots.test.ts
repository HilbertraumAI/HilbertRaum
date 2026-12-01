// The two bash start files under the hostile root names of start-file-cases/roots-env.json (app-update P7, T7.10's
// harness; record 5.6's quoting): each scenario in a root folder of that name ends as under the plain root. CI runs a
// fixed subset (every root once, every scenario at least once); the full product is box-only (HILBERTRAUM_APPLY_BOX=1).
// Pending until T7.4b gives the two bash start files the update rules and sets READY in the same commit.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('launcher-recovery.sh.roots.test.ts', READY)
