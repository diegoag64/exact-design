# Contributing

Thanks for your interest in Exact Design. The project is early, and its direction is still taking shape, so I'm building most of it myself for now. As it settles, I'd like to work more closely with regular contributors.

## What to send

- **Bug fixes.** Small fixes for obvious bugs can go straight to a pull request. For larger ones, link the issue that shows the bug.
- **Performance improvements.** Very welcome. Include before and after measurements; see [Performance changes](#performance-changes).
- **Documentation fixes.**
- **Anything else**, such as a new feature, a UI change, or a refactor: open an issue first so we can talk it through. Unplanned pull requests of this kind may be closed while the direction is still forming.

Report bugs and ideas with the issue forms, and search existing issues and pull requests first. Report security problems privately; see [SECURITY.md](SECURITY.md).

## Workflow

Outside contributors work from a fork. Only the maintainer can push branches to this repository.

1. Fork the repository and clone your fork.
2. Create a branch from `main`, such as `fix/inspector-spacing`.
3. Follow the [README setup](README.md#run-locally): install Bun 1.4.5 and Rust through rustup, then run `bun run setup`. On Windows, use [Ubuntu on WSL2](docs/development.md#develop-on-windows-with-wsl2) for setup, development, and checks.
4. Make your change and run the checks below.
5. Push to your fork and open a pull request against `main`.

Keep each pull request focused on one problem. Include everything that fix needs, such as tests and docs, and put cleanup, refactors, or a second fix in their own pull requests. Pull requests are squash-merged, so the PR title becomes the commit message on `main`.

## Run checks locally

| Change | Checks |
| --- | --- |
| Shared model, service, storage or source adapter | `bun run test` |
| Studio or Ember behavior, previews and editing | `bun run test:ui` |
| UI, layout or publication | `bun run verify` and `bun run build` |
| Native Studio | `bun run check:exact3:macos` and `bun run test:exact3:macos` |
| Documentation | Check local links and commands, then run `git diff --check` |

The browser suite uses a disposable Ember copy and private ports. Keep live sessions running. Exercise Apply only on scratch sources. Report the checks run, failures and untested behavior. Attribute failures to earlier issues only with evidence.

For performance changes, compare the same workload on the same machine with matching SDK versions and build options.

## Pull request title

Use `<type>(<scope>): <summary>`, within 72 characters:

- `fix(ui): correct inspector field spacing`
- `feat(studio): add viewport presets`
- `docs(repo): clarify setup steps`

Types: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`. Use a short lowercase scope such as `ui`, `studio`, `preview`, `ember`, or `repo`. Write the summary as an imperative phrase with no trailing period. For a breaking change, add `!` before the colon and describe the migration.

## Pull request description

The [pull request template](.github/pull_request_template.md) has four parts:

- **Summary**: the problem and the resulting behavior. Link the related issue.
- **Visual review** — link the [PR artifact](#visual-review-artifacts) for visible changes. Otherwise write “Not applicable” with a short reason.
- **Validation**: how you checked the change and what you saw, such as reproduction steps before and after a fix, or measurements for a performance change. List the commands you ran and their results, and anything you couldn't test. "Tests pass" on its own isn't enough.
- **Checklist**: the conventions below.

If an AI agent did some or all of the work, name the model and tool at the end of the description. Agent-written pull requests are welcome; you're responsible for having reviewed and run the change.

## Visual review artifacts

Use one [GitHub pull request artifact](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/adding-artifacts-to-a-pull-request) named **Visual review**. It lives in the PR’s Artifacts tab and works without GitHub Actions.

1. Capture the base and head at the same window size, zoom and theme. Use a short recording for motion or interaction. Keep the report and captures outside the repository. Note the commits, what changed and any missing evidence.
2. Open the PR with “Visual review pending”. In the capture directory, write `review.md` with labelled comparisons using relative image references such as `![Before](./before.png)` and `![After](./after.png)`.
3. Publish the report for the tested head. Set `PR_URL` to the PR URL and `HEAD_SHA` to the full tested commit ID. Supply one media flag per referenced file.

   ```sh
   gh pr-artifact publish "$PR_URL" --name "Visual review" --commit "$HEAD_SHA" \
     --body-file review.md --attach ./before.png --attach ./after.png
   gh pr-artifact list "$PR_URL" --commit current --json number,name,url
   ```

4. Verify the report with `gh pr-artifact view "$ARTIFACT_URL"` using the returned URL. Check the commit and media links, then replace the pending text with a link to the artifact. After a push, recheck the evidence and publish under the same name for the new head.
5. If publishing fails, keep the report locally and explain the blocker in the PR. Keep screenshots and recordings out of the description and comments.

## Conventions

- Add notable user-visible changes to [CHANGELOG.md](CHANGELOG.md) under **Unreleased**, grouped under Added, Changed, or Fixed.
- Update the documentation that your change affects. Keep the root README focused on startup and documentation links.
- Keep PR evidence in the Visual review artifact. Store intentional README and documentation images under `docs/images/`.
- Generate `exact3/studio/icons.contract` from the vendored inputs. After changing the vendored icons, run `bun run icons`.
- Keep the Exact SDK revision in `exact3/sdk.mjs` unchanged unless the pull request is an SDK upgrade.

## Licensing

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).

## Code of conduct

This project follows the [Code of Conduct](CODE_OF_CONDUCT.md).
