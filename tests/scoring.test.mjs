// Run: node tests/scoring.test.mjs
import assert from 'node:assert/strict';
import '../scoring.js';
const { scoreUser, pairings, season, addDays } = globalThis.LIL;

let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const log = (id, day, kind, minutes, has_photo = true, caps = 0, at = '1') => ({ id, day, kind, minutes, has_photo, caps, created_at: day + 'T' + at });

// Same demo week as the prototype: expect 830.
const M = '2026-12-14', T = '2026-12-15', W = '2026-12-16';
const you = [
  log(1, M, 'wk', 75), log(2, M, 'st', 90), log(3, M, 'sl2'), log(4, M, 'sc3'), log(5, M, 'rd', 20, false),
  log(6, T, 'sl1'), log(7, T, 'wk', 45), log(8, T, 'st', 60), log(9, T, 'sc2'), log(10, T, 'cl'),
  log(11, W, 'sl2'), log(12, W, 'wk', 70), log(13, W, 'gA'), log(14, W, 'st', 30, false)];

t('prototype demo week totals 830', () => {
  const s = scoreUser(you, M, W);
  assert.equal(s.dayTotal[M], 295); assert.equal(s.dayTotal[T], 265); assert.equal(s.dayTotal[W], 270);
});
t('no caps: a 300-minute study session scores 300', () => {
  assert.equal(scoreUser([log(1, W, 'st', 300)], W, W).logs[1].pts, 300);
});
t('no photo halves positive points, penalties stay full', () => {
  const s = scoreUser([log(1, W, 'wk', 61, false), log(2, W, 'jk', null, false), log(3, W, 'scx', null, false)], W, W);
  assert.equal(s.logs[1].pts, 30); assert.equal(s.logs[2].pts, -20); assert.equal(s.logs[3].pts, -30);
});
t('3 caps voids a log', () => assert.equal(scoreUser([log(1, W, 'wk', 60, true, 3)], W, W).logs[1].pts, 0));
t('rest day is 0 on a training day, 20 otherwise', () => {
  assert.equal(scoreUser([log(1, W, 'rest'), log(2, W, 'wk', 30)], W, W).logs[1].pts, 0);
  assert.equal(scoreUser([log(1, W, 'rest')], W, W).logs[1].pts, 20);
});
t('only the first sleep log of a day counts', () => {
  const s = scoreUser([log(1, W, 'sl3', null, true, 0, '1'), log(2, W, 'sl3', null, true, 0, '2')], W, W);
  assert.equal(s.logs[1].pts, 60); assert.equal(s.logs[2].pts, 0);
});
t('streak milestones 3/5/7 and no-log penalty', () => {
  const L = []; for (let i = 0; i < 7; i++) L.push(log(i, addDays(M, i), 'wk', 10));
  const s = scoreUser(L, M, addDays(M, 7));
  assert.deepEqual(s.bonuses.filter(b => b.pts > 0).map(b => b.pts), [25, 50, 100]);
  const gap = scoreUser([log(1, M, 'wk', 10)], M, addDays(M, 2));
  assert.equal(gap.bonuses.filter(b => b.label === 'No log all day').length, 1); // Tue missed; Wed is today
});
t('round robin: everyone plays everyone once in n-1 weeks', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'], seen = new Set();
  for (let r = 0; r < 5; r++) for (const [x, y] of pairings(ids, r)) seen.add([x, y].sort().join());
  assert.equal(seen.size, 15);
  assert.equal(pairings(['a', 'b', 'c'], 0).length, 1); // odd count: one bye
});
t('season records W-L from finished weeks', () => {
  const members = [{ user_id: 'a', joinDay: M }, { user_id: 'b', joinDay: M }];
  const sc = { a: scoreUser([log(1, M, 'wk', 50)], M, addDays(M, 8)), b: scoreUser([log(2, M, 'wk', 40)], M, addDays(M, 8)) };
  const s = season({ season_start: M, regular_weeks: 10 }, members, sc, addDays(M, 8));
  const a = s.table.find(r => r.user_id === 'a');
  assert.equal(a.w, 1); assert.equal(s.table[0].user_id, 'a');
});
console.log(n + ' tests passed');
