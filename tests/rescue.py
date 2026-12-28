"""Rescue after a battle (js/rescue.js, js/veterans.js): a commander's pod drifts, is picked up by a ship sent for it, is
thrown clear again when that ship dies, and is the enemy's if they reach it; whoever holds the field gathers up the rest.
Then the campaign: their commander is our prisoner, ours comes home wounded, a saved crew takes over the next hull.
Usage: python3 tests/rescue.py [folder for screenshots]          (exit 1 on failure)"""
import os, sys, asyncio
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from helm import fight, launch
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
# the fight is stopped and the clock is stepped by hand; dice always fall for the pod
SET = r"""async () => { const S = window.__IR.S, T = await import('./js/tactics.js'), sim = await import('./js/sim.js'), RS = await import('./js/rescue.js'), bt = await import('./js/battle.js'), U = await import('./js/ui.js');
  T.ffStop(); T.T.ffOff = true; S.speed = 0; S.aiHook = null; S.missiles = []; S.shots = []; window.__rnd = Math.random; const B = bt.curBattle();
  window.__kill = s => { Math.random = () => .1; s.killKind = null; s.sh = s.shP = s.shS = 0; s.hp = 1; sim.damage(s, 1e6, 1 - s.team, s.x, s.y, 'internal', null); Math.random = window.__rnd; };
  window.__near = (s, p) => { s.x = p.x + 300; s.y = p.y; s.vx = s.vy = 0; };
  window.__wait = n => { for (let i = 0; i < n * 10; i++) { S.time += .1; RS.tick(); } };
  const c = t => S.cmdrs.find(k => k.team === t && k.state === 'aboard' && !k.ally); window.__c = [c(0), c(1)];
  return { ours: c(0) && c(0).name, theirs: c(1) && c(1).name }; }"""
PLAY = r"""async () => { const S = window.__IR.S, RS = await import('./js/rescue.js'), bt = await import('./js/battle.js'), o = {}, [us] = window.__c, foe = S.ships.find(s => s.team === 1 && RS.fits(s) && !s.cmdr);
  const flag = us.ship, vet = S.ships.find(s => s.team === 0 && RS.fits(s) && s !== flag && s.campRef && !s.def.cmd); for (const s of S.ships) if (s !== flag) { s.x += 9e4; }
  window.__kill(flag); const p = RS.podOf(us); o.pod = us.state === 'pod' && !!p && RS.loose().length; window.__P = p; window.__wait(1); o.still = !p.ship;
  const s = RS.send(p, S.ships.filter(x => x !== vet)); o.sent = !!s && s.order.pod === p && !s.def.fighter; window.__near(s, p); window.__wait(5); o.aboard = p.ship === s && us.state === 'pod';
  window.__kill(s); o.again = !p.ship && us.state === 'pod'; const q = [p.x, p.y]; window.__wait(20); const d = Math.hypot(p.x - q[0], p.y - q[1]); o.stops = Math.round(d); const v = Math.hypot(p.vx, p.vy); o.v = Math.round(v);
  window.__near(foe, p); window.__wait(5); o.taken = us.state === 'captured' && us.heldBy === 1; foe.x += 9e4; window.__kill(foe); o.freed = us.state === 'pod' && !p.ship;
  // a veteran crew of ours, and one of theirs
  vet.campRef.rank = 2; vet.campRef.name = 'Lantern'; const fv = S.ships.find(x => x.team === 1 && !x.dead && RS.fits(x) && !x.cmdr && x.campRef); fv.campRef.rank = 3; fv.rank = 3; window.__kill(vet); vet.killKind = 'blast'; /* too far gone to tow home: her crew would be back aboard */ window.__kill(fv); o.crews = RS.R.pods.filter(x => x.crew).map(x => [x.team, x.crew.rank, x.crew.n > 0]);
  return o; }"""

async def main():
    fails, errs = [], []
    def ok(c, what, got=''):
        print('ok  ' if c else 'FAIL', what, got)
        if not c: fails.append(what)
    async with async_playwright() as p:
        b = await launch(p); pg = await b.new_page(viewport={'width': 1280, 'height': 720}); pg.on('pageerror', lambda e: errs.append(str(e)[:300])); await fight(pg)
        shot = lambda n: pg.screenshot(path=f'{SHOTS}/{n}.jpg', type='jpeg', quality=90) if SHOTS else asyncio.sleep(0)
        who = await pg.evaluate(SET); ok(who['ours'] and who['theirs'], 'a commander on each side', who)
        r = await pg.evaluate(PLAY)
        ok(r['pod'], 'the flagship dies and her commander drifts in a pod'); ok(r['still'], 'nobody near, nobody picks it up')
        ok(r['sent'] and r['aboard'], 'a ship sent for it takes it aboard'); ok(r['again'], 'she dies, and the pod is thrown clear')
        ok(200 < r['stops'] < 1500 and r['v'] < 20, 'it burns to a stop', [r['stops'], r['v']]); ok(r['taken'], 'an enemy ship takes the commander prisoner'); ok(r['freed'], 'destroy her and the pod is free again')
        ok(sorted(x[0] for x in r['crews']) == [0, 1], 'veteran crews get away too', r['crews'])
        await pg.evaluate("()=>{const S=window.__IR.S,p=window.__P; S.cam.x=p.x; S.cam.y=p.y; S.cam.z=.12; S.follow=null; const s=S.ships.find(o=>o.team===0&&!o.dead&&!o.def.static&&!o.def.fighter); if(s){s.x=p.x+1500;s.y=p.y-900}}")
        await pg.wait_for_function("()=>document.querySelector('#bochips [data-ba=pod]')", timeout=30000); await pg.wait_for_timeout(1500); await shot('rs-adrift')
        ok(await pg.evaluate("()=>document.querySelectorAll('#bochips [data-ba=pod]').length") == 3, 'the objectives strip offers the pods')
        # the enemy's commander gets into a pod, then their fleet dies: the field is ours
        await pg.evaluate("()=>{const S=window.__IR.S; const t=window.__c[1].ship; window.__kill(t); for(const s of S.ships) if(s.team===1&&!s.dead&&(!s.def.static||s.type!=='gov')){s.dead=true;s.hp=0} S.speed=1}")
        await pg.wait_for_function("()=>{const e=document.querySelector('#baar:not(.hide) .apods'); return !!e}", timeout=60000); await shot('rs-end'); t = await pg.inner_text('#baar .apods')
        ok('we hold the field' in t and who['ours'] in t and who['theirs'] in t, 'the report says who was saved and who was taken', t.replace('\n', ' | '))
        await pg.evaluate("()=>document.querySelector('#baar [data-aar=go]').click()"); await pg.wait_for_function("()=>window.__IR.S.gameState==='strat'", timeout=60000); await pg.wait_for_timeout(1500); await shot('rs-campaign')
        c = await pg.evaluate("()=>{const C=window.__CAMP.C,f=n=>C.cmdrs.find(c=>c.name===n),[a,b]=window.__c.map(c=>f(c.name)); return {us:[a.state,a.wounded,a.griev.map(g=>g[0])],them:[b.state,b.captor===C.player],crews:(C.crews||{})[C.player],pend:C.crewPend&&{n:C.crewPend.n,v:C.crewPend.vets}}}")
        ok(c['us'][0] == 'pool' and 0 < c['us'][1] < 7 and 'Pulled from the wreck' in c['us'][2], 'ours comes home wounded', c['us']); ok(c['them'] == ['captured', True], 'theirs is our prisoner', c['them'])
        ok(len(c['crews'] or []) >= 1, 'our veteran crew is waiting', c['crews'])
        # past the result screen to the question about the prisoners
        for _ in range(8):
            if await pg.query_selector('#smodal:not(.hide) [data-m=exchange]'): break
            await pg.evaluate("()=>{const e=document.querySelector('#smodal:not(.hide) .mbtns .btn.go')||document.querySelector('#smodal:not(.hide) .mbtns .btn'); e&&e.click()}"); await pg.wait_for_timeout(900)
        q = await pg.query_selector('#smodal:not(.hide) [data-m=press]'); ok(bool(q), 'we are asked what becomes of their veterans'); await shot('rs-prisoners')
        if q: await q.click(); await pg.wait_for_timeout(500)
        r = await pg.evaluate(r"""async()=>{const C=window.__CAMP.C,VT=await import('./js/veterans.js'),K=window.__CAMP.K,me=C.player,n=VT.waiting(me).length,top=VT.waiting(me)[0].rank,s=K.newShip('frigate'); VT.berth(me,s,'Frigate'); const left=VT.waiting(me).length;
          C.crews.soc=[]; const out=[]; for(let i=0;i<200;i++) VT.lost('soc',{rank:2},'Frigate',300,false,out); let kept=0; for(let i=0;i<200;i++) kept+=!!VT.lost('soc',{rank:2},'Frigate',300,true,null); return {n,left,rank:s.rank,top,out:out.length,kept,wait:VT.waiting('soc').length,raw:VT.lost('soc',{rank:0},'Frigate',300,true)}}""")
        ok(r['n'] >= 2, 'pressed, they join the crews waiting', r['n']); ok(r['left'] == r['n'] - 1 and r['rank'] == r['top'], 'the best of them takes over the next hull', r)
        ok(70 < r['out'] < 150 and 70 < r['kept'] < 150 and r['wait'] == 12 and r['raw'] is None, 'left to the dice, about half get away')
        w = await pg.evaluate("()=>{const K=window.__CAMP.K,C=window.__CAMP.C; for(let t=0;t<12&&!C.over;t++){for(const c of K.endTurn()) K.autoResolve(c); K.finishTurn();} return [C.turn, Object.fromEntries(Object.entries(C.crews||{}).map(([k,v])=>[k,v.length]))]}"); ok(w[0] >= 12, 'twelve more weeks run', w)
        await b.close()
    ok(not errs, 'no page errors', errs[:3]); print('FAIL' if fails else 'PASS', fails); sys.exit(1 if fails else 0)
if __name__ == '__main__': asyncio.run(main())
