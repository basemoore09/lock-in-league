// Lock In League scoring. Pure functions, no network: shared by the app and the tests.
// No caps. Minutes = 1 pt each. No photo = half (positive points only). 3 caps = void.
(function (root) {
  const KINDS = [
    { k: 'wk', c: 'train', l: 'Workout', min: 1 },
    { k: 'sl0', c: 'recover', l: 'Slept under 7 h', p: 0, g: 'sleep' },
    { k: 'sl1', c: 'recover', l: 'Slept 7–8 h', p: 30, g: 'sleep' },
    { k: 'sl2', c: 'recover', l: 'Slept 8–9 h', p: 50, g: 'sleep' },
    { k: 'sl3', c: 'recover', l: 'Slept 9+ h', p: 60, g: 'sleep' },
    { k: 'rest', c: 'recover', l: 'Rest day', p: 20 },
    { k: 'st', c: 'study', l: 'Study session', min: 1 },
    { k: 'gA', c: 'study', l: 'Test or quiz: A', p: 60 },
    { k: 'gB', c: 'study', l: 'Test or quiz: B', p: 30 },
    { k: 'gC', c: 'study', l: 'Test or quiz: C', p: 15 },
    { k: 'sc1', c: 'disc', l: 'Screen time under 1 h', p: 60, g: 'screen' },
    { k: 'sc2', c: 'disc', l: 'Screen time 1–2 h', p: 40, g: 'screen' },
    { k: 'sc3', c: 'disc', l: 'Screen time 2–3 h', p: 20, g: 'screen' },
    { k: 'sc6', c: 'disc', l: 'Screen time 3–6 h', p: 0, g: 'screen' },
    { k: 'scx', c: 'disc', l: 'Screen time 6+ h', p: -30, g: 'screen' },
    { k: 'rd', c: 'disc', l: 'Reading', min: 1 },
    { k: 'cl', c: 'disc', l: 'Ate clean all day', p: 40 },
    { k: 'jk', c: 'disc', l: 'Junk food day', p: -20 }
  ];
  const K = Object.fromEntries(KINDS.map(o => [o.k, o]));
  const CATS = ['train', 'recover', 'study', 'disc'];
  const CAT_NAME = { train: 'Train', recover: 'Recover', study: 'Study', disc: 'Discipline' };
  const STREAK = { 3: 25, 5: 50, 7: 100 }, PERFECT = 50, NOLOG = -20, VOID = 3;

  // Date-only strings 'YYYY-MM-DD', math in UTC so time zones never shift them.
  const dnum = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5;
  const dstr = n => new Date(n * 864e5).toISOString().slice(0, 10);
  const addDays = (s, n) => dstr(dnum(s) + n);
  const todayIn = tz => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

  // logs: this user's logs [{id, day, kind, minutes, has_photo, created_at, caps}] (caps = number of caps)
  function scoreUser(logs, joinDay, today) {
    const L = [...logs].sort((a, b) => a.day.localeCompare(b.day) || String(a.created_at).localeCompare(String(b.created_at)));
    const grp = {}, byDay = {}, out = {};
    const cat = d => (byDay[d] = byDay[d] || { train: 0, recover: 0, study: 0, disc: 0, n: 0 });
    const trained = d => L.some(l => l.day === d && K[l.kind].c === 'train' && (l.caps || 0) < VOID);
    for (const l of L) {
      const a = K[l.kind]; if (!a) continue;
      let p = a.min ? (l.minutes || 0) * a.min : a.p, why = '';
      if ((l.caps || 0) >= VOID) { p = 0; why = 'Voided: 3 friends called cap'; }
      else if (l.kind === 'rest' && trained(l.day)) { p = 0; why = 'Rest day doesn’t count on a day you trained'; }
      else if (a.g && grp[l.day + a.g]) { p = 0; why = 'Only one ' + a.g + ' log a day counts'; }
      else { if (a.g) grp[l.day + a.g] = 1; if (p > 0 && !l.has_photo) { p = Math.floor(p / 2); why = 'No photo, half points'; } }
      out[l.id] = { pts: p, why };
      const c = cat(l.day); c[a.c] += p; c.n++;
    }
    const bonuses = [], dayTotal = {}, run = { train: 0, recover: 0, study: 0, disc: 0 };
    const start = L.length && L[0].day < joinDay ? L[0].day : joinDay;
    for (let d = start; d <= today; d = addDays(d, 1)) {
      const c = cat(d);
      for (const k of CATS) {
        run[k] = c[k] > 0 ? run[k] + 1 : 0;
        if (STREAK[run[k]]) bonuses.push({ day: d, label: run[k] + '-day ' + CAT_NAME[k] + ' streak', pts: STREAK[run[k]] });
      }
      if (CATS.every(k => c[k] > 0)) bonuses.push({ day: d, label: 'Perfect day: points in all 4', pts: PERFECT });
      if (d < today && d >= joinDay && c.n === 0) bonuses.push({ day: d, label: 'No log all day', pts: NOLOG });
      dayTotal[d] = CATS.reduce((s, k) => s + c[k], 0);
    }
    for (const b of bonuses) dayTotal[b.day] = (dayTotal[b.day] || 0) + b.pts;
    return { logs: out, byDay, dayTotal, bonuses };
  }

  function sumDays(dayTotal, from, to) { let s = 0; for (let d = from; d <= to; d = addDays(d, 1)) s += dayTotal[d] || 0; return s; }

  // Round-robin (circle method). ids in join order; null = bye.
  function pairings(ids, round) {
    const a = ids.length % 2 ? [...ids, null] : [...ids];
    const n = a.length; if (n < 2) return [];
    const r = round % (n - 1), rest = a.slice(1);
    const rot = rest.slice(rest.length - r).concat(rest.slice(0, rest.length - r));
    const line = [a[0], ...rot], games = [];
    for (let i = 0; i < n / 2; i++) { const x = line[i], y = line[n - 1 - i]; if (x && y) games.push([x, y]); }
    return games;
  }

  // league: {season_start, regular_weeks}; members: [{user_id, display_name, joinDay}] in join order
  // scores: {user_id: scoreUser(...)}; today: 'YYYY-MM-DD'
  function season(league, members, scores, today) {
    const W = league.regular_weeks, s0 = league.season_start;
    const cur = Math.floor((dnum(today) - dnum(s0)) / 7);
    const rec = {}; members.forEach(m => rec[m.user_id] = { w: 0, l: 0, t: 0, pf: 0 });
    const total = (u, w) => sumDays(scores[u].dayTotal, addDays(s0, w * 7), addDays(s0, w * 7 + 6));
    const weeks = [];
    for (let w = 0; w <= Math.min(cur, W - 1); w++) {
      const end = addDays(s0, w * 7 + 6);
      const ids = members.filter(m => m.joinDay <= end).map(m => m.user_id);
      const games = pairings(ids, w).map(([a, b]) => ({ a, b, as: total(a, w), bs: total(b, w) }));
      weeks.push({ w, games, final: end < today });
      if (end < today) for (const g of games) {
        rec[g.a].pf += g.as; rec[g.b].pf += g.bs;
        if (g.as > g.bs) { rec[g.a].w++; rec[g.b].l++; } else if (g.bs > g.as) { rec[g.b].w++; rec[g.a].l++; } else { rec[g.a].t++; rec[g.b].t++; }
      }
    }
    const table = members.map(m => ({ ...m, ...rec[m.user_id] }))
      .sort((x, y) => (y.w + y.t / 2) - (x.w + x.t / 2) || y.pf - x.pf);
    // Playoffs: week W = semis (1v4, 2v3), week W+1 = final.
    let playoff = null;
    if (cur >= W && table.length >= 4) {
      const [s1, s2, s3, s4] = table.map(t => t.user_id);
      const semis = [[s1, s4], [s2, s3]].map(([a, b]) => ({ a, b, as: total(a, W), bs: total(b, W) }));
      const semisDone = addDays(s0, W * 7 + 6) < today;
      const win = g => g.as >= g.bs ? g.a : g.b;
      const final = semisDone ? (([a, b]) => ({ a, b, as: total(a, W + 1), bs: total(b, W + 1) }))([win(semis[0]), win(semis[1])]) : null;
      playoff = { semis, final, over: addDays(s0, (W + 1) * 7 + 6) < today };
    }
    return { cur, weeks, table, playoff, weekStart: w => addDays(s0, w * 7), total };
  }

  root.LIL = { KINDS, K, CATS, CAT_NAME, STREAK, PERFECT, NOLOG, VOID, dnum, dstr, addDays, todayIn, scoreUser, sumDays, pairings, season };
})(typeof window !== 'undefined' ? window : globalThis);
