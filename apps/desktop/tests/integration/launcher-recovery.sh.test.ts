// start-hilbertraum.sh (the sh twin) and Start HilbertRaum.command (the command twin) against the start-file goldens of
// rule1.json, rule2.json and rule3-check.json (app-update P7, T7.10's harness; record 5.6, F-7). One row per case, pending
// until T7.4b gives the two bash start files the update rules and sets READY in the same commit.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('launcher-recovery.sh.test.ts', READY)
