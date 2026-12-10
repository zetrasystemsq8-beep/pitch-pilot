# PitchPilot

Football analysis and **paper-trading** simulator. It reads free football results and bookmaker odds, estimates the chance of each outcome, and places **pretend** bets with a pretend ₦1,000 bankroll. It never touches a bookmaker, never holds real money, and never claims guaranteed profit.

## What it does, in order

1. Downloads results (this season and last) and the coming week's fixtures with odds from [football-data.co.uk](https://www.football-data.co.uk) (free, no key).
2. Settles open pretend bets from the real final scores. A match with no result after 4 days is voided and the stake returned.
3. Fits a goals model (Poisson with the Dixon-Coles correction, newer matches count more) and Elo ratings for each league, using only matches already played.
4. Prices *match result* and *over/under 2.5 goals*, blends the model 50/50 with the bookmakers' margin-free prices, and works out expected profit.
5. A bet needs: real odds, enough match history, expected profit of 5% or more, a chance of at least 15%, odds of 8 or less, model and market within 12 points of each other, and kick-off 2 to 96 hours away. Nothing is forced: most runs place no bets.
6. Stakes are a quarter of Kelly, at most 2% of the bankroll, with limits per match (4%), per day (10%) and in total (30%).
7. **A validation gate:** the bot only bets if the last backtest showed the live setting forecasting at least as well as the bookmakers on matches it never used to choose anything. Otherwise it keeps predicting and scoring itself, and the report says so. Settings are never changed automatically.
8. Writes a plain-English report (`reports/latest.md`) with a scorecard that says "too early to judge" until 300 bets have settled.

## What it cannot do (and does not pretend to)

- **Covered:** the 12 leagues in `config/settings.json`. Not covered: Champions League, Europa League, Conference League, African competitions. This free source does not have them.
- No injuries, suspensions, line-ups or expected goals. Every candidate lists this as an uncertainty.
- Corners, cards, half-time and exact-score markets are not priced, because the free source has no odds for them to compare against. Bets are only placed where real odds exist.
- Past odds are bookmaker averages. A real bettor may not get them.

## Commands

```
npm test              run the tests
npm run validate      check the settings
npm run doctor        check the data source is reachable (needs internet)
npm run sample        full offline demo on SYNTHETIC invented data
npm start             one real run (data goes to the data/ folder)
npm run backtest      walk-forward test on the stored past matches
npm run tune          search for better model settings (suggestions only, nothing is applied)
npm run report        print the report
```

State is stored on the `bot-state` branch by the GitHub workflow (never merge it into `main`). The workflow runs once a day and can be started by hand from the Actions tab (`run`, `doctor`, `backtest`, `report`, `reset-portfolio`).

## Honesty rules

Predictions are frozen the first time they are seen. History is only appended to. Missing data is shown as missing, never as zero. A strong-looking backtest is not proof; only many live paper bets, ideally beating the closing odds, would say more.

## Tuning (suggestions only)

`tune` tries combinations of the model's settings (how fast old matches fade, how much to trust small samples, whether to use shots on target, Elo weight, market trust). Each is scored on the validation period only. The winner is then scored once on newer matches that were never used to choose anything, next to the bookmakers. The report shows the suggestion; a person decides whether to apply it, and applying it means raising `model.version` so the backtest and the validation gate are run again.

Model version `dc-elo-3` applies the settings the tuning suggested on 2026-12-10 (memory half-life 500 days, shrink 2, shots weight 0.4, Elo weight 0.3, market trust 75%). On unseen matches this still did not beat the bookmakers (0.980 against 0.978), so the validation gate keeps betting off.
