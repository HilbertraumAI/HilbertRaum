// start-hilbertraum.sh (the sh twin) and Start HilbertRaum.command (the command twin) against the start-file goldens of
// rule1.json, rule2.json and rule3-check.json (app-update P7, T7.10's harness; record 5.6, F-7). One row per case, pending
// until T7.4b gives the two bash start files the update rules and sets READY in the same commit. Since T7.0e round 4,
// r1-first-resume-session-leader (both twins) runs only where util-linux script makes a pty session (the ubuntu leg) and
// skips, counted, on the macOS leg and under Git Bash: 2 more skips there. Since T7.0e round 5,
// plain-start-app-without-execute-bit (sh) runs only where the temp folder keeps a file's mode (needs fs-keeps-modes:
// the ubuntu and macOS legs) and skips, counted, under Git Bash on NTFS: 1 more skip there. Since PR-7a CI round 1 (U2),
// r1-markers-used-stdout-closed and r1-no-script-stdout-closed (sh) skip, counted, where this host's env does not hand a
// closed standard output on to start-hilbertraum.sh's `#!/usr/bin/env bash` (measured on each host; expected on
// ubuntu-latest, now Ubuntu 26.04, whose env is uutils'): 2 more skips there; the command twin's two run.
import { registerRows } from '../helpers/apply-harness-rows'

const READY = true

registerRows('launcher-recovery.sh.test.ts', READY)
