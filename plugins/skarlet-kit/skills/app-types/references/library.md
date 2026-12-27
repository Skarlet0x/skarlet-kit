# Library or package that others install

Checked 2026-12-27; open the source before relying on a date, price, limit or law. A number in brackets is a source below, a line without one is judgement. A named product marks where a number comes from; the rule holds for others too. Publishing pipeline: `ci-cd`.

## Checklist

### Before building

- Write down what is public, and make everything else unreachable (`exports`, underscore modules, `internal`, crate visibility). What can be imported will be used. [1][2]
- Stay at 0.x while the interface moves, but release 1.0.0 once others depend on it in production. [1]
- Name the supported runtimes and platforms, test the oldest and newest of each in CI, and state whether dropping one is a major release. Cargo's guide treats a higher minimum compiler as minor; many users expect otherwise. [3]
- Each runtime dependency is a cost for every user (size, conflicts, advisories): prefer the standard library, or make it optional.

### While building

- A framework the user also has (React, a plugin host) is a peer dependency with a wide range, never a normal one: two copies break shared state, in React the hooks. [4][5]
- Dependency ranges in a library are as wide as tested, with a lower bound that is really tested; exact pins belong in applications. [6]
- `package.json`: `type` set, `exports` with `types` first and `default` last. Adding `exports` to an existing package breaks every deep import including `package.json`: list the old paths or make it a major release. [2]
- One module format if possible: Node loads ES modules through `require()` without a flag from 20.19 and 22.12, provided nothing uses top-level `await`. Shipping both risks two instances with separate state. [7]
- `sideEffects: false` only if it is true; style files and polyfills must be listed or they vanish from users' production builds. [8]
- Types are compiled with `strict`, relative imports with extensions, and `target` at the oldest supported runtime; `bundler` resolution can emit code that fails in Node. [9]
- No work on import: no network, no global patches, no log setup, no reading of the environment.
- Errors have a stable type or code; the text may change. Whatever is thrown, awaited or cancelled is part of the interface.
- Leave room in the types: options as an object, enums and structs marked as extendable from the first release; in Rust, adding a variant, or a field to a struct with only public fields, is a major change without `#[non_exhaustive]`. [3]
- No logging to stdout, no `exit`, no retry the caller cannot turn off; timeouts and cancellation can be passed in.

### Before launch

- Test the packed file, not the repository: pack, look at the file list, install in an empty project, import every entry. An allow-list (`files`) keeps keys, tests and sources out. [10]
- Type resolution checked for each mode (old Node, Node with ES modules, bundler) with a tool such as `arethetypeswrong`. [11]
- Python: `src/` layout, so that tests run against the installed package and missing files are noticed. [12]
- Publishing only from CI with short-lived identity (npm trusted publishing: CLI 11.5.1, Node 22.14 or later, cloud-hosted runner), then tokens forbidden for the package. [13]
- Interface comparison in CI against the last release, so that a breaking change is a decision and not a discovery.
- README starts with a copyable example that CI runs; changelog says what the user must do.

### Once it runs

- A published version is never changed; a mistake gets a new version. On npm a number can never be used again, and removal is only open for 72 hours without dependents, later only under 300 weekly downloads and a single owner. [1][14]
- Deprecated in a minor release, with replacement and removal version, before removal in a major one. [1]
- Tested weekly against the newest dependencies and the pre-release of the runtime or host, not only the lockfile.
- A second person can publish, and there is an address for private security reports.

## Detect: problem and solution

Do the look first, then take the first solution that fits what it showed. The fourth column says when the usual answer is wrong.

| Problem | Look at first | Solutions, cheapest first | Cost, or when it is wrong | Source |
|---|---|---|---|---|
| Bad version is out | Broken for all, or for one platform? Secret in it? | secret inside: rotate it first → move `latest` back (npm) or yank (PyPI), which takes seconds → deprecate with a reason → publish a fixed patch → unpublish | Yanked versions still install for exact pins, which is intended. A secret in a package counts as leaked: removal does not help | [14][15] |
| A minor release broke users | What did they rely on, documented or not? | new release that restores the old behaviour, then the change in a major one → if most have adapted, a major release as it is | Never replace the published version | [1] |
| "Cannot find module" on a deep path after an update | Was `exports` added or narrowed? | list the old subpaths → pattern with `null` for private folders → major release with a migration note | Exporting everything makes all files public for ever | [2] |
| Works in the bundler, fails in Node | Import without extension, wrong `type`, JSON import | extensions in relative imports → compile with Node resolution → test of the packed file in plain Node | Telling users to use a bundler excludes tests, scripts and servers | [9] |
| `ERR_REQUIRE_ESM` or `ERR_REQUIRE_ASYNC_MODULE` | Which of the two: the first means an old Node, the second top-level `await` somewhere in the graph | remove top-level `await` → raise the minimum Node → `import()` on their side → ship both formats | Both formats is the popular answer and brings double state and twice the type files; only for users on older Node | [2][7] |
| `instanceof` false, hooks fail, registry empty | Copies installed (`npm ls <name>`) | peer dependency → wider range so that one copy fits → brand or symbol check instead of `instanceof` → override in the app | `npm link` causes this by itself: test with a packed file instead | [5] |
| Types wrong or `any` for some users | Their module resolution setting | `types` first in each condition → matching declaration file per format → tool in CI | A single `.d.ts` for both formats describes one of them wrongly | [2][11] |
| Users' bundle grew a lot | Which of your files are in it, and why | ES modules without conversion → correct `sideEffects` → separate entry points → drop or swap a dependency | Minifying the library yourself saves little and spoils debugging | [8] |
| Styles missing only in production | `sideEffects: false` with CSS imports? | list `**/*.css` → separate style entry | Seen only in production builds, so test one | [8] |
| Version conflict on install | Who demands which range | widen after testing → make it optional → vendor a small part → major release | An upper bound on every dependency "for safety" causes conflicts nobody can solve in ecosystems with one version per environment | [6] |
| Tests green, installed package broken | List of files in the package | `files` or package data corrected → `src/` layout → install test in CI | Editable installs hide exactly this | [10][12] |
| Slow import | Import time profile | load heavy modules on first use → split optional parts → smaller dependency | Lazy loading moves errors and the delay to the first call: document it |  |
| Install fails for some | Compiles on install? Platform without a ready binary? | prebuilt binaries per platform → pure fallback → clear message with the missing tool | Downloading a binary in an install script fails behind proxies and where scripts are blocked |  |
| Same questions again and again | Do they fail at setup, concept or error? | error text with the remedy → example first in the README → better default → longer docs | More documentation for a wrong default is the expensive way |  |
| Publishing fails after moving to trusted publishing | Workflow file name, `repository.url`, `id-token: write`, runner type | correct the mismatch → recreate the entry | Entries cannot be edited and lapse without a first publish within 2 days; self-hosted runners are not supported; no provenance from private repositories | [13] |
| `engines` set, still installed on old Node | Only a warning? | state it in docs and as a major release → clear check at start | npm treats `engines` as advice unless the user turned on strict mode | [10] |

## Sources

1. Semantic Versioning 2.0.0, https://semver.org/
2. Node.js, Packages, https://nodejs.org/api/packages.html
3. Cargo Book, SemVer Compatibility, https://doc.rust-lang.org/cargo/reference/semver.html
4. npm CLI 11, package.json, https://docs.npmjs.com/cli/v11/configuring-npm/package-json
5. React, Invalid Hook Call, https://react.dev/warnings/invalid-hook-call-warning
6. Python Packaging Guide, install_requires vs requirements, https://packaging.python.org/en/latest/discussions/install-requires-vs-requirements/ : no exact pins in a library. The page gives `>=1,<2` as an example; the warning about blanket upper bounds is judgement.
7. Node.js, Modules, https://nodejs.org/api/modules.html
8. webpack, Tree Shaking, https://webpack.js.org/guides/tree-shaking/
9. TypeScript Handbook, Choosing Compiler Options, https://www.typescriptlang.org/docs/handbook/modules/guides/choosing-compiler-options.html
10. npm CLI 11, package.json (as 4): `files` defaults to everything, always included files, `engines` as advice.
11. arethetypeswrong, https://github.com/arethetypeswrong/arethetypeswrong.github.io
12. Python Packaging Guide, src layout, https://packaging.python.org/en/latest/discussions/src-layout-vs-flat-layout/
13. npm, Trusted publishing, https://docs.npmjs.com/trusted-publishers
14. npm, Unpublish policy, https://docs.npmjs.com/policies/unpublish
15. PyPI, Yanking, https://docs.pypi.org/project-management/yanking/ and PEP 592, https://peps.python.org/pep-0592/ : behaviour for `==` and `===`, whole releases only.
