# Elliott Chart Analysis

A TradingView-like chart analysis web app for Korean and US stocks, indices, ETFs, crypto, FX and commodities, with an automatic Elliott Wave engine whose quality is measured out of sample instead of assumed.

## Features

- VWMA100 overbought/oversold cloud, session VWAP bands, RSI and MACD
- Automatic Elliott Wave labeling (impulse 1-5 and corrective A-C) with exception rules and invalidation lines
- Unified weekly master count across timeframes, alternative-count display
- Fibonacci retracement, trend lines and text drawing tools with future-space panning
- Buy / sell / hold suggestions with entry, target and stop prices, plus price alerts
- 199-symbol catalog with Korean search
- Walk-forward validation of wave counts and trade suggestions, with honest reporting of hit rates and repaint rates

## Validation approach

Wave-count quality is measured, not assumed: decomposition tests, subdivision verification, alternation / channeling / Fibonacci quality checks, and alternative-count discrimination are run against pre-registered criteria on fresh symbol universes. Improvements are only applied when they beat the baseline out of sample.

## Getting started

Requirements: [Bun](https://bun.sh) 1.3 or newer.

```bash
git clone https://github.com/koreawonu1-cyber/project-0.git
cd project-0
bun install
bun run typecheck
```

Note: the app was built as a Hatch space, so `package.json` references a local `@hatch/space-sdk` tarball and the server entry under `server/` is not part of this public snapshot. The published source is the chart UI (`client/src`) and the Elliott engine tests (`tests/`); a standalone runnable build is on the roadmap.

## Roadmap

See the pinned roadmap issue for current milestones. Near-term: Elliott count accuracy and stability, subdivision verification, alternation / channeling / Fibonacci quality, alternative-count discrimination, and a standalone build that runs outside the Hatch runtime.

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the `good first issue` label.

## Status

Actively developed. The Elliott engine is under continuous review for count accuracy and stability.

## License

MIT. See [LICENSE](LICENSE).
