# PitchPilot report

**PRACTICE ONLY (PAPER TRADING ONLY).** No bookmaker account and no real money is used. Pretend bets use bookmaker average odds that a real bettor might not get. Last run: 2026-12-20 12:15 UTC. The bot has run 14 times.

## In plain words
- Your pretend bankroll is ₦1,000. You started with ₦1,000, so that is +0.0%.
- 0 bets are open (waiting for the match). 0 bets have finished: 0 won, 0 lost.
- This run looked at 39 coming matches and priced 195 possible bets. **NO QUALIFIED OPPORTUNITY** this run: nothing passed every check, so nothing was bet. That is normal and correct.
- The most common reasons for saying no: expected profit too small (192); kick-off too close (50); chance too small (13); model and bookmakers disagree too much (12); odds too long (9).
- **The bot is not betting yet:** the model is not validated (on unseen matches the model forecasts worse than the bookmakers). It keeps predicting and scoring itself so the evidence builds up. Settings are never loosened automatically.
- Too early to judge: 0 settled bets so far, and at least 300 are needed before the results mean anything.

## Your pretend bankroll
- Started with: ₦1,000
- Total now: ₦1,000 (+0.0%)
- Cash available: ₦1,000. Staked on open bets: ₦0.
- Biggest fall from the highest bankroll: 0.0%
- Books check: start ₦1,000 plus every ledger line (0) equals cash ₦1,000. It balances.

## Open bets
None.

## Finished bets (newest first)
None yet.

## Best candidates this run
- **REJECT** La Coruna v Real Madrid (Spanish La Liga, 2026-12-20 20:00 UTC): home win at 10.27. odds of 10.27 are above the 8 limit (long shots are too unreliable); chance of 11% is below the 15% minimum.
  - Why: expected goals 0.99 for La Coruna against 2.08 for Real Madrid; model says 15%, market says 9% (margin removed), bot uses 11%; Elo ratings 1501 against 1787.
  - Uncertain: injuries, suspensions and line-ups are not visible to this model.
- **REJECT** Olympiakos v Panetolikos (Greek Super League, 2026-12-20 15:00 UTC): draw at 8.81. odds of 8.81 are above the 8 limit (long shots are too unreliable); chance of 12% is below the 15% minimum.
  - Why: expected goals 2.27 for Olympiakos against 0.45 for Panetolikos; model says 17%, market says 10% (margin removed), bot uses 12%; Elo ratings 1788 against 1416.
  - Uncertain: injuries, suspensions and line-ups are not visible to this model; model and market differ by 7 points.
- **REJECT** La Coruna v Real Madrid (Spanish La Liga, 2026-12-20 20:00 UTC): draw at 6.57. the model is not validated yet: on unseen matches the model forecasts worse than the bookmakers.
  - Why: expected goals 0.99 for La Coruna against 2.08 for Real Madrid; model says 21%, market says 14% (margin removed), bot uses 16%; Elo ratings 1501 against 1787.
  - Uncertain: injuries, suspensions and line-ups are not visible to this model; model and market differ by 7 points.
- **REJECT** Trabzonspor v Kocaelispor (Turkish Super Lig, 2026-12-21 17:00 UTC): under 2.5 goals at 2.29. expected profit 4.3% is below the 5% needed; the model and the market disagree by 20 points, which usually means the model is missing something.
  - Why: expected goals 1.45 for Trabzonspor against 0.81 for Kocaelispor; model says 61%, market says 41% (margin removed), bot uses 46%; Elo ratings 1711 against 1537.
  - Uncertain: injuries, suspensions and line-ups are not visible to this model; model and market differ by 20 points.
- **REJECT** Atalanta v Napoli (Italian Serie A, 2026-12-20 19:45 UTC): under 2.5 goals at 2.65. expected profit 4.2% is below the 5% needed; the model and the market disagree by 16 points, which usually means the model is missing something.
  - Why: expected goals 1.31 for Atalanta against 1.31 for Napoli; model says 51%, market says 35% (margin removed), bot uses 39%; Elo ratings 1595 against 1627.
  - Uncertain: injuries, suspensions and line-ups are not visible to this model; model and market differ by 16 points.

## Scorecard: is the strategy any good?
**Too early to judge: 0 settled bets so far, and at least 300 are needed before the results mean anything.**
- Profit or loss on finished bets: ₦0 on ₦0 staked
- Yield (profit per amount staked): not enough data yet. ROI on the starting bankroll: +0.0%
- Hit rate: n/a. Average odds: n/a
- Cautious estimate of the yield (95% sure it is at least this): not enough data yet
- Price versus the closing odds (positive is good): not enough data yet
- Forecast quality on 99 finished matches: Brier 0.580, log loss 0.973, picked the right result 47% of the time.
- Against the bookmakers on the 99 matches that had odds: model log loss 0.973, bookmakers 0.956 (lower wins).
- Checks that must all pass before the strategy counts as proven:
  - not yet: enough settled bets (0 of the 300 needed)
  - not yet: the bets made money (total profit is above zero)
  - not yet: still positive in a bad-luck case (the cautious (95%) estimate of the yield is above zero)
  - not yet: beats the closing price (on average the bot got better odds than the final market price (needs 50 bets with closing odds))
  - not yet: forecasts are as good as the market (the model's log loss is no worse than the bookmakers' over at least 300 matches)
  - passed: losses stay small (the biggest fall from the peak stays under 25%)

## Model health (backtest on past matches)
Tested 6357 past matches in time order (3212 for validation, 3145 unseen test). Model version dc-elo-3, run 2026-12-17 13:03.

| Model version | Test: forecast score (log loss) | Bookmakers on the same matches | Test: simulated bets | Test: yield |
|---|---|---|---|---|
| goals model only | 0.994 | 0.979 | 2649 | -10.3% |
| goals model + Elo | 0.992 | 0.979 | 2516 | -11.4% |
| live setting (goals + Elo + market) | 0.992 | 0.979 | 55 | -33.8% |

Best on the validation period: live setting (goals + Elo + market).
On the unseen test matches the live setting forecast WORSE than the bookmakers. Its bets should not be trusted until that changes.
Only 55 simulated test bets: too few to say anything about profit.

- Past odds are an average of several bookmakers, not a price anyone was sure to get.
- No injury, suspension or line-up information is available, so the model cannot see them.
- A good backtest does not prove future profit; only live paper results over many bets can say more.

## Searching for better settings (suggestions only)
Tried 36 combinations on the validation period, then checked the winner once on 3127 unseen test matches (2026-12-10 12:24).
- Suggested: memory half-life 500 days, shrink 2, shots weight 0.4, Elo weight 0.3, market trust 75%.
- Unseen test forecast score (log loss, lower is better): model alone 0.992, model plus market 0.980, bookmakers 0.978.
- On the unseen matches the suggestion did not beat the bookmakers, so the bot should stay out of betting.

## Data health
- Covered: English Premier League, English Championship, Spanish La Liga, Italian Serie A, German Bundesliga, French Ligue 1, Dutch Eredivisie, Belgian Pro League, Portuguese Primeira Liga, Turkish Super Lig, Scottish Premiership, Greek Super League. Source: football-data.co.uk (free results and odds files).
- Not covered: Champions League, Europa League, Conference League, African competitions, corners and cards markets, injuries, suspensions, line-ups and expected goals. This free source does not provide them, so the bot does not pretend to know them.
- Results stored: 13791 matches. Fixture list refreshed: 2026-12-20 12:15 UTC.
- Fixture file check: 179 rows, 98 in our leagues, 98 with odds, dates 2026-12-18 to 2026-12-21. Leagues in the file: E1:12 E2:12 E3:12 EC:12 SP2:11 E0:10 I1:10 I2:10.

## Words explained
- **Paper trading:** Practice only. The bot uses pretend money and never touches a bookmaker, so nothing here can win or lose real money.
- **Fixture:** A match that has not been played yet.
- **Decimal odds:** What a bet pays for each 1 staked, stake included. Odds of 2.50 on a 100 stake pay 250 if it wins (150 profit) and nothing if it loses.
- **Margin:** The bookmaker's built-in profit. Because of it, the chances implied by all the odds add up to more than 100%. The bot removes it before comparing prices with its own numbers.
- **Expected value (EV):** The average profit per 1 staked if the bot's chance is right. The bot only bets when it is at least 5%.
- **Goals model:** A statistical model (Poisson with the Dixon-Coles correction) that turns each team's recent scoring and defending into the chance of every possible score. Newer matches count more than old ones.
- **Elo rating:** A strength score for each team that goes up after wins and down after losses, by more when the result is a surprise. It is mixed in with the goals model.
- **Market trust:** How much the bot leans on the bookmakers' prices rather than only its own model: 75%. Markets are hard to beat, so the bot stays close to them.
- **Stake:** The pretend money put on one bet: a quarter of the Kelly amount, never more than 2% of the bankroll, and at least ₦10.
- **Kelly:** A formula for how much to stake when you think you have an edge. The bot uses only a fraction of it because its chances are estimates and can be wrong.
- **Bankroll:** All the pretend money: cash plus the stakes still riding on matches that have not finished.
- **Exposure:** Money at risk. The bot limits it to 4% per match, 10% per day and 30% in total.
- **Won, lost, void:** A void bet (a postponed or cancelled match) gets its stake back and does not count as a win or a loss.
- **ROI:** Profit or loss as a share of the starting bankroll.
- **Yield:** Profit or loss as a share of all the money staked. It tells you how well each bet did on average.
- **Hit rate:** The share of bets that won. Alone it means little: long-odds bets can win rarely and still be profitable.
- **Brier score:** How close the bot's chances were to what happened. Lower is better. Always guessing 33% for each result scores 0.667.
- **Log loss:** Another forecast-quality score. It punishes confident wrong forecasts hard. Lower is better.
- **Calibration:** Whether "60%" really happens about 60% of the time.
- **Closing line value (CLV):** Whether the odds the bot took were better than the final odds just before kick-off. Beating the closing price over many bets is one of the best signs of a real edge.
- **Drawdown:** The biggest fall from the highest bankroll so far.
- **Backtest:** The bot's method tested on past matches, always predicting each match using only earlier matches.
- **Warm-up, validation, test:** The past matches are split by date. The oldest part is for learning, the middle part is for choosing between model versions, and the newest part is never used for choosing, so it shows how the model does on matches it has not seen.
- **Data completeness:** How much of the needed information was available for a bet. Missing information lowers confidence and is never treated as a good sign.
