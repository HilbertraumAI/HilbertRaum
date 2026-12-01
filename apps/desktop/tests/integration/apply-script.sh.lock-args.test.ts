// apply.sh against the journal goldens of lock-args.json (app-update P7, T7.10's harness; record 5.5 "Arguments", "Lock,
// bash", "apply.sh: preamble, options, signals, PATH"), args-other-system under Git Bash. One row per case, pending until
// T7.3 adds launchers/apply/apply.sh and sets READY in the same commit; tests/helpers/apply-harness-rows.ts says how.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = false

registerRows('apply-script.sh.lock-args.test.ts', READY)
