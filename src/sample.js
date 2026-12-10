// SYNTHETIC football world, generated from a random seed. It exists only to test the software and to
// let people watch the whole flow offline. Nothing here is real: the teams, scores and odds are invented.
import { seededRng, DAY, dayKey } from './util.js';
import { seasonCode, previousSeasonCode } from './adapters/footballdata.js';
import { poisson } from './models/poisson.js';

const gauss = (rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
function samplePoisson(rng, lambda) {
  const limit = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do { k += 1; p *= rng(); } while (p > limit);
  return k - 1;
}
const fmtDate = (ms) => { const d = new Date(ms); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`; };

/** Round-robin pairings (circle method), home and away reversed in the second half. */
function schedule(n) {
  const ids = Array.from({ length: n }, (_, i) => i);
  const rounds = [];
  for (let r = 0; r < n - 1; r += 1) {
    const pairs = [];
    for (let i = 0; i < n / 2; i += 1) pairs.push(r % 2 ? [ids[n - 1 - i], ids[i]] : [ids[i], ids[n - 1 - i]]);
    rounds.push(pairs);
    ids.splice(1, 0, ids.pop());
  }
  return [...rounds, ...rounds.map((rd) => rd.map(([h, a]) => [a, h]))];
}

function outcomeProbs(lambda, mu) {
  let h = 0; let d = 0; let a = 0; let over = 0;
  for (let x = 0; x <= 10; x += 1) for (let y = 0; y <= 10; y += 1) {
    const p = poisson(x, lambda) * poisson(y, mu);
    if (x > y) h += p; else if (x === y) d += p; else a += p;
    if (x + y > 2.5) over += p;
  }
  return { h, d, a, over };
}

/** The "bookmaker": true chances, a little noise, and a margin. */
function priceFrom(p, rng, noise, margin = 0.06) {
  const raw = [p.h, p.d, p.a].map((v) => v * Math.exp(gauss(rng) * noise));
  const total = raw.reduce((s, v) => s + v, 0);
  const o = raw.map((v) => (1 + margin) / (v / total));
  const ov = Math.min(0.95, Math.max(0.05, p.over * Math.exp(gauss(rng) * noise)));
  return { H: o[0], D: o[1], A: o[2], O: (1 + margin) / ov, U: (1 + margin) / (1 - ov) };
}

export function makeWorld({ seed = 7, leagues = 6, teams = 12, now }) {
  const cur = seasonCode(now);
  const seasons = [previousSeasonCode(previousSeasonCode(cur)), previousSeasonCode(cur), cur];
  const divs = Array.from({ length: leagues }, (_, i) => `S${i}`);
  const strength = {};
  for (const div of divs) {
    const rng = seededRng(seed * 1000 + div.charCodeAt(1));
    strength[div] = Array.from({ length: teams }, (_, i) => ({ name: `${div} Team ${String.fromCharCode(65 + i)}`, att: Math.exp(gauss(rng) * 0.25), def: Math.exp(gauss(rng) * 0.25) }));
  }
  const rows = {};
  const upcoming = [];
  const startOf = (code) => Date.UTC(2000 + Number(code.slice(0, 2)), 7, 9, 15, 0);
  for (const div of divs) {
    for (const code of seasons) {
      const rng = seededRng(seed * 7919 + div.charCodeAt(1) * 31 + Number(code));
      const list = [];
      schedule(teams).forEach((round, r) => {
        const kick = startOf(code) + r * 7 * DAY;
        for (const [hi, ai] of round) {
          const h = strength[div][hi];
          const a = strength[div][ai];
          const lambda = 1.35 * 1.25 * h.att * a.def * 0.8;
          const mu = 1.35 * a.att * h.def * 0.8;
          const p = outcomeProbs(lambda, mu);
          const base = { div, kick, home: h.name, away: a.name };
          if (kick < now - 3 * 3600000) {
            const hg = samplePoisson(rng, lambda);
            const ag = samplePoisson(rng, mu);
            list.push({ ...base, hg, ag, odds: priceFrom(p, rng, 0.04), closing: priceFrom(p, rng, 0.02) });
          } else if (code === cur && kick < now + 8 * DAY) {
            upcoming.push({ ...base, odds: priceFrom(p, rng, 0.04) });
          }
        }
      });
      rows[`${div}|${code}`] = list;
    }
  }
  const cell = (v) => (v === null || v === undefined ? '' : v.toFixed(3));
  const seasonCsv = (code, div) => {
    const list = rows[`${div}|${code}`];
    if (!list) throw Object.assign(new Error('footballdata: HTTP 404'), { kind: 'not-found' });
    const head = 'Div,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG,AvgH,AvgD,AvgA,Avg>2.5,Avg<2.5,AvgCH,AvgCD,AvgCA,AvgC>2.5,AvgC<2.5';
    return [head, ...list.map((m) => [m.div, fmtDate(m.kick), '15:00', m.home, m.away, m.hg, m.ag, cell(m.odds.H), cell(m.odds.D), cell(m.odds.A), cell(m.odds.O), cell(m.odds.U), cell(m.closing.H), cell(m.closing.D), cell(m.closing.A), cell(m.closing.O), cell(m.closing.U)].join(','))].join('\n');
  };
  const fixturesCsv = ['Div,Date,Time,HomeTeam,AwayTeam,AvgH,AvgD,AvgA,Avg>2.5,Avg<2.5', ...upcoming.map((m) => [m.div, fmtDate(m.kick), '15:00', m.home, m.away, cell(m.odds.H), cell(m.odds.D), cell(m.odds.A), cell(m.odds.O), cell(m.odds.U)].join(','))].join('\n');
  return { divs, seasonCsv, fixturesCsv, note: `SYNTHETIC data for ${dayKey(now)}` };
}

/** Stand-in for the live data source, backed by the synthetic world. */
export function fakeSources(world, parsers) {
  return {
    fd: {
      season: async (code, div) => parsers.parseResults(world.seasonCsv(code, div), div),
      fixtures: async (divisions) => parsers.parseFixtures(world.fixturesCsv, divisions),
    },
  };
}

export function sampleConfig(config, world) {
  return { ...config, leagues: world.divs.map((div) => ({ div, name: `Synthetic league ${div}` })), model: { ...config.model, minLeagueMatches: 100 } };
}
