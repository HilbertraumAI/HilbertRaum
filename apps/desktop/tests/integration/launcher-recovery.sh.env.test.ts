// The two bash start files against the start-file goldens of roots-env.json's inherited-environment cases (app-update P7,
// T7.10's harness; record 5.6: exported failglob, noclobber, noglob, nullglob, dotglob, nocaseglob; T7.0e: an inherited
// POSIXLY_CORRECT; T7.0e round 4: an exported keyword, the harness proving it reached the start file's bash). One row
// per case,
// pending until T7.4b gives the two bash start files the update rules and sets READY in the same commit.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('launcher-recovery.sh.env.test.ts', READY)
