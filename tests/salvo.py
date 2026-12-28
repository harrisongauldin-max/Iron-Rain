"""The missile fight (js/salvo.js): are the forecasts true, and does the helm show them?
Checks: the forecast of a salvo agrees with what the sim then does to it, alone and with escorts; escorts close by save
hits; the incoming line and its result; the line for her own racks, T, and its result; F closes the group up and opens it out.
Usage: python3 tests/salvo.py [folder for screenshots]          (exit 1 on failure)
PART=truth or PART=helm runs one half."""
import os, sys, asyncio
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from helm import fight, launch
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None

# salvos of 16 at a destroyer in open space: hits forecast when the last missile is away, and hits in the sim
TRUE = r"""async ([esc, gap, reps, way]) => { const S = window.__IR.S, sim = await import('./js/sim.js'), bt = await import('./js/battle.js'), SV = await import('./js/salvo.js'), keep = [S.ships, S.missiles, S.shots, S.aiHook, S.speed];
  S.speed = 0; S.aiHook = null; let fh = 0, ah = 0, n = 16;
  for (let r = 0; r < reps; r++) { S.ships = []; S.missiles = []; S.shots = []; const X = 2e7, Y = 2e7, mk = (t, x, y) => { const s = sim.makeShip(t, 0, x, y, r * 1.3); s.vis = [true, true, false]; return s; }, s = mk('destroyer', X, Y);
    for (let k = 0; k < esc; k++) mk('frigate', X + Math.cos(k * 3.14) * gap, Y + Math.sin(k * 3.14) * gap);
    if (way) { s.vx = 300 * Math.cos(s.a); s.vy = 300 * Math.sin(s.a); s.order = { type: 'move', x: X + 9e4 * Math.cos(s.a), y: Y + 9e4 * Math.sin(s.a) }; }
    const th = r * 2.1, src = { team: 1, dead: true, def: s.def }; let q = 0, F = null, all = [];
    for (let t = 0; t < 26; t += 1 / 60) { while (q < n && t >= Math.floor(q / 2) * .16) { const w = q % 2 ? 1 : -1, a = th + Math.PI + w * Math.PI / 2 + (Math.random() - .5) * .6, m = { x: X + Math.cos(th) * 6000, y: Y + Math.sin(th) * 6000, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, a, team: 1, src, t: s, tp: null, fuel: 12, life: 16, hp: 7, dmg: 75, emp: false, nuke: false, breach: false, dead: false, arm: .35, trailT: 0 }; S.missiles.push(m); all.push(m); q++; }
      sim.update(1 / 60); SV.tick(); const B = bt.curBattle(); if (B) { B.endT = null; B.result = null; B.diseng = null; }
      if (!F && q >= n) F = SV.forecastNow(s, S.missiles.map(m => ({ ...m, own: true, wait: 0 })), 6); if (q >= n && !S.missiles.length) break; }
    fh += F.hits; ah += all.filter(m => m.struck === s).length; }
  [S.ships, S.missiles, S.shots, S.aiHook, S.speed] = keep; return [+(fh / reps).toFixed(1), +(ah / reps).toFixed(1)]; }"""
# her ship set down 9,000 km from the foe with nobody else shooting; the page's clock stopped, stepped by hand
SET = r"""async () => { const S = window.__IR.S, T = await import('./js/tactics.js'), sim = await import('./js/sim.js'); T.ffStop(); T.T.ffOff = true; S.speed = 0; S.aiHook = null;
  const rack = s => s.weapons.some(w => w.def.kind === 'missile' && !w.def.emp && !w.def.manual && !w.def.breach), s = S.ships.filter(s => s.team === 0 && !s.dead && !s.ally && !s.def.static && s.sub && rack(s)).sort((a, b) => a.r - b.r)[0], e = S.ships.filter(o => o.team === 1 && !o.dead && !o.def.static && !o.def.fighter && o.sub).sort((a, b) => b.r - a.r)[0];
  S.missiles = []; S.shots = []; window.__SHIP = s; window.__FOE = e; S.ships = S.ships.filter(o => o === s || o === e || (s.group && o.group === s.group) || o.def.static && o.team === 0);
  e.x = s.x + 9000; e.y = s.y; e.vx = e.vy = s.vx = s.vy = 0; s.a = 0; e.vis = [true, true, false]; for (const w of e.weapons) if (!w.def.pd) w.ammo = 0; s.hp = s.def.hp; s.emp = 0; let k = 0; for (const o of S.ships) if (o !== s && o !== e && !o.def.static) { o.x = s.x - 5000; o.y = s.y + 6000 + 400 * k++; o.vx = o.vy = 0; sim.setIdle(o); } S.selection = [s]; (await import('./js/interp.js')).snap(); return [s.def.name, e.def.name, s.group ? s.group.members.length : 0]; }"""
THROW = r"""n => { const S = window.__IR.S, s = window.__SHIP, e = window.__FOE; for (let q = 0; q < n; q++) { const a = q % 2 ? 1.57 : -1.57; S.missiles.push({ x: s.x + 6000 + (q >> 1) * 60, y: s.y + (q % 2 ? 40 : -40), vx: -600, vy: Math.sin(a) * 60, a: Math.PI, team: 1, src: e, t: s, tp: null, fuel: 12, life: 16, hp: 7, dmg: 75, emp: false, nuke: false, breach: false, dead: false, arm: 0, trailT: 0 }); } }"""
STEP = r"""async n => { const S = window.__IR.S, sim = await import('./js/sim.js'), bt = await import('./js/battle.js'); for (let k = 0; k < n; k++) { sim.update(1 / 60); const e = window.__FOE; e.vis = [true, true, false]; const B = bt.curBattle(); if (B) { B.endT = null; B.result = null; } } (await import('./js/interp.js')).snap(); }"""
TXT = "q=>{const e=document.querySelector('#conn '+q); return e&&e.classList.contains('on')?e.innerText.replace(/\\s+/g,' '):''}"

async def main():
    fails, errs = [], []
    def ok(c, what, got=''):
        print('ok  ' if c else 'FAIL', what, got)
        if not c: fails.append(what)
    async def truth(p):
        b = await launch(p); pg = await b.new_page(viewport={'width': 640, 'height': 360}); pg.on('pageerror', lambda e: errs.append(str(e)[:300])); await fight(pg)
        a = await pg.evaluate(TRUE, [0, 0, 6]); c = await pg.evaluate(TRUE, [2, 300, 6]); m = await pg.evaluate(TRUE, [0, 0, 6, True])
        side = await pg.evaluate("async()=>{const S=window.__IR.S, sim=await import('./js/sim.js'), k=[S.ships,S.missiles], s=sim.makeShip('destroyer',0,2e7,2e7,0); S.ships=[s]; const o=[1,-1].map(d=>{S.missiles=[1,2,3,4].map(i=>({x:s.x+i*50,y:s.y+d*3000,t:s,team:1})); return sim.threatSide(s)}); [S.ships,S.missiles]=k; return o}")
        await b.close(); ok(abs(m[0] - m[1]) <= 3, 'one under way', m); ok(side == [1, -1], 'a brace meets the side the salvo comes from', side)
        ok(abs(a[0] - a[1]) <= 3, 'a lone destroyer: hits forecast, hits taken', a); ok(abs(c[0] - c[1]) <= 3, 'with two frigates close by', c); ok(c[0] < a[0] - 2, 'closing up saves hits', (a[0], c[0]))
    async def helm(p):
        b = await launch(p); pg = await b.new_page(viewport={'width': 960, 'height': 540}); pg.on('pageerror', lambda e: errs.append(str(e)[:300])); await fight(pg)
        shot = lambda n: pg.screenshot(path=f'{SHOTS}/{n}.jpg', type='jpeg', quality=88) if SHOTS else asyncio.sleep(0)
        async def text(q, has, t=20000):
            try: await pg.wait_for_function(f"([q,h])=>{{const e=document.querySelector('#conn '+q); return e&&e.classList.contains('on')&&e.innerText.includes(h)}}", arg=[q, has], timeout=t)
            except Exception: pass
            return await pg.evaluate(TXT, q)
        async def play(q, has): # on in two-second steps until the line shows
            for _ in range(14):
                await pg.evaluate(STEP, 120); t = await text(q, has, 500)
                if has in t: return t
            return t
        print(await pg.evaluate(SET)); await pg.mouse.move(480, 270); await pg.keyboard.press('z'); await pg.wait_for_timeout(500)
        await pg.evaluate("()=>{for(const w of window.__SHIP.weapons) if(w.def.kind==='missile'){w.cd=0;w.salvo=0}}")
        t = await text('.cown', 'shot down ='); ok('shot down =' in t and 'T' in t, 'what her own racks would do', t); await pg.wait_for_timeout(1200); await shot('salvo-own')
        await pg.keyboard.press('t'); await pg.evaluate(STEP, 60); await pg.wait_for_timeout(600)
        t = await play('.cown', 'Our '); ok('Our ' in t, 'and what her salvo did', t); await shot('salvo-own-after')
        await pg.evaluate("()=>{const s=window.__SHIP, c=window.__IR.S.conn; c.thr=1; s.vx=300*Math.cos(s.a); s.vy=300*Math.sin(s.a)}"); await pg.evaluate(STEP, 30); await pg.wait_for_timeout(300) # under way: small ships that stand still are circled and mostly missed
        await pg.evaluate(THROW, 14); t = await text('.cwarn', 'shot down ='); ok('14 missiles' in t and 'hit' in t, 'the salvo coming in', t); await pg.wait_for_timeout(1500); await shot('salvo-in')
        t = await play('.cwarn', '14 missiles:'); ok('14 missiles:' in t, 'and how it ended', t); await shot('salvo-in-after')
        f = "()=>{const g=window.__SHIP.group; return g&&g.members.length>1?[g.formation,g.stance]:null}"; f0 = await pg.evaluate(f)
        if f0: await pg.keyboard.press('f'); f1 = await pg.evaluate(f); await pg.keyboard.press('f'); f2 = await pg.evaluate(f); ok(f1 == ['screen', 'defensive'] and f2 == f0, 'F closes the group up, and opens it out', (f0, f1, f2))
        await b.close()
    async with async_playwright() as p: await asyncio.gather(*(f(p) for n, f in (('truth', truth), ('helm', helm)) if os.environ.get('PART', n) == n))
    ok(not errs, 'no page errors', errs[:3]); print('FAIL' if fails else 'PASS', fails); sys.exit(1 if fails else 0)
asyncio.run(main())
