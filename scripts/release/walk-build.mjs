#!/usr/bin/env node
// The update walk's builds (app-update plan W-35, G-4 (d); docs/app-updates.md §2.7 "No test entrance in the product"
// and "keys.json and the embedded key set", §10.4): the scratch-copy half (T6.11) and the builds (T7.7a). A test that
// needs the app to trust a test-signed update builds or runs a throw-away copy of the source whose keys.json holds a
// per-run test PUBLIC key, so the product has no test entrance and no real checkout ever trusts a test key.
//
//   node scripts/release/walk-build.mjs make --rev <revision> --root <scratch root> --key <public key> [--key ...]
//                                           [--name <folder>] [--repo <checkout>]
//   node scripts/release/walk-build.mjs make-build --rev <revision> --root <scratch root> --key <public key> [--key ...]
//                                                 [--name <folder>] [--repo <checkout>]
//   node scripts/release/walk-build.mjs build --dir <build copy> [--app <MAJOR.MINOR.PATCH> ...]
//                                            [--stub <MAJOR.MINOR.PATCH> ...] [--repo <checkout>]
//   node scripts/release/walk-build.mjs remove --dir <copy> [--repo <checkout>]
//   node scripts/release/walk-build.mjs version-arg <MAJOR.MINOR.PATCH>
//
// `make` prints the copy as one JSON line (id, dir, desktopDir, keysJson, commit, keyIds, links); `make-build` prints a
// build copy the same way, with packageJson; `build` prints `{ builds }`; `--repo` defaults to the checkout this script
// lives in. The module exports the same: `makeScratchCopy`, `makeBuildCopy`, `buildWalkApps`, `removeScratchCopy`,
// `processesInside` and `versionOverride` (the build version `<v>-e2e` and its electron-builder argument,
// `-c.extraMetadata.version=<v>-e2e`).
// The command line runs when node's program is this file, compared as real paths (node reaches a script through a
// link by its real path, and on macOS every path under /tmp and /var is one); a program node names as its entry that
// the comparison does not match exits 1 with one line, never 0 with nothing done.
//
// The copy: `git worktree add --detach <root>/<name> <commit>`, so no branch is made and none tracks anything. It is
// marked at once with its id (32 hex, random): the line `walk-build copy <id>` in `.walk-build-copy` at the copy's top
// and in `walk-build-copy` in its private git folder (`<common git folder>/worktrees/<entry>/`, which git deletes with
// the entry). Neither is a file the repository tracks: a revision whose top folder tracks that name (any letter case) is
// refused, and the private one is in git's own folder. For the source's HEAD commit the copy's node_modules (the root
// one, and apps/desktop's when the source has one) are links (junctions on Windows) to the source's, refused when the
// source's package-lock.json is not HEAD's (a junction would then build with other packages); a copy of any other
// commit gets none (a tag's copy runs its own `npm ci`, §10.4). keys.json is then rewritten to hold exactly the given
// keys in the record's form (`key_set` = the marker, a colon, the keys joined by `,`; two-space indent, LF line ends, an
// LF at the end) and read back through the file readers' function (`readKeysFile`, updates/bundle-check.ts, with the
// one parser behind it), loaded from this checkout through Node's own type stripping. The key-set marker is taken from
// the revision's own keys.json, never spelled here.
//
// It takes public keys only (plan C8, C15): base64 text of an Ed25519 key's SPKI bytes, 1 to 16 of them, each one key
// that the one parser reads; it never makes, reads or writes a private key (one handed in does not read as a public key
// and is refused). It refuses, each with one fixed line and before anything is written: a source that is no checkout's
// top; a copy name that is no plain folder name; a scratch root that is no existing folder, is not inside the OS temp
// folder, or is inside any checkout, worktree or git folder; a copy folder that exists; a revision that names no
// commit; a revision that tracks the copy marker's name, or whose keys.json is no regular file in its tree (a link, or a
// file under a linked folder) or does not read; keys that do not read as a set; at HEAD, a source without node_modules
// or with another lockfile. After the checkout it refuses a keys.json path that holds a link (git makes none from a tree
// whose keys.json is a regular file; a second check, no test reaches it) and removes the copy again on any failure.
//
// The mark (T7.7a; CF-70, the phase rulings Q3): `make` and `make-build` mark every file they rewrite skip-worktree in
// the copy's own index (`git update-index --skip-worktree`; keys.json, and for a build copy apps/desktop/package.json),
// then check that exactly those files carry the mark and that git shows no tracked change. So the build-date step
// dates the copy's build with HEAD's date as for a release tree, and `git add -A` or `commit -a` in the copy leaves the
// test key out. The mark also hides the key set from `git status`: the release guard's packed row therefore compares
// keys.json with HEAD's committed blob by content (CF-60 duty 1, record §2.7), and the release tools refuse a checkout
// with a skip-worktree entry (make-payload, sign-release).
//
// The build copy (`make-build`, `makeBuildCopy`; T7.7a, Q1, Q4; CF-60 duty 4): as `make`, with two differences. Its
// package folders (node_modules, and apps/desktop's when the source has one) are real folders: before anything is written
// it checks that the revision holds the source's working package-lock.json (as `git add` would store it) and walks the
// source's package folders (a link that leads out of the checkout is refused); after the checkout it checks that the
// copy's package-lock.json is the source's byte for byte, then copies the package folders file by file (no network, no
// npm) and makes each link again inside the copy. Two things differ from the source on purpose: npm's hidden lockfile
// (`node_modules/.package-lock.json`) is left out, and the workspace link to apps/desktop is made under the walk's
// package name, so npm and electron-builder find the renamed package where its name says. And its
// apps/desktop/package.json names the walk's package, `@hilbertraum/desktop-walk` (record §10.4): the revision's file
// must be npm's form of a JSON object with a name (two spaces, an LF at the end), and only the name changes, in the copy
// only. Electron names the profile after that name, so a walk app started with no argument (by a start file or the
// apply) opens `<app data>/@hilbertraum/desktop-walk`, never the user's real profile. The only package field set on
// electron-builder's command line is `-c.extraMetadata.version` (W-15, record §8.7 (ii)). A `make` copy keeps the real
// package name: it is for dev-app walks, which always start with the launch guard's scratch profile switch; an app packaged
// in a `make` copy by hand and started with no argument would open the user's real profile (only `make-build` copies
// may start through a start file, and `build` refuses any other copy).
//
// The builds (`build`, `buildWalkApps`; T7.7a, Q6, Q8, Q12; CF-60 duties 2, 3, 5): walk apps of one build copy, each
// `{ version, stub }` with a MAJOR.MINOR.PATCH version to which the function adds `-e2e` itself (1 to 8 apps, none
// twice); each build step has a time limit (`stepLimitMs`, 30 min unless given, 1 s to 4 h). Before anything is written
// or run it refuses: a folder that is no walk copy of the source (listed, detached, both markers); a copy holding a link
// that leads out of it (a copy `make` linked); a copy in which git shows a tracked change (its build would have no
// release date); a copy whose skip-worktree marks are not exactly its keys.json and apps/desktop/package.json (a marked
// file hides its change from git status and the build-date step); a package file that does not name the walk's
// package, or whose main file is not inside out/; an existing apps/desktop/release; a build config whose output is not
// `release`, whose portable artifact name does not hold the version once or does not restore on exFAT, whose
// `electronVersion` is no version, or that sets `electronDownload`; a copy whose electron package has no checksum for
// the Electron zip the config names; a copy without electron-vite or electron-builder; a `.walk-build` that is a link.
// Then it writes `.walk-build/builder.json` in the copy (the copy's electron-builder.yml as parsed, with
// `win.signExecutable: false`, so that no file of a walk build is signed while the exe's resources are still written,
// and `electronDownload.checksums` from the copy's electron package: CF-49's offline recipe, so the cached zip is
// checked and no checksum file is fetched), runs the copy's electron-vite `build` once (never `npm run build`, so no
// gate tool is built in a keyed copy) and the copy's electron-builder once per app (`--win portable --publish never
// --config <that file> -c.extraMetadata.version=<v>-e2e`), stubs last: for them the app's main file in out/ is replaced
// by one that ends the app at once (it writes nothing and never confirms). Every step runs from the copy's
// apps/desktop with node, without a shell, without ELECTRON_RUN_AS_NODE, NODE_ENV, NODE_OPTIONS, a test runner's VITEST
// variables (electron-builder logs nothing under VITEST), any signing or publishing variable (electron-builder's
// certificate names `CSC_*`, `WIN_CSC_*` and any `*_CSC_*`, `APPLE_*`, `GH_TOKEN`, `GITHUB_TOKEN`) and the proxy
// exceptions, with every proxy variable pointed at a port where nothing listens (any download fails at once) and
// electron-builder's update check off; its output goes to `.walk-build/<n>-<step>.txt`. A step that runs past its time
// limit is ended with every process it started (`taskkill /T /F` on Windows; elsewhere every process below it by the
// parent ids `ps` lists, then its process group) and refused.
// After each electron-builder run it checks that every output the run named (`file=` of a `building` line,
// `appOutDir=` of a `packaging` line) is inside the copy's apps/desktop/release and that the portable exe and
// win-unpacked are among them (a run that names none passes nothing), that the portable exe and win-unpacked's app.asar
// are regular files there, and that the app.asar's package.json names the walk's package with exactly the `<v>-e2e`
// version and has no productName (which would name the profile instead); on any failure it waits for the copy's
// processes (at most 60 s, best effort), deletes apps/desktop/release and refuses. Each build's exe and win-unpacked
// move to `release/walk/<app|stub>-<v>-e2e/`. After a good build it returns only once no process of the copy runs
// (`processesInside`; at most 60 s, else it refuses and keeps the builds). It never runs a git command that writes.
//
// The engine pins an app bundles (app-update P11b T11.6, design §2 "Pin change"): a walk app `{ version, stub, yamlRev }`
// with a `yamlRev` (the module only; the command line has no flag for it) bundles that revision's
// `model-manifests/runtime-sources.yaml` in place of the copy's, beside the copy's other model manifests: the walk's vAp
// bundles b9849's pins while vB bundles HEAD's, so an update from vAp to vB is a pin change. Before anything is written
// or run it refuses a revision that is no non-empty string (the apps list's refusal), one that names no commit of the
// source, one whose tree holds that file as no regular file, and a build config that does not carry model-manifests as
// exactly one extra resource `{ from: ../../model-manifests, to: model-manifests }` (the entry that is pointed elsewhere).
// For such an app it writes `.walk-build/manifests-<label>/` (the copy's model-manifests, copied file by file, a link in
// it refused, and the revision's yaml written over its own) and `.walk-build/builder-<label>.json` (builder.json with
// only that entry's `from` changed to `../../.walk-build/manifests-<label>`), which that app's electron-builder run reads;
// the copy's tracked files are never changed. After each electron-builder run it checks that the build's resources (the
// folder of its app.asar) hold `model-manifests/runtime-sources.yaml` with exactly the bytes asked for: the revision's,
// else the copy's own (none when the copy has none); any other answer deletes the build output and refuses. Each build
// it returns names `yaml`, that file's sha256 (lower-case hex), or null when it bundles none.
//
// Besides the copy's own tools, a build starts host programs: electron-builder asks the host's `npm` for the app's
// packages (through `powershell.exe` on Windows), and the process list runs `powershell.exe` or `ps`.
//
// `processesInside(dir)`: the processes, other than this one, that run a program inside `dir`: whose executable
// (Windows), program, or script (the first argument that is no option) is a path inside it (Win32_Process through
// PowerShell on Windows, `ps` elsewhere), compared as resolved folders: either separator, links and short names
// resolved, letter case folded on Windows. A process that only works in the folder, or only names a path inside it in a
// later argument, is not one. The harness lists them before `remove()`.
//
// The removal (`remove()`, `removeScratchCopy`, `remove`) acts only on a copy the walk made, strictly inside the OS
// temp folder, and never on the given path when it is itself a link. A copy git still keeps (it lists it, or a private
// folder of the source names it) must be listed, detached and carry the private marker (another worktree, the main one
// included, has none: refused before anything is removed). A folder git keeps no more (its entry dropped while the
// folder was away) must carry the marker at its top and a .git that is a regular file, not a link, whose `gitdir:`
// names a folder in this source's `<common git folder>/worktrees/` that no longer exists, compared as real paths
// (letter case folded on Windows); anything else is refused before anything is removed: a plain folder, a checkout (its
// .git is a folder), a copy of another repository (it names another git folder), a folder holding a kept copy's .git
// (the folder it names exists), and a folder whose .git is gone (a git removal stopped part way; delete it by hand once
// nothing uses it). It checks every link in the copy before it removes one (all or nothing): its own package links,
// and any other link whose target is inside the copy or gone (npm's workspace links in a tag's copy); a link to anything
// outside the copy that the walk did not make is refused, and nothing is removed. Then each link goes by its own name
// (`rmdir` of the link itself on Windows, which takes a junction and never its target, `unlink` elsewhere; no shell, so
// no name is ever expanded), and the rest of the folder by a walk that lstats every entry and never follows a link (it
// stops at one), the copy's .git file and its marker last, so a removal stopped part way (a process that still uses a
// folder of the copy) keeps the entry and both markers and a second `remove` finishes it. Only then
// `git worktree remove --force` drops the copy's own entry (git drops an entry whose folder is gone, as for a copy
// deleted by hand); never `git worktree prune`, which would drop other sessions' stale entries. Afterwards the folder
// must be gone and the worktree list must still hold every entry of the list before it but the copy's: an entry another
// session added meanwhile is no failure, one dropped meanwhile (a prune) is.
//
// Every git call runs without the variables that point git at another repository, index or object store, or change
// how it finds one (`GIT_ENV_DROPPED`: git's own list of the variables local to a repository, which git clears itself
// before it runs in another one, the two that steer discovery, GIT_CEILING_DIRECTORIES and
// GIT_DISCOVERY_ACROSS_FILESYSTEM, and GIT_NAMESPACE; any letter case on Windows), with its messages in English.
//
// What it does not check: what a later step does with the copy or its builds; that the revision's tree is the code a
// release was made from; that the source's node_modules was installed from its lockfile (the lockfile check compares
// the files, not the packages); what the build tools in the copy's packages do beyond the paths they name and the files
// checked above (they are the copy's own packages, run as they are); that the build tools fetch nothing (the dead proxy
// makes a fetch fail, it does not stop a tool from trying); a scratch root that the OS temp folder's own setting points
// somewhere unusual (the temp folder is what the OS reports); that nothing uses the copy while it is removed (end every
// process of the copy first, `processesInside`: a removal it stops is finished by the next one). That a walk app holds
// the packages a release build of the same commit holds: electron-builder lists them by asking the host's npm for the
// renamed package, and takes the whole tree without a word when it does not find it; the walk does not compare the
// two lists (P11a's walk does). What the host decides (fix round 1, review m9; each fails closed unless said): the
// build's target (`walkTarget`, P11a T11.1b): `win-x64` unless the caller names another, the portable exe from the
// `win32-x64` Electron zip (`--win portable`, no architecture given); `mac-arm64`, release.yml's build-mac form (`--mac dir
// --arm64`, then the .app signed ad hoc by `codesign --force --deep --sign -`, verified, and zipped by `ditto -c -k
// --keepParent` into `HilbertRaum-<v>-mac-arm64.app.zip`), on macOS only; `linux-x64`, `--linux AppImage --x64` under
// electron-builder's default name `HilbertRaum-<v>.AppImage` (a config naming its own Linux artifact is refused); a
// system or architecture electron-builder cannot build for fails there; the longest path in a copy was 220 characters under a
// 33-character temp folder (MAX_PATH is 260; a longer temp folder breaks the build tools); the output check reads
// electron-builder 26.18's two log lines (a release that changes their wording makes every real build refuse, while the
// rows with stand-in tools stay green; a path with a space is cut at the space and so refused); a step's log is the
// text of its output, so a character split between two chunks is damaged there only; and "nothing listens on port 9"
// is assumed (with Windows' Simple TCP/IP Services something does: a fetch then hangs until the step's time limit, and
// still downloads nothing). `processesInside` reads `ps` arguments split at blanks outside Windows, so a path with a
// blank is not seen there.
//
// Exit codes: 0 done · 1 refused or failed (one line) · 2 usage.

import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  closeSync,
  constants,
  copyFileSync,
  createWriteStream,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { registerTsSiblingImports } from '../lib/ts-sibling-imports.mjs'

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const UPDATES = join(REPO_ROOT, 'apps', 'desktop', 'src', 'main', 'services', 'updates')
/** keys.json's path in a tree, '/'-separated (§2.7, "Path"). */
export const KEYS_JSON = 'apps/desktop/src/main/services/updates/keys.json'
/** The package folders a copy of HEAD links to the source's, '/'-separated. */
export const LINKED_PACKAGES = ['node_modules', 'apps/desktop/node_modules']
/** The marker at the copy's top, and the one in its private git folder (see the header). */
export const COPY_MARKER = '.walk-build-copy'
export const PRIVATE_MARKER = 'walk-build-copy'
/** A marker's one line. */
const markerText = (id) => `walk-build copy ${id}\n`
const MARKER_LINE = /^walk-build copy ([0-9a-f]{32})\n$/
/** What every git call runs without: git's `local_repo_env` (environment.c; git clears these itself before it runs in
 *  another repository), the two variables that steer its discovery, and GIT_NAMESPACE (which refs it sees). */
export const GIT_ENV_DROPPED = [
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_CONFIG',
  'GIT_CONFIG_PARAMETERS',
  'GIT_CONFIG_COUNT',
  'GIT_OBJECT_DIRECTORY',
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_IMPLICIT_WORK_TREE',
  'GIT_GRAFT_FILE',
  'GIT_INDEX_FILE',
  'GIT_NO_REPLACE_OBJECTS',
  'GIT_REPLACE_REF_BASE',
  'GIT_PREFIX',
  'GIT_SHALLOW_FILE',
  'GIT_COMMON_DIR',
  'GIT_CEILING_DIRECTORIES',
  'GIT_DISCOVERY_ACROSS_FILESYSTEM',
  'GIT_NAMESPACE'
]
/** The package name of every walk build (record §10.4): Electron names the profile after it, so a walk app's profile
 *  is `<app data>/@hilbertraum/desktop-walk`, never the user's `@hilbertraum/desktop`. */
export const WALK_PACKAGE_NAME = '@hilbertraum/desktop-walk'
/** The app's package file in a tree, '/'-separated. */
export const PACKAGE_JSON = 'apps/desktop/package.json'
/** The build config in a tree, '/'-separated. */
const BUILDER_YML = 'apps/desktop/electron-builder.yml'
/** The engine pins' file in a tree and below a build's resources, '/'-separated (P11b T11.6: an app may bundle another
 *  revision's). */
export const RUNTIME_YAML = 'model-manifests/runtime-sources.yaml'
/** The build config's extra resource that bundles the model manifests (electron-builder.yml), the entry an app with a
 *  yaml revision gets pointed elsewhere. */
const MANIFESTS_FROM = '../../model-manifests'
const MANIFESTS_TO = 'model-manifests'
/** The folder at a copy's top that holds the config electron-builder reads and each build step's output. */
export const BUILD_FOLDER = '.walk-build'
/** npm's hidden lockfile, which a build copy's packages leave out (npm reads the copied folders instead). */
const HIDDEN_LOCKFILE = '.package-lock.json'
/** The proxy every build step is given: nothing listens there, so a download the caches lack fails at once (CF-49). */
const DEAD_PROXY = 'http://127.0.0.1:9'
/** The most walk apps one build makes. */
const MAX_APPS = 8
/** How long the build waits for processes its steps left in the copy, and how often it looks. */
const PROCESS_WAIT_MS = 60_000
const PROCESS_POLL_MS = 500
/** A build step's time limit unless the caller gives another (`stepLimitMs`), and the limits a caller may give. */
const STEP_LIMIT_MS = 30 * 60_000
const STEP_LIMIT_MIN_MS = 1000
const STEP_LIMIT_MAX_MS = 4 * 60 * 60_000
/** The names of the caller's environment a build step never sees (review M2): electron-builder's certificate and its
 *  password in each spelling (`CSC_*`, `WIN_CSC_*`, any `*_CSC_*`), Apple's notarization names, the publish tokens. */
const SIGNING_NAME = /^(?:[A-Z0-9_]*_)?CSC_|^APPLE_|^(?:GH|GITHUB)_TOKEN$/
/** A name that restores on Windows and on exFAT (archive-toolchain's `--walk-build`): no space, no dot at the end. */
const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*[A-Za-z0-9]$/
const IS_WINDOWS = process.platform === 'win32'
const USAGE = `walk-build: usage: node scripts/release/walk-build.mjs make --rev <revision> --root <scratch root> --key <public key> [--key ...] [--name <folder>] [--repo <checkout>]
       node scripts/release/walk-build.mjs make-build --rev <revision> --root <scratch root> --key <public key> [--key ...] [--name <folder>] [--repo <checkout>]
       node scripts/release/walk-build.mjs build --dir <build copy> [--app <MAJOR.MINOR.PATCH> ...] [--stub <MAJOR.MINOR.PATCH> ...] [--repo <checkout>]
       node scripts/release/walk-build.mjs remove --dir <copy> [--repo <checkout>]
       node scripts/release/walk-build.mjs version-arg <MAJOR.MINOR.PATCH>`

/** A refusal or failure: its message is the one line. */
export class WalkBuildError extends Error {}
function refuse(message) {
  throw new WalkBuildError(`walk-build: ${message}`)
}

const KEYS_COUNT = 'publicKeys must be 1 to 16 public keys'
const keysFault = (fault) => `the public keys do not read as a key set (${fault})`
const NOT_CHECKOUT = 'the repository is not the top of a git checkout'
const BAD_NAME = 'the copy name is not a plain folder name'
const ROOT_NOT_FOLDER = 'the scratch root is not an existing folder'
const ROOT_NOT_TEMP = 'the scratch root is not inside the temp folder'
const ROOT_IN_CHECKOUT = 'the scratch root is inside a checkout or worktree'
const ROOT_UNKNOWN = 'git could not tell whether the scratch root is inside a checkout'
const TARGET_EXISTS = 'the copy folder already exists'
const NOT_A_COMMIT = 'the revision does not name a commit'
const MARKER_TRACKED = "the revision tracks a file at the copy marker's path"
const KEYS_NOT_REGULAR = "the revision's keys.json is not a regular file"
const NO_PACKAGES = 'the source has no node_modules to link'
const OTHER_LOCKFILE = "the source's package-lock.json differs from the revision's"
const KEYS_PATH_LINK = "the copy's keys.json path holds a link"
const NOT_READ_BACK = "the copy's keys.json did not read back as written"
const NO_PRIVATE_FOLDER = "git's private folder of the copy was not found"
const NOT_A_COPY = 'the folder is not a detached worktree of the repository inside the temp folder'
const NO_MARKER = 'the worktree carries no walk-build copy marker; nothing removed'
const NOT_OWN_LEFTOVER = 'the folder holds no .git file that names a removed worktree of this repository; nothing removed'
const FOREIGN_LINK = 'the copy holds a link out of it that it did not make; nothing removed'
const NOT_UNLINKED = 'a link could not be removed by its name'
const LINK_IN_WALK = 'a link appeared in the copy while it was removed'
const notCleared = (code) => `the copy could not be removed completely (${code}); end every process that uses it, then run remove again`
const LEFT_BEHIND = 'the copy folder is still there after the removal'
const ENTRY_DROPPED = "the worktree list after the removal lacks an entry other than the copy's"
const BAD_VERSION = 'the version is not MAJOR.MINOR.PATCH'
const COPY_LOCKFILE = "the copy's package-lock.json is not the source's byte for byte"
const NO_PACKAGES_TO_COPY = 'the source has no node_modules to copy'
const SOURCE_LINK_OUT = "the source's node_modules holds a link out of the checkout"
const PACKAGE_NOT_NPM = "the revision's apps/desktop/package.json is no package file in npm's form with a name"
const PACKAGE_NOT_WRITTEN = "the copy's apps/desktop/package.json did not read back as written"
const NOT_MARKED = 'the rewritten files did not all take the skip-worktree mark, or git still shows a tracked change in the copy'
const APPS_LIST = `apps must list 1 to ${MAX_APPS} walk apps, each { version, stub } once`
const LINKED_BUILD = 'the copy builds through a link out of it (a copy made by make, not make-build); nothing built'
const COPY_CHANGED = 'the copy has a tracked change git shows, so its build would have no release date; nothing built'
const NOT_WALK_NAME = "the copy's apps/desktop/package.json does not name the walk's package; nothing built"
const RELEASE_EXISTS = 'the copy already holds apps/desktop/release; nothing built'
/** T11.1b review S3-3: a refusal names what the build would make (`walkTarget`'s `named`), not always Windows' outputs. */
const badBuildConfig = (what, why = '') => `the copy's electron-builder.yml does not build ${what.join(' and ')} into release${why}; nothing built`
const BAD_BUILD_CONFIG = badBuildConfig(['the portable app'])
const NO_CHECKSUM = "the copy's electron package has no checksum for the Electron zip the build config names; nothing built"
const noTool = (tool) => `the copy has no ${tool} to build with; nothing built`
const BUILD_FOLDER_LINK = `the copy's ${BUILD_FOLDER} is a link; nothing built`
const stepFailed = (step, code) => `${step} failed (exit ${code}); its output is in the copy's ${BUILD_FOLDER} folder; the build output was deleted`
const OUTPUT_OUTSIDE = "electron-builder named an output outside the copy's release folder; the build output was deleted"
const notNamed = (named) => `electron-builder did not name ${named.join(' and ')} in the release folder; the build output was deleted`
const NO_ARTIFACT = 'electron-builder wrote no portable app and app.asar into the release folder; the build output was deleted'
const NOT_WALK_BUILD = "the built app.asar does not carry the walk's name and its -e2e version; the build output was deleted"
const STILL_RUNNING = `processes of the copy still run ${PROCESS_WAIT_MS / 1000} s after the build; end them before the copy is removed`
const NOT_BUILD_MARKS = "the copy's skip-worktree marks are not exactly its keys.json and apps/desktop/package.json; nothing built"
const MAIN_OUTSIDE = "the copy's apps/desktop/package.json names no main file inside out/; nothing built"
const STEP_LIMIT = `stepLimitMs must be a whole number of milliseconds from ${STEP_LIMIT_MIN_MS} to ${STEP_LIMIT_MAX_MS}`
/** The walk's build targets (P11a T11.1b): one per system A1 walks. */
export const WALK_TARGETS = Object.freeze(['win-x64', 'mac-arm64', 'linux-x64'])
const BAD_TARGET = `the target is not one of ${WALK_TARGETS.join(', ')}`
const TARGET_HOST = 'the macOS walk build runs on macOS only (codesign, ditto); nothing built'
const NO_ZIP_MADE = "codesign or ditto made no app zip in the copy's release folder; the build output was deleted"
const stepTimedOut = (step, ms) => `${step} ran past its time limit (${Math.round(ms / 1000)} s) and was ended with its processes; the build output was deleted`
const YAML_REV_NO_COMMIT = "an app's yaml revision does not name a commit; nothing built"
const YAML_REV_NO_FILE = `an app's yaml revision holds no ${RUNTIME_YAML} as a regular file; nothing built`
const NO_MANIFESTS_ENTRY = `the copy's electron-builder.yml does not carry ${MANIFESTS_TO} once as an extra resource from ${MANIFESTS_FROM}, so no app can bundle another yaml; nothing built`
const MANIFESTS_LINK = "the copy's model-manifests holds a link; nothing built"
const YAML_NOT_BUNDLED = `the built app does not bundle the ${RUNTIME_YAML} asked for; the build output was deleted`
const noProcessList = (code) => `the process list could not be read (${code})`

// ---- git, paths

/** git's environment: the caller's without `GIT_ENV_DROPPED` (by name in any letter case on Windows, where the
 *  environment ignores case), and git's messages in English (one refusal reads git's "not a git repository"). */
function gitEnv() {
  const env = { ...process.env, LC_ALL: 'C' }
  for (const name of Object.keys(env)) {
    if (GIT_ENV_DROPPED.includes(IS_WINDOWS ? name.toUpperCase() : name)) delete env[name]
  }
  return env
}

/** One git call in `cwd`: its status, stdout (text, or bytes when `bytes`) and stderr. Throws only when git cannot start. */
function git(cwd, args, bytes = false) {
  const r = spawnSync('git', ['-C', cwd, ...args], { env: gitEnv(), encoding: bytes ? 'buffer' : 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true })
  if (r.error) refuse(`git could not be started (${r.error.code ?? 'error'})`)
  return { status: r.status, stdout: r.stdout, stderr: bytes ? r.stderr.toString('utf8') : r.stderr }
}

/** A path as compared: absolute, the platform's separators, letter case folded on Windows. */
const comparable = (path) => (IS_WINDOWS ? resolve(path).toLowerCase() : resolve(path))

/** Whether `child` is inside `parent` (both real paths); `orSame` also accepts the folder itself. */
function inside(parent, child, orSame = false) {
  const rel = relative(parent, child)
  if (rel === '') return orSame
  return !isAbsolute(rel) && rel.split(sep)[0] !== '..'
}

/** The OS temp folder, as the file system spells it. */
const realTemp = () => realpathSync.native(tmpdir())

/** lstat, or null when nothing is there. */
function lstatOrNull(path) {
  try {
    return lstatSync(path)
  } catch (err) {
    if (err?.code === 'ENOENT') return null
    throw err
  }
}

/** `path` as compared when it may be gone: its longest existing head as the real path (links followed), the rest as
 *  spelled. */
function realAsFarAsItExists(path) {
  const rest = []
  for (let head = resolve(path); ; head = dirname(head)) {
    try {
      return join(realpathSync.native(head), ...rest)
    } catch {
      if (dirname(head) === head) return resolve(path)
      rest.unshift(basename(head))
    }
  }
}

/** The real path of an existing folder (links followed), or null. */
function realFolder(path) {
  try {
    const real = realpathSync.native(path)
    return statSync(real).isDirectory() ? real : null
  } catch {
    return null
  }
}

/** `repo` as the real path of a checkout's top folder. */
function checkoutTop(repo) {
  const real = typeof repo === 'string' && isAbsolute(repo) ? realFolder(repo) : null
  if (real === null) refuse(NOT_CHECKOUT)
  const top = git(real, ['rev-parse', '--show-toplevel'])
  if (top.status !== 0 || comparable(top.stdout.trim()) !== comparable(real)) refuse(NOT_CHECKOUT)
  return real
}

/** `git worktree list --porcelain` as its blocks, each `{ path, lines }`. */
function worktrees(repo) {
  const list = git(repo, ['worktree', 'list', '--porcelain'])
  if (list.status !== 0) refuse(`git could not list the worktrees (exit ${list.status})`)
  return list.stdout
    .replace(/\r\n/g, '\n')
    .split('\n\n')
    .map((block) => block.split('\n').filter((line) => line !== ''))
    .filter((lines) => lines.length > 0 && lines[0].startsWith('worktree '))
    .map((lines) => ({ path: lines[0].slice('worktree '.length), lines }))
}

/** The source's common git folder (the main worktree's `.git`), as an absolute path. */
function commonGitDir(source) {
  const common = git(source, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  if (common.status !== 0) refuse(`git could not name the repository's git folder (exit ${common.status})`)
  return common.stdout.trim()
}

/** The folder git keeps for the worktree at `path`: `<common git folder>/worktrees/<entry>`, whose `gitdir` file names
 *  `<path>/.git` (gitrepository-layout; absolute, or relative to that folder). Read from git's layout, so it is found
 *  when the worktree's own folder is gone too; null when there is none (the main worktree has none). */
function privateFolderOf(source, path) {
  const entries = join(commonGitDir(source), 'worktrees')
  let names = []
  try {
    names = readdirSync(entries)
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err
  }
  for (const name of names) {
    const folder = join(entries, name)
    let named
    try {
      named = readFileSync(join(folder, 'gitdir'), 'utf8').trim()
    } catch {
      continue // not an entry git can read either
    }
    if (named !== '' && comparable(dirname(resolve(folder, named))) === comparable(path)) return folder
  }
  return null
}

/** The folder that the `.git` file at the top of `dir` names (`gitdir: <path>`, absolute or relative to `dir`, as git
 *  reads it), or null when that `.git` is no regular file (missing, a folder, a link) or holds no such line. */
function gitdirNamed(dir) {
  const file = join(dir, '.git')
  if (!lstatOrNull(file)?.isFile()) return null
  const line = /^gitdir: ([^\0\r\n]+)[\r\n]*$/.exec(readFileSync(file, 'utf8'))
  return line === null ? null : resolve(dir, line[1])
}

/** The id in the marker file `file` (a regular file, not a link, holding the marker's one line), or null. */
function markerId(file) {
  const found = lstatOrNull(file)
  if (found === null || !found.isFile()) return null
  return MARKER_LINE.exec(readFileSync(file, 'utf8'))?.[1] ?? null
}

// ---- the key reader (this checkout's own, through Node's type stripping)

let readers = null
/** `readKeysFile` (bundle-check.ts) and the key cap (envelope.ts), loaded once. */
function keyReaders() {
  readers ??= (async () => {
    if (!process.features?.typescript) refuse(`this Node (${process.version}) has no type stripping, so it cannot load the key reader`)
    registerTsSiblingImports()
    const [check, envelope] = await Promise.all([
      import(pathToFileURL(join(UPDATES, 'bundle-check.ts')).href),
      import(pathToFileURL(join(UPDATES, 'envelope.ts')).href)
    ])
    return { readKeysFile: check.readKeysFile, maxKeys: envelope.KEY_SET_MAX_KEYS }
  })()
  return readers
}

// ---- the copy

/** The checks of the scratch root (see the header); its real path. */
function scratchRoot(root) {
  const real = typeof root === 'string' && isAbsolute(root) ? realFolder(root) : null
  if (real === null) refuse(ROOT_NOT_FOLDER)
  if (!inside(realTemp(), real, true)) refuse(ROOT_NOT_TEMP)
  const where = git(real, ['rev-parse', '--is-inside-work-tree', '--is-inside-git-dir'])
  if (where.status === 0) {
    if (where.stdout.split(/\r?\n/).some((line) => line.trim() === 'true')) refuse(ROOT_IN_CHECKOUT)
  } else if (!/not a git repository/i.test(where.stderr)) refuse(ROOT_UNKNOWN)
  return real
}

/** The revision as a commit id. */
function commitOf(source, rev) {
  if (typeof rev !== 'string' || rev === '' || /[\0\r\n]/.test(rev)) refuse(NOT_A_COMMIT)
  const found = git(source, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${rev}^{commit}`])
  const commit = found.status === 0 ? found.stdout.trim() : ''
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(commit)) refuse(NOT_A_COMMIT)
  return commit
}

/** The bytes of the file at `path` ('/'-separated) in the commit's tree, or null when its entry is no regular file
 *  (mode 100644 or 100755: missing, a link, a folder, or a file under a linked folder). */
function committedFile(source, commit, path) {
  const listed = git(source, ['ls-tree', '-z', commit, '--', path])
  const entries = listed.status === 0 ? listed.stdout.split('\0').filter((e) => e !== '') : []
  const entry = entries.length === 1 ? /^(100644|100755) blob ([0-9a-f]+)\t(.*)$/s.exec(entries[0]) : null
  if (entry === null || entry[3] !== path) return null
  const blob = git(source, ['cat-file', 'blob', entry[2]], true)
  return blob.status === 0 ? blob.stdout : null
}

/** The bytes of keys.json in the commit's tree: its entry must be a regular file. */
function committedKeysJson(source, commit) {
  return committedFile(source, commit, KEYS_JSON) ?? refuse(KEYS_NOT_REGULAR)
}

/** Whether the commit's top folder tracks an entry named like the copy marker, letter case ignored (a folder that
 *  ignores case would hand the tracked file to the marker's name). */
function tracksMarker(source, commit) {
  const listed = git(source, ['ls-tree', '-z', '--name-only', commit])
  if (listed.status !== 0) refuse(`git could not list the revision's tree (exit ${listed.status})`)
  return listed.stdout.split('\0').some((entry) => entry.toLowerCase() === COPY_MARKER)
}

/** Whether the source's package-lock.json is the commit's (as `git add` would store it), both absent included. */
function sameLockfile(source, commit) {
  const committed = git(source, ['rev-parse', '--verify', '--quiet', `${commit}:package-lock.json`])
  const onDisk = lstatOrNull(join(source, 'package-lock.json')) !== null
  if (committed.status !== 0 || !onDisk) return committed.status !== 0 && !onDisk
  const hashed = git(source, ['hash-object', '--', 'package-lock.json'])
  return hashed.status === 0 && hashed.stdout.trim() === committed.stdout.trim()
}

/** No link on the path from the copy down to its keys.json, and keys.json a file. */
function assertNoLinkOnPath(dir, rel) {
  let path = dir
  for (const part of rel.split('/')) {
    path = join(path, part)
    if (lstatSync(path).isSymbolicLink()) refuse(KEYS_PATH_LINK)
  }
  if (!lstatSync(path).isFile()) refuse(KEYS_PATH_LINK)
}

/** The source's package-lock.json bytes, when the commit holds that file as `git add` would store it (so the copy's
 *  checkout of it is checked against these bytes after the checkout); refused otherwise (a build copy, Q4). */
function sameLockfileBytes(source, commit) {
  const file = join(source, 'package-lock.json')
  if (!lstatOrNull(file)?.isFile() || !sameLockfile(source, commit)) refuse(OTHER_LOCKFILE)
  return readFileSync(file)
}

/** The revision's apps/desktop/package.json: its original name and the text a build copy writes (only the name the
 *  walk's). The file must be npm's form of a JSON object with a name: JSON.stringify's two-space text and an LF. */
function walkPackageFile(source, commit) {
  const bytes = committedFile(source, commit, PACKAGE_JSON)
  if (bytes === null) refuse(PACKAGE_NOT_NPM)
  const text = bytes.toString('utf8')
  let value = null
  try {
    value = JSON.parse(text)
  } catch {
    refuse(PACKAGE_NOT_NPM)
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value) || typeof value.name !== 'string' || value.name === '') refuse(PACKAGE_NOT_NPM)
  if (`${JSON.stringify(value, null, 2)}\n` !== text) refuse(PACKAGE_NOT_NPM)
  return { original: value.name, text: `${JSON.stringify({ ...value, name: WALK_PACKAGE_NAME }, null, 2)}\n` }
}

/**
 * The source's package folders as a build copy takes them, read before anything is written: every folder and file
 * ('/'-separated paths from the source's top; npm's hidden lockfile at a package folder's top left out) and every link,
 * each with its target inside the source (a link out of the checkout is refused) and its place in the copy (the
 * workspace link to apps/desktop under the walk's package name, so npm finds the renamed package there).
 */
function packagePlan(source, packageName) {
  const top = lstatOrNull(join(source, 'node_modules'))
  if (top === null) refuse(NO_PACKAGES_TO_COPY)
  if (!top.isDirectory()) refuse(top.isSymbolicLink() ? SOURCE_LINK_OUT : NO_PACKAGES_TO_COPY)
  const desktop = join(source, 'apps', 'desktop')
  const plan = []
  for (const rel of LINKED_PACKAGES) {
    const found = lstatOrNull(join(source, ...rel.split('/')))
    if (found === null) continue
    if (!found.isDirectory()) refuse(SOURCE_LINK_OUT)
    plan.push({ kind: 'dir', rel })
    const folders = [rel]
    while (folders.length > 0) {
      const folder = folders.pop()
      for (const entry of readdirSync(join(source, ...folder.split('/')), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        const path = `${folder}/${entry.name}`
        if (folder === rel && entry.name === HIDDEN_LOCKFILE) continue
        const st = lstatSync(join(source, ...path.split('/')))
        if (st.isSymbolicLink()) {
          let target = null
          try {
            target = realpathSync.native(join(source, ...path.split('/')))
          } catch {
            target = null
          }
          if (target === null || !inside(source, target)) refuse(SOURCE_LINK_OUT)
          const isApp = comparable(target) === comparable(desktop)
          const at = isApp ? `${rel}/${WALK_PACKAGE_NAME}` : path
          if (isApp && path !== `${rel}/${packageName}`) refuse(SOURCE_LINK_OUT)
          plan.push({ kind: 'link', rel: at, target: relative(source, target), folder: statSync(target).isDirectory() })
        } else if (st.isDirectory()) {
          plan.push({ kind: 'dir', rel: path })
          folders.push(path)
        } else if (st.isFile()) plan.push({ kind: 'file', rel: path })
      }
    }
  }
  return plan
}

/** The plan carried out from `source` into the copy `dir`: folders made, files copied (never over a file), links made
 *  again to the same place inside the copy. */
function copyPackages(source, dir, plan) {
  const links = []
  for (const item of plan) {
    const to = join(dir, ...item.rel.split('/'))
    if (item.kind === 'dir') mkdirSync(to)
    else if (item.kind === 'file') copyFileSync(join(source, ...item.rel.split('/')), to, constants.COPYFILE_EXCL)
    else links.push({ to, target: join(dir, item.target), folder: item.folder })
  }
  // Links last: every folder they may sit in is there by then.
  for (const link of links) {
    mkdirSync(dirname(link.to), { recursive: true })
    symlinkSync(link.target, link.to, link.folder ? 'junction' : 'file')
  }
}

/** Marks `paths` skip-worktree in the copy's own index, then checks that exactly they carry the mark and that git shows
 *  no tracked change in the copy. */
function markRewritten(dir, paths) {
  const marked = git(dir, ['update-index', '--skip-worktree', '--', ...paths])
  if (marked.status !== 0) refuse(NOT_MARKED)
  const listed = git(dir, ['ls-files', '-v', '-z'])
  const tagged = listed.status === 0 ? listed.stdout.split('\0').filter((e) => e.startsWith('S ')).map((e) => e.slice(2)) : []
  const changes = git(dir, ['-c', 'core.fsmonitor=false', '--no-optional-locks', 'status', '--porcelain', '--untracked-files=no'])
  if (listed.status !== 0 || tagged.sort().join('\0') !== [...paths].sort().join('\0') || changes.status !== 0 || changes.stdout !== '') refuse(NOT_MARKED)
}

/**
 * A scratch copy of `repo` at `rev` in `<root>/<name>` (name `walk-<12 hex of the commit>` by default) whose keys.json
 * holds exactly `publicKeys` and carries the skip-worktree mark (see the header). Resolves to its id (the markers'
 * text), its paths, the commit, the keys' ids (lower-case hex SHA-256 of their SPKI bytes), its links ({ path, target })
 * and `remove()`.
 */
export async function makeScratchCopy(options = {}) {
  return makeCopy(options, false)
}

/**
 * A build copy (T7.7a; see the header): as `makeScratchCopy`, with real package folders copied from the source and
 * apps/desktop/package.json naming the walk's package, both rewritten files marked. Resolves to the same fields
 * (`links` empty) and `packageJson`, the copy's package file.
 */
export async function makeBuildCopy(options = {}) {
  return makeCopy(options, true)
}

async function makeCopy({ repo, rev, root, publicKeys, name } = {}, build) {
  const { readKeysFile, maxKeys } = await keyReaders()
  if (!Array.isArray(publicKeys) || publicKeys.length < 1 || publicKeys.length > maxKeys) refuse(KEYS_COUNT)
  if (publicKeys.some((key) => typeof key !== 'string')) refuse(keysFault('not-a-string'))
  const source = checkoutTop(repo)
  // A plain folder name; not ending in `.`, which Windows drops from a folder name.
  if (name !== undefined && (typeof name !== 'string' || !/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,62}[A-Za-z0-9_-])?$/.test(name))) refuse(BAD_NAME)
  const realRoot = scratchRoot(root)
  const commit = commitOf(source, rev)
  const dir = join(realRoot, name ?? `walk-${commit.slice(0, 12)}`)
  if (lstatOrNull(dir) !== null) refuse(TARGET_EXISTS)
  if (tracksMarker(source, commit)) refuse(MARKER_TRACKED)

  const committed = readKeysFile(committedKeysJson(source, commit))
  if (!committed.valid) refuse(`the revision's keys.json does not read (${committed.fault})`)
  const value = `${committed.value.slice(0, committed.value.indexOf(':'))}:${publicKeys.join(',')}`
  const text = `${JSON.stringify({ key_set: value }, null, 2)}\n`
  const planned = readKeysFile(Buffer.from(text, 'utf8'))
  if (!planned.valid) refuse(keysFault(planned.fault))
  if (planned.keys.length !== publicKeys.length) refuse(keysFault('not-one-key'))
  const keyIds = planned.keys.map((key) => key.id)

  const head = git(source, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])
  const packages = []
  let lockfile = null
  let packageFile = null
  let plan = null
  if (build) {
    // A build copy (Q4): the revision's lockfile is the source's, byte for byte; its package file takes the walk's
    // name; the source's package folders are read now, copied after the checkout.
    lockfile = sameLockfileBytes(source, commit)
    packageFile = walkPackageFile(source, commit)
    plan = packagePlan(source, packageFile.original)
  } else if (head.status === 0 && head.stdout.trim() === commit) {
    if (realFolder(join(source, 'node_modules')) === null) refuse(NO_PACKAGES)
    if (!sameLockfile(source, commit)) refuse(OTHER_LOCKFILE)
    for (const rel of LINKED_PACKAGES) {
      const target = realFolder(join(source, ...rel.split('/')))
      if (target !== null) packages.push({ path: join(dir, ...rel.split('/')), target })
    }
  }

  // Everything below writes, inside the copy only.
  const added = git(source, ['worktree', 'add', '--detach', dir, commit])
  if (added.status !== 0) refuse(`git could not add the worktree (exit ${added.status})`)
  const id = randomBytes(16).toString('hex')
  try {
    // The marks first: the removal (below on any failure, or a later one) acts only on a copy that carries them.
    const ownFolder = privateFolderOf(source, dir)
    if (ownFolder === null) refuse(NO_PRIVATE_FOLDER)
    writeFileSync(join(ownFolder, PRIVATE_MARKER), markerText(id), { flag: 'wx' })
    writeFileSync(join(dir, COPY_MARKER), markerText(id), { flag: 'wx' })
    const links = []
    for (const link of packages) {
      symlinkSync(link.target, link.path, 'junction')
      links.push(link)
    }
    if (build) {
      if (!readFileSync(join(dir, 'package-lock.json')).equals(lockfile)) refuse(COPY_LOCKFILE)
      copyPackages(source, dir, plan)
    }
    const keysJson = join(dir, ...KEYS_JSON.split('/'))
    assertNoLinkOnPath(dir, KEYS_JSON)
    writeFileSync(keysJson, text)
    const back = readKeysFile(readFileSync(keysJson))
    if (!back.valid || back.value !== value || back.keys.map((key) => key.id).join() !== keyIds.join()) refuse(NOT_READ_BACK)
    const copy = { id, dir, desktopDir: join(dir, 'apps', 'desktop'), keysJson, commit, keyIds, links }
    if (build) {
      const packageJson = join(dir, ...PACKAGE_JSON.split('/'))
      assertNoLinkOnPath(dir, PACKAGE_JSON)
      writeFileSync(packageJson, packageFile.text)
      if (readFileSync(packageJson, 'utf8') !== packageFile.text) refuse(PACKAGE_NOT_WRITTEN)
      copy.packageJson = packageJson
    }
    markRewritten(dir, build ? [KEYS_JSON, PACKAGE_JSON] : [KEYS_JSON])
    return { ...copy, remove: () => removeScratchCopy({ repo: source, dir }) }
  } catch (err) {
    try {
      removeScratchCopy({ repo: source, dir })
    } catch (cleanup) {
      throw new WalkBuildError(`${err?.message ?? err}; and the copy could not be removed: ${cleanup?.message ?? cleanup}`)
    }
    throw err
  }
}

// ---- the removal

/** Every link under `dir`, links never followed; sorted, so a removal always meets them in one order. */
function linksUnder(dir) {
  const found = []
  const folders = [dir]
  while (folders.length > 0) {
    const folder = folders.pop()
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name)
      if (entry.isSymbolicLink()) found.push(path)
      else if (entry.isDirectory()) folders.push(path)
    }
  }
  return found.sort()
}

/** A link removed by its own name, with no shell: `rmdir` of the link itself on Windows (a junction or a folder link;
 *  the target is never entered), `unlink` for a file link and elsewhere. */
function unlinkByName(link) {
  try {
    if (IS_WINDOWS) {
      try {
        rmdirSync(link)
      } catch (err) {
        if (!lstatOrNull(link)?.isSymbolicLink()) throw err
        unlinkSync(link) // a file link
      }
    } else unlinkSync(link)
  } catch (err) {
    refuse(`${NOT_UNLINKED} (${err?.code ?? 'error'})`)
  }
  if (lstatOrNull(link) !== null) refuse(NOT_UNLINKED)
}

/** `path` and all it holds, each entry lstat'ed: a file unlinked, a folder emptied and removed; a link is never
 *  followed (the walk stops at one: every link went by its name before). */
function removeTree(path) {
  const found = lstatSync(path)
  if (found.isSymbolicLink()) refuse(LINK_IN_WALK)
  if (!found.isDirectory()) return unlinkSync(path)
  for (const name of readdirSync(path).sort()) removeTree(join(path, name))
  rmdirSync(path)
}

/** The copy's folder removed by the walk: its .git file and its marker last, then the folder itself. */
function clearCopy(path) {
  const last = ['.git', COPY_MARKER]
  try {
    for (const name of readdirSync(path).sort()) if (!last.includes(name)) removeTree(join(path, name))
    for (const name of last) if (lstatOrNull(join(path, name)) !== null) removeTree(join(path, name))
    rmdirSync(path)
  } catch (err) {
    if (err instanceof WalkBuildError) throw err
    refuse(notCleared(err?.code ?? 'error'))
  }
}

/** Remove a scratch copy (see the header): only one the walk made, strictly inside the OS temp folder. */
export function removeScratchCopy({ repo, dir } = {}) {
  const source = checkoutTop(repo)
  // The copy's path as git and the file system spell it, its folder present or gone; never a link itself.
  const given = typeof dir === 'string' && isAbsolute(dir) ? lstatOrNull(dir) : undefined
  const parent = given === undefined || given?.isSymbolicLink() ? null : realFolder(dirname(dir))
  const path = parent === null ? null : given === null ? join(parent, basename(dir)) : realFolder(dir)
  if (path === null || !inside(realTemp(), path)) refuse(NOT_A_COPY)
  const present = given !== null
  const listed = worktrees(source)
  const mine = listed.find((w) => comparable(realFolder(w.path) ?? w.path) === comparable(path))
  // Its origin, before anything is removed: a copy git still keeps (listed, or a private folder of the source naming
  // it) by the marker in its private git folder; a folder git keeps no more by the marker at its top and a .git file
  // that names a folder of the source's worktrees/ that is gone (a plain folder, a checkout, a copy of another
  // repository and a copy git keeps elsewhere fail that).
  const ownFolder = privateFolderOf(source, path)
  if (mine !== undefined || ownFolder !== null) {
    if (mine === undefined || !mine.lines.includes('detached')) refuse(NOT_A_COPY)
    if (ownFolder === null || markerId(join(ownFolder, PRIVATE_MARKER)) === null) refuse(NO_MARKER)
  } else {
    if (!present || markerId(join(path, COPY_MARKER)) === null) refuse(NOT_A_COPY)
    const named = gitdirNamed(path)
    if (named === null) refuse(NOT_OWN_LEFTOVER)
    const entries = realAsFarAsItExists(join(commonGitDir(source), 'worktrees'))
    if (comparable(realAsFarAsItExists(dirname(named))) !== comparable(entries)) refuse(NOT_OWN_LEFTOVER)
    // Still there: git keeps it for another folder (were it this one's, `ownFolder` would have found it).
    if (lstatOrNull(named) !== null) refuse(NOT_OWN_LEFTOVER)
  }

  if (present) {
    // Every link checked before the first one goes (all or nothing), then each by its name, then the rest by the walk.
    const own = new Set(LINKED_PACKAGES.map((rel) => comparable(join(path, ...rel.split('/')))))
    const links = linksUnder(path)
    for (const link of links) {
      if (own.has(comparable(link))) continue
      let target = null
      try {
        target = realpathSync.native(link)
      } catch {
        target = null // a link to nothing: removing it by name is all there is
      }
      if (target !== null && !inside(path, target)) refuse(FOREIGN_LINK)
    }
    for (const link of links) unlinkByName(link)
    clearCopy(path)
  }

  const before = listed.filter((w) => w !== mine).map((w) => comparable(w.path))
  if (mine !== undefined) {
    // The copy's own entry, its folder gone: git drops just that entry (and its private folder); never a prune.
    const removed = git(source, ['worktree', 'remove', '--force', path])
    if (removed.status !== 0) refuse(`git could not remove the worktree (exit ${removed.status})`)
  }
  if (lstatOrNull(path) !== null) refuse(LEFT_BEHIND)
  // What this check is for: no entry but the copy's was dropped. Another session of the checkout may add a worktree
  // meanwhile, which is no failure; an entry gone meanwhile (a prune, a removal) is refused, as the walk drops none.
  const after = new Set(worktrees(source).map((w) => comparable(w.path)))
  if (before.some((entry) => !after.has(entry))) refuse(ENTRY_DROPPED)
}

// ---- the build version (T7.7a)

/** A walk build's version and the electron-builder argument that sets it: `<v>-e2e` for a `MAJOR.MINOR.PATCH` `v`. */
export function versionOverride(version) {
  if (typeof version !== 'string' || !/^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/.test(version)) refuse(BAD_VERSION)
  const e2e = `${version}-e2e`
  return { version: e2e, arg: `-c.extraMetadata.version=${e2e}` }
}

// ---- the processes of a copy (T7.7a, duty 5)

/** A command line's arguments: split at blanks outside double quotes, the quotes taken out. (Windows' rule for a
 *  backslash before a quote is not followed; a path holds no quote.) */
function argumentsOf(commandLine) {
  const args = []
  let current = null
  let quoted = false
  for (const ch of commandLine) {
    if (ch === '"') {
      quoted = !quoted
      current ??= ''
    } else if (!quoted && /\s/.test(ch)) {
      if (current !== null) args.push(current)
      current = null
    } else current = (current ?? '') + ch
  }
  if (current !== null) args.push(current)
  return args
}

/** Every process but this one: its id, its command line, and the paths it runs: its executable (Windows) or its
 *  program, and the first argument that is no option (the script an interpreter runs). */
function listProcesses() {
  const program = (args) => args.slice(1).find((arg) => !arg.startsWith('-') && !(IS_WINDOWS && arg.startsWith('/')))
  if (IS_WINDOWS) {
    const script =
      '[Console]::OutputEncoding = [Text.Encoding]::UTF8; ConvertTo-Json -Compress -InputObject @(Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ pid = [int]$_.ProcessId; path = [string]$_.ExecutablePath; command = [string]$_.CommandLine } })'
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true })
    if (r.error || r.status !== 0) refuse(noProcessList(r.error?.code ?? `exit ${r.status}`))
    let listed = null
    try {
      listed = JSON.parse(r.stdout)
    } catch {
      refuse(noProcessList('unreadable'))
    }
    return listed.map((p) => {
      const args = argumentsOf(p.command)
      return { pid: p.pid, command: p.command !== '' ? p.command : p.path, runs: [p.path, args[0], program(args)] }
    })
  }
  // POSIX ps: every process, its whole command line (-ww), in the C locale; the arguments split at blanks.
  const r = spawnSync('ps', ['-A', '-ww', '-o', 'pid=', '-o', 'args='], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' }, maxBuffer: 64 * 1024 * 1024 })
  if (r.error || r.status !== 0) refuse(noProcessList(r.error?.code ?? `exit ${r.status}`))
  return r.stdout
    .split('\n')
    .map((line) => /^\s*([0-9]+)\s+(.*)$/.exec(line))
    .filter((m) => m !== null)
    .map((m) => {
      const args = m[2].split(/\s+/).filter((arg) => arg !== '')
      return { pid: Number(m[1]), command: m[2], runs: [args[0], program(args)] }
    })
}

/** `path`, a path as a process names it, as compared: absolute or nothing, either separator on Windows, the real path
 *  where it exists (links and short names resolved), letter case folded on Windows. */
function resolvedPath(path) {
  if (typeof path !== 'string' || path === '') return null
  const spelled = IS_WINDOWS ? path.split('/').join('\\') : path
  if (!isAbsolute(spelled) || (IS_WINDOWS && !/^[A-Za-z]:\\/.test(spelled))) return null
  return comparable(realAsFarAsItExists(spelled))
}

/**
 * The processes, other than this one, that run a program inside `dir`: whose executable (Windows), program or script
 * (the first argument that is no option) is a path inside it, compared as resolved folders (either separator, links and
 * short names resolved, letter case folded on Windows): `{ pid, command }`. A process that only works in the folder (its
 * current folder), or only names a path inside it in a later argument (a runner given it as an operand), is not one.
 */
export function processesInside(dir) {
  const folders = [...new Set([resolve(dir), realFolder(dir) ?? resolve(dir)].map(comparable))]
  return listProcesses()
    .filter((p) => p.pid !== process.pid && p.runs.some((path) => {
      const resolved = resolvedPath(path)
      return resolved !== null && folders.some((folder) => inside(folder, resolved))
    }))
    .map(({ pid, command }) => ({ pid, command }))
}

/** Waits until no process names a path inside `dir`, at most PROCESS_WAIT_MS. */
async function processesEnded(dir) {
  const until = Date.now() + PROCESS_WAIT_MS
  while (processesInside(dir).length > 0) {
    if (Date.now() > until) refuse(STILL_RUNNING)
    await new Promise((done) => setTimeout(done, PROCESS_POLL_MS))
  }
}

// ---- the builds (T7.7a)

/** The walk apps asked for, checked: `[{ version, stub, yamlRev }]`, each version `<v>-e2e`, apps first, stubs last;
 *  `yamlRev` (P11b T11.6) a non-empty string, or null when not given. */
function walkApps(apps) {
  if (!Array.isArray(apps) || apps.length < 1 || apps.length > MAX_APPS) refuse(APPS_LIST)
  const seen = new Set()
  const checked = apps.map((app) => {
    if (app === null || typeof app !== 'object' || Array.isArray(app) || Object.keys(app).some((key) => key !== 'version' && key !== 'stub' && key !== 'yamlRev')) refuse(APPS_LIST)
    if (app.stub !== undefined && typeof app.stub !== 'boolean') refuse(APPS_LIST)
    if (app.yamlRev !== undefined && (typeof app.yamlRev !== 'string' || app.yamlRev === '')) refuse(APPS_LIST)
    const { version, arg } = versionOverride(app.version)
    const kind = app.stub === true ? 'stub' : 'app'
    if (seen.has(`${kind}-${version}`)) refuse(APPS_LIST)
    seen.add(`${kind}-${version}`)
    return { kind, version, arg, label: `${kind}-${version}`, yamlRev: app.yamlRev ?? null }
  })
  return [...checked.filter((a) => a.kind === 'app'), ...checked.filter((a) => a.kind === 'stub')]
}

/** The build copy `dir` of `source` (listed, detached, both markers), as its real path. */
function listedCopy(source, dir) {
  const given = typeof dir === 'string' && isAbsolute(dir) ? lstatOrNull(dir) : null
  const path = given === null || given.isSymbolicLink() ? null : realFolder(dir)
  if (path === null || !inside(realTemp(), path)) refuse(NOT_A_COPY)
  const mine = worktrees(source).find((w) => comparable(realFolder(w.path) ?? w.path) === comparable(path))
  if (mine === undefined || !mine.lines.includes('detached')) refuse(NOT_A_COPY)
  const ownFolder = privateFolderOf(source, path)
  if (ownFolder === null || markerId(join(ownFolder, PRIVATE_MARKER)) === null || markerId(join(path, COPY_MARKER)) === null) refuse(NOT_A_COPY)
  return path
}

/** A JSON object read from a regular file, or null. */
function readJsonObject(path) {
  try {
    if (!lstatOrNull(path)?.isFile()) return null
    const value = JSON.parse(readFileSync(path, 'utf8'))
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

/** The program of a build tool in the copy's packages: `<copy>/node_modules/<package>`'s `bin`, a regular file inside it. */
function toolScript(dir, pkg, bin) {
  const folder = join(dir, 'node_modules', ...pkg.split('/'))
  const meta = readJsonObject(join(folder, 'package.json'))
  const rel = typeof meta?.bin === 'string' ? meta.bin : meta?.bin?.[bin]
  const script = typeof rel === 'string' ? resolve(folder, rel) : null
  if (script === null || !inside(folder, script) || !lstatOrNull(script)?.isFile()) refuse(noTool(pkg))
  return script
}

/** The copy's electron-builder.yml, read with this checkout's yaml parser; refused when it does not build the portable
 *  app into release (output `release`, an artifact name holding `${version}` once, no `electronDownload` of its own). */
function builderConfig(dir) {
  const desktopRequire = createRequire(join(REPO_ROOT, 'apps', 'desktop', 'package.json'))
  let config = null
  try {
    config = desktopRequire('yaml').parse(readFileSync(join(dir, ...BUILDER_YML.split('/')), 'utf8'))
  } catch {
    refuse(BAD_BUILD_CONFIG)
  }
  const artifact = config?.portable?.artifactName
  if (
    config === null ||
    typeof config !== 'object' ||
    config.directories?.output !== 'release' ||
    config.electronDownload !== undefined ||
    typeof config.electronVersion !== 'string' ||
    !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(config.electronVersion) ||
    typeof artifact !== 'string' ||
    artifact.split('${version}').length !== 2 ||
    artifact.replace('${version}', '').includes('${')
  ) {
    refuse(BAD_BUILD_CONFIG)
  }
  return config
}

/** The index of the config's one extra resource that bundles the model manifests (`{ from: ../../model-manifests, to:
 *  model-manifests }`, nothing else in it); refused when there is none, more than one, or another entry names
 *  model-manifests as its source or its target (P11b T11.6: the entry an app with a yaml revision points elsewhere). */
function manifestsEntry(config) {
  const list = Array.isArray(config.extraResources) ? config.extraResources : []
  const names = (e) => (typeof e === 'string' ? [e] : e !== null && typeof e === 'object' ? [e.from, e.to] : []).some((v) => typeof v === 'string' && v.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() === MANIFESTS_TO)
  const exact = (e) => e !== null && typeof e === 'object' && !Array.isArray(e) && e.from === MANIFESTS_FROM && e.to === MANIFESTS_TO && Object.keys(e).length === 2
  const at = list.flatMap((e, i) => (exact(e) ? [i] : []))
  if (at.length !== 1 || list.some((e, i) => i !== at[0] && names(e))) refuse(NO_MANIFESTS_ENTRY)
  return at[0]
}

/** `from`'s files and folders copied into the new folder `to`, file by file (never over a file); a link in it is
 *  refused. A `from` that is absent leaves `to` empty. */
function copyManifests(from, to) {
  mkdirSync(to)
  const found = lstatOrNull(from)
  if (found === null) return
  if (!found.isDirectory()) refuse(MANIFESTS_LINK)
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const path = join(from, entry.name)
    const st = lstatSync(path)
    if (st.isSymbolicLink()) refuse(MANIFESTS_LINK)
    if (st.isDirectory()) copyManifests(path, join(to, entry.name))
    else if (st.isFile()) copyFileSync(path, join(to, entry.name), constants.COPYFILE_EXCL)
  }
}

/** A regular file's bytes, or null when nothing (or no regular file) is there. */
const fileOrNull = (path) => (lstatOrNull(path)?.isFile() ? readFileSync(path) : null)

/**
 * What one walk target builds from `config` (builderConfig's) at `version` (P11a T11.1b): the Electron zip whose
 * checksum goes into the build config (CF-49), electron-builder's target arguments, the root artifact's file name in the
 * release folder (macOS: the ditto zip made after the build), the unpacked folder there, the app.asar's path parts and
 * (macOS) the .app's below it, and the outputs electron-builder's log must name, relative to the release folder.
 */
export function walkTarget(target, config, version) {
  if (!WALK_TARGETS.includes(target)) refuse(BAD_TARGET)
  const product = config?.productName
  if (typeof product !== 'string' || !PLAIN_NAME.test(product)) refuse(BAD_BUILD_CONFIG)
  const zip = (system) => `electron-v${config.electronVersion}-${system}.zip`
  if (target === 'win-x64') {
    const artifact = config.portable.artifactName.replace('${version}', version)
    return { zip: zip('win32-x64'), args: ['--win', 'portable'], artifact, unpacked: 'win-unpacked', asar: ['resources', 'app.asar'], app: null, named: [artifact, 'win-unpacked'] }
  }
  if (target === 'mac-arm64') {
    const app = `${product}.app`
    return { zip: zip('darwin-arm64'), args: ['--mac', 'dir', '--arm64'], artifact: `${product}-${version}-mac-arm64.app.zip`, unpacked: 'mac-arm64', asar: [app, 'Contents', 'Resources', 'app.asar'], app: [app], named: ['mac-arm64'] }
  }
  // electron-builder's AppImage name is `${productName}-${version}-${arch}.${ext}` without the arch on x64, unless the
  // config names its own: then the apply and the start file would not find it.
  const artifact = `${product}-${version}.AppImage`
  const named = [artifact, 'linux-unpacked']
  if (config.linux?.artifactName !== undefined || config.appImage?.artifactName !== undefined) refuse(badBuildConfig(named, ': it names its own Linux artifact'))
  return { zip: zip('linux-x64'), args: ['--linux', 'AppImage', '--x64'], artifact, unpacked: 'linux-unpacked', asar: ['resources', 'app.asar'], app: null, named }
}

/** A build step's environment: the caller's without ELECTRON_RUN_AS_NODE, NODE_ENV, NODE_OPTIONS, a test runner's
 *  VITEST and VITEST_* (electron-builder logs nothing under VITEST; a release build runs without them), any signing or
 *  publishing name (`SIGNING_NAME`: a certificate or a token never reaches a walk build), and any proxy variable or proxy
 *  exception (any letter case); then every proxy pointed at DEAD_PROXY, electron-builder's update check off, and macOS's
 *  certificate search off (Windows signing is off by the config, `win.signExecutable`). */
function buildEnv() {
  const env = { ...process.env }
  const dropped = ['ELECTRON_RUN_AS_NODE', 'NODE_ENV', 'NODE_OPTIONS', 'VITEST', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'GLOBAL_AGENT_HTTP_PROXY', 'GLOBAL_AGENT_HTTPS_PROXY', 'GLOBAL_AGENT_NO_PROXY']
  for (const name of Object.keys(env)) {
    const upper = name.toUpperCase()
    if (dropped.includes(upper) || upper.startsWith('VITEST_') || SIGNING_NAME.test(upper)) delete env[name]
  }
  Object.assign(env, {
    HTTP_PROXY: DEAD_PROXY,
    HTTPS_PROXY: DEAD_PROXY,
    GLOBAL_AGENT_HTTP_PROXY: DEAD_PROXY,
    GLOBAL_AGENT_HTTPS_PROXY: DEAD_PROXY,
    ELECTRON_GET_USE_PROXY: '1',
    NO_UPDATE_NOTIFIER: '1',
    CSC_IDENTITY_AUTO_DISCOVERY: 'false',
    npm_config_update_notifier: 'false'
  })
  if (!IS_WINDOWS) Object.assign(env, { http_proxy: DEAD_PROXY, https_proxy: DEAD_PROXY })
  return env
}

/** Ends `child` and every process it started: `taskkill /T /F` on Windows (by parent ids); elsewhere every process
 *  below it by the parent ids `ps` lists, then its process group (the step was started as a group of its own). */
function endTree(child) {
  if (IS_WINDOWS) {
    spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    return
  }
  const listed = spawnSync('ps', ['-A', '-o', 'pid=', '-o', 'ppid='], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } })
  const pairs = String(listed.stdout ?? '')
    .split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number))
    .filter((pair) => pair.length === 2 && pair.every((n) => Number.isInteger(n) && n > 0))
  const tree = [child.pid]
  for (let i = 0; i < tree.length; i++) for (const [pid, parent] of pairs) if (parent === tree[i] && !tree.includes(pid)) tree.push(pid)
  for (const pid of tree.reverse()) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // gone already
    }
  }
  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch {
    // the group is gone already
  }
}

/** One build step: `node <script> <args>` in `cwd` (runCommand). */
function runStep(script, args, cwd, log, limitMs) {
  return runCommand(process.execPath, [script, ...args], cwd, log, limitMs)
}

/** One build step: `command <argv>` in `cwd`, no shell, the build environment, its output (stdout, then stderr) to `log`;
 *  resolves to its exit code, whether it ran past `limitMs` (then it and every process it started are ended) and its
 *  stdout, once it ended. */
function runCommand(command, argv, cwd, log, limitMs) {
  return new Promise((done, failed) => {
    const out = createWriteStream(log, { flags: 'wx' })
    // A group of its own outside Windows, so that a time limit ends every process the step started.
    const child = spawn(command, argv, { cwd, env: buildEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: !IS_WINDOWS })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      endTree(child)
    }, limitMs)
    child.stdout.on('data', (chunk) => (stdout += chunk))
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.once('error', (err) => {
      clearTimeout(timer)
      failed(err)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      out.end(`${stdout}${stderr}`, () => done({ code: code ?? 'signal', timedOut, stdout }))
    })
  })
}

/** The package.json inside an `app.asar` (the archive: a pickled header size, a pickled JSON header whose `files` give
 *  each file's offset after the header and its size), parsed; null when it is no plain packed file or does not read. */
function asarPackageJson(asar) {
  let fd = null
  try {
    fd = openSync(asar, 'r')
    const head = Buffer.alloc(16)
    if (readSync(fd, head, 0, 16, 0) !== 16) return null
    const headerSize = head.readUInt32LE(4)
    const jsonSize = head.readUInt32LE(12)
    if (head.readUInt32LE(0) !== 4 || jsonSize > headerSize - 8 || jsonSize > 64 * 1024 * 1024) return null
    const json = Buffer.alloc(jsonSize)
    if (readSync(fd, json, 0, jsonSize, 16) !== jsonSize) return null
    const files = JSON.parse(json.toString('utf8'))?.files
    const entry = files !== null && typeof files === 'object' && Object.hasOwn(files, 'package.json') ? files['package.json'] : null
    if (entry === null || typeof entry !== 'object' || 'files' in entry || 'link' in entry || entry.unpacked === true) return null
    if (typeof entry.offset !== 'string' || !/^[0-9]+$/.test(entry.offset) || !Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > 1024 * 1024) return null
    const bytes = Buffer.alloc(entry.size)
    if (readSync(fd, bytes, 0, entry.size, 8 + headerSize + Number(entry.offset)) !== entry.size) return null
    const pkg = JSON.parse(bytes.toString('utf8'))
    return pkg !== null && typeof pkg === 'object' && !Array.isArray(pkg) ? pkg : null
  } catch {
    return null
  } finally {
    if (fd !== null) closeSync(fd)
  }
}

/** The outputs an electron-builder run named, resolved from `cwd`: `file=` of each `building ... target=` line (an
 *  artifact) and `appOutDir=` of each `packaging` line (the unpacked app). */
function namedOutputs(stdout, cwd) {
  const named = []
  for (const line of stdout.replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/)) {
    const value = /\bbuilding\b.*\btarget=/.test(line) ? /\bfile=(\S+)/.exec(line) : /\bpackaging\b/.test(line) ? /\bappOutDir=(\S+)/.exec(line) : null
    if (value !== null) named.push(resolve(cwd, value[1]))
  }
  return named
}

/** The stub's main file: the app ends at once; it writes nothing and never confirms a start (Q6). */
function stubMain(file) {
  const note = "// The update walk's stub (scripts/release/walk-build.mjs; record §10.4): it ends at once, writes nothing\n// and never confirms a start.\n"
  return extname(file) === '.mjs' ? `${note}import { app } from 'electron'\napp.exit(0)\n` : `${note}require('electron').app.exit(0)\n`
}

/**
 * Builds the walk apps `apps` (`[{ version, stub, yamlRev }]`) of the build copy `dir` of `repo` (see the header), each
 * build step ended with its processes when it runs past `stepLimitMs` (30 min unless given), for `target` (`walkTarget`;
 * `win-x64` unless given): resolves to `{ builds: [{ kind, version, dir, exe, asar, yaml }] }` (`exe` the root
 * artifact: the portable exe, the macOS app zip or the AppImage; `yaml` the sha256 of the runtime-sources.yaml it
 * bundles, or null), apps first, stubs last, each in `<copy>/apps/desktop/release/walk/<kind>-<version>/`.
 */
export async function buildWalkApps({ repo, dir, apps, stepLimitMs = STEP_LIMIT_MS, target: system = 'win-x64' } = {}) {
  if (!WALK_TARGETS.includes(system)) refuse(BAD_TARGET)
  if (system === 'mac-arm64' && process.platform !== 'darwin') refuse(TARGET_HOST)
  const wanted = walkApps(apps)
  if (!Number.isInteger(stepLimitMs) || stepLimitMs < STEP_LIMIT_MIN_MS || stepLimitMs > STEP_LIMIT_MAX_MS) refuse(STEP_LIMIT)
  const source = checkoutTop(repo)
  const copy = listedCopy(source, dir)
  // Before anything is written or run: no link out of the copy, no tracked change, the walk's two marks and no other,
  // the walk's name, no release folder, a config that builds the portable app into release, the zip's checksum, the
  // tools.
  for (const link of linksUnder(copy)) {
    let target = null
    try {
      target = realpathSync.native(link)
    } catch {
      target = null
    }
    if (target === null || !inside(copy, target)) refuse(LINKED_BUILD)
  }
  const changes = git(copy, ['-c', 'core.fsmonitor=false', '--no-optional-locks', 'status', '--porcelain', '--untracked-files=no'])
  if (changes.status !== 0 || changes.stdout !== '') refuse(COPY_CHANGED)
  // A file marked skip-worktree hides its change from git status (and so from the build-date step): only the two files
  // make-build rewrote may carry the mark (review m5).
  const listed = git(copy, ['ls-files', '-v', '-z'])
  const marked = listed.status === 0 ? listed.stdout.split('\0').filter((e) => e.startsWith('S ')).map((e) => e.slice(2)).sort() : null
  if (marked === null || marked.join('\0') !== [KEYS_JSON, PACKAGE_JSON].sort().join('\0')) refuse(NOT_BUILD_MARKS)
  const desktop = join(copy, 'apps', 'desktop')
  const pkg = readJsonObject(join(copy, ...PACKAGE_JSON.split('/')))
  if (pkg?.name !== WALK_PACKAGE_NAME) refuse(NOT_WALK_NAME)
  const release = join(desktop, 'release')
  if (lstatOrNull(release) !== null) refuse(RELEASE_EXISTS)
  const config = builderConfig(copy)
  const mainFile = typeof pkg.main === 'string' ? resolve(desktop, pkg.main) : null
  const out = join(desktop, 'out')
  if (mainFile === null || !inside(out, mainFile)) refuse(MAIN_OUTSIDE)
  const plan = (version) => walkTarget(system, config, version)
  if (wanted.some((app) => !PLAIN_NAME.test(plan(app.version).artifact) || !PLAIN_NAME.test(app.label))) refuse(BAD_BUILD_CONFIG)
  const zip = plan('0.0.0').zip
  const checksums = readJsonObject(join(copy, 'node_modules', 'electron', 'checksums.json'))
  const sha = checksums !== null && Object.hasOwn(checksums, zip) ? checksums[zip] : null
  if (typeof sha !== 'string' || !/^[0-9a-f]{64}$/.test(sha)) refuse(NO_CHECKSUM)
  const vite = wanted.some((app) => app.kind === 'app') ? toolScript(copy, 'electron-vite', 'electron-vite') : null
  const builder = toolScript(copy, 'electron-builder', 'electron-builder')
  const folder = join(copy, BUILD_FOLDER)
  const existing = lstatOrNull(folder)
  if (existing?.isSymbolicLink()) refuse(BUILD_FOLDER_LINK)
  // P11b T11.6: the engine pins each app bundles, its yaml revision's (read from the source's commit, the copy's own
  // tracked file untouched) or the copy's own; the config's model-manifests entry, when an app is to bundle another's.
  const ownYaml = fileOrNull(join(copy, ...RUNTIME_YAML.split('/')))
  const yamlOf = new Map()
  const entry = wanted.some((app) => app.yamlRev !== null) ? manifestsEntry(config) : -1
  for (const app of wanted) {
    if (app.yamlRev === null) continue
    let commit = null
    try {
      commit = commitOf(source, app.yamlRev)
    } catch {
      refuse(YAML_REV_NO_COMMIT)
    }
    yamlOf.set(app.label, committedFile(source, commit, RUNTIME_YAML) ?? refuse(YAML_REV_NO_FILE))
  }

  // Everything below writes inside the copy only; the build output only inside its release folder.
  if (existing !== null) removeTree(folder)
  mkdirSync(folder)
  const configFile = join(folder, 'builder.json')
  // The copy's config as it stands, the cached zip's checksum (CF-49), and Windows signing off: no file of a walk build
  // is signed, while the exe's resources (version, icon, the asar's integrity) are still written (review M2).
  const written = { ...config, win: { ...config.win, signExecutable: false }, electronDownload: { checksums: { [zip]: sha } } }
  writeFileSync(configFile, `${JSON.stringify(written, null, 2)}\n`, { flag: 'wx' })
  // P11b T11.6: an app with a yaml revision reads a config of its own, whose model-manifests entry names a copy of the
  // copy's manifests with the revision's yaml in .walk-build.
  const configOf = new Map()
  for (const [label, bytes] of yamlOf) {
    const manifests = join(folder, `manifests-${label}`)
    copyManifests(join(copy, MANIFESTS_TO), manifests)
    writeFileSync(join(manifests, basename(RUNTIME_YAML)), bytes)
    const own = join(folder, `builder-${label}.json`)
    const extraResources = written.extraResources.map((e, i) => (i === entry ? { ...e, from: `../../${BUILD_FOLDER}/manifests-${label}` } : e))
    writeFileSync(own, `${JSON.stringify({ ...written, extraResources }, null, 2)}\n`, { flag: 'wx' })
    configOf.set(label, own)
  }
  const dropRelease = () => {
    if (lstatOrNull(release) !== null) removeTree(release)
  }
  const builds = []
  let step = 0
  /** One step run with the time limit; refused when it ran past it or failed. */
  const runChecked = async (name, script, args, log) => {
    const ran = await runStep(script, args, desktop, join(folder, log), stepLimitMs)
    if (ran.timedOut) refuse(stepTimedOut(name, stepLimitMs))
    if (ran.code !== 0) refuse(stepFailed(name, ran.code))
    return ran
  }
  /** The same for a program (macOS's codesign and ditto), by its absolute path. */
  const runCommandChecked = async (name, command, argv, log) => {
    const ran = await runCommand(command, argv, desktop, join(folder, log), stepLimitMs)
    if (ran.timedOut) refuse(stepTimedOut(name, stepLimitMs))
    if (ran.code !== 0) refuse(stepFailed(name, ran.code))
    return ran
  }
  try {
    if (vite !== null) await runChecked('electron-vite', vite, ['build'], `${++step}-electron-vite.txt`)
    let stubbed = false
    for (const app of wanted) {
      if (app.kind === 'stub' && !stubbed) {
        // The stub's out/: only the app's main file, which ends the app at once.
        if (lstatOrNull(out) !== null) removeTree(out)
        mkdirSync(dirname(mainFile), { recursive: true })
        writeFileSync(mainFile, stubMain(mainFile))
        stubbed = true
      }
      const p = plan(app.version)
      const args = [...p.args, '--publish', 'never', '--config', configOf.get(app.label) ?? configFile, app.arg]
      const ran = await runChecked('electron-builder', builder, args, `${++step}-electron-builder-${app.label}.txt`)
      const releaseReal = realAsFarAsItExists(release)
      const named = namedOutputs(ran.stdout, desktop)
      if (named.some((path) => !inside(releaseReal, realAsFarAsItExists(path)))) refuse(OUTPUT_OUTSIDE)
      const exe = join(release, p.artifact)
      const unpacked = join(release, p.unpacked)
      if (!p.named.map((name) => join(release, name)).every((path) => named.some((said) => comparable(said) === comparable(path)))) refuse(notNamed(p.named))
      const asar = join(unpacked, ...p.asar)
      if (p.app === null && (!lstatOrNull(exe)?.isFile() || !inside(releaseReal, realpathSync.native(exe)))) refuse(NO_ARTIFACT)
      if (!lstatOrNull(asar)?.isFile() || !inside(releaseReal, realpathSync.native(asar))) refuse(NO_ARTIFACT)
      const packed = asarPackageJson(asar)
      if (packed?.name !== WALK_PACKAGE_NAME || packed.version !== app.version || Object.hasOwn(packed, 'productName')) refuse(NOT_WALK_BUILD)
      // P11b T11.6: the yaml the app bundles beside its asar is the one asked for: its revision's, else the copy's own
      // (none when the copy has none).
      const bundled = fileOrNull(join(dirname(asar), ...RUNTIME_YAML.split('/')))
      const asked = yamlOf.get(app.label) ?? ownYaml
      if (bundled === null ? asked !== null : asked === null || !bundled.equals(asked)) refuse(YAML_NOT_BUNDLED)
      if (p.app !== null) {
        // macOS: release.yml's build-mac steps on the walk's .app, then its zip is the root artifact.
        const bundle = join(unpacked, ...p.app)
        await runCommandChecked('codesign', '/usr/bin/codesign', ['--force', '--deep', '--sign', '-', bundle], `${++step}-codesign-${app.label}.txt`)
        await runCommandChecked('codesign --verify', '/usr/bin/codesign', ['--verify', '--verbose=2', bundle], `${++step}-codesign-verify-${app.label}.txt`)
        await runCommandChecked('ditto', '/usr/bin/ditto', ['-c', '-k', '--keepParent', bundle, exe], `${++step}-ditto-${app.label}.txt`)
        if (!lstatOrNull(exe)?.isFile() || !inside(releaseReal, realpathSync.native(exe))) refuse(NO_ZIP_MADE)
      }
      const own = join(release, 'walk', app.label)
      mkdirSync(own, { recursive: true })
      renameSync(exe, join(own, basename(exe)))
      renameSync(unpacked, join(own, p.unpacked))
      const yaml = bundled === null ? null : createHash('sha256').update(bundled).digest('hex')
      builds.push({ kind: app.kind, version: app.version, dir: own, exe: join(own, basename(exe)), asar: join(own, p.unpacked, ...p.asar), yaml })
    }
  } catch (err) {
    // A failed build waits for the processes it left in the copy too (best effort, bounded) before its output goes: a
    // file still in use would stop the delete (review m1).
    try {
      await processesEnded(copy)
    } catch {
      // still running after the wait: the delete below says so if it cannot finish
    }
    try {
      dropRelease()
    } catch (cleanup) {
      throw new WalkBuildError(`${err?.message ?? err}; and the release folder could not be deleted: ${cleanup?.message ?? cleanup}`)
    }
    throw err
  }
  await processesEnded(copy)
  return { builds }
}

// ---- the command line

const MAKE_FLAGS = ['--rev', '--root', '--key', '--name', '--repo']
const FLAGS = { make: MAKE_FLAGS, 'make-build': MAKE_FLAGS, build: ['--dir', '--app', '--stub', '--repo'], remove: ['--dir', '--repo'] }
/** The flags that may stand more than once, and the list each fills. */
const LISTS = { key: 'keys', app: 'apps', stub: 'stubs' }

/** `{ command, ... }`, or null for a usage error. */
function parseArgs(argv) {
  const [command, ...rest] = argv
  if (command === 'version-arg') return rest.length === 1 ? { command, version: rest[0] } : null
  if (!Object.hasOwn(FLAGS, command)) return null
  const args = { command, keys: [], apps: [], stubs: [] }
  for (let i = 0; i < rest.length; i += 2) {
    const [flag, value] = [rest[i], rest[i + 1]]
    if (!FLAGS[command].includes(flag) || typeof value !== 'string' || value === '' || value.startsWith('--')) return null
    const key = flag.slice(2)
    if (Object.hasOwn(LISTS, key)) args[LISTS[key]].push(value)
    else if (Object.hasOwn(args, key)) return null
    else args[key] = value
  }
  if ((command === 'make' || command === 'make-build') && (args.rev === undefined || args.root === undefined || args.keys.length === 0)) return null
  if (command === 'build' && (args.dir === undefined || args.apps.length + args.stubs.length === 0)) return null
  if (command === 'remove' && args.dir === undefined) return null
  return args
}

async function main(argv) {
  const args = parseArgs(argv)
  if (args === null) {
    console.error(USAGE)
    return 2
  }
  try {
    const repo = resolve(args.repo ?? REPO_ROOT)
    if (args.command === 'version-arg') console.log(versionOverride(args.version).arg)
    else if (args.command === 'remove') removeScratchCopy({ repo, dir: resolve(args.dir) })
    else if (args.command === 'build') {
      const apps = [...args.apps.map((version) => ({ version })), ...args.stubs.map((version) => ({ version, stub: true }))]
      console.log(JSON.stringify(await buildWalkApps({ repo, dir: resolve(args.dir), apps })))
    } else {
      const make = args.command === 'make-build' ? makeBuildCopy : makeScratchCopy
      const copy = await make({ repo, rev: args.rev, root: resolve(args.root), publicKeys: args.keys, name: args.name })
      const { remove: _remove, ...paths } = copy
      console.log(JSON.stringify(paths))
    }
    return 0
  } catch (err) {
    console.error(err instanceof WalkBuildError ? err.message : `walk-build: failed (${err?.code ?? err?.name ?? 'error'})`)
    return 1
  }
}

/** Whether node's program is this file: `argv[1]` and this module compared as real paths (node runs a script reached
 *  through a link from its real path, so the spellings differ then). */
function isProgram() {
  if (!process.argv[1]) return false
  try {
    return comparable(realpathSync.native(resolve(process.argv[1]))) === comparable(realpathSync.native(fileURLToPath(import.meta.url)))
  } catch {
    return false
  }
}

if (isProgram()) process.exitCode = await main(process.argv.slice(2))
else if (import.meta.main === true) {
  // Node names this module its entry, yet the paths did not compare: never exit 0 with nothing done.
  console.error('walk-build: could not tell that it runs as the program; nothing done')
  process.exitCode = 1
}
