# The update walk's second round, 21 to 26 December 2026 (protocol + evidence index)

Evidence of the second hardware round for app updates (`docs/app-updates.md` §10, "As built in P11b (PR-11b)"). The
**update walk** (`apps/desktop/tests/manual/update-walk.test.ts`) builds the app under test version numbers, prepares
throwaway drives, installs an update file or a new AI engine on them, interrupts that at named moments, and checks the
drive after the next start. This round added 38 rows to it (117 in all), repeated the first round's rows on the PC,
and ran the parts that need a person at the PC, a second PC and a stick that travels between two computers.

Nothing here is a release build. Every app is unsigned and carries a test version (`-e2e`); every update file is signed
with a key made for one run and thrown away.

| Name in the logs | Version | Its AI engine (llama.cpp) |
|---|---|---|
| vAp | 0.1.65-e2e | b9849 |
| vA | 0.1.66-e2e | b12110 |
| vB | 0.1.67-e2e | b12110 |

U-B is vB's update file for one system, U-S a file with only a small text change, U-F a file for Windows, macOS and
Linux together.

## 1. The computers

| | System | Used for |
|---|---|---|
| the PC | Windows 11 Pro 26H2, build 26300.10253 (the walk's own line reads the registry's old "Windows 10 Pro"); an NVIDIA graphics card; Norton 360 | `baseline/`, `round5/`, `kit/`, `box/`, `stage-b/`, `closing/`, `scanned/`, `hold/box-exfat.log.txt`, `suites/t11-*` |
| the second PC | Windows 11 Education 26H2, build 26300.10253, German; Microsoft Defender only, switched on; Smart App Control off; long paths off; fast startup on | `pc-d/`, `hold/pc-d-*` |
| GitHub's computers | `windows-2025` (x64), `windows-11-arm`, `macos-15` (Apple processor), `ubuntu-24.04` (x64), images as each log names them; the probes of the Mac start file also on `macos-26`; the test suites on the runners of `ci.yml` | `hosted/`, `rehearsals/`, `suites/ci-run-*` |

No Mac and no Linux desktop with a person at it took part. The helpers for those two visits were rehearsed on GitHub's
computers only (`rehearsals/`).

## 2. The runs on the PC

"Head" is the commit the walk's code stood at. Every run's first lines name it, the filter and the exit code.

| Run | When (local, UTC+1) | Builds and head | What | Files |
|---|---|---|---|---|
| `cac8b2b7dad2` | 21 December, 14:56 to 17:54 | `b3b23152` | the first round's walk, **unchanged** (79 rows; nobody at the PC): parts 0 to 4 and 6 whole, TM-E and R8 | `baseline/` |
| `9c5cef60ba91` | 21 December, 17:59 to 22:25 | builds `653e9ec9`; heads `653e9ec9`, `c36dc902`, `51a47b22` | the new rows without a person: H2 and GB2, six rows of part 6, part 8 | `round5/` |
| `09f8dd9f00a6` | 21 December, 23:50 to 22 December, 00:28 | `8b1c6d93` | the builds every later visit used; MS and MS-K, the update file for three systems | `kit/` |
| the same builds | 22 December, 01:32 | `8b1c6d93` | sitting 1 with the owner: R7-W | `box/s1-r7w.out.txt` |
| the same builds | 22 December, 15:30 to 15:44 | `bb6b8b81` | sitting 3: the stick pulled in S5-P2, S5-P3, S5-E1 to S5-E5 | `box/s3.out.txt` |
| the same builds | 23 December, 00:16 to 01:05 | `bb6b8b81`, `d012d8fb`, `5cd1fa3e` | sitting 4: M2D6, PF-U1 to PF-U4 | `box/s4.out.txt`, `box/s4b.out.txt`, `box/s4c.out.txt` |
| the same builds | 23 December, 01:05 to 01:25 and 01:35 to 01:44 | `5cd1fa3e` | sitting 5: D61-11, D61-12, FL-U; then VF and RO | `box/s5a.out.txt`, `box/s5b.out.txt` |
| `11be2612a001` | 26 December, 06:54 to 07:06 (the builds), 16:39 to 20:19 | builds and head `06e6e2fe`; the repeats at `ac3cce5c` | the closing run on the final code: every row that needs no person, 87 tests | `closing/` |
| `11be2612a001`, the same builds | 26 December, 20:45 to 21:02 | walk at `ac3cce5c` | five rows of the closing run once more, with Norton scanning: W1, H1, GB1, K1 and ED (ED failed at first and passed at its second try) | `scanned/` |
| no walk run | 26 December, 21:04 to 21:07 | a build of `8b1c6d93` that Norton had never scanned | one first start under Norton, watched from outside | `scanned/first-start-watch.txt` |
| no walk run | 21 December, 21:26 UTC | the kit's hold probe | when Windows lets go of the app file after the app ended, exFAT stick, Norton on | `hold/box-exfat.log.txt` |
| no walk run | 26 December, 02:37 | the same builds | the stick the second PC had left, taken to the PC and started there by hand | `box/q14-update-log.txt`, `box/q14-tree-after-quit.txt` |
| no walk run | 26 December, 08:49 to 09:10 | the same builds | stage B: the project's really used test drive takes the update, the newer engine, "Go back", the update again and a version that ends at once; nobody at the PC | `stage-b/steps.txt` |

- Sitting 2 is the stick between two computers (the last line of the table; section 3).
- `bb6b8b81`, `d012d8fb` and `5cd1fa3e` are commits of a branch that existed on the PC only, so that the builds'
  folder stayed as it was while the visits ran. They change the walk's test code, not the app, and reached the pull
  request as `90811500`, `b441b0ea` and `acd8ed9f`. Each run's `F8:` line says that the shipped code, the start files
  and the build inputs are the builds' own.
- `baseline/summary.txt` begins with two launcher starts in which parts 1 to 4 and 6 ran no test: the first dropped
  an empty filter argument (its parts 0, 5 and 7 did run, and TM-E failed there), the second stopped at its own busy
  check. They are kept so that the times add up. `round5/summary.txt` has one of the second kind (21:00).
- `closing/summary.txt` begins with a launcher start that made the same mistake once more: it dropped the empty filter
  of parts 1 to 4 and 6, which then ran no test ("exit 1" after half a second). Of that start only part 8's first
  file is a run (`closing/part8a.out.txt`); "exit 3" marks the parts the corrected start took over. `ac3cce5c` is
  `06e6e2fe` with the change of `2176a816` to the walk's test code.
- Failed first tries stay in the files. What each was is in the record's result table, groups 2 to 9, and under "The
  walk's own faults".
- Two results of the sittings carry an "×", both PF-U1: in `box/s4.out.txt` and in `box/s4b.out.txt`. PF-U2's first
  try, in `box/s4.out.txt`, carries a "✓" from the test runner; its verdict is the line "the row is stopped, not
  passed".

Norton 360 scanned the walk's folders until 21 December, 23:24 UTC. From 22 December, about 00:30 UTC, the folders were
excluded in Norton. The walk's lines about Norton are cut from the files here (section 6); the record's group 13 says
what Norton's own log showed. The `# env:` lines of `round5/` and `kit/` read `HILBERTRAUM_UPDATE_WALK_AV_EXCEPTION=in`
although these runs were scanned. On 21 December that word stood for programs the owner had allowed before, not for the
runs' folders: Norton's own log shows start scans of the walk's programs and five alerts during those runs. In `box/`
the same word means the excluded folders, in `closing/` as well. The folders of `stage-b/` were excluded too.
For `scanned/` the owner had taken the run's folder off the list again; the word there is left over from the closing
run, and Norton's log shows its scan of each of the three builds.

## 3. The second PC and the stick between two computers (26 December)

`pc-d/` holds what the helper scripts wrote; each script is part of the visit's kit, not of the app.

- **`host-facts.txt`**: the computer's settings that matter to an update.
- **`sitting-1.txt`** (00:42 to 01:00 local): five updates, a start of a build that Defender had never seen, one update
  in a folder whose staged file's path has 259 characters, and one import.
- **`visit-2.log.txt`**, **`visit-2-update-log.txt`**, **`visit-2-temp-folders.txt`** (01:29 to 02:33 local): a
  sign-out, a step the helper calls "shutdown", and a pulled stick, each with the app open; an update held before its
  first move while Windows shut down; the same with the stick pulled. The step "shutdown" gave a new boot time although
  fast startup is on, and the owner is not certain whether it was a shut-down or a restart. The `STOP` lines are the
  helper's: it did not find the stick at first, it met the stick under its old name, and it looked in the wrong folder
  for an update that was prepared.
- **`hold/pc-d-ntfs.log.txt`**, **`hold/pc-d-exfat.log.txt`**: the hold probe there.
- **`box/q14-*.txt`**: the held update, finished on the first PC five minutes later.

## 4. The walk on GitHub's computers

Workflow `update-walk` (`.github/workflows/update-walk.yml`), one file per run in `hosted/`. `hosted/run-<id>.txt` names
the commit, each job's result, start and end.

| Run | Commit | Result |
|---|---|---|
| 50772301208 | `ec0a8897` | all four jobs failed: the walk expected the drive's engine list to change at the update; by design it changes at an engine install |
| 50782042545 | `aefce2f1` | Windows on ARM and macOS passed; Windows Server 2025 (EG) and Ubuntu (EF) failed on faults of the walk's own test code |
| 50791975487 | `9d5b98ab` (`74346631`'s change on a branch without `3f3867b4`) | Ubuntu failed (EF, the file dialog); the others passed |
| 50801594004 | `66151c56` | both Windows jobs passed; macOS (XF-R5, the walk listed a folder the app was deleting) and Ubuntu (EF) failed |
| 50813757774 | `298c0fe7` (`e2a95267`'s change on a branch without `ceec15cc`) | Ubuntu failed (EF); the others passed |
| 50817100780 | `653e9ec9` | all four passed (macOS on its second attempt; the first never got a computer) |
| 50852597079 | `3becb558` (`653e9ec9` and a test key) | all four passed |
| 50918705687 | `1de2dbda` (`8b1c6d93` and a test key) | Ubuntu passed, macOS on its second attempt; both Windows jobs were cancelled, their builds were not needed |
| 50946007597 | `c751b4f1` | all four passed |
| 50949293137 | `f8717214` | all four passed, macOS on its second attempt (the first lost a key press; corrected in `39059839`) |
| 50959290086 | `39059839` | all four passed |
| 51900736426 | `06e6e2fe` | all four passed: the closing run, 26 December |
| 51905714864 | `40332195` (`06e6e2fe` and a test key) | all four passed; the Mac and Linux builds of the PC's closing run come from it |

`9d5b98ab`, `298c0fe7`, `3becb558`, `1de2dbda` and `40332195` stood on throwaway branches. Two more runs passed on all
four computers and have no saved log: 51023822490 (`11236525`) and 51211277997 (`acd8ed9f`). A third, 51012701425
(`935f2c91`), passed on three; the macOS job never got a computer, and GitHub gives the run as failed.

## 5. The rehearsals and the test suites

- **`rehearsals/mac-run-*.txt`** and **`rehearsals/linux-run-*.txt`**: a program did what the visit's sheet asks a
  person to do, on macOS 15.8.3 and Ubuntu 24.04.5; the file's name is the GitHub run's number. Each kept log is the
  last passing run of several; the record's §10.5 "The two rehearsals", row "Runs", names all of them, the failed ones
  too. The part "Stand-ins" in each file lists what the program replaced: above all, no real stick was pulled, nobody
  clicked a Dock icon or a Files menu, and neither computer was restarted. Steps in a file that are not in the visit's
  sheet are tests of the helper itself.
- **`rehearsals/mac-unpack-probe4-*`, `-probe5-*`**: the Mac start file's checks of its app file, with whole files,
  damaged files and a volume taken away while it unpacks, on macOS 15 and 26. In the part on damaged zips a line like
  `cut:1000` or `byte:30000000` names the damage of the block below it (bytes cut off the end, one byte changed at that
  place, zeros at the end; `none:0` is the whole zip).
- **`suites/t11-7-gate-summary.txt`**, **`suites/t11-f33-engine-tar-env.txt`**: two test suites on the PC (the readers
  of v0.1.66 and older read what today's code writes; the environment of the unpack program).
- **`suites/ci-run-*.txt`**: every job of the two CI runs of those two changes.

## 6. What was replaced, cut and left out

**Replaced** by a fixed word: a user's own temp folder by `%TEMP%`; the checkout by `<repo>`; the working papers by
`<papers>`; the model and older engine read from a test drive by `<test-drive>`; GitHub's work folders by
`<runner temp>`, `<runner home>` and `<media>`. The temp folders of GitHub's Mac and Linux computers
(`/private/var/folders/…`, `/tmp/hr-walk-…`) stand as they were. In `pc-d/host-facts.txt` the line on Windows' language
is cut to the language. Terminal colour codes are removed.

**Cut.** These files hold result lines, not whole logs: the row results and times, the moments of a pull or a kill,
what stood in the engine's folder, the error of a failed row, and the lines the record quotes, but for four numbers
that stand in the whole logs only (TM-E's 77.2 s, PF-NEW's 4.1 s and 4.9 s, and H2's first case). Most lines longer
than 330 characters end in `[…]` (240 in `hosted/`, 150 to 260 in `rehearsals/`). In the `F8:` lines the list of changed
test files is cut; the runtime's status is shortened to its first two fields. In `hosted/` the row check's list of
passed rows is joined into one line, and in `rehearsals/` the line of the builds begins with "the builds: ". The walk's
lists of windows and processes, its lines about Norton and its refused trial kills are left out. In `hosted/` the lines
on OD-2's fifth moment, which was not reached, are kept in the two runs of 26 December only.

`stage-b/steps.txt` holds every line of its 15 transcripts, with the paths replaced (`<stage folder>` is the folder on
the test drive) and the length of a test password taken out. The documents and chats it names were made up for the test.

**Left out:** every build, update file and key; Norton's own log and every photo; the photo-like screenshots of the
visits; the stick's file lists of the second PC, which name a program that has nothing to do with HilbertRaum.

## 7. Not in this folder yet

- The pull of the used drive in the middle of an update, and the check after it (stage B's last four steps).
- The visits at a Mac and at a Linux desktop, and the second PC's engine and browser steps. The record's §10.5 says
  when each is due.
