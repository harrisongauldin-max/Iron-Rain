"""The fleet view: it stands low behind our line once the battle begins, every click still lands where it is seen, the arrows
move the view the way they point, V and the Graphics menu bring the high map back, and the order bar keeps its buttons.
Usage: python3 tests/fleetview.py [folder for screenshots]          (exit 1 on failure)"""
import os, sys, asyncio
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from helm import launch, URL
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
VIEW = """async () => { const S = window.__IR.S, c = await import('./js/cam.js'), mean = t => { const L = S.ships.filter(s => s.team === t && !s.dead && !s.def.static && !s.def.fighter && !s.def.shell); return c.project(L.reduce((a, s) => a + s.x, 0) / L.length, L.reduce((a, s) => a + s.y, 0) / L.length); };
  return { el: Math.round(c.ELEV * 1800 / Math.PI) / 10, az: c.AZ, want: S.calmAz, calm: !!S.calm, z: S.cam.z, us: mean(0), them: mean(1) }; }"""
SETTLED = """async want => { const S = window.__IR.S, c = await import('./js/cam.js'), t = want === 'high' ? c.ELEV0 : c.calmEl(S.cam.z); return !S.follow && !!S.calm === (want !== 'high') && Math.abs(c.ELEV - t) < .01; }"""

async def main():
    fails, errs = [], []
    def ok(c, what, got=''):
        print('ok  ' if c else 'FAIL', what, got)
        if not c: fails.append(what)
    async with async_playwright() as p:
        b = await launch(p); pg = await b.new_page(viewport={'width': 1280, 'height': 720}); pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
        shot = lambda n: pg.screenshot(path=f'{SHOTS}/{n}.jpg', type='jpeg', quality=90) if SHOTS else asyncio.sleep(0)
        async def settled(want): await pg.wait_for_function(SETTLED, arg=want, timeout=60000); return await pg.evaluate(VIEW)
        await pg.goto(URL); await pg.evaluate("()=>{localStorage.clear(); localStorage.setItem('ir.quality','standard')}"); await pg.reload()
        await pg.wait_for_function("()=>document.querySelector('#facP .fac') && document.querySelector('[data-mode=custom]').onclick", timeout=60000)
        await pg.mouse.move(640, 400); await pg.evaluate("()=>document.querySelector('[data-mode=custom]').click()"); await pg.evaluate("()=>document.querySelector('#start').click()")
        await pg.wait_for_function("()=>document.querySelector('[data-ba=begin]')", timeout=60000)
        ok(not (await pg.evaluate(VIEW))['calm'], 'ships are still set out on the high map')
        await pg.evaluate("()=>document.querySelector('[data-ba=begin]').click()"); v = await settled('low'); await shot('fv-begin')
        ok(v['them'][1] < v['us'][1] - 20 and abs(v['them'][0] - v['us'][0]) < 60, 'the enemy is straight ahead, up the screen', [v['us'][:2], v['them'][:2]])
        ok(all(0 < q[0] < 1280 and 60 < q[1] < 640 for q in (v['us'], v['them'])), 'both fleets are in the frame')
        await pg.evaluate("()=>{const S=window.__IR.S, s=S.ships.find(s=>s.team===0&&s.def.cmd&&!s.def.static); S.speed=.0001; S.cam.x=s.x; S.cam.y=s.y; S.cam.z=.12; window.__s=s}"); v = await settled('low'); await shot('fv-close')
        ok(18 < v['el'] < 24, 'close in, the view is low', v['el'])
        far = await pg.evaluate("async()=>{const c=await import('./js/cam.js'),S=window.__IR.S; let w=0; for(const [x,y] of [[640,360],[40,700],[1240,60],[640,5]]){const [a,b]=c.toWorld(x,y),q=c.project(a,b); w=Math.max(w,Math.hypot(q[0]-x,q[1]-y))} return w}")
        ok(far < 1, 'a click anywhere is a point on the field, up to the top edge', round(far, 3))
        d = await pg.evaluate("async()=>{const c=await import('./js/cam.js'),I=await import('./js/input.js'),S=window.__IR.S,x=S.cam.x,y=S.cam.y; dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp'})); I.camUpdate(.02); dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowUp'})); const q=c.project(x,y); return [q[0]-640,q[1]-360]}")
        ok(abs(d[0]) < 2 and d[1] > 2, 'the up arrow moves the view up the screen', [round(q, 1) for q in d])
        await pg.evaluate("()=>{const S=window.__IR.S; S.cam.x=window.__s.x; S.cam.y=window.__s.y}"); await pg.wait_for_timeout(600)
        q = await pg.evaluate("async()=>(await import('./js/cam.js')).project(window.__s.x,window.__s.y)"); await pg.mouse.click(q[0], q[1]); await pg.wait_for_timeout(500)
        ok(await pg.evaluate("()=>window.__IR.S.selection.includes(window.__s)"), 'clicking the flagship selects her')
        await pg.evaluate("()=>{const S=window.__IR.S; S.selection=[]; S.inspect=null}"); await pg.wait_for_timeout(1200)
        w = await pg.evaluate("()=>{const r=document.querySelector('#bcmd .bunfold').getBoundingClientRect(); return [r.width,r.height]}")
        ok(w[0] > 30 and w[1] > 10, 'with nothing selected the order bar keeps its buttons', w)
        await pg.keyboard.press('v'); v = await settled('high'); ok(abs(v['az']) < .02, 'V brings back the high map, north up'); await shot('fv-high')
        await pg.keyboard.press('v'); await settled('low')
        await pg.evaluate("async()=>(await import('./js/gfx.js')).setGx('view','high')"); await settled('high'); ok(True, 'the Graphics menu keeps the high map')
        await b.close()
    ok(not errs, 'no page errors', errs[:3]); print('FAILED' if fails else 'PASSED', len(fails)); sys.exit(1 if fails else 0)
asyncio.run(main())
