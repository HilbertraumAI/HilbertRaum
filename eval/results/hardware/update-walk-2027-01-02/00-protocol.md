# Parts 4 to 7 of the update walk on Electron 45, 2 January 2027 (protocol + evidence index)

Evidence for `docs/app-updates.md` §10.4, "As built in P11b", group 15. The **update walk**
(`apps/desktop/tests/manual/update-walk.test.ts`) builds the app under test version numbers, prepares throwaway
drives, installs an update file or an AI engine on them, interrupts that at named moments, and checks the drive
after the next start. The names used in the logs (vA, vB, vAp) and the computer ("the PC") are described in
[`../update-walk-2026-12-21/00-protocol.md`](../update-walk-2026-12-21/00-protocol.md).

Nothing here is a release build: the apps are unsigned test versions (`-e2e`), and the update files are signed with a
key made for this run and thrown away.

| | |
|---|---|
| Why | the rule "When parts 4 to 7 run again": the engine's installer, the update script for macOS and Linux (`apply.sh`, which does not run here) and the Electron major had changed since the last run (26 December 2026, `06e6e2fe`) |
| Run | `6edf5cb47dde`, 2 January 2027, 00:56 to 03:14 (UTC+1), nobody at the PC |
| Builds and walk | `b543a388`, Electron 45.8.3, AI engine b12110 (vA, vB) and b9849 (the older engine) |
| Sticks | the USB 3 stick (parts 5 and 6) and the pull stick (part 7), both exFAT. Windows reported the pull stick as "full repair needed", from the pulls of December; it was not repaired before the run |
| Norton 360 | on; the run's folder was excluded from its scans, so this run says nothing about Norton |

| File | What | Result |
|---|---|---|
| `summary.txt` | the five parts with their exit codes | all 0 |
| `part0.out.txt` | the builds and the update files | passed |
| `part4.out.txt` | an older version on a newer one's settings, two Kits on one computer, kills, a network path | 11 of 11 passed |
| `part6.out.txt` | the AI engine's update and reinstall, killed, held or short of space | 29 of 29 passed |
| `part5.out.txt` | G0 and TM-E, the time of "Restart and update" | 2 of 2 passed: 47.9, 47.6 and 48.2 s |
| `part7.out.txt` | G0 and R8, two whole leftovers beside an incomplete engine folder | 2 of 2 passed |

**Not run:** part 7's rows in which a person pulls the stick or answers an admin prompt, and the rows on a USB 2 stick.
**Not walked inside passed rows:** the cases that need a separate CPU copy of the engine (this PC has none), and PF-NEW's
second tool family (both test versions pin the same tools).

The files hold result lines, not whole logs. Replaced by a fixed word: the user's temp folder by `%TEMP%`, the checkout by
`<repo>`, the working papers by `<papers>`. Lines longer than 330 characters end in `[…]`. The refusals of G0's guards, the
copy times and the lines about Norton are left out.
