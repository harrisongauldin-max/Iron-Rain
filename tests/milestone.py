"""The milestone's rules (G14): the 16-week clock and the Senate's end-the-war motion.

  python3 tests/milestone.py

On fresh Republic campaigns (the game's own opening):
  - the milestone is on, with 16 weeks and the Senate's patience near 100 at the start;
  - the clock: with Mercury still the Society's at the end of week 16, the milestone ends 'clock';
  - the win: Mercury passing to the Republic ends it 'win';
  - the Senate: with weariness past 60 its patience falls under 40 and it moves to end the war; the first time the
    government may defy it (patience falls again), the second time defiance is refused and the milestone ends 'senate';
  - a Rain thrown back on Mercury also brings the motion;
  - G15: two research projects are offered at the start; choosing one takes the other away; it pays off by week 7 and
    then the whole tree opens;
  - no page errors.
Passes (exit 0) when every check holds.
"""
import os, sys, json, asyncio
from playwright.async_api import async_playwright
URL = os.environ.get('IR_URL', 'http://127.0.0.1:8773/index.html')
CHROME = os.environ.get('IR_CHROME', '/usr/bin/google-chrome')
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
FAILS = []
def check(ok, what):
    print(('ok    ' if ok else 'FAIL  ') + what)
    if not ok: FAILS.append(what)

async def until(pg, js, ms=60000):
    try: await pg.wait_for_function(js, timeout=ms); return True
    except Exception: return False

async def fresh(b, errs):
    pg = await b.new_page(viewport={'width': 1400, 'height': 850})
    pg.on('pageerror', lambda e: errs.append('PAGEERROR: ' + str(e)[:300]))
    await pg.goto(URL); await until(pg, "()=>!!(document.getElementById('start') || {}).onclick", 90000)
    await pg.evaluate("()=>document.querySelector('[data-mode=camp]').click()"); await until(pg, "()=>document.body.classList.contains('mcamp')", 10000)
    await pg.evaluate("()=>document.getElementById('start').click()"); await until(pg, "()=>window.__CAMP && window.__CAMP.C && window.__CAMP.C.on && !!document.getElementById('smodal')")
    await pg.evaluate("()=>document.querySelectorAll('#smodal').forEach(m=>m.classList.add('hide'))")
    return pg

# a week on the model: battles auto-resolved, the Senate's motions answered by `answer` ('comply' or 'defy')
WEEK = """async([answer])=>{const K=window.__CAMP.K, C=window.__CAMP.C, P=await import('./js/politics.js');
  const cfs=K.endTurn(); for (const c of cfs) K.autoResolve(c); for (const b of (C.planetBattles||[])) K.resolvePlanet(b.world,b.prov); K.finishTurn();
  let pv=null; if (C.pendingVote) { pv=C.pendingVote; C.pendingVote=null; P.applyMotion(C.player, pv.k, true, answer==='defy'); }
  return {t:C.turn, pv, mile:K.milestone(), motion:C.motion.rep};}"""

async def main():
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS) if os.path.exists(CHROME) else await p.chromium.launch(headless=True, args=ARGS)

        # 1. at the start; 2. the clock
        pg = await fresh(b, errs)
        m = await pg.evaluate("()=>window.__CAMP.K.milestone()")
        check(m['on'] and m['of'] == 16 and m['week'] == 1 and m['patience'] >= 80 and not m['end'], f"the milestone is on at the start, 16 weeks, patience {m['patience']}")
        await pg.evaluate("()=>{const C=window.__CAMP.C; C.worlds.mercury.owner='soc'; C.worlds.mercury.war=null; C.turn=16; C.weary.rep=0;}")
        w = await pg.evaluate(WEEK, ['comply'])
        check((w['mile']['end'] or {}).get('kind') == 'clock', f"the clock: Mercury not taken by the end of week 16 ends the milestone ({w['mile']['end']})")
        await pg.close()

        # 3. the win
        pg = await fresh(b, errs)
        await pg.evaluate("()=>{const C=window.__CAMP.C; C.worlds.mercury.owner='rep'; C.worlds.mercury.war=null;}")
        w = await pg.evaluate(WEEK, ['comply'])
        check((w['mile']['end'] or {}).get('kind') == 'win', f"the win: Mercury ours ends the milestone won ({w['mile']['end']})")
        await pg.close()

        # 4. the Senate's patience and its motion, defied once
        pg = await fresh(b, errs)
        seen = []
        for wk in range(14):
            await pg.evaluate("async()=>{const C=window.__CAMP.C, P=await import('./js/politics.js'); C.weary.rep=Math.max(C.weary.rep, 70); for (const g of P.groupsOf('rep')) g.sat=Math.min(g.sat, 45);}")
            w = await pg.evaluate(WEEK, ['defy'])
            if w['pv'] and w['pv']['k'] == 'endwar': seen.append((w['t'], w['mile']['defiedEnd'], (w['mile']['end'] or {}).get('kind')))
            if w['mile']['end']: break
        check(len(seen) >= 2, f"with weariness past 60 the Senate moves to end the war, and again after a defiance ({seen})")
        check(bool(seen) and seen[0][1] and not seen[0][2], f"the first end-the-war vote can be defied ({seen[:1]})")
        check((w['mile']['end'] or {}).get('kind') == 'senate', f"the second can't, and the milestone ends 'senate' ({w['mile']['end']})")
        p2 = await pg.evaluate("()=>window.__CAMP.K.milestone().patience")
        check(p2 < 40, f"the Senate's patience is under 40 by then ({p2})")
        await pg.close()

        # 5. a Rain thrown back brings the motion
        pg = await fresh(b, errs)
        v = await pg.evaluate("""async()=>{const K=window.__CAMP.K, C=window.__CAMP.C; C.mile={rainsBack:1, rainBackT:C.turn}; C.weary.rep=0;
          const cfs=K.endTurn(); for (const c of cfs) K.autoResolve(c); K.finishTurn(); return {motion:C.motion.rep, patience:K.milestone().patience};}""")
        check((v['motion'] or {}).get('k') == 'endwar', f"a Rain thrown back brings the end-the-war motion ({v})")
        await pg.close()

        # 6. G15: a taste of research: two projects at the start, one chosen, done within about five weeks
        pg = await fresh(b, errs)
        o = await pg.evaluate("""async()=>{const K=window.__CAMP.K, C=window.__CAMP.C, TE=await import('./js/tech.js'), T=C.tech.rep;
          const offers=Object.values(T.offers).flat(); const e=TE.pick('rep','society','gravboot'); const after=Object.values(T.offers).flat().length;
          let doneT=null; for (let t=0;t<10 && doneT==null;t++){ const cfs=K.endTurn(); for (const c of cfs) K.autoResolve(c); for (const b of (C.planetBattles||[])) K.resolvePlanet(b.world,b.prov); K.finishTurn(); if (T.done.includes('gravboot')) doneT=C.turn; }
          return {offers, e, after, doneT, open:Object.values(T.offers).flat().length, mercury:C.worlds.mercury.owner};}""")
        check(sorted(o['offers']) == ['gravboot', 'presses'], f"G15: the Greens offer two projects at the start ({o['offers']})")
        check(o['e'] is None and o['after'] == 0, f"G15: choosing one takes the other off the table ({o['after']} left)")
        check(o['doneT'] is not None and o['doneT'] <= 7, f"G15: the project pays off by week 7 (week {o['doneT']})")
        check(o['open'] >= 6, f"G15: then the whole field opens ({o['open']} offers)")
        await pg.close()
        await b.close()
    if errs: print('ERRORS', errs[:5])
    print('PASS' if not FAILS and not errs else f'FAIL ({len(FAILS)} checks, {len(errs)} page errors)')
    sys.exit(1 if FAILS or errs else 0)

if __name__ == '__main__': asyncio.run(main())
