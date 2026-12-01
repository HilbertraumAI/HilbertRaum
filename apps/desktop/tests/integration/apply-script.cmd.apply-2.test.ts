// apply.cmd against the journal goldens of apply.json, part 2 of 2 (app-update P7, T7.10's harness; record 5.5 "Move
// order", "Start files", "J5's records", the inherited environment). One row per case, pending until T7.2 adds
// launchers/apply/apply.cmd and sets READY in the same commit; tests/helpers/apply-harness-rows.ts says how a row runs.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('apply-script.cmd.apply-2.test.ts', READY)
