"""U8: an even fleet fight, the same fleet on both sides: is it a wipe for the player?

The player's fleet (team 0) and the enemy's (team 1, played by enemyai.js as in a campaign battle) are the same hulls of
the same faction (the Republic's), about 2,200 in value: a dreadnought, a destroyer, a torchShip and two frigates. They
start 24,000 km apart in open space, with no world, platforms or commanders. The player's side is played one of two
ways, as in the playtests:
  hands      no orders at all: the ships fight what comes to them
  advance    the Advance order (tactics.js T.advance), and nothing else
  advance-d  Advance, with Discretion on for every ability that can be handed over (U9): the commanders brace, lock
             on, burn and put all guns on the bridge themselves
In hands and advance, Discretion is off (its default), and no ability of ours may fire: a run in which one did fails.
A run ends when one side is gone or routed (40 s after a rout), or at 600 s. The winner is the side that holds the
field and lost the smaller share of its value; within 2 points with nobody routed is a draw.

Passes when, for each way of playing, the player wins 35-65% of the decided runs (the board's "done when" for U8).
The battle is the campaign's first (Mercury, week 1), stripped and refilled, so the commanders who were aboard take the
big hulls on each side (the enemy's run its abilities through enemyai.js), and fire discipline is as a campaign battle
opens it (ours at full reach, the enemy's by its doctrine). FIRE=ff / tt / tf forces it (t: full reach).
Usage: python3 tests/mirror.py [hands|advance ...]   SEEDS=6 JOBS=2   DBG=1 adds what each side's guns did."""
import os, sys, json, asyncio
from playwright.async_api import async_playwright
URL = os.environ.get('IR_URL', 'http://127.0.0.1:8773/index.html')
CHROME = os.environ.get('IR_CHROME', '/usr/bin/google-chrome')
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
def launch(p): return p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS) if os.path.exists(CHROME) else p.chromium.launch(headless=True, args=ARGS)
SEEDS = int(os.environ.get('SEEDS', 6)); JOBS = int(os.environ.get('JOBS', 2))
FLEET = ['dread', 'destroyer', 'torch', 'frigate', 'frigate']
MODES = ['hands', 'advance', 'advance-d']

TRIAL = r"""async (C) => {
  const S = window.__IR.S, sim = await import('./js/sim.js'), bt = await import('./js/battle.js'), MO = await import('./js/morale.js'), T = await import('./js/tactics.js'), OPm = await import('./js/ops.js'), EA = await import('./js/enemyai.js');
  if (!bt.curBattle() || S.gameState !== 'play') return { reboot: true };
  const w0 = MO.M.world, ctx = { ...(EA.plan() ? EA.plan().ctx : {}), defending: false }, C0 = window.__mirror; window.__mirror = true;
  S.ships = []; S.shots = []; S.missiles = []; S.wrecks = []; S.hulks = []; S.parts = []; S.rings = []; S.flashes = [];
  for (const g of Object.keys(S.bgroups || {})) delete S.bgroups[g];
  OPm.OP.orb = null; if (C.fire) S.fireLong = C.fire.slice(); else if (!C0) S.fireLong = [true, null]; // as a campaign battle opens (battle.js): our guns at full reach, the enemy's doctrine decides for it
  const DA = await import('./js/data.js'); S.fdefs[0] = S.fdefs[1] = DA.factionDefs(S.fac[0]); // the same hulls on both sides: the player's faction's
  const cms = t => (S.cmdrs || []).filter(c => c.team === t && (c.state === 'aboard' || c.mirror)).sort((a, b) => (b.rank || 0) - (a.rank || 0));
  const X0 = 2.0e7, Y0 = 2.0e7, D0 = 24000;
  const mk = team => { const face = team === 0 ? 0 : Math.PI, cx = team === 0 ? X0 - D0 / 2 : X0 + D0 / 2;
    return C.fleet.map((type, k) => { const off = (k - (C.fleet.length - 1) / 2) * 1400;
      const s = sim.makeShip(type, team, cx, Y0 + off * (team === 0 ? 1 : -1), face); s.seen = true; s.vis = [true, true, false]; return s; }); };
  const A = mk(0), B = mk(1);
  // the commanders who came aboard for this battle take the big hulls on each side, the senior on the dreadnought
  for (const [t, L] of [[0, A], [1, B]]) { const cs = cms(t); cs.forEach((c, i) => { const sh = L[i]; c.mirror = true; c.state = sh ? 'aboard' : 'reserve'; c.ship = sh || null; if (sh) sh.cmdr = c; }); }
  MO.setup(w0, 0); EA.reset(ctx);
  S.paused = false; T.T.ff = false; T.T.ffOff = true; T.T.manual = false; S.speed = 1; S.ffStep = null;
  const AB = await import('./js/abilities.js'); for (const k of AB.AUTO_OK) AB.setAuto(k, C.mode === 'advance-d');
  const Bt0 = bt.curBattle(), ord0 = (Bt0.orders || []).length;
  if (C.mode === 'advance' || C.mode === 'advance-d') T.advance(); else for (const s of A) s.order = { type: 'idle', x: s.x, y: s.y };
  const dmg = {}; S.dbgHit = C.dbg ? (s, amt, team, x, y, kind, src) => { const k = (src ? 't' + src.team + ' ' + src.type : '?') + '>' + kind; dmg[k] = (dmg[k] || 0) + amt; } : null;
  const val = L => L.reduce((q, s) => q + (s.dead || s.surrendered ? 0 : (s.def.value || 50) * Math.max(0, Math.min(1, s.hp / s.def.hp))), 0), v0 = [val(A), val(B)];
  const log = []; let t = 0; const dt = 1 / 30;
  while (t < 600) {
    for (let k = 0; k < 30; k++) { S.speed = 1; sim.update(dt); const Bt = bt.curBattle(); if (!Bt) return { reboot: true }; Bt.endT = null; Bt.result = null; Bt.diseng = null; bt.battleTick(dt); }
    t++;
    if (C.dbg && t % 15 === 0) { const c = L => { const a = L.filter(s => !s.dead); return a.length ? [Math.round(a.reduce((q, s) => q + s.x, 0) / a.length - X0), Math.round(a.reduce((q, s) => q + s.y, 0) / a.length - Y0)] : null; };
      log.push([t, c(A), c(B), Math.round(val(A)), Math.round(val(B)), (EA.plan() || {}).post, A.filter(s => !s.dead).map(s => s.order.type).join(','), B.filter(s => !s.dead).map(s => s.order.type + (s.order.t && s.order.t.type ? ':' + s.order.t.type : '')).join(',')]); }
    if (!A.some(s => !s.dead && !s.surrendered) || !B.some(s => !s.dead && !s.surrendered)) break;
    const r = MO.M.rout[0] ?? MO.M.rout[1]; if (r != null && S.time > r + 40) break;
  }
  S.dbgHit = null; const BtE = bt.curBattle(), calls = BtE ? (BtE.orders || []).slice(ord0).filter(o => /own call/.test(o.what)).length : 0;
  const lostA = 1 - val(A) / v0[0], lostB = 1 - val(B) / v0[1], rA = MO.M.rout[0] != null, rB = MO.M.rout[1] != null, d = lostA - lostB;
  const win = !rA && (rB || d < -.02), loss = !rB && (rA || d > .02);
  for (const k in dmg) dmg[k] = Math.round(dmg[k]);
  return { t, calls, v0: v0.map(Math.round), left: [Math.round(val(A)), Math.round(val(B))], lostA: +lostA.toFixed(2), lostB: +lostB.toFixed(2), routA: rA, routB: rB, win, loss, dmg: C.dbg ? dmg : undefined, log: C.dbg ? log : undefined };
}"""

async def boot(p):
    b = await launch(p); ctx = await b.new_context(viewport={'width': 960, 'height': 540}); pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto(URL); await pg.wait_for_timeout(500)
    await pg.evaluate("()=>{localStorage.setItem('ir.quality','standard'); localStorage.setItem('ironrain.opts', JSON.stringify({skipTrivial:false}))}"); await pg.reload(); await pg.wait_for_timeout(3500)
    await pg.evaluate("()=>document.querySelector('[data-mode=camp]').click()"); await pg.wait_for_timeout(300)
    await pg.evaluate("()=>document.querySelector('#start').click()"); await pg.wait_for_timeout(5000)
    for _ in range(5):
        if not await pg.evaluate("()=>!document.getElementById('smodal').classList.contains('hide')"): break
        await pg.evaluate("()=>{const e=document.querySelector('#smodal [data-m=ok]')||document.querySelector('#smodal .mbtns .btn'); e&&e.click()}"); await pg.wait_for_timeout(1000)
    await pg.keyboard.press('Enter')
    for _ in range(20):
        await pg.wait_for_timeout(1500)
        if await pg.query_selector('#smodal [data-m=fight]'): break
    for _ in range(3):   # the parley card first (its Open fire also says fight), then the battle screen
        parley = await pg.evaluate("()=>document.getElementById('smodal').className.includes('parley')")
        await pg.evaluate("()=>document.querySelector('#smodal [data-m=fight]').click()")
        if not parley: break
        await pg.wait_for_timeout(2500)
    await pg.wait_for_timeout(6000)
    await pg.evaluate("()=>{const e=document.querySelector('[data-ba=begin]'); e&&e.click()}"); await pg.wait_for_timeout(300)
    return b, pg, errs

async def worker(p, q, out):
    b = pg = None; errs = []
    while True:
        try: mode, seed = q.get_nowait()
        except asyncio.QueueEmpty: break
        for tries in range(3):
            try:
                if pg is None: b, pg, errs = await boot(p)
                r = await pg.evaluate(TRIAL, {'fleet': FLEET, 'mode': mode, 'dbg': os.environ.get('DBG') == '1', 'fire': [c == 't' for c in os.environ['FIRE']] if os.environ.get('FIRE') else None})
            except Exception as e: r = {'error': str(e)[:200]}
            if not (r.get('reboot') or 'error' in r): break
            if b: await b.close()
            b = pg = None
        r.update({'mode': mode, 'seed': seed, 'err': errs[:2]}); errs.clear(); print(json.dumps(r), flush=True); out.append(r)
    if b: await b.close()

async def main():
    modes = [a for a in sys.argv[1:] if a in MODES] or MODES
    q = asyncio.Queue(); out = []
    for m in modes:
        for k in range(SEEDS): q.put_nowait((m, k))
    async with async_playwright() as p:
        await asyncio.gather(*(worker(p, q, out) for _ in range(min(JOBS, q.qsize()))))
    fails = []
    print(f"\n{'mode':8s} {'W-D-L':>7s}  left (player / enemy)   lost (player / enemy)")
    for m in modes:
        R = [r for r in out if r['mode'] == m]; w = sum(1 for r in R if r.get('win')); l = sum(1 for r in R if r.get('loss') or 'error' in r); d = len(R) - w - l
        n = max(1, len(R)); la = sum(r.get('left', [0, 0])[0] for r in R) / n; le = sum(r.get('left', [0, 0])[1] for r in R) / n
        print(f"{m:8s} {w:>2d}-{d}-{l:<2d}  {la:7.0f} / {le:<7.0f}       {sum(r.get('lostA', 1) for r in R) / n:.2f} / {sum(r.get('lostB', 0) for r in R) / n:.2f}")
        share = w / max(1, w + l)
        if not (.35 <= share <= .65): fails.append(f'{m}: the player won {w} of {w + l} decided runs')
        if m != 'advance-d' and any(r.get('calls') for r in R): fails.append(f'{m}: an ability fired by a commander with Discretion off')
        if m == 'advance-d': print(f"           the commanders' own calls: {sum(r.get('calls', 0) for r in R)} in {len(R)} runs")
        bad = [r for r in R if 'error' in r or r['err']]
        if bad: fails.append(f'{m}: errors {[r.get("error") or r["err"] for r in bad][:2]}')
    print('FAIL' if fails else 'PASS', fails); sys.exit(1 if fails else 0)
asyncio.run(main())
