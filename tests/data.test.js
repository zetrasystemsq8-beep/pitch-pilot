import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../src/csv.js';
import { seasonCode, previousSeasonCode, parseKickoff, parseResults, parseFixtures, matchId } from '../src/adapters/footballdata.js';

test('the CSV reader handles quotes, line endings and a leading byte-order mark', () => {
  const rows = parseCsv('﻿a,b\r\n"x, y",2\r\n"he said ""hi""",3\n\n');
  assert.deepEqual(rows, [{ a: 'x, y', b: '2' }, { a: 'he said "hi"', b: '3' }]);
});

test('season codes follow the July-to-June football year', () => {
  assert.equal(seasonCode(Date.UTC(2026, 11, 7)), '2627');
  assert.equal(seasonCode(Date.UTC(2027, 2, 1)), '2627');
  assert.equal(seasonCode(Date.UTC(2026, 5, 30)), '2526');
  assert.equal(seasonCode(Date.UTC(2026, 6, 1)), '2627');
  assert.equal(previousSeasonCode('2627'), '2526');
  assert.equal(previousSeasonCode('0001'), '9900');
});

test('kick-off dates read day first, with two or four digit years', () => {
  assert.equal(parseKickoff('07/12/2026', '15:30'), Date.UTC(2026, 11, 7, 15, 30));
  assert.equal(parseKickoff('7/1/26', ''), Date.UTC(2026, 0, 7, 12, 0));
  assert.equal(parseKickoff('nonsense', '15:00'), null);
});

const RESULTS = [
  'Div,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG,B365H,B365D,B365A,BWH,BWD,BWA,AvgCH,AvgCD,AvgCA',
  'E0,09/08/2025,15:00,Alpha,Beta,2,1,2.0,3.4,4.0,2.2,3.4,3.8,1.9,3.5,4.2',
  'E0,10/08/2025,15:00,Gamma,Delta,,,2.0,3.4,4.0,2.0,3.4,4.0,,,',
  'E0,11/08/2025,15:00,Eps,Zeta,0,0,,,,,,,,,',
].join('\n');

test('only matches with a final score become results, and odds are averaged, never invented', () => {
  const rows = parseResults(RESULTS, 'E0');
  assert.equal(rows.length, 2, 'the match without a score is skipped');
  const first = rows[0];
  assert.equal(first.id, matchId('E0', first.t, 'Alpha', 'Beta'));
  assert.equal(first.hg, 2);
  assert.ok(Math.abs(first.odds.H - 2.1) < 1e-9, 'two bookmakers are averaged');
  assert.equal(first.odds.O, null, 'a missing price stays null');
  assert.equal(first.closing.H, 1.9);
  assert.equal(rows[1].odds, null, 'no odds at all stays null');
});

test('fixtures keep only the leagues asked for', () => {
  const text = ['Div,Date,Time,HomeTeam,AwayTeam,AvgH,AvgD,AvgA', 'E0,09/12/2026,20:00,A,B,2.0,3.3,3.9', 'ZZ,09/12/2026,20:00,C,D,2.0,3.3,3.9'].join('\n');
  const list = parseFixtures(text, ['E0']);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].odds, { H: 2.0, D: 3.3, A: 3.9, O: null, U: null });
});
