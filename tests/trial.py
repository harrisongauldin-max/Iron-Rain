"""The ship designer's test fight (js/trial.js): a design is tried in a real battle from the Ship classes screen, with
fittings not yet researched too; the campaign comes back exactly as it was; the result is listed; a saved design can be
flown in a custom battle.
Usage: python3 tests/trial.py [folder for screenshots]          (exit 1 on failure)"""
import os, sys, asyncio
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from helm import launch, URL
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
# the campaign as saved, less the list of test fights, and the saves on the shelf
STATE = "async()=>{const s=await import('./js/save.js'), d=JSON.parse(s.snapshot()); delete d.t; delete d.C.trials; return JSON.stringify(d)+JSON.stringify(Object.keys(localStorage).filter(k=>k.startsWith('ironrain.save')).map(k=>[k,localStorage[k]]))}"
FIELD = "()=>[0,1].map(t=>window.__IR.S.ships.filter(s=>s.team===t&&!s.def.static&&!s.def.fighter&&!s.def.shell).map(s=>[s.type,s.clsName||'',s.def.hp,s.def.shield,s.vt||'']))"
KILL = "t=>{for(const s of window.__IR.S.ships) if(s.team===t&&!s.def.static){s.dead=true;s.hp=0;}}"

async def main():
    fails, errs = [], []
    def ok(c, what, got=''):
        print('ok  ' if c else 'FAIL', what, got)
        if not c: fails.append(what)
    async with async_playwright() as p:
        b = await launch(p); pg = await b.new_page(viewport={'width': 1360, 'height': 820}); pg.on('pageerror', lambda e: errs.append(str(e)[:300])); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text[:300]))
        shot = lambda n: pg.screenshot(path=f'{SHOTS}/{n}.jpg', type='jpeg', quality=90) if SHOTS else asyncio.sleep(0)
        click = lambda sel: pg.evaluate("s=>{const e=document.querySelector(s); if(!e) throw new Error('no '+s); if(e.disabled) throw new Error('disabled '+s); e.click()}", sel)
        begin = lambda: pg.wait_for_function("()=>window.__IR.S.gameState==='play' && document.querySelector('[data-ba=begin]')", timeout=60000)
        hall = lambda: pg.wait_for_function("()=>window.__IR.S.gameState==='strat' && document.querySelector('#smodal:not(.hide) .tb')", timeout=60000)
        report = lambda: pg.wait_for_function("()=>document.querySelector('#baar:not(.hide) [data-aar=again]')", timeout=60000)
        await pg.goto(URL); await pg.evaluate("()=>{localStorage.clear(); localStorage.setItem('ir.quality','standard')}"); await pg.reload()
        await pg.wait_for_function("()=>document.querySelector('#facP .fac') && document.querySelector('[data-mode=custom]').onclick", timeout=60000)
        await click('[data-mode=camp]'); await click('#start'); await pg.wait_for_function("()=>window.__IR.S.gameState==='strat'", timeout=60000); await pg.wait_for_timeout(1500)
        for _ in range(6):
            if not await pg.evaluate("()=>!document.getElementById('smodal').classList.contains('hide')"): break
            await pg.evaluate("()=>{const e=document.querySelector('#smodal [data-m=ok]')||document.querySelector('#smodal .mbtns .btn'); e&&e.click()}"); await pg.wait_for_timeout(700)
        await pg.keyboard.press('y'); await hall(); await pg.wait_for_function("()=>document.querySelector('.dzimg img.big')", timeout=30000); ok(True, 'the hull is painted'); await shot('tr-hall')
        # a design with a fitting the Republic has not researched: tried, but not saved
        await click('[data-dz="opt:def:armour"]'); await click('[data-dz="opt:drive:cold"]')
        ok(await pg.evaluate("()=>document.querySelector('[data-dz=save]').disabled && !document.querySelector('[data-dz=fight]').disabled"), 'an unresearched design can be tested, not saved')
        await pg.fill('#dzname', 'Trial <b>One'); await click('[data-dz="t:n:1"]'); before = await pg.evaluate(STATE)
        await pg.wait_for_timeout(1500); await pg.evaluate("()=>document.querySelector('.tb').scrollIntoView({block:'end'})"); await shot('tr-bench')
        n, m = await pg.evaluate("async()=>{const T=(await import('./js/trial.js')).T; return [T.n,T.m]}")
        await click('[data-dz=fight]'); await begin(); F = await pg.evaluate(FIELD); await pg.wait_for_timeout(800); await shot('tr-field')
        ok(len(F[0]) == n == 3 and len(F[1]) == m, 'the numbers chosen take the field', [len(F[0]), len(F[1])])
        std = F[1][0]; ok(all(s[0] == 'destroyer' and s[1].startswith('Trial') and 'a' in s[4] and 'q' in s[4] for s in F[0]) and std[1] == '', 'ours carry the design, theirs the standard fit', F[0][0])
        await click('[data-ba=begin]'); await pg.wait_for_timeout(500); await pg.evaluate(KILL, 1); await report(); await shot('tr-end')
        await click('#baar [data-aar=again]'); await pg.wait_for_timeout(500); await begin(); G = await pg.evaluate(FIELD); ok([len(G[0]), len(G[1])] == [n, m], 'fought again, whole')
        await click('[data-ba=begin]'); await pg.wait_for_timeout(500); await pg.evaluate(KILL, 1); await report(); await click('#baar [data-aar=go]'); await hall()
        ok(await pg.evaluate(STATE) == before, 'the campaign is exactly as it was')
        t = await pg.inner_text('.tbl'); ok('Won' in t and 'Trial <b>One' in t, 'the result is listed', t.split('\n')[-6:]); await pg.wait_for_timeout(600); await shot('tr-log')
        ok(await pg.input_value('#dzname') == 'Trial <b>One', 'the design is still on the board')
        # the same fight in the standard fit, left early: nothing is listed, and nothing is changed
        await click('[data-dz=fightstd]'); await begin(); H = await pg.evaluate(FIELD); ok(H[0][0][1] == '' and H[0][0][2] < F[0][0][2], 'the standard fit, to compare with', H[0][0])
        await click('[data-ba=auto]'); await hall(); ok(await pg.evaluate("()=>document.querySelectorAll('.tbl tbody tr').length") == 1 and await pg.evaluate(STATE) == before, 'leaving early changes nothing')
        # saved once every fitting is available, and then flown in a custom battle
        await click('[data-dz="opt:drive:torch"]'); await click('[data-dz=save]'); cid = await pg.evaluate("()=>JSON.parse(localStorage['ir.designs']).rep[0].id")
        ok(await pg.evaluate("async()=>{const s=await import('./js/save.js'); return s.saveSlot('1')}") is None, 'the campaign still saves')
        await pg.reload(); await pg.wait_for_function("()=>document.querySelector('#facP .fac') && document.querySelector('[data-mode=custom]').onclick", timeout=60000)
        await click('[data-mode=custom]')
        await pg.evaluate("id=>{const e=document.querySelector('[data-cb=cls][data-i=\"0\"][data-v=destroyer]'); e.value=id; e.dispatchEvent(new Event('change',{bubbles:true}))}", cid); await shot('tr-custom')
        await click('#start'); await begin(); F = await pg.evaluate(FIELD); D = [s for s in F[0] if s[0] == 'destroyer']
        ok(D and all(s[1].startswith('Trial') and 't' in s[4] for s in D) and all(s[1] == '' for s in F[0] if s[0] != 'destroyer'), 'a saved design flies in a custom battle', D[:1])
        await b.close()
    ok(not errs, 'no errors', errs[:4]); print('FAIL' if fails else 'PASS', fails); sys.exit(1 if fails else 0)
asyncio.run(main())
