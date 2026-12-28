"""The passage between the campaign map and a battle (js/passage.js): the world where the fleets meet stays put on the screen,
the same size and with the same face, when the battle takes over from the map and when the map takes over again; the view ends
on the opening shot and, after the battle, where the map was; Begin and a key press cut it short; it can be turned off.
Usage: python3 tests/passage.py [folder for screenshots]          (exit 1 on failure)"""
import os, sys, asyncio
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from helm import launch, URL
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
# every frame drawn: which view drew it, and where it put the world, how big, its turn, and the nearest stars
LOG = r"""async world => { const S = window.__IR.S, so = await import('./js/solar.js'), c = await import('./js/cam.js'), R = window.__R; window.__L = []; const T = Math.PI * 2;
  const f = () => { requestAnimationFrame(f); if (S.gameState !== 'strat' && S.gameState !== 'play') return; const map = !!S.orrery, p = map ? S.orrery.pos[world] : so.bodyOf(world), v = R.bodyVis.find(v => v.b.id === world), q = c.project(p.x, p.y), u = R.bgMesh.material.uniforms.o01.value;
    window.__L.push({ map, t: performance.now(), x: q[0], y: q[1], r: p.r * q[2], rot: v.mesh.rotation.y, cl: v.clouds ? v.clouds.rotation.y : 0, sx: u.x, sy: u.y, z: S.cam.z, pass: document.body.classList.contains('passage') }); }; f(); }"""
def swap(L, to_map):
    i = next(i for i in range(1, len(L)) if L[i]['map'] == to_map and L[i - 1]['map'] != to_map); return L[i - 1], L[i]

async def main():
    fails, errs = [], []
    def ok(c, what, got=''):
        print('ok  ' if c else 'FAIL', what, got)
        if not c: fails.append(what)
    def same(a, b, what):
        d = [round(abs(a[k] - b[k]), 2) for k in ('x', 'y')] + [round(abs(b['r'] / a['r'] - 1), 3)]; ok(d[0] < 6 and d[1] < 6 and d[2] < .04, what + ': the world does not move or change size', d + [round(a['r'])])
        t = [round(abs(a[k] - b[k]), 3) for k in ('rot', 'cl')]; ok(max(t) < .05, what + ': it keeps its face and its clouds', t)
        s = [min(abs(a[k] - b[k]) % 1024, 1024 - abs(a[k] - b[k]) % 1024) for k in ('sx', 'sy')]; ok(max(s) < 40, what + ': the stars carry on from where they were', [round(q, 1) for q in s])
    async with async_playwright() as p:
        b = await launch(p); pg = await b.new_page(viewport={'width': 960, 'height': 540}); pg.on('pageerror', lambda e: errs.append(str(e)[:300])); pg.on('console', lambda m: errs.append(m.text[:300]) if m.type == 'error' else None)
        n = [0]
        async def film(until, name, limit=90):
            for _ in range(limit * 2):
                if SHOTS: n[0] += 1; await pg.screenshot(path=f'{SHOTS}/{name}-{n[0]:03d}.jpg', type='jpeg', quality=85)
                else: await pg.wait_for_timeout(500)
                if await pg.evaluate(until): return True
            return False
        async def to_prompt():
            await pg.keyboard.press('Enter')
            for _ in range(6):
                await pg.wait_for_selector('#smodal:not(.hide) [data-m=fight]', state='attached', timeout=40000)
                if not await pg.evaluate("()=>document.getElementById('smodal').className.includes('parley')"): return
                await pg.evaluate("()=>document.querySelector('#smodal [data-m=fight]').click()"); await pg.wait_for_function("()=>!document.getElementById('smodal').className.includes('parley')", timeout=60000)
        await pg.goto(URL); await pg.evaluate("()=>{localStorage.clear(); localStorage.setItem('ir.quality','standard'); localStorage.setItem('ironrain.opts', JSON.stringify({skipTrivial:false}))}"); await pg.reload()
        await pg.wait_for_function("()=>document.querySelector('#facP .fac') && document.querySelector('[data-mode=camp]').onclick", timeout=60000)
        await pg.evaluate("()=>{window.__IR.S.flyAlways=true; document.querySelector('[data-mode=camp]').click(); document.querySelector('#start').click()}")
        await pg.wait_for_selector('#smodal:not(.hide) .btn', state='attached', timeout=60000)
        for _ in range(8): # the briefing, and whatever follows it
            if not await pg.evaluate("()=>{const m=document.getElementById('smodal'); if(m.classList.contains('hide')) return false; (m.querySelector('[data-m=ok]')||m.querySelector('.btn')).click(); return true}"): break
            await pg.wait_for_timeout(700)
        await to_prompt(); await pg.wait_for_timeout(1500); await pg.evaluate(LOG, 'mercury'); cam0 = await pg.evaluate("()=>({...window.__IR.S.cam})")
        await pg.evaluate("()=>{ window.__T0=performance.now(); document.querySelector('#smodal [data-m=fight]').click() }")
        ok(await film("()=>window.__IR.S.mode==='battle' && !document.body.classList.contains('passage')", 'in'), 'the view arrives')
        L = await pg.evaluate("()=>window.__L"); a, c = swap(L, False); same(a, c, 'map to battle')
        D = [q for q in L if q['map'] and q['pass']]; ok(len(D) > 3 and all(D[i + 1]['r'] >= D[i]['r'] * .999 for i in range(len(D) - 1)), 'the map closes on the world the whole way', [len(D), round(D[0]['r']), round(D[-1]['r'])])
        ok(max(c['r'] / 1, 0) > 100, 'the change comes with the world large on the screen', round(c['r'])); print('    longest frame', round(max(L[i + 1]['t'] - L[i]['t'] for i in range(len(L) - 1))), 'ms; at the change', round(c['t'] - a['t']), 'ms')
        s = await pg.evaluate("async()=>{const S=window.__IR.S,c=await import('./js/cam.js'),f=S.follow; return {f:!!(f&&f.shot),off:f?Math.hypot(S.cam.x-f.x,S.cam.y-f.y)*S.cam.z:null,el:Math.abs(c.ELEV-f.shot.el),fov:Math.abs(c.FOV-f.shot.fov),fly:!!S.fly,ov:document.getElementById('ov').style.opacity,paused:S.paused,dep:!!document.querySelector('[data-ba=begin]')}}")
        ok(s['f'] and s['off'] < 2 and s['el'] < .01 and s['fov'] < .1 and not s['fly'] and s['ov'] == '' and s['paused'] and s['dep'], 'it ends on the opening shot, paused, with every panel back', s)
        await pg.evaluate("()=>document.querySelector('[data-ba=begin]').click()"); await pg.wait_for_timeout(2500)
        # the battle is called, and the report closed: back to the map
        await pg.evaluate("async()=>{const B=(await import('./js/battle.js')).curBattle(); window.__L.length=0; B.result={attWin:true}; B.aarShown=true; B.endT=.05}")
        ok(await film("()=>window.__IR.S.gameState==='strat' && !document.body.classList.contains('passage')", 'out'), 'the view comes back to the map')
        L = await pg.evaluate("()=>window.__L"); a, c = swap(L, True); same(a, c, 'battle to map')
        cam1 = await pg.evaluate("()=>({...window.__IR.S.cam, fly: !!window.__IR.S.fly})"); ok(abs(cam1['z'] / cam0['z'] - 1) < .01 and not cam1['fly'], 'the map is where it was', [cam0['z'], cam1['z']])
        ok(await pg.wait_for_selector('#smodal:not(.hide) .btn', state='attached', timeout=60000) is not None, 'the result is shown over the map')
        # the same steps again on their own: a key press cuts it short; a cut goes straight there
        r = await pg.evaluate("""async()=>{const S=window.__IR.S, Z=await import('./js/passage.js'), k={...S.cam}, at={x:S.orrery.pos.earth.x,y:S.orrery.pos.earth.y,r:S.orrery.pos.earth.r};
          const p=Z.toBattle(at); dispatchEvent(new KeyboardEvent('keydown',{key:' '})); const t=performance.now(); await p; const skipT=performance.now()-t, there=Math.abs(S.cam.x-at.x)<1; Z.abort(); Object.assign(S.cam,k);
          S.flyAlways=false; S.gx.zoom=false; await Z.toBattle(at); const cut=!Z.flying()&&S.cam.x===k.x&&!document.body.classList.contains('passage'); await Z.toMap(at); return {there,skipT,cut}}""")
        ok(r['there'] and r['cut'], 'Space skips it, and the Graphics menu can turn it off', r)
        await b.close()
    ok(not errs, 'no page errors', errs[:4]); print('FAILED' if fails else 'PASSED', len(fails)); sys.exit(1 if fails else 0)
if __name__ == "__main__": asyncio.run(main())
