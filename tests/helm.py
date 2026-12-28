"""Taking the helm (js/helm.js): in the first battle of a campaign, fly one ship by hand and give her back.
Checks: Z takes the selected ship; W opens the drive and she gathers way; the pointer turns her; R turns her over; her guns
hold until the trigger and then fire at the target; Z gives her back to her orders and the fleet view.
Usage: python3 tests/helm.py [folder for screenshots]          (exit 1 on failure)"""
import os, sys, json, asyncio
from playwright.async_api import async_playwright
URL = os.environ.get('IR_URL', 'http://127.0.0.1:8773/index.html')
CHROME = os.environ.get('IR_CHROME', '/usr/bin/google-chrome')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
def launch(p): return p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS) if os.path.exists(CHROME) else p.chromium.launch(headless=True, args=ARGS)

async def fight(pg):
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
    for _ in range(3):
        parley = await pg.evaluate("()=>document.getElementById('smodal').className.includes('parley')")
        await pg.evaluate("()=>document.querySelector('#smodal [data-m=fight]').click()")
        if not parley: break
        await pg.wait_for_timeout(2500)
    await pg.wait_for_function("()=>document.querySelector('[data-ba=begin]')", timeout=60000)
    await pg.evaluate("()=>document.querySelector('[data-ba=begin]').click()"); await pg.wait_for_timeout(1500)

# the sim is stepped by hand, with the page's own clock paused, so the checks don't depend on the machine's speed
STEP = "async n=>{const S=window.__IR.S, sim=await import('./js/sim.js'), I=await import('./js/input.js'); for(let i=0;i<n;i++){ const s=window.__SHIP; /* the fight round her is random: she is kept whole and awake */ { s.emp=0; s.hp=s.def.hp; s.crew=s.def.crew; s.broken=false; if(s.sub) for(const k of ['eng','bridge']) s.sub[k]=Math.max(s.sub[k],window.__SUB[k]); for(const o of S.ships) if(o.def.boarder&&o.team===1) o.dead=true; } sim.update(1/60); if(S.conn) S.conn.cam(1/60); } }"
LOOK = "()=>{const S=window.__IR.S,c=S.conn,s=window.__SHIP; return {conn:!!c,thr:c&&c.thr,v:Math.hypot(s.vx,s.vy),a:s.a,want:c&&c.want,t:c&&c.t&&c.t.def.name,shots:S.shots.filter(o=>o.owner===s&&!o.D.pd).length,z:S.cam.z}}"

async def main():
    fails = []; errs = []
    def ok(c, what, x=''): print('ok  ' if c else 'FAIL', what, x); (None if c else fails.append(what))
    async with async_playwright() as p:
        b = await launch(p); pg = await b.new_page(viewport={'width': 1600, 'height': 900}); pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
        await fight(pg)
        shot = lambda n: pg.screenshot(path=f'{SHOTS}/{n}.jpg', type='jpeg', quality=88) if SHOTS else asyncio.sleep(0)
        # put the biggest escort 5,000 km from the enemy line, nose to it, and stop the page's clock
        await pg.evaluate("""async()=>{const S=window.__IR.S, T=await import('./js/tactics.js'); T.ffStop(); S.speed=0;
          const own=S.ships.filter(s=>s.team===0&&!s.dead&&!s.ally&&!s.def.static&&!s.def.fighter&&!s.def.shell&&!s.def.broadside&&s.weapons.some(w=>w.def.kind==='slug')).sort((a,b)=>b.r-a.r), s=own[0];
          const e=S.ships.filter(o=>o.team===1&&!o.dead&&!o.def.static&&!o.def.fighter).sort((a,b)=>b.r-a.r)[0];
          s.x=e.x-3000; s.y=e.y+600; s.vx=s.vy=0; s.a=Math.atan2(e.y-s.y,e.x-s.x); s.hp=s.def.hp; s.emp=0; window.__SHIP=s; window.__SUB={...s.sub}; window.__FOE=e; S.selection=[s]; }""")
        await pg.mouse.move(800, 450); await pg.keyboard.press('z'); await pg.wait_for_timeout(600)
        r = await pg.evaluate(LOOK); ok(r['conn'], 'Z takes the helm', r)
        if not r['conn']: print(errs); sys.exit(1)
        await pg.evaluate(STEP, 90); r = await pg.evaluate(LOOK)
        ok(r['shots'] == 0, 'her guns hold until the trigger', r['shots']); ok(r['t'], 'a target is laid ahead', r['t'])
        await pg.wait_for_timeout(1500); await shot('1-helm')
        await pg.keyboard.press('Tab'); await pg.evaluate("()=>{for(const w of window.__SHIP.weapons) if(w.def.kind==='slug') w.cd=0}"); await pg.mouse.down(); await pg.evaluate(STEP, 420); await pg.wait_for_timeout(800); await shot('2-firing'); await pg.mouse.up()
        fired = await pg.evaluate("()=>window.__SHIP.weapons.some(w=>!w.def.pd&&w.def.kind==='slug'&&w.fT>0)"); ok(fired, 'the trigger fires her guns')
        n0 = await pg.evaluate("()=>window.__IR.S.missiles.filter(m=>m.src===window.__SHIP).length"); await pg.keyboard.press('t'); await pg.evaluate(STEP, 30)
        await pg.evaluate("()=>{for(const w of window.__SHIP.weapons) if(w.def.kind==='missile') w.cd=0}"); await pg.evaluate(STEP, 60)
        n = await pg.evaluate("()=>window.__IR.S.missiles.filter(m=>m.src===window.__SHIP).length"); ok(n0 == 0 and n > 0, 'T fires her missiles, and only T', (n0, n)); await pg.wait_for_timeout(800); await shot('3-missiles')
        for _ in range(12): await pg.keyboard.press('w')
        await pg.evaluate(STEP, 120); r = await pg.evaluate(LOOK); ok(r['thr'] == 1 and r['v'] > 30, 'W opens the drive and she gathers way', (r['thr'], round(r['v'])))
        a0 = r['a']; await pg.mouse.move(1150, 450); await pg.evaluate(STEP, 120); r = await pg.evaluate(LOOK)
        ok(0 < ((r['a'] - a0 + 3.14159) % 6.28318) - 3.14159, 'the pointer to the right turns her to the right', round(r['a'] - a0, 2))
        await pg.wait_for_timeout(800); await shot('4-turning'); await pg.mouse.move(800, 450); await pg.keyboard.press('x'); await pg.keyboard.press('r'); await pg.evaluate(STEP, 900); r = await pg.evaluate(LOOK)
        e = await pg.evaluate("()=>{const s=window.__SHIP; if(s.dead) return 0; let d=s.a-Math.atan2(-s.vy,-s.vx); d-=2*Math.PI*Math.round(d/2/Math.PI); return Math.abs(d)}"); ok(e < .3, 'R turns her stern-first along her way', round(e, 2))
        emp = await pg.evaluate("async()=>{const S=window.__IR.S,s=window.__SHIP; s.emp=2; S.conn.cam(1/60); const a=[!!S.conn,S.conn&&S.conn.on]; s.emp=0; S.conn.cam(1/60); return [...a,S.conn.on]}"); ok(emp == [True, False, True], 'an EMP takes the controls, not the helm', emp)
        dead = await pg.evaluate("()=>window.__SHIP.dead"); print('ship lost during the test:', dead)
        await pg.keyboard.press('z'); await pg.wait_for_timeout(2500); r = await pg.evaluate(LOOK); ok(not r['conn'], 'Z gives her back')
        follow = await pg.evaluate("()=>[!!window.__IR.S.follow, document.body.classList.contains('conn')]"); ok(follow == [False, False], 'the fleet view and panels are back', follow)
        await pg.evaluate(STEP, 60); await shot('5-back'); await b.close()
    ok(not errs, 'no page errors', errs[:3])
    print('FAIL' if fails else 'PASS', fails); sys.exit(1 if fails else 0)
if __name__ == "__main__": asyncio.run(main())
