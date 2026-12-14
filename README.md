# Elliott Chart Analysis

A TradingView-like chart analysis web app for Korean and US stocks, indices, ETFs, crypto, FX and commodities.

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

## Status

Actively developed. The Elliott engine is under continuous review for count accuracy and stability.
