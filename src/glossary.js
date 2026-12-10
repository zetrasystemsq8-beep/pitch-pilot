// Plain-English meanings of the words used in the reports, using the real settings.
export function glossary(config) {
  const st = config.staking;
  const sel = config.selection;
  const s = config.currencySymbol;
  return [
    ['Paper trading', 'Practice only. The bot uses pretend money and never touches a bookmaker, so nothing here can win or lose real money.'],
    ['Fixture', 'A match that has not been played yet.'],
    ['Decimal odds', 'What a bet pays for each 1 staked, stake included. Odds of 2.50 on a 100 stake pay 250 if it wins (150 profit) and nothing if it loses.'],
    ['Margin', 'The bookmaker\'s built-in profit. Because of it, the chances implied by all the odds add up to more than 100%. The bot removes it before comparing prices with its own numbers.'],
    ['Expected value (EV)', `The average profit per 1 staked if the bot\'s chance is right. The bot only bets when it is at least ${(sel.minEv * 100).toFixed(0)}%.`],
    ['Goals model', 'A statistical model (Poisson with the Dixon-Coles correction) that turns each team\'s recent scoring and defending into the chance of every possible score. Newer matches count more than old ones.'],
    ['Elo rating', 'A strength score for each team that goes up after wins and down after losses, by more when the result is a surprise. It is mixed in with the goals model.'],
    ['Market trust', `How much the bot leans on the bookmakers\' prices rather than only its own model: ${Math.round(config.model.marketTrust * 100)}%. Markets are hard to beat, so the bot stays close to them.`],
    ['Stake', `The pretend money put on one bet: a quarter of the Kelly amount, never more than ${st.maxStakePct}% of the bankroll, and at least ${s}${st.minStake}.`],
    ['Kelly', 'A formula for how much to stake when you think you have an edge. The bot uses only a fraction of it because its chances are estimates and can be wrong.'],
    ['Bankroll', 'All the pretend money: cash plus the stakes still riding on matches that have not finished.'],
    ['Exposure', `Money at risk. The bot limits it to ${st.maxMatchExposurePct}% per match, ${st.maxDailyExposurePct}% per day and ${st.maxOpenExposurePct}% in total.`],
    ['Won, lost, void', 'A void bet (a postponed or cancelled match) gets its stake back and does not count as a win or a loss.'],
    ['ROI', 'Profit or loss as a share of the starting bankroll.'],
    ['Yield', 'Profit or loss as a share of all the money staked. It tells you how well each bet did on average.'],
    ['Hit rate', 'The share of bets that won. Alone it means little: long-odds bets can win rarely and still be profitable.'],
    ['Brier score', 'How close the bot\'s chances were to what happened. Lower is better. Always guessing 33% for each result scores 0.667.'],
    ['Log loss', 'Another forecast-quality score. It punishes confident wrong forecasts hard. Lower is better.'],
    ['Calibration', 'Whether "60%" really happens about 60% of the time.'],
    ['Closing line value (CLV)', 'Whether the odds the bot took were better than the final odds just before kick-off. Beating the closing price over many bets is one of the best signs of a real edge.'],
    ['Drawdown', 'The biggest fall from the highest bankroll so far.'],
    ['Backtest', 'The bot\'s method tested on past matches, always predicting each match using only earlier matches.'],
    ['Warm-up, validation, test', 'The past matches are split by date. The oldest part is for learning, the middle part is for choosing between model versions, and the newest part is never used for choosing, so it shows how the model does on matches it has not seen.'],
    ['Data completeness', 'How much of the needed information was available for a bet. Missing information lowers confidence and is never treated as a good sign.'],
  ];
}
export const glossaryLines = (config) => glossary(config).map(([term, meaning]) => `- **${term}:** ${meaning}`);
