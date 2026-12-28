"""Custom battles: the setup screen makes two to four fleets, each light puts the fight on its own side of the world, the
battle ends in a result with "Fight again", and nothing touches a saved campaign.
Usage: python3 tests/custom.py [folder for screenshots]          (exit 1 on failure)"""
import os, sys, asyncio
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from helm import launch, URL
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
WHERE = r"""async () => { const S = window.__IR.S, so = await import('./js/solar.js'), bt = await import('./js/battle.js'), B = bt.curBattle(); if (!B) return null; const b = so.bodyOf(B.cf.world), A = S.ships.filter(s => s.team === B.attTeam && !s.def.static && !s.def.fighter);
  const x = A.reduce((a, s) => a + s.x, 0) / A.length, y = A.reduce((a, s) => a + s.y, 0) / A.length, h = b.kind === 'moon' ? (await import('./js/data.js')).BODIES[b.parent] : b;
  let d = Math.atan2(y - b.y, x - b.x) - Math.atan2(-h.y, -h.x); d = Math.atan2(Math.sin(d), Math.cos(d)); return { deg: Math.round(d * 180 / Math.PI), n: [0, 1].map(t => S.ships.filter(s => s.team === t && !s.def.static && !s.def.fighter).length), fleets: new Set(B.fleetOf.values()).size, world: B.cf.world, att: B.attTeam, cmdrs: B.out.tac.map(t => t.name) }; }"""

async def main():
    fails, errs = [], []
    def ok(c, what, got=''):
        print('ok  ' if c else 'FAIL', what, got)
        if not c: fails.append(what)
    async with async_playwright() as p:
        b = await launch(p); pg = await b.new_page(viewport={'width': 1280, 'height': 720}); pg.on('pageerror', lambda e: errs.append(str(e)[:300])); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text[:300]))
        shot = lambda n: pg.screenshot(path=f'{SHOTS}/{n}.jpg', type='jpeg', quality=90) if SHOTS else asyncio.sleep(0)
        click = lambda sel: pg.evaluate("s=>{const e=document.querySelector(s); if(!e) throw new Error('no '+s); e.click()}", sel)
        await pg.goto(URL); await pg.evaluate("()=>{localStorage.clear(); localStorage.setItem('ir.quality','standard'); localStorage.setItem('ironrain.auto.test','x')}"); await pg.reload()
        await pg.wait_for_function("()=>document.querySelector('#facP .fac') && document.querySelector('[data-mode=custom]').onclick", timeout=60000)
        keys = await pg.evaluate("()=>JSON.stringify(Object.keys(localStorage).filter(k=>k!=='ir.custom').sort())")
        await click('[data-mode=custom]'); await shot('cb-setup')
        ok(await pg.evaluate("()=>document.querySelectorAll('#custom .cbf').length") == 2, 'it opens with two fleets')
        await click('[data-cb=more][data-s="0"]'); await click('[data-cb=more][data-s="1"]')
        ok(await pg.evaluate("()=>[document.querySelectorAll('#custom .cbf').length, document.querySelectorAll('[data-cb=more]').length].join()") == '4,0', 'four fleets, and no more')
        await click('[data-cb=pow][data-s="0"][data-v=soc]')
        ok(await pg.evaluate("async()=>(await import('./js/custom.js')).X.pow.join()") == 'soc,rep', 'taking the enemy’s colours swaps the sides'); await click('[data-cb=pow][data-s="0"][data-v=rep]')
        await shot('cb-four')
        seen = {}
        for world, light, want in [('luna', 'sunrise', 90), ('jupiter', 'day', 0), ('earth', 'sunset', -90), ('phobos', 'night', 180)]:
            await click(f'[data-cb=world][data-v={world}]'); await click(f'[data-cb=light][data-v={light}]')
            for i in range(4): await pg.evaluate("i=>document.querySelector(`[data-cb=size][data-i=\"${i}\"][data-v=patrol]`).click()", i)
            await click('#start'); await pg.wait_for_function("()=>document.querySelector('[data-ba=begin]')", timeout=60000); await pg.wait_for_timeout(1200)
            w = await pg.evaluate(WHERE)
            ok(w['world'] == world and abs((w['deg'] - want + 180) % 360 - 180) < 4, f'{light} over {world}', w)
            ok(w['fleets'] == 4 and w['n'] == [8, 8], 'every fleet is there', w['n']); await shot('cb-' + light)
            if light != 'night':
                await click('[data-ba=auto]'); await pg.wait_for_timeout(600); ok(await pg.evaluate("()=>!document.getElementById('menu').classList.contains('hide') && window.__IR.S.gameState==='menu'"), 'leaving goes back to the setup')
        # to the end: the enemy is struck down, the report waits, and it can be fought again
        await click('[data-ba=begin]'); await pg.wait_for_timeout(500)
        await pg.evaluate("()=>{for(const s of window.__IR.S.ships) if(s.team===1&&!s.def.static) {s.dead=true; s.hp=0;}}"); await pg.wait_for_function("()=>document.querySelector('#baar [data-aar=again]')", timeout=30000); await pg.wait_for_timeout(1500); await shot('cb-end')
        await click('[data-aar=again]'); await pg.wait_for_function("()=>window.__IR.S.gameState==='play' && document.querySelector('[data-ba=begin]')", timeout=30000)
        w = await pg.evaluate(WHERE); ok(w and w['n'] == [8, 8], 'fight again: the same battle, whole', w and w['n'])
        await click('[data-ba=begin]'); await pg.wait_for_timeout(300); await pg.evaluate("()=>{for(const s of window.__IR.S.ships) if(s.team===0&&!s.def.static) {s.dead=true; s.hp=0;}}")
        await pg.wait_for_function("()=>document.querySelector('#baar:not(.hide) [data-aar=go]')", timeout=30000); await click('[data-aar=go]'); await pg.wait_for_function("()=>document.querySelector('.cbnote')", timeout=20000)
        ok('Defeat' in await pg.inner_text('.cbnote'), 'the result stands on the setup screen', await pg.inner_text('.cbnote'))
        ok(await pg.evaluate("()=>JSON.stringify(Object.keys(localStorage).filter(k=>k!=='ir.custom').sort())") == keys, 'no campaign save was written')
        await click('[data-mode=camp]'); await click('#start'); await pg.wait_for_function("()=>window.__IR.S.gameState==='strat'", timeout=30000); ok(True, 'a campaign still starts afterwards')
        await b.close()
    ok(not errs, 'no errors', errs[:4]); print('FAIL' if fails else 'PASS', fails); sys.exit(1 if fails else 0)
asyncio.run(main())
