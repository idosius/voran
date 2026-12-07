## Summary

<!-- What changed and why. -->

## Verification

<!-- Exact commands run and their results (exit code, test counts, coverage). -->

| Command                         | Result |
| ------------------------------- | ------ |
| `npm run check`                 |        |
| `npm run build`                 |        |
| Manual checklist (`TESTING.md`) |        |

## Risk

<!-- Tick what this touches and explain. -->

- [ ] API key handling, permissions or host access
- [ ] Network requests to Anthropic/OpenAI (cost, prompts, models)
- [ ] Tests, coverage thresholds, lint or tsconfig rules
- [ ] CI, `.claude/` settings or hooks (needs the `oracle-change` label)
- [ ] Manifest or store listing

## Rollback

<!-- How to undo: revert commit, settings to restore, extension version to roll back to. -->
