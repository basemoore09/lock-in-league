// Lock In League app. Vanilla JS, no build step. Data lives in Supabase (see supabase/schema.sql).
{
const L = window.LIL, CFG = window.LIL_CONFIG;
const sb = window.supabase.createClient(CFG.url, CFG.anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
const BUCKET = 'lil-proof', PHOTO_DAYS = 14;
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sg = n => (n < 0 ? '−' : '+') + Math.abs(n);
const COLORS = ['#ff6a2b', '#6ec6ff', '#ffd24a', '#c3e88d', '#f7a8c4', '#e8e3d6', '#b9a4ff', '#8fe3d0', '#ffb070', '#9fd3ff', '#ffe08a', '#d7f59a'];
const CATCOL = { train: 'var(--c1)', recover: 'var(--c2)', study: 'var(--c3)', disc: 'var(--c4)' };

const S = { user: null, leagues: [], league: null, members: [], logs: [], caps: {}, tab: 'matchup', urls: {}, cat: 'train', calc: null, armed: null };
try { const t = sessionStorage.getItem('lil_tab'); if (t) S.tab = t; } catch (e) {}

// ---------- small helpers ----------
function toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => e.classList.remove('show'), 3600); }
const fail = e => { console.error(e); toast(e?.message || 'Something went wrong. Try again.'); };
const dayIn = (iso, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
const timeIn = (iso, tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(iso)).toLowerCase();
const fmtDay = (d, o = { weekday: 'short' }) => new Date(L.dnum(d) * 864e5).toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
const name = id => id === S.user?.id ? 'You' : (S.members.find(m => m.user_id === id)?.display_name || 'Former player');
const color = id => COLORS[Math.max(0, S.members.findIndex(m => m.user_id === id)) % COLORS.length];
const av = id => `<span class="av" style="background:${color(id)}">${esc(name(id)[0])}</span>`;
const label = l => L.K[l.kind].min ? `${L.K[l.kind].l}, ${l.minutes} min` : L.K[l.kind].l;
const cleanName = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 20);

async function all(q) { // page past PostgREST's 1000-row limit
  const out = []; for (let i = 0; ; i += 1000) { const { data, error } = await q().range(i, i + 999); if (error) throw error; out.push(...data); if (data.length < 1000) return out; }
}

// ---------- auth ----------
function vAuth(stage, email) {
  $('nav').hidden = true; $('refresh').hidden = true; $('title').textContent = 'Lock In League'; $('wk').textContent = '';
  if (CFG.testMode) { // friend test: no email, account lives on this phone
    $('main').innerHTML = `<h2>Lock in with your friends</h2>
     <p class="note">Earn points for training, sleep, studying and discipline. Go head to head every week.</p>
     <div class="card"><b>Test version.</b><p class="note">No email needed. Your account is saved on this phone and browser only, so don’t clear your browser data or switch browsers. On iPhone, open it in Safari and tap Share → Add to Home Screen.</p></div>
     <div class="mt"><button class="btn main" id="anonBtn">Start</button></div><div class="err" id="err"></div>`;
    $('anonBtn').onclick = async () => {
      $('anonBtn').disabled = true;
      const { error } = await sb.auth.signInAnonymously();
      $('anonBtn').disabled = false;
      if (error) { $('err').textContent = 'Couldn’t start. Try again in a minute.'; console.error(error); return; }
      boot();
    };
    return;
  }
  $('main').innerHTML = stage === 'code' ? `
   <h2>Check your email</h2><p class="note">We sent a code to ${esc(email)}. It can take a minute; check spam too.</p>
   <form id="codeForm" novalidate><label class="f" for="code">Code</label>
   <input type="text" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="123456">
   <div class="mt"><button class="btn main" id="codeBtn">Sign in</button></div><div class="err" id="err"></div></form>
   <p class="note mt"><button class="btn sm" id="back">Use a different email</button></p>` : `
   <h2>Lock in with your friends</h2>
   <p class="note">Earn points for training, sleep, studying and discipline. Go head to head every week.</p>
   <form id="emailForm" novalidate><label class="f" for="email">Your email</label>
   <input type="email" id="email" autocomplete="email" placeholder="you@example.com">
   <div class="mt"><button class="btn main" id="emailBtn">Send me a code</button></div><div class="err" id="err"></div></form>
   <p class="note mt">Your email is only used to sign you in. Friends see your display name, never your email.</p>`;
  if (stage === 'code') {
    $('back').onclick = () => vAuth('email');
    $('codeForm').onsubmit = async e => {
      e.preventDefault(); const token = $('code').value.replace(/\D/g, '');
      if (token.length < 6) { $('err').textContent = 'Enter the code from the email.'; return; }
      $('codeBtn').disabled = true;
      const { error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
      $('codeBtn').disabled = false;
      if (error) { $('err').textContent = 'That code didn’t work. Check it or send a new one.'; return; }
      boot();
    };
    $('code').focus();
  } else {
    $('emailForm').onsubmit = async e => {
      e.preventDefault(); const em = $('email').value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) || em.length > 254) { $('err').textContent = 'Enter a valid email.'; return; }
      $('emailBtn').disabled = true;
      const { error } = await sb.auth.signInWithOtp({ email: em, options: { shouldCreateUser: true } });
      $('emailBtn').disabled = false;
      if (error) { $('err').textContent = error.message.includes('rate') ? 'Too many tries. Wait a minute and try again.' : 'Couldn’t send the code. Try again.'; return; }
      vAuth('code', em);
    };
  }
}

// ---------- create / join ----------
function vOnboard() {
  $('nav').hidden = true; $('refresh').hidden = true; $('title').textContent = 'Lock In League'; $('wk').textContent = '';
  let code = ''; try { code = sessionStorage.getItem('lil_join') || ''; } catch (e) {}
  $('main').innerHTML = `
   <h2>Pick your name</h2><p class="note">This is what friends see in the league.</p>
   <label class="f" for="dname">Display name</label><input type="text" id="dname" maxlength="20" autocomplete="nickname" placeholder="Your name">
   <div class="card"><h2 class="m0">Join a league</h2><p class="note">Got an invite code from a friend?</p>
    <label class="f" for="jcode">Invite code</label><input type="text" id="jcode" maxlength="12" autocomplete="off" autocapitalize="characters" value="${esc(code)}">
    <div class="mt"><button class="btn main" id="joinBtn">Join league</button></div></div>
   <div class="card"><h2 class="m0">Start a league</h2><p class="note">You’ll get a code to send the group chat.</p>
    <label class="f" for="lname">League name</label><input type="text" id="lname" maxlength="40" placeholder="Lock In League">
    <div class="mt"><button class="btn main" id="makeBtn">Start league</button></div></div>
   <div class="err" id="err"></div>
   ${S.leagues.length ? '<p class="mt"><button class="btn" id="cancel">Back to my league</button></p>' : ''}
   <p class="mt"><button class="btn sm" id="out">Sign out</button></p>`;
  const go = async (btn, fn) => {
    const dn = cleanName($('dname').value); if (!dn) { $('err').textContent = 'Pick a display name first.'; $('dname').focus(); return; }
    btn.disabled = true; $('err').textContent = '';
    try { const id = await fn(dn); try { sessionStorage.removeItem('lil_join'); localStorage.setItem('lil_league', id); } catch (e) {} await boot(); }
    catch (e) { $('err').textContent = e.message || 'Something went wrong.'; } finally { btn.disabled = false; }
  };
  $('joinBtn').onclick = () => go($('joinBtn'), async dn => {
    const c = $('jcode').value.replace(/[^a-z0-9]/gi, '').toUpperCase(); if (c.length !== 10) throw new Error('Invite codes are 10 letters and numbers.');
    const { data, error } = await sb.rpc('lil_join_league', { p_code: c, p_display: dn }); if (error) throw error; return data;
  });
  $('makeBtn').onclick = () => go($('makeBtn'), async dn => {
    const ln = String($('lname').value || 'Lock In League').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Lock In League';
    const { data, error } = await sb.rpc('lil_create_league', { p_name: ln, p_display: dn }); if (error) throw error; return data;
  });
  if ($('cancel')) $('cancel').onclick = () => { try { sessionStorage.removeItem('lil_join'); } catch (e) {} boot(); };
  $('out').onclick = signOut;
}

// ---------- data ----------
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  S.user = session?.user || null;
  if (!S.user) return vAuth('email');
  const { data, error } = await sb.from('lil_members').select('league_id, lil_leagues(id,name,invite_code,owner,season_start,regular_weeks,tz)').eq('user_id', S.user.id);
  if (error) return fail(error);
  S.leagues = data.map(r => r.lil_leagues).filter(Boolean);
  let want = null; try { want = localStorage.getItem('lil_league'); } catch (e) {}
  let pending = null; try { pending = sessionStorage.getItem('lil_join'); } catch (e) {}
  if (!S.leagues.length || pending) return vOnboard();
  S.league = S.leagues.find(l => l.id === want) || S.leagues[0];
  await load();
  cleanupPhotos();
}

async function load() {
  const lid = S.league.id;
  try {
    const [m, logs, caps] = await Promise.all([
      sb.from('lil_members').select('user_id,display_name,joined_at').eq('league_id', lid).order('joined_at'),
      all(() => sb.from('lil_logs').select('id,user_id,day,kind,minutes,note,has_photo,photo_path,created_at').eq('league_id', lid).order('created_at')),
      all(() => sb.from('lil_caps').select('log_id,user_id').eq('league_id', lid))
    ]);
    if (m.error) throw m.error;
    S.members = m.data.map(x => ({ ...x, joinDay: dayIn(x.joined_at, S.league.tz) }));
    S.logs = logs; S.caps = {};
    for (const c of caps) (S.caps[c.log_id] = S.caps[c.log_id] || []).push(c.user_id);
    compute(); render();
  } catch (e) { fail(e); }
}

function compute() {
  const lg = S.league, today = L.todayIn(lg.tz), scores = {};
  for (const m of S.members) {
    const mine = S.logs.filter(l => l.user_id === m.user_id).map(l => ({ ...l, caps: (S.caps[l.id] || []).length }));
    scores[m.user_id] = L.scoreUser(mine, m.joinDay, today);
  }
  S.calc = { today, scores, season: L.season(lg, S.members, scores, today) };
}

// ---------- views ----------
function weekBits() {
  const { season, today } = S.calc, W = S.league.regular_weeks, cur = season.cur;
  const ws = season.weekStart(cur), we = L.addDays(ws, 6);
  let title = cur < 0 ? 'Preseason' : cur < W ? `Week ${cur + 1}` : cur === W ? 'Playoffs: semifinals' : cur === W + 1 ? 'Championship' : 'Season over';
  $('wk').textContent = `${title} · ${fmtDay(ws, { month: 'short', day: 'numeric' })}–${fmtDay(we, { month: 'short', day: 'numeric' })}`;
  let game = null;
  if (cur >= 0 && cur < W) game = season.weeks[cur]?.games.find(g => g.a === S.user.id || g.b === S.user.id);
  else if (season.playoff) { const po = season.playoff, list = cur === W ? po.semis : cur === W + 1 && po.final ? [po.final] : []; game = list.find(g => g.a === S.user.id || g.b === S.user.id) || null; }
  if (game && game.b === S.user.id) game = { a: game.b, b: game.a, as: game.bs, bs: game.as };
  return { ws, we, today, cur, game };
}

function weekCats(uid, ws, we) {
  const sc = S.calc.scores[uid], out = { train: 0, recover: 0, study: 0, disc: 0, bonus: 0 };
  for (let d = ws; d <= we; d = L.addDays(d, 1)) { const c = sc.byDay[d]; if (c) for (const k of L.CATS) out[k] += c[k]; }
  for (const b of sc.bonuses) if (b.day >= ws && b.day <= we) out.bonus += b.pts;
  return out;
}

function vMatchup() {
  const { ws, we, today, cur, game } = weekBits(), me = S.user.id, sc = S.calc.scores[me];
  const myTot = L.sumDays(sc.dayTotal, ws, we);
  const head = game ? (() => {
    const lead = game.as >= game.bs, rec = id => { const r = S.calc.season.table.find(t => t.user_id === id); return r ? `${r.w}–${r.l}${r.t ? '–' + r.t : ''}` : ''; };
    const a = weekCats(game.a, ws, we), b = weekCats(game.b, ws, we), K = [...L.CATS, 'bonus'];
    const mx = Math.max(1, ...K.map(k => Math.max(a[k], b[k]))), w = v => Math.max(0, v) / mx * 100;
    const nm = k => L.CAT_NAME[k] || 'Bonuses', col = k => CATCOL[k] || 'var(--acc)';
    const left = L.dnum(we) - L.dnum(today) + 1;
    return `<div class="board">
     <div class="pl ${lead ? 'lead' : ''}">${av(game.a)}<b>You</b><span class="big">${game.as}</span><div class="sub">${rec(game.a)}</div></div>
     <div class="vs">vs</div>
     <div class="pl ${lead ? '' : 'lead'}">${av(game.b)}<b>${esc(name(game.b))}</b><span class="big">${game.bs}</span><div class="sub">${rec(game.b)}</div></div></div>
     <p class="sub" style="text-align:center;margin:8px 0 0">${game.as === game.bs ? 'Tied' : (lead ? 'You’re up ' : 'You’re down ') + Math.abs(game.as - game.bs)}${left > 0 ? ` with ${left} day${left === 1 ? '' : 's'} left` : ''}</p>
     <h2>Where the points come from</h2>
     ${K.map(k => `<div class="cmp"><span class="${a[k] < 0 ? 'neg' : ''}">${a[k]}</span><div class="bar l"><i style="width:${w(a[k])}%;background:${col(k)}"></i></div><em>${nm(k)}</em><div class="bar"><i style="width:${w(b[k])}%;background:${col(k)}"></i></div><span class="${b[k] < 0 ? 'neg' : ''}">${b[k]}</span></div>`).join('')}`;
  })() : `<div class="card"><h2 class="m0">${cur < S.league.regular_weeks ? 'No matchup yet' : 'No game this week'}</h2>
     <p class="note">${S.members.length < 2 ? 'You’re the only one here. Send your friends the invite code and matchups start right away.' : cur < S.league.regular_weeks ? 'Odd number of players, so you have a bye this week. Your points still count toward the standings.' : 'You’re not in this playoff round. Keep logging anyway.'}</p>
     ${S.members.length < 2 ? `<p class="code">${esc(S.league.invite_code)}</p><div class="acts"><button class="btn" data-copy="1">Copy invite link</button></div>` : ''}
     <p class="sub">Your points this week: <b>${myTot}</b></p></div>`;
  const td = sc.byDay[today] || { train: 0, recover: 0, study: 0, disc: 0 }, tmx = Math.max(1, ...L.CATS.map(k => td[k]));
  const miss = L.CATS.filter(k => !(td[k] > 0)).map(k => L.CAT_NAME[k]);
  const days = []; for (let d = ws; d <= we; d = L.addDays(d, 1)) days.push(d);
  const others = (cur >= 0 && cur < S.league.regular_weeks ? S.calc.season.weeks[cur]?.games || [] : []).filter(g => g.a !== me && g.b !== me);
  return head + `
   <h2>Today: ${sg(sc.dayTotal[today] || 0)}</h2>
   ${L.CATS.map(k => `<div class="cap"><span>${L.CAT_NAME[k]}</span><div class="bar"><i style="width:${Math.max(0, td[k]) / tmx * 100}%;background:${CATCOL[k]}"></i></div><span class="${td[k] < 0 ? 'neg' : ''}">${td[k]}</span></div>`).join('')}
   ${sc.bonuses.filter(b => b.day === today).map(b => `<div class="cap"><span>Bonus</span><span>${esc(b.label)}</span><span class="${b.pts < 0 ? 'neg' : ''}">${sg(b.pts)}</span></div>`).join('')}
   ${miss.length ? `<p class="note">Log ${miss.join(' and ')} today for the +${L.PERFECT} perfect-day bonus.</p>` : ''}
   <h2>Your week</h2>
   <div class="days">${days.map(d => `<div class="day ${d === today ? 'now' : ''} ${d > today ? 'fut' : ''}">${fmtDay(d)}<b>${d > today ? '–' : (sc.dayTotal[d] || 0)}</b></div>`).join('')}</div>
   ${others.length ? `<h2>Around the league</h2>${others.map(g => `<div class="row">${av(g.a)}<span class="g">${esc(name(g.a))} <span class="sub">vs</span> ${esc(name(g.b))}</span><span class="sc">${g.as}–${g.bs}</span>${av(g.b)}</div>`).join('')}` : ''}`;
}

function vFeed() {
  const since = L.addDays(S.calc.today, -PHOTO_DAYS);
  const items = S.logs.filter(l => l.day >= since).map(l => ({ ...l, t: l.created_at, sc: S.calc.scores[l.user_id]?.logs[l.id] }));
  for (const m of S.members) for (const b of S.calc.scores[m.user_id].bonuses) if (b.day >= since) items.push({ sys: 1, user_id: m.user_id, day: b.day, t: b.day + 'T23:59:59', label: b.label, pts: b.pts });
  items.sort((a, b) => b.day.localeCompare(a.day) || String(b.t).localeCompare(String(a.t)));
  const shown = items.slice(0, 200);
  loadPhotos(shown.filter(i => i.photo_path && !S.urls[i.photo_path]).map(i => i.photo_path));
  return `<h2 class="m0">League feed</h2><p class="note">Think a log is fake? Call cap. ${L.VOID} caps and it’s worth 0.</p>` + (shown.length ? shown.map(i => {
    if (i.sys) return `<div class="item">${av(i.user_id)}<div><div class="who">${esc(name(i.user_id))} <span class="when">· ${fmtDay(i.day)}</span></div><div>${esc(i.label)}</div></div><div class="pts ${i.pts < 0 ? 'neg' : ''}">${sg(i.pts)}</div></div>`;
    const mine = i.user_id === S.user.id, caps = S.caps[i.id] || [], capped = caps.includes(S.user.id), pts = i.sc?.pts ?? 0;
    const ph = i.photo_path ? (S.urls[i.photo_path] ? `<img class="ph" src="${esc(S.urls[i.photo_path])}" alt="Proof photo from ${esc(name(i.user_id))}" loading="lazy">` : '<div class="nop">Loading photo…</div>') : i.has_photo ? '<div class="nop">Photo expired</div>' : '<div class="nop">No photo</div>';
    return `<div class="item">${av(i.user_id)}<div><div class="who">${esc(name(i.user_id))} <span class="when">· ${fmtDay(i.day)} ${timeIn(i.created_at, S.league.tz)}</span></div>
     <div>${esc(label(i))}${i.note ? ' · ' + esc(i.note) : ''}</div>${i.sc?.why ? `<div class="why">${esc(i.sc.why)}</div>` : ''}${ph}
     <div class="acts">${mine ? `<button class="btn" data-del="${esc(i.id)}">${S.armed === i.id ? 'Tap again to delete' : 'Delete'}</button>` : `<button class="btn ${capped ? 'on' : ''}" data-cap="${esc(i.id)}" aria-pressed="${capped}">Call cap${caps.length ? ' · ' + caps.length : ''}</button>`}</div></div>
     <div class="pts ${pts ? '' : 'z'} ${pts < 0 ? 'neg' : ''}">${sg(pts)}</div></div>`;
  }).join('') : '<p class="note mt">Nothing logged yet. Tap + Log to put the first points on the board.</p>');
}

function vStandings() {
  const s = S.calc.season, W = S.league.regular_weeks, ws = s.weekStart(s.cur), we = L.addDays(ws, 6);
  const live = id => L.sumDays(S.calc.scores[id].dayTotal, ws, we);
  const po = s.playoff, g = (x, t) => x ? `<div class="row">${av(x.a)}<span class="g">${esc(name(x.a))} <span class="sub">vs</span> ${esc(name(x.b))}${t ? ` <span class="sub">· ${t}</span>` : ''}</span><span class="sc">${x.as}–${x.bs}</span>${av(x.b)}</div>` : '';
  return `<h2 class="m0">Standings</h2><p class="note">${W} regular-season weeks, then the top 4 play semifinals and a final. Live is this week so far.</p>
   <table><thead><tr><th>#</th><th>Player</th><th class="n">W–L</th><th class="n">Points</th><th class="n">Live</th></tr></thead><tbody>
   ${s.table.map((r, i) => `<tr class="${r.user_id === S.user.id ? 'me' : ''} ${i === 3 && s.table.length > 4 ? 'line' : ''}"><td>${i + 1}</td><td>${esc(name(r.user_id))}</td><td class="n">${r.w}–${r.l}${r.t ? '–' + r.t : ''}</td><td class="n">${r.pf}</td><td class="n">${live(r.user_id)}</td></tr>`).join('')}
   </tbody></table>
   ${po ? `<h2>Playoffs</h2>${po.semis.map(x => g(x, 'Semifinal')).join('')}${g(po.final, 'Final')}` : ''}`;
}

function vMore() {
  const lg = S.league, me = S.members.find(m => m.user_id === S.user.id), owner = lg.owner === S.user.id;
  const v = o => o.min ? '1 / min' : sg(o.p);
  return `<h2 class="m0">${esc(lg.name)}</h2>
   <div class="card"><p class="note m0">Invite code</p><p class="code">${esc(lg.invite_code)}</p>
    <p class="note">${S.members.length} of 12 players. Send the link to your group chat.</p>
    <div class="acts"><button class="btn" data-copy="1">Copy invite link</button></div></div>
   <div class="card"><label class="f" for="myname" style="margin-top:0">Your display name</label>
    <input type="text" id="myname" maxlength="20" value="${esc(me?.display_name || '')}">
    <div class="acts"><button class="btn" id="saveName">Save name</button></div>
    ${owner ? `<label class="f" for="lgname">League name</label><input type="text" id="lgname" maxlength="40" value="${esc(lg.name)}"><div class="acts"><button class="btn" id="saveLg">Save league name</button></div>` : ''}</div>
   <h2>Players</h2>${S.members.map(m => `<div class="row">${av(m.user_id)}<span class="g">${esc(name(m.user_id))}${m.user_id === lg.owner ? ' <span class="sub">· commissioner</span>' : ''}</span></div>`).join('')}
   <h2>Scoring</h2><p class="note">No caps. Every point in the feed says why it counted.</p>
   ${L.CATS.map(c => `<h2>${L.CAT_NAME[c]}</h2>${L.KINDS.filter(o => o.c === c).map(o => `<div class="r"><span>${esc(o.l)}</span><b class="${o.p < 0 ? 'neg' : ''}">${v(o)}</b></div>`).join('')}`).join('')}
   <h2>Bonuses and penalties</h2>
   ${Object.entries(L.STREAK).map(([d, p]) => `<div class="r"><span>${d} days in a row scoring in a category</span><b>+${p}</b></div>`).join('')}
   <div class="r"><span>Perfect day: points in all 4 categories</span><b>+${L.PERFECT}</b></div>
   <div class="r"><span>No log all day</span><b class="neg">${sg(L.NOLOG)}</b></div>
   <dl><dt>Photo proof</dt><dd>No photo means half points. Penalties always count in full. Photos are deleted after ${PHOTO_DAYS} days; points stay.</dd>
   <dt>Call cap</dt><dd>${L.VOID} caps from friends and a log is worth 0.</dd>
   <dt>Rest day</dt><dd>Counts only on a day with no workout.</dd>
   <dt>Sleep and screen time</dt><dd>One of each per day; the first one logged counts.</dd>
   <dt>Logging window</dt><dd>You can log for today or yesterday.</dd></dl>
   <h2>Account</h2>
   ${S.leagues.length > 1 ? `<label class="f" for="pick">Switch league</label><select id="pick">${S.leagues.map(l => `<option value="${esc(l.id)}" ${l.id === lg.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>` : ''}
   <div class="acts"><button class="btn" id="another">Join or start another league</button><button class="btn" id="out">Sign out</button>
   <button class="btn warn" id="leave">${S.armed === 'leave' ? 'Tap again to leave' : 'Leave league'}</button></div>`;
}

const VIEWS = { matchup: vMatchup, feed: vFeed, standings: vStandings, more: vMore };
function render() {
  if (!S.calc) return;
  if (!VIEWS[S.tab]) S.tab = 'matchup';
  $('title').textContent = S.league.name; $('nav').hidden = false; $('refresh').hidden = false;
  $('main').innerHTML = VIEWS[S.tab]();
  document.querySelectorAll('nav [data-t]').forEach(b => b.dataset.t === S.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  try { sessionStorage.setItem('lil_tab', S.tab); } catch (e) {}
}

// ---------- photos ----------
async function loadPhotos(paths) {
  if (!paths.length || loadPhotos.busy) return; loadPhotos.busy = true;
  try {
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
    if (error) throw error;
    for (const r of data) if (r.signedUrl) S.urls[r.path] = r.signedUrl;
  } catch (e) { console.error(e); }
  loadPhotos.busy = false;
  if (S.tab === 'feed') render();
}

async function compress(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
  // Re-encoding drops EXIF data such as GPS location.
  for (const q of [0.75, 0.55, 0.4]) { const b = await new Promise(r => c.toBlob(r, 'image/jpeg', q)); if (b && b.size < 1.9e6) return b; }
  throw new Error('That photo is too big. Try a different one.');
}

async function cleanupPhotos() {
  try {
    const cutoff = new Date(Date.now() - PHOTO_DAYS * 864e5).toISOString();
    const { data, error } = await sb.from('lil_logs').select('photo_path').eq('user_id', S.user.id).not('photo_path', 'is', null).lt('created_at', cutoff);
    if (error || !data.length) return;
    const { error: e2 } = await sb.storage.from(BUCKET).remove(data.map(d => d.photo_path));
    if (!e2) await sb.rpc('lil_clear_old_photos');
  } catch (e) { console.error(e); }
}

// ---------- logging ----------
function opts() {
  $('seg').innerHTML = L.CATS.map(c => `<button type="button" data-c="${c}" aria-pressed="${c === S.cat}">${L.CAT_NAME[c]}</button>`).join('');
  $('opts').innerHTML = L.KINDS.filter(o => o.c === S.cat).map((o, i) => `<label class="opt"><input type="radio" name="act" value="${o.k}" ${i ? '' : 'checked'}><span>${esc(o.l)}</span><b class="${o.p < 0 ? 'neg' : ''}">${o.min ? '1 / min' : sg(o.p)}</b></label>`).join('');
  const t = S.calc.today, y = L.addDays(t, -1);
  $('day').innerHTML = `<option value="${t}">Today, ${fmtDay(t, { weekday: 'long' })}</option><option value="${y}">Yesterday, ${fmtDay(y, { weekday: 'long' })}</option>`;
  showMin();
}
function showMin() { const k = new FormData($('logForm')).get('act'); $('minBox').classList.toggle('show', !!L.K[k]?.min); }

$('logForm').addEventListener('submit', async e => {
  e.preventDefault();
  const kind = new FormData(e.target).get('act'), o = L.K[kind]; if (!o) return;
  let minutes = null;
  if (o.min) { minutes = Math.round(Number($('mins').value)); if (!(minutes >= 1 && minutes <= 600)) { toast('Enter minutes between 1 and 600.'); $('mins').focus(); return; } }
  const day = $('day').value, note = $('note').value.replace(/\s+/g, ' ').trim().slice(0, 80) || null, file = $('photo').files[0];
  if (file && !file.type.startsWith('image/')) { toast('Proof has to be a photo.'); return; }
  $('logBtn').disabled = true; $('logBtn').textContent = file ? 'Uploading photo…' : 'Saving…';
  let path = null;
  try {
    if (file) {
      const blob = await compress(file);
      path = `${S.league.id}/${S.user.id}/${crypto.randomUUID()}.jpg`;
      const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      if (error) { path = null; throw error; }
    }
    const { data, error } = await sb.from('lil_logs').insert({ league_id: S.league.id, day, kind, minutes, note, has_photo: !!path, photo_path: path }).select('id,user_id,day,kind,minutes,note,has_photo,photo_path,created_at').single();
    if (error) throw error;
    S.logs.push(data); compute();
    const r = S.calc.scores[S.user.id].logs[data.id];
    toast(`${sg(r.pts)} · ${label(data)}${r.why ? ' — ' + r.why : ''}`);
    e.target.reset(); $('sheet').classList.remove('open'); S.tab = 'matchup'; render();
  } catch (err) {
    if (path) sb.storage.from(BUCKET).remove([path]);
    fail(err);
  } finally { $('logBtn').disabled = false; $('logBtn').textContent = 'Log it'; }
});

// ---------- events ----------
async function signOut() { if (CFG.testMode && !confirm('Test version: signing out deletes your access to this account for good. Sign out anyway?')) return; await sb.auth.signOut(); try { localStorage.removeItem('lil_league'); } catch (e) {} S.calc = null; S.leagues = []; vAuth('email'); }
async function copyInvite() {
  const link = `${location.origin}${location.pathname}?join=${S.league.invite_code}`;
  try { await navigator.clipboard.writeText(`Join my Lock In League: ${link} (code ${S.league.invite_code})`); toast('Invite link copied'); }
  catch (e) { toast('Copy failed. The code is ' + S.league.invite_code); }
}

$('nav').addEventListener('click', e => { const t = e.target.closest('[data-t]'); if (t) { S.tab = t.dataset.t; S.armed = null; render(); scrollTo(0, 0); } });
$('refresh').onclick = () => load().then(() => toast('Up to date'));
$('openLog').onclick = () => { if (!S.calc) return; opts(); $('sheet').classList.add('open'); $('seg').querySelector('button').focus(); };
$('closeLog').onclick = () => $('sheet').classList.remove('open');
$('sheet').addEventListener('click', e => { if (e.target.id === 'sheet') $('sheet').classList.remove('open'); });
addEventListener('keydown', e => { if (e.key === 'Escape') $('sheet').classList.remove('open'); });
$('seg').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) { S.cat = b.dataset.c; opts(); } });
$('opts').addEventListener('change', showMin);

$('main').addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t || !S.calc) return;
  try {
    if (t.dataset.copy) return copyInvite();
    if (t.dataset.cap) {
      const id = t.dataset.cap, mine = (S.caps[id] || []).includes(S.user.id); t.disabled = true;
      const q = mine ? sb.from('lil_caps').delete().eq('log_id', id).eq('user_id', S.user.id) : sb.from('lil_caps').insert({ log_id: id, league_id: S.league.id });
      const { error } = await q; if (error) throw error;
      S.caps[id] = mine ? S.caps[id].filter(u => u !== S.user.id) : [...(S.caps[id] || []), S.user.id];
      compute(); render();
      const l = S.logs.find(x => x.id === id); if (!mine && S.caps[id].length >= L.VOID) toast(`Capped. ${name(l.user_id)}’s ${label(l).toLowerCase()} is worth 0 now.`);
      return;
    }
    if (t.dataset.del) {
      const id = t.dataset.del; if (S.armed !== id) { S.armed = id; return render(); }
      const l = S.logs.find(x => x.id === id);
      const { error } = await sb.from('lil_logs').delete().eq('id', id).eq('user_id', S.user.id); if (error) throw error;
      if (l?.photo_path) sb.storage.from(BUCKET).remove([l.photo_path]);
      S.logs = S.logs.filter(x => x.id !== id); S.armed = null; compute(); render(); toast('Log deleted'); return;
    }
    if (t.id === 'saveName') {
      const dn = cleanName($('myname').value); if (!dn) return toast('Name can’t be empty.');
      const { error } = await sb.from('lil_members').update({ display_name: dn }).eq('league_id', S.league.id).eq('user_id', S.user.id); if (error) throw error;
      S.members.find(m => m.user_id === S.user.id).display_name = dn; render(); return toast('Name saved');
    }
    if (t.id === 'saveLg') {
      const ln = String($('lgname').value).replace(/\s+/g, ' ').trim().slice(0, 40); if (!ln) return toast('League name can’t be empty.');
      const { error } = await sb.from('lil_leagues').update({ name: ln }).eq('id', S.league.id); if (error) throw error;
      S.league.name = ln; render(); return toast('League name saved');
    }
    if (t.id === 'another') return vOnboard();
    if (t.id === 'out') return signOut();
    if (t.id === 'leave') {
      if (S.armed !== 'leave') { S.armed = 'leave'; return render(); }
      const { error } = await sb.from('lil_members').delete().eq('league_id', S.league.id).eq('user_id', S.user.id); if (error) throw error;
      try { localStorage.removeItem('lil_league'); } catch (e) {}
      S.armed = null; S.calc = null; toast('You left the league'); return boot();
    }
  } catch (err) { t.disabled = false; fail(err); }
});
$('main').addEventListener('change', e => {
  if (e.target.id === 'pick') { try { localStorage.setItem('lil_league', e.target.value); } catch (x) {} S.league = S.leagues.find(l => l.id === e.target.value); S.urls = {}; load(); }
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.calc) load(); });

// ?join=CODE links from the group chat
const jc = new URLSearchParams(location.search).get('join');
if (jc && /^[A-Za-z0-9]{10}$/.test(jc)) { try { sessionStorage.setItem('lil_join', jc.toUpperCase()); } catch (e) {} history.replaceState(null, '', location.pathname); }
boot().catch(fail);
}
