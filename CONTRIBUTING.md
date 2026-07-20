# Contributing

## Setup

```bash
git clone https://github.com/daviludvig/moodle-mcp.git
cd moodle-mcp
npm install
npm run build
npm run login   # opens the browser to authenticate
```

See [README.md](README.md) for the full configuration/authentication flow.

## Windows only

This project relies on the Windows registry, DPAPI, and VBScript to implement
the browser SSO login (see [`src/auth/`](src/auth)). It will not run on
macOS/Linux as-is — see [issue #11](https://github.com/daviludvig/moodle-mcp/issues/11)
if you want to help with cross-platform support.

## Before opening a PR

```bash
npm run lint
npm run build
npm run test:coverage
```

All three run in CI on every push/PR (`windows-latest`, since the OS-specific
code above can't be exercised on a Linux runner). `main` is protected: the
`build-lint-test` check must pass before a PR can merge, and force-pushes/
deletions are blocked.

## Adding a new Moodle tool

Tools live in [`src/tools/`](src/tools), one file per Moodle feature area,
split into `core/` (account/course-level: auth, courses, grades, assignments,
etc.) and `activities/` (one file per Moodle activity module type: forums,
quizzes, choice, glossary, etc. — mirrors Moodle's own `mod_*` naming). Each
file is wired up in [`src/index.ts`](src/index.ts) via a `registerXTools(server)`
function.

Before writing a tool, verify the Moodle web service function you're
targeting is actually enabled for your `moodle_mobile_app` service — the
functions available to a given token are listed in the response of
`core_webservice_get_site_info`. Not every Moodle instance enables every
function (this project's own #1 and #10 issues were closed as blocked for
exactly this reason).

If the handler does any non-trivial data transformation (filtering,
flattening, combining multiple API calls), pull that logic into a small pure
function exported from the same file and add a unit test for it under
`tests/tools/` — see `extractModuleFiles` in `src/tools/core/courses.ts` or
`isPendingSubmission` in `src/tools/core/assignments.ts` for the pattern. Thin
tools that just forward Moodle's JSON response don't need tests of their own.

## Security

Please don't include real Moodle tokens, usernames, or passwords in issues,
PRs, or commit messages — see the [Security notes](README.md#security-notes)
section of the README for how the project handles credentials.
