"""The other custom battles (js/scenario.js): a convoy to escort, and waves to hold against.
Checks: the setup screen offers both and shows the waves to come; the escort keeps station, a player's order takes a group off
it and the chip brings it back; raiders hunt the transports; the battle is decided by how many get in; a beaten wave gives a
lull in which hulls and magazines mend, the next is stronger, comes early when called, and the last one won wins the battle.
Usage: python3 tests/scenario.py [folder for screenshots]          (exit 1 on failure)"""
import os, sys, asyncio
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from helm import launch, URL
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
# the battle is stepped by hand, so nothing here depends on the machine's speed
STEP = r"""async ([sec, dt]) => { const S = window.__IR.S, sim = await import('./js/sim.js'), bt = await import('./js/battle.js'); window.__hold(true); for (let t = 0; t < sec && bt.curBattle() && bt.curBattle().endT == null; t += dt * 6) { S.paused = false; S.speed = 1; for (let k = 0; k < 6; k++) sim.update(dt); bt.battleTick(dt * 6); } }"""
SEE = r"""async () => { const S = window.__IR.S, O = (await import('./js/ops.js')).OP, SC = await import('./js/scenario.js'), B = (await import('./js/battle.js')).curBattle(), H = Math.hypot; if (!B) return null;
  const T = O.convoy.filter(s => !s.done && !s.dead), W = t => S.ships.filter(s => s.team === t && !s.dead && !s.def.static && !s.def.fighter && !s.def.shell && !s.convoy), c = L => L.length ? [L.reduce((a, s) => a + s.x, 0) / L.length, L.reduce((a, s) => a + s.y, 0) / L.length] : [0, 0], a = c(T), b = c(W(0));
  return { t: Math.round(S.time), transports: T.length, got: O.got, gap: Math.round(H(a[0] - b[0], a[1] - b[1])), n: [W(0).length, W(1).length], v1: W(1).reduce((q, s) => q + s.def.value, 0), hunting: W(1).filter(s => s.order.t && s.order.t.convoy).length, esc: W(0).filter(s => s.order.esc).length, chips: document.getElementById('bochips') ? document.getElementById('bochips').innerText : '', clock: SC.clock(), end: B.result }; }"""

async def main():
    fails, errs = [], []
    def ok(c, what, got=''):
        print('ok  ' if c else 'FAIL', what, got)
        if not c: fails.append(what)
    async with async_playwright() as p:
        b = await launch(p); pg = await b.new_page(viewport={'width': 1280, 'height': 720}); pg.on('pageerror', lambda e: errs.append(str(e)[:300])); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text[:300]))
        # the page's own frame loop can be held while the test steps the battle
        await pg.add_init_script("(()=>{const r=window.requestAnimationFrame.bind(window); let held=false,q=[]; window.requestAnimationFrame=f=>held?(q.push(f),0):r(f); window.__hold=h=>{held=h; if(!h){const L=q; q=[]; L.forEach(f=>r(f))}}})()")
        async def shot(n):
            if SHOTS: await pg.evaluate("()=>window.__hold(false)"); await pg.wait_for_timeout(1500); await pg.screenshot(path=f'{SHOTS}/{n}.jpg', type='jpeg', quality=90)
        click = lambda sel: pg.evaluate("s=>{const e=document.querySelector(s); if(!e) throw new Error('no '+s); e.click()}", sel)
        step = lambda sec, dt=1 / 20: pg.evaluate(STEP, [sec, dt])
        see = lambda: pg.evaluate(SEE)
        async def fight():
            await click('#start'); await pg.wait_for_function("()=>document.querySelector('[data-ba=begin]')", timeout=60000)
        async def leave():
            await pg.evaluate("()=>window.__hold(false)"); await pg.wait_for_function("()=>document.querySelector('#baar:not(.hide) [data-aar=go]')", timeout=30000); txt = await pg.inner_text('#baar'); await shot('sc-end-' + str(len(txt))); await click('[data-aar=go]'); await pg.wait_for_function("()=>document.querySelector('.cbnote')", timeout=30000); return txt
        await pg.goto(URL); await pg.evaluate("()=>{localStorage.clear(); localStorage.setItem('ir.quality','standard')}"); await pg.reload()
        await pg.wait_for_function("()=>document.querySelector('#facP .fac') && document.querySelector('[data-mode=custom]').onclick", timeout=60000)
        await pg.mouse.move(640, 360); await click('[data-mode=custom]'); ok(await pg.evaluate("()=>document.querySelectorAll('[data-cb=type]').length") == 3, 'three kinds of battle')
        # ---- the convoy
        await click('[data-cb=type][data-v=convoy]'); await click('[data-cb=transports][data-v="4"]'); await shot('sc-convoy-setup')
        await fight(); await shot('sc-convoy-deploy'); ok(await pg.evaluate("()=>document.querySelectorAll('#bobj [data-ap]').length") == 3, 'three ways to place the escort')
        for k in ('van', 'flank', 'close'): await click(f'#bobj [data-ap={k}]')
        w = await see(); ok(w['transports'] == 4 and w['gap'] < 6000, 'four transports, and the escort beside them', w['gap'])
        await click('[data-ba=begin]'); await pg.wait_for_timeout(400); await step(60, 1 / 15)
        w = await see(); ok(w['gap'] < 9000 and w['esc'] >= 1, 'the escort keeps station', (w['gap'], w['esc'])); ok(w['hunting'] >= 3, 'raiders go for the transports', w['hunting']); await shot('sc-convoy')
        await pg.evaluate("async()=>{const S=window.__IR.S,sim=await import('./js/sim.js'); for(const g of sim.groupList()) if(g.flag.team===0) sim.groupOrder(g,'move',g.flag.x+9e3,g.flag.y)}"); await step(3)
        w = await see(); ok(w['esc'] == 0 and 'Return to the convoy' in w['chips'], 'an order takes them off it', w['chips']); await click('[data-ba=escort]'); await step(2); w = await see(); ok(w['esc'] >= 1, 'the chip brings them back', w['esc'])
        await step(60); await shot('sc-convoy-fight')
        await pg.evaluate("()=>{for(const s of window.__IR.S.ships) if(s.team===1) {s.dead=true; s.hp=0}}"); await step(3); w = await see(); ok(w['end'] and not w['end']['attWin'], 'raiders gone: the convoy is in', w['end'])
        txt = await leave(); ok('transports got in' in txt, 'the report counts the transports'); ok('Victory' in await pg.inner_text('.cbnote') and 'transports got in' in await pg.inner_text('.cbnote'), 'and so does the setup screen', await pg.inner_text('.cbnote'))
        await fight(); await click('[data-ba=begin]'); await pg.wait_for_timeout(300); await pg.evaluate("async()=>{let n=0; for(const s of (await import('./js/ops.js')).OP.convoy) if(n++<3) {s.dead=true; s.hp=0}}"); await step(3); w = await see(); ok(w['end'] and w['end']['attWin'], 'three of four transports lost: the battle is lost', w['end']); await leave()
        # ---- the waves
        await click('[data-cb=type][data-v=waves]'); await click('[data-cb=waves][data-v="3"]'); await click('[data-cb=open][data-v=patrol]')
        vals = await pg.evaluate("()=>[...document.querySelectorAll('.cbwv b')].map(e=>+e.textContent.replace(/,/g,''))"); ok(len(vals) == 3 and vals[0] < vals[1] < vals[2], 'the waves to come, each stronger', vals); await shot('sc-waves-setup')
        await fight(); await shot('sc-waves-deploy'); await click('[data-ba=begin]'); await pg.wait_for_timeout(300)
        kill = "()=>{for(const s of window.__IR.S.ships) if(s.team===1) {s.dead=true; s.hp=0}}"
        await pg.evaluate("()=>{for(const s of window.__IR.S.ships) if(s.team===0&&s.weapons.length) {s.hp=s.def.hp*.4; for(const w of s.weapons) w.ammo=0}}"); await pg.evaluate(kill); await step(1); before = await pg.evaluate("()=>window.__IR.S.ships.filter(s=>s.team===0).reduce((a,s)=>a+s.hp/s.def.hp,0)")
        w = await see(); ok(w['end'] is None and 'beaten' in w['chips'] and 'call it now' in w['chips'], 'a lull after the first wave', w['chips']); await step(20); await shot('sc-lull')
        r = await pg.evaluate("()=>{const L=window.__IR.S.ships.filter(s=>s.team===0&&s.weapons.length); return [L.reduce((a,s)=>a+s.hp/s.def.hp,0), Math.min(...L.map(s=>s.weapons.filter(w=>!w.def.nuke&&w.mag>1)[0]).filter(Boolean).map(w=>w.ammo/w.mag))]}"); ok(r[0] > before and r[1] > .2, 'hulls and magazines mend in it', r)
        await click('[data-ba=wave]'); await step(2); w = await see(); ok(w['n'][1] >= 4 and 'Wave 2 of 3' in w['chips'], 'the next wave comes when called', (w['n'], w['v1'], w['chips'])); v2 = w['v1']; await shot('sc-wave2'); await step(90, 1 / 15); w = await see(); ok(w['end'] is None, 'and it comes on', w['clock']); await shot('sc-wave2-fight')
        await pg.evaluate(kill); await step(45); w = await see(); ok(w['v1'] > v2 and 'Wave 3 of 3' in w['chips'], 'the third comes by itself, stronger', (w['v1'], v2))
        await pg.evaluate(kill); await step(2); w = await see(); ok(w['end'] and not w['end']['attWin'], 'the last wave beaten wins it', w['end']); txt = await leave(); ok('All 3 waves beaten' in txt, 'the report says so')
        await click('[data-cb=waves][data-v="0"]'); await fight(); await click('[data-ba=begin]'); await pg.wait_for_timeout(300); await pg.evaluate(kill); await step(45); await pg.evaluate("()=>{for(const s of window.__IR.S.ships) if(s.team===0) {s.dead=true; s.hp=0}}"); await step(3); w = await see(); ok(w['end'] and w['end']['attWin'], 'without a last wave it ends when the line falls', w['end']); await leave(); ok('1 wave beaten' in await pg.inner_text('.cbnote'), 'and the count stands', await pg.inner_text('.cbnote'))
        await click('[data-cb=type][data-v=fleet]'); await fight(); await pg.wait_for_timeout(500); ok(await pg.evaluate("async()=>!(await import('./js/scenario.js')).on()"), 'a plain fleet battle is as it was')
        await b.close()
    ok(not errs, 'no errors', errs[:4]); print('FAIL' if fails else 'PASS', fails); sys.exit(1 if fails else 0)
asyncio.run(main())
