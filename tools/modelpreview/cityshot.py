import os, sys, asyncio
from playwright.async_api import async_playwright
URL='http://127.0.0.1:8773/index.html'; CHROME='/usr/bin/google-chrome'
ARGS=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--enable-unsafe-webgpu']
worlds = sys.argv[1:] or ['luna']
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
        pg = await b.new_page(viewport={'width':1280,'height':720}); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_timeout(4000)
        await pg.evaluate("()=>{document.querySelector('[data-mode=camp]').click()}"); await pg.wait_for_timeout(500)
        await pg.evaluate("()=>document.getElementById('start').click()"); await pg.wait_for_timeout(4000)
        for w in worlds:
            await pg.evaluate("""async(w)=>{ const GV = await import('./js/groundview.js'); document.querySelectorAll('#smodal').forEach(m=>m.classList.add('hide'));
              const spec = { world: w, storm: 0, maxT: 1800, fleet: 0, att:{ f:'rep', shells: 20, leech: 60, storks: 4, cmdr: null, total: 100 }, def:{ f:'soc', men: 80, garrison: 10, fort: 1, gun: 0, shield: 0, barracks: 1, morale: 1, cmdr: 'The Legate' } };
              GV.fight(spec, { world: w }); window.__GVL = GV; }""", w)
            await pg.wait_for_timeout(2500)
            await pg.evaluate("""()=>{ const GV = window.__GVL; const c = GV.G ? GV.G.map.city : null; document.querySelectorAll('.modal,#gmodal,#brief').forEach(m=>m.classList.add('hide')); }""")
            # camera: closer over the city
            await pg.evaluate("""async()=>{ const {G} = await import('./js/ground.js'); const GV = window.__GVL; const c = G.map.city; GV.look(c.x, c.y + 300, 900, .5, 0); }""")
            await pg.wait_for_timeout(1500)
            await pg.screenshot(path=f'/home/claude/ironrain/work/shot_{w}.png')
            await pg.evaluate("""()=>{ document.body.classList.remove('ground'); }""")
            # end the fight so the next can start
            await pg.evaluate("""async()=>{ const GV = window.__GVL; try { const r = document.querySelector('#gbQuit, #gQuit, [data-act=quit]'); if (r) r.click(); } catch(e){} }""")
            await pg.wait_for_timeout(800)
        print('errs', errs[:5]); await b.close()
asyncio.run(main())
