# Contributing

Thanks for your interest in Elliott Chart Analysis.

## Getting started

Requirements: [Bun](https://bun.sh) 1.3 or newer.

```bash
git clone https://github.com/koreawonu1-cyber/project-0.git
cd project-0
bun install
bun run typecheck
```

Note: `package.json` references a local `@hatch/space-sdk` tarball and the `server/` entry is not part of this public snapshot, so a full standalone build is not expected yet. The Elliott engine logic in `client/src` and the tests in `tests/` are the main contribution surface.

## How to contribute

1. Pick an issue labeled `good first issue`, or open a new issue describing the problem before writing code.
2. Fork the repository and create a branch from `main`.
3. Keep changes small and focused. One concern per pull request.
4. Run `bun run typecheck` before submitting.
5. In the pull request, explain what changed and how you verified it. For Elliott engine changes, include the validation result: count changes must be checked against the walk-forward / decomposition tests, not just eyeballed on one chart.

## Elliott engine changes

Wave-count quality is measured, not assumed. Changes to counting rules should state the hypothesis, the test universe, and whether the change beat the baseline out of sample. Improvements that only fit one symbol or one period will not be merged.

## Reporting bugs

Open an issue with the symbol, timeframe, and a screenshot or the wave labels you expected versus what the engine produced.
