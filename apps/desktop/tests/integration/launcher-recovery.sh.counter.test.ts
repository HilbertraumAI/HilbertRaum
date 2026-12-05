// The two bash start files against the start-file goldens of counter.json (app-update P7, T7.10's harness; record 5.6
// "The counter", counter (i), (ii), (iii); CE-F5). One row per case, pending until T7.4b gives the two bash start files
// the update rules and sets READY in the same commit; tests/helpers/apply-harness-rows.ts says how a row runs. Since
// PR-7a CI round 1 (U2), ctr-i-confirmed-on-this-system-stdout-closed and ctr-iii-previous-empty-stdout-closed (sh) skip,
// counted, where this host's env does not hand a closed standard output on to start-hilbertraum.sh's
// `#!/usr/bin/env bash` (measured on each host; expected on ubuntu-latest, now Ubuntu 26.04, whose env is uutils'): 2
// more skips there; the command twin's two run.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = true

registerRows('launcher-recovery.sh.counter.test.ts', READY)
