// football-data.co.uk: free CSV files of results and bookmaker odds, no key needed.
//   Results:  /mmz4281/<season code>/<division>.csv   (for example /mmz4281/2526/E0.csv)
//   Fixtures: /fixtures.csv                           (the coming week, with odds when published)
// Not covered by this source: Champions League, Europa League, Conference League, African
// competitions, injuries, suspensions, line-ups and expected goals (xG). The bot never invents them.
import { parseCsv } from '../csv.js';
import { num, DAY } from '../util.js';

const pad = (n) => String(n).padStart(2, '0');

/** Season code for a date: seasons start in July, so Dec 2026 is "2627". */
export function seasonCode(ms) {
  const d = new Date(ms);
  const start = d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${pad(start % 100)}${pad((start + 1) % 100)}`;
}
export function previousSeasonCode(code) {
  const start = (Number(code.slice(0, 2)) + 99) % 100;
  return `${pad(start)}${pad((start + 1) % 100)}`;
}

/** "07/12/2026" or "07/12/26" (day first) with an optional "15:00" time, read as UTC. */
export function parseKickoff(dateText, timeText) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(String(dateText ?? '').trim());
  if (!m) return null;
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const t = /^(\d{1,2}):(\d{2})$/.exec(String(timeText ?? '').trim());
  const ms = Date.UTC(year, Number(m[2]) - 1, Number(m[1]), t ? Number(t[1]) : 12, t ? Number(t[2]) : 0);
  return Number.isFinite(ms) ? ms : null;
}

export const normalName = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');
export const matchId = (div, ms, home, away) => `${div}|${new Date(ms).toISOString().slice(0, 10)}|${normalName(home).toLowerCase()}|${normalName(away).toLowerCase()}`;

const odd = (v) => {
  const n = num(v);
  return n !== null && n > 1.01 && n < 1000 ? n : null;
};
/** Prefer the market average; otherwise average the bookmakers that quote the price. */
function priceOf(row, avgColumn, bookColumns) {
  const avg = odd(row[avgColumn]);
  if (avg !== null) return avg;
  const quotes = bookColumns.map((c) => odd(row[c])).filter((x) => x !== null);
  return quotes.length >= 2 ? quotes.reduce((a, b) => a + b, 0) / quotes.length : null;
}
const BOOKS = ['B365', 'BW', 'IW', 'PS', 'P', 'WH', 'VC'];
function oddsOf(row, closing) {
  const c = closing ? 'C' : '';
  const book = (suffix) => BOOKS.map((b) => `${b}${c}${suffix}`);
  const o = {
    H: priceOf(row, `Avg${c}H`, book('H')),
    D: priceOf(row, `Avg${c}D`, book('D')),
    A: priceOf(row, `Avg${c}A`, book('A')),
    O: priceOf(row, `Avg${c}>2.5`, book('>2.5')),
    U: priceOf(row, `Avg${c}<2.5`, book('<2.5')),
  };
  return Object.values(o).every((v) => v === null) ? null : o;
}

/** Played matches from a season file. Rows without a final score are skipped, never guessed. */
export function parseResults(text, div) {
  const out = [];
  for (const row of parseCsv(text)) {
    const t = parseKickoff(row.Date, row.Time);
    const hg = num(row.FTHG);
    const ag = num(row.FTAG);
    if (t === null || !row.HomeTeam || !row.AwayTeam || hg === null || ag === null || hg < 0 || ag < 0) continue;
    const stats = {};
    for (const [key, col] of [['hthg', 'HTHG'], ['htag', 'HTAG'], ['hs', 'HS'], ['as', 'AS'], ['hst', 'HST'], ['ast', 'AST'], ['hc', 'HC'], ['ac', 'AC'], ['hy', 'HY'], ['ay', 'AY']]) {
      const v = num(row[col]);
      if (v !== null) stats[key] = v;
    }
    out.push({
      id: matchId(div, t, row.HomeTeam, row.AwayTeam), div, t,
      h: normalName(row.HomeTeam), a: normalName(row.AwayTeam), hg, ag,
      ...(Object.keys(stats).length ? { stats } : {}),
      odds: oddsOf(row, false), closing: oddsOf(row, true),
    });
  }
  return out;
}

/** Upcoming matches with the odds published so far. */
export function parseFixtures(text, divisions) {
  const wanted = new Set(divisions);
  const out = [];
  for (const row of parseCsv(text)) {
    const div = row.Div;
    const t = parseKickoff(row.Date, row.Time);
    if (!wanted.has(div) || t === null || !row.HomeTeam || !row.AwayTeam) continue;
    out.push({ id: matchId(div, t, row.HomeTeam, row.AwayTeam), div, t, h: normalName(row.HomeTeam), a: normalName(row.AwayTeam), odds: oddsOf(row, false) });
  }
  return out;
}

/** What is in the fixture file, so a report can show why "0 coming matches" happened. */
export function diagnoseFixtures(text, divisions) {
  const rows = parseCsv(text);
  const wanted = new Set(divisions);
  const divs = {};
  let badDates = 0;
  let inLeagues = 0;
  let withOdds = 0;
  const times = [];
  for (const row of rows) {
    divs[row.Div] = (divs[row.Div] ?? 0) + 1;
    const t = parseKickoff(row.Date, row.Time);
    if (t === null) badDates += 1;
    if (wanted.has(row.Div)) {
      inLeagues += 1;
      if (t !== null) times.push(t);
      if (odd(row.AvgH) !== null || odd(row.B365H) !== null) withOdds += 1;
    }
  }
  times.sort((a, b) => a - b);
  return {
    rows: rows.length, inOurLeagues: inLeagues, withOdds, badDates,
    divisionsSeen: Object.entries(divs).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k}:${v}`).join(' '),
    columns: rows[0] ? Object.keys(rows[0]).length : 0,
    from: times[0] ?? null, to: times.at(-1) ?? null,
  };
}

export function createFootballData(http, now) {
  const self = {
    lastFixtureDiag: null,
    async season(code, div) {
      return parseResults(await http.getText('footballdata', `/mmz4281/${code}/${div}.csv`), div);
    },
    async fixtures(divisions) {
      const text = await http.getText('footballdata', '/fixtures.csv');
      self.lastFixtureDiag = diagnoseFixtures(text, divisions);
      const found = parseFixtures(text, divisions);
      const from = now() - DAY / 2;
      return found.filter((f) => f.t >= from);
    },
  };
  return self;
}
