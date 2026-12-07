# Contributing

Thanks for your interest in Voran. **Voran isn't accepting contributions at the moment**, so pull requests will be closed without review. Bug reports are welcome as issues.

The rest of this page applies once contributions open again.

## Contributor license grant

Voran is published under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). The author may also offer it under other terms, including commercial licenses. To keep that possible, every contribution needs the following grant.

By submitting a contribution (code, documentation, tests or any other material) to this project, you agree that:

1. You grant Ido Schacham (the "licensor") and anyone the licensor licenses the project to a perpetual, worldwide, non-exclusive, royalty-free, irrevocable license to use, copy, modify, distribute, sublicense and relicense your contribution under any terms, including commercial and proprietary ones.
2. You grant the licensor a perpetual, worldwide, non-exclusive, royalty-free, irrevocable patent license for your contribution, on the same terms as the patent license in the PolyForm Noncommercial License, but for any purpose.
3. The contribution is your original work, or you otherwise have the right to grant these licenses. If your employer has rights to your work, you have their permission.
4. You keep the copyright in your contribution. This grant does not transfer ownership.

Add this line to the description of your pull request to confirm:

> I agree to the contributor license grant in CONTRIBUTING.md.

## Before opening a pull request

- Run `npm run check` (typecheck, lint, format check and tests) and make sure it passes.
- Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages, for example `fix(replace): keep undo stack in contenteditable`. Don't change the version in `package.json`: a merged version bump publishes a release.
- Follow the conventions in [AGENTS.md](AGENTS.md), including the Testing Library rules for tests.

## Firefox manifest

There is only one `manifest.json`. `build.mjs` derives the Firefox version from it: the background script runs as an event page (`background.scripts`), `minimum_chrome_version` is dropped, `version` comes from `package.json` (in both builds), and `browser_specific_settings.gecko` adds the add-on ID `voran@voran`, the minimum Firefox version and the `update_url` for self-hosted updates (hence `--self-hosted` in `npm run lint:firefox`).

The Firefox manifest also has `gecko_android` with a minimum of 142, the first Firefox for Android version that supports `data_collection_permissions`. It's there only so `npm run lint:firefox` passes without warnings. Voran doesn't run on Android (Firefox for Android has no context menus), and desktop Firefox ESR 140 stays the minimum.
