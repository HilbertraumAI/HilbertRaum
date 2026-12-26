# How to read the tar children's environment (F-33)

Data only. Every value comes from the record row its `why` names (`docs/app-updates.md` at `d2d2241b`, 6.7 "P8's
change to this install: the OS `tar`'s environment").

## `env.json`

- `vectors`: one call of `tarChildEnv(in, platform)` each. It returns exactly `out`: the same keys, spelled as
  there, the same values byte for byte, and no other key. `in` stands for the app's `process.env`.
- `libuv`: what a child on Windows sees beyond the object it is given (recorded (a)). Each row spawns a child that
  prints its own environment. The parent is the test process. Names are compared without case.

## `children.json`

- `children`: the two spawns: `args`, the working folder (`cwd`), `stdio` or `stdin`, the seam, and `env`, the
  object each spawn passes.
- `installs`: both installs use the two children: release 1's own install into `<os>/` and the install into the
  pin folder.
- `program.vectors`: the program both children run. `appEnv` is the app's own environment and `present` lists the
  paths that exist as files (no other candidate exists).
- `deadline`: where the children's deadline is read from.
- `recorded`: the record's residuals (b) and (c), which are no row of the build.
- `spawnRows`: one row per spawn and system (6.7's head: "F-33's golden is one row per spawn asserting the
  environment the child is given"). With `process.env` set to `parentEnv`, the object handed to the spawn as its
  `env` equals `env` (an `env.json` vector's `out`), and it is not `process.env` itself.
