"""Damage where ships are hit: a blow on one flank silences the gun it lands on and no other, a wrecked drive leaves her
adrift on her way, repairs bring a mount back, and the helm draws it.
Usage: python3 tests/damage.py [folder for screenshots]          (exit 1 on failure)"""
import os, sys, asyncio
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from helm import fight, launch
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
RULES = r"""async () => { const S = window.__IR.S, sim = await import('./js/sim.js'), keep = [S.ships, S.shots, S.missiles, S.aiHook], o = {}; S.aiHook = null; S.ships = []; S.shots = []; S.missiles = [];
  const mk = (t, x) => { const s = sim.makeShip(t, 0, 2e7 + x, 2e7, 0); s.vis = [true, true, false]; s.sh = s.shP = s.shS = 0; s.shDown = S.time; return s; }, d = mk('destroyer', 0), R = d.def.vr0, rack = d.weapons.find(w => w.def.kind === 'missile' && w.oy > 0 && !w.def.emp), hp = d.def.hp;
  for (let i = 0; i < 40 && !d.weapons.some(w => w.out); i++) { d.hp = hp; d.crew = d.def.crew; sim.damage(d, 60, 1, d.x + rack.ox * R, d.y + R, 'missile', null); }
  const lost = d.weapons.filter(w => w.out); o.lost = lost.map(w => [w.def.name, w.oy]); o.port = d.weapons.filter(w => w.oy < 0).every(w => !w.out && w.dm === 0);
  const foe = sim.makeShip('destroyer', 1, d.x, d.y + 3000, 0); foe.vis = [true, true, false]; foe.weapons.forEach(w => w.ammo = 0); const am = d.weapons.map(w => w.ammo); for (const w of d.weapons) w.cd = 0; for (let i = 0; i < 300; i++) { foe.hp = foe.def.hp; sim.update(1 / 60); }
  o.silent = d.weapons.every((w, i) => !w.out || w.ammo === am[i]); o.others = d.weapons.some((w, i) => !w.out && w.ammo < am[i]); S.ships = [d]; S.shots = []; S.missiles = [];
  for (let i = 0; i < 60 * 100; i++) sim.update(1 / 60); o.mended = d.weapons.every(w => !w.out);
  S.ships = []; const e = mk('destroyer', 9e4); e.vx = 200; e.order = { type: 'move', x: e.x - 9e4, y: e.y }; for (let i = 0; i < 60 && !(e.driftT > S.time); i++) { e.hp = hp; e.crew = e.def.crew; sim.damage(e, 40, 1, e.x - R, e.y, 'missile', null); }
  e.hp = hp; e.vx = 200; e.vy = 0; const g = [e.x, e.y]; for (let i = 0; i < 240; i++) sim.update(1 / 60); o.eng = e.sub.eng; o.v = Math.hypot(e.vx, e.vy); for (let i = 0; i < 60 * 14; i++) sim.update(1 / 60); o.later = e.vx;
  [S.ships, S.shots, S.missiles, S.aiHook] = keep; return o; }"""
SET = r"""async () => { const S = window.__IR.S, T = await import('./js/tactics.js'), sim = await import('./js/sim.js'); T.ffStop(); T.T.ffOff = true; S.speed = 0; S.aiHook = null; S.missiles = []; S.shots = [];
  const big = t => S.ships.filter(o => o.team === t && !o.dead && !o.ally && !o.def.static && o.sub).sort((a, b) => b.r - a.r), s = big(0).find(o => o.def.cmd && o.r < 80) || big(0)[0], e = big(1)[0]; window.__SHIP = s; window.__FOE = e;
  S.ships = [s, e]; e.x = s.x + 700; e.y = s.y - 60; e.vx = e.vy = s.vx = s.vy = 0; s.a = 0; e.a = 2.2; e.vis = [true, true, false]; e.seen = true; S.selection = [s];
  const hurt = (o, sd, n) => { const R = o.def.vr0, c = Math.cos(o.a), k = Math.sin(o.a); for (let i = 0; i < n; i++) { const lx = -.7 + 1.2 * (i % 5) / 4; o.sh = o.shP = o.shS = 0; o.hp = o.def.hp; o.crew = o.def.crew; sim.damage(o, o.def.hp * .05, 1 - o.team, o.x + (lx * c - sd * k) * R, o.y + (lx * k + sd * c) * R, 'missile', null); } o.hp = o.def.hp * .7; };
  window.__HURT = hurt; for (const o of [s, e]) o.shD0 = 1; (await import('./js/interp.js')).snap(); return [s.def.name, e.def.name]; }"""

async def main():
    fails, errs = [], []
    def ok(c, what, got=''):
        print('ok  ' if c else 'FAIL', what, got)
        if not c: fails.append(what)
    async with async_playwright() as p:
        b = await launch(p); pg = await b.new_page(viewport={'width': 960, 'height': 540}); pg.on('pageerror', lambda e: errs.append(str(e)[:300])); await fight(pg)
        shot = lambda n: pg.screenshot(path=f'{SHOTS}/{n}.jpg', type='jpeg', quality=90) if SHOTS else asyncio.sleep(0)
        r = await pg.evaluate(RULES); ok(len(r['lost']) == 1 and r['lost'][0][1] > 0 and r['port'], 'a blow to starboard takes a starboard gun, and no port one', r['lost'])
        ok(r['silent'] and r['others'], 'that gun is silent, the others fire'); ok(r['mended'], 'damage control brings it back')
        ok(r['eng'] <= .05 and abs(r['v'] - 200) < 12, 'a wrecked drive: she drifts on her way', round(r['v'])); ok(r['later'] < 195, 'and gets some of it back', round(r['later']))
        print(await pg.evaluate(SET)); await pg.mouse.move(480, 270); await pg.keyboard.press('z'); await pg.wait_for_timeout(2500); await shot('dmg-whole')
        await pg.evaluate("()=>{const s=window.__SHIP,e=window.__FOE; window.__HURT(s,1,9); window.__HURT(e,-1,14); e.seen=true; const S=window.__IR.S; s.sub.eng=.45; s.engSd=1; e.driftT=S.time+9; e.sub.eng=0}"); await pg.wait_for_timeout(2500); await shot('dmg-hurt')
        n = await pg.evaluate("()=>[document.querySelectorAll('#conn .cdmg .x').length, document.querySelectorAll('#conn .tdmg .x').length, window.__SHIP.weapons.filter(w=>w.out).length]"); ok(n[0] > 0 and n[1] > 0 and n[2] > 0, 'the helm draws what is shot away, hers and the target\'s', n)
        await b.close()
    ok(not errs, 'no page errors', errs[:3]); print('FAIL' if fails else 'PASS', fails); sys.exit(1 if fails else 0)
asyncio.run(main())
