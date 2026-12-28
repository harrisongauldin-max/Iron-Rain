"""Bonds between commanders (js/bonds.js).

  python3 tests/bonds.py [shots_dir]

1. The books' friendships and quarrels are there at the start; a save from before bonds gets them.
2. Friends side by side raise a side's strength in the auto-resolve odds, rivals lower it, within the limits.
3. Replacing an officer sours the pair; a shared victory brings two together; loyalty counts company and chains.
4. A friend killed is avenged: strength against the killer only, and only for a while.
5. Every card's every choice runs for the player and for an AI power; cards about the dead are dropped.
6. The screens draw: the commander card, the appointment list, Loyalties and feuds, the feud card.
7. A battle on the map: friendship is in the morale, a friend in trouble and a friend's death both bite.
Passes (exit 0) when every check holds and the page throws nothing.
"""
import os, sys, asyncio
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from parley import launch, fresh, check, FAILS
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
PRE = "const K=window.__CAMP.K, C=window.__CAMP.C, BD=await import('./js/bonds.js'), CM=await import('./js/command.js'), ST=await import('./js/story.js'), SV=await import('./js/save.js'); const who=n=>C.cmdrs.find(c=>c.name.startsWith(n+' '));"
# two fleets of ours under Darrow and another, over Mercury against the Remnant
DUO = PRE + """const duo=(x,y)=>{ const a=who(x), b=who(y); for (const c of [a,b]) { c.wounded=0; c.state='pool'; c.fleet=null; }
  for (const f of C.fleets) if (f.cmdr===a.id||f.cmdr===b.id) f.cmdr=null; C.fleets=C.fleets.filter(f=>!f.duo);
  const F=[a,b].map((c,i)=>{ const f=K.fleet('rep','mercury',{destroyer:2,frigate:3},'Duo '+i); f.duo=true; CM.assign(c,f); return f; });
  const E=K.fleet('soc','mercury',{destroyer:4,frigate:6},'Foe'); E.duo=true;
  return {a,b,F,E,cf:{world:'mercury',att:'rep',def:'soc',atts:['rep'],defs:['soc'],fleets:[...F,E].map(f=>f.id),withWorld:false}}; };"""
async def shot(pg, name):
    if SHOTS: await pg.screenshot(path=f'{SHOTS}/{name}.png')

async def main():
    errs = []
    async with async_playwright() as p:
        b = await launch(p); pg = await fresh(b, errs)
        r = await pg.evaluate("async()=>{" + PRE + """const v=(x,y)=>BD.bondOf(who(x),who(y)); const n0=Object.keys(C.bonds).length; const old=C.bonds; delete C.bonds; for (const c of C.cmdrs) delete c.met; const none=BD.bondsOf(who('Darrow')).length; BD.tick(); const again=v('Sevro','Victra');
          return {sv:v('Sevro','Victra'), ds:v('Darrow','Sevro'), aa:v('Ajax','Atlas'), n0, none, again, cross:BD.bondsOf(who('Darrow')).every(x=>x.c.owner==='rep')};}""")
        check(r['sv'] >= 60 and r['ds'] >= 60 and r['aa'] <= -25, f"the books' bonds at the start: {r}")
        check(r['none'] == 0 and r['again'] >= 60 and r['cross'], 'a save from before bonds is given them on its next week')

        r = await pg.evaluate("async()=>{" + DUO + """const odds=cf=>K.forecastBattle(cf,6000).attWin, out={};
          let d=duo('Darrow','Sevro'); const e=BD.recOf(d.a,d.b), v0=e.v; out.friend=BD.sideMul(d.F,['soc']); const q1=odds(d.cf); e.v=0; const zero=BD.sideMul(d.F,['soc']); const q0=odds(d.cf); e.v=-80; out.feud=BD.sideMul(d.F,['soc']); const q2=odds(d.cf); e.v=v0;
          d.F[1].ships=d.F[1].ships.slice(-1); d.F[0].ships.push(...Array.from({length:14},()=>K.newShip('destroyer'))); out.small=BD.sideMul(d.F,['soc']); return {...out, zero, q:[q2,q0,q1]};}""")
        check(abs(r['friend'] - 1.06) < 1e-6 and r['zero'] == 1 and abs(r['feud'] - .94) < 1e-6, f"sworn friends x1.06, strangers x1, a feud x0.94: {r}")
        check(r['q'][0] < r['q'][1] < r['q'][2], f"the auto-resolve odds follow: feud {r['q'][0]:.3f} < none {r['q'][1]:.3f} < sworn {r['q'][2]:.3f}")
        check(1 < r['small'] < 1.03, f"one small ship under a friend does not lift an armada ({r['small']:.3f})")

        r = await pg.evaluate("async()=>{" + DUO + """C.turn=5; let d=duo('Orion','Victra'); const lp=c=>CM.loyParts(c).map(x=>x[0]); const s0=BD.bondOf(d.a,d.b); 
          BD.afterBattle({world:'mercury',wins:['rep'],loses:['soc'],grade:'decisive'}); const s1=BD.bondOf(d.a,d.b);
          const nu=CM.makeCmdr('rep',{rank:0}); nu.met=true; const b0=BD.bondOf(d.b,nu); CM.assign(nu,d.F[1]); const b1=BD.bondOf(d.b,nu);
          d=duo('Darrow','Sevro'); const near=lp(d.a); const s=who('Victra'); s.state='captured'; s.captor='soc'; s.chainW=6; const chains=lp(who('Sevro')); s.state='pool';
          return {s0,s1,b0,b1,near,chains};}""")
        check(r['s1'] != r['s0'], f"a shared victory changes the pair ({r['s0']} -> {r['s1']})")
        check(r['b1'] <= r['b0'] - 14, f"the officer who lost the fleet resents who has it ({r['b0']} -> {r['b1']})")
        check(any('Serves beside Sevro' in x for x in r['near']) and any('Victra left in chains' in x for x in r['chains']), f"loyalty counts company and chains: {r['near'][-3:]} {r['chains'][-3:]}")

        r = await pg.evaluate("async()=>{" + DUO + """const d=duo('Sevro','Victra'); const c=d.b; CM.kill(c,d.F[1],'x',null,'soc'); const F=[d.F[0]], v=[BD.sideMul(F,['soc']),BD.sideMul(F,['rim'])], line=BD.sideLines(F,['soc']).map(x=>x[0]); C.turn+=11; const late=BD.sideMul(F,['soc']); const txt=SV.snapshot(); return {v,line,late,saved:JSON.parse(txt).C.bonds!=null};}""")
        check(abs(r['v'][0] - 1.06) < 1e-6 and r['v'][1] == 1 and r['late'] == 1, f"vengeance: against the killer only, for ten weeks: {r}")
        check(r['saved'], 'bonds are in the save')

        r = await pg.evaluate("async()=>{" + PRE + """const out=[]; for (const f of ['rep','soc']) for (const k of ['feud','credit','bringhome']) { const E=ST.EVENTS[k]; for (let i=0;i<E.choices.length;i++) { const a=CM.makeCmdr(f,{rank:1}), b=CM.makeCmdr(f,{rank:1}); BD.add(a,b,k==='bringhome'?50:-50,'test',true); if (k==='bringhome') { b.state='captured'; b.captor=f==='rep'?'soc':'rep'; b.chainW=1; } C.fac[f].res.inf=500; C.fac[f].res.he=9000;
            const t={a:a.id,b:b.id,nm:'Venus'}, tx=E.text(f,t), v0=BD.bondOf(a,b), L=BD.label({k,f,t},i,E.choices[i]); ST.choose({k,f,t},i); out.push({k,f,i,ok:tx.includes(a.name)&&tx.includes(b.name)&&!/undefined|the first|the second/.test(tx+L.label+L.tip), dv:BD.bondOf(a,b)-v0, g:(a.griev||[]).length+(b.griev||[]).length, st:b.state+a.state}); } }
          const a=CM.makeCmdr('rep',{rank:1}), b=CM.makeCmdr('rep',{rank:1}); b.state='dead'; return {out, own:ST.EVENTS.chains.title, stale:BD.stale({k:'feud',f:'rep',t:{a:a.id,b:b.id}}), other:BD.stale({k:'famine',f:'rep',t:'mars'})};}""")
        check(all(x['ok'] and (x['dv'] or x['g'] or 'dead' in x['st']) for x in r['out']), f"every choice of every card does something: {[(x['k'], x['i'], round(x['dv']), x['g']) for x in r['out']]}")
        check(r['own'] == 'A Prisoner of War', 'the story cards keep their own names')
        check(r['stale'] and not r['other'], 'a card about a dead officer is dropped, other cards are not')
        await pg.close()

        # the screens
        pg = await fresh(b, errs)
        await pg.keyboard.press('l'); await pg.wait_for_timeout(500)
        await pg.evaluate("()=>{const t=document.querySelector('[data-tab=cmdrs]'); if(!t) document.querySelector('[data-a=list]').click(); document.querySelector('[data-tab=cmdrs]').click()}"); await pg.wait_for_timeout(600)
        n = await pg.evaluate("()=>document.querySelectorAll('#slist .cbonds .bd').length"); check(n >= 5, f'the commander cards show bonds ({n})'); await shot(pg, 'list')
        await pg.evaluate("()=>document.querySelector('[data-a=bonds]').click()"); await pg.wait_for_timeout(600)
        n = await pg.evaluate("()=>document.querySelectorAll('#smodal .bdrow').length"); check(n >= 5, f'Loyalties and feuds lists them ({n})'); await shot(pg, 'bonds')
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.evaluate("async()=>{" + DUO + "C.fleets=C.fleets.filter(f=>f.at!=='mercury'); for (const c of C.cmdrs) if (c.state==='fleet'&&!C.fleets.some(f=>f.id===c.fleet)) { c.state='pool'; c.fleet=null; } const d=duo('Sevro','Thraxa'); d.F[1].cmdr=null; who('Thraxa').state='pool'; who('Thraxa').fleet=null; window.__F=d.F[1].id; const a=who('Orion'), b=who('Kavax'); a.state=b.state='pool'; BD.add(a,b,-70,'Quarrelled over who won Ceres',true); C.pendingEvents=[{k:'feud',f:'rep',t:{a:a.id,b:b.id}}]; C.fac.rep.res.inf=100;}")
        await pg.evaluate("()=>{const t=document.querySelector('#slist [data-tab=fleets]'); if (t) t.click()}"); await pg.wait_for_timeout(300)
        await pg.evaluate("()=>{const r=document.querySelector(`[data-selfl=\"${window.__F}\"]`); if (r) r.click()}"); await pg.wait_for_timeout(600)
        await pg.evaluate("()=>{const x=document.querySelector('[data-a=cpick]'); if (x) x.click()}"); await pg.wait_for_timeout(400)
        t = await pg.evaluate("()=>[...document.querySelectorAll('.bdwhy')].map(x=>x.textContent)"); check(any('Sworn with Sevro' in x for x in t), f'the appointment list says who they will serve with: {t[:4]}'); await shot(pg, 'appoint')
        await pg.evaluate("async()=>{" + PRE + "const b=document.querySelector(`[data-pickc=\"${who('Thraxa').id}\"]`); if (b) b.click();}"); await pg.wait_for_timeout(300)
        await pg.keyboard.press('Escape')
        await pg.evaluate("()=>{const b=document.querySelector('.endbtn[data-a=end]'); if (b) b.click()}")
        ev = None; line = 0
        for _ in range(80):
            await pg.wait_for_timeout(500)
            m = await pg.evaluate("()=>{const m=document.querySelector('#smodal'); return !m||m.classList.contains('hide')?null:{h:(m.querySelector('h2')||{}).textContent, faces:m.querySelectorAll('.bdfaces svg').length, t:m.textContent, cap:m.className}}")
            if not m: continue
            if 'The captains' in m['t'] and not line: line = 1; await shot(pg, 'battle')
            if m['h'] == 'Two captains, one quarrel': ev = m; await shot(pg, 'feud'); break
            await pg.evaluate("()=>{const m=document.querySelector('#smodal'); const b=(m.className.includes('parley')&&m.querySelector('.mbtns button[data-m=fight]'))||m.querySelector('.mbtns button[data-m=auto]')||m.querySelector('.mbtns .btn.go')||m.querySelector('.mbtns button')||m.querySelector('[data-m]'); if (b) b.click()}")
        check(ev is not None and ev['faces'] == 2 and 'Back Orion' in ev['t'], f"the feud card comes up with both faces and names ({ev and ev['faces']})")
        check(line, 'the battle screen says what the captains are worth')
        await pg.close()

        # on the tactical map
        pg = await fresh(b, errs)
        r = await pg.evaluate("async()=>{" + DUO + """const BT=await import('./js/battle.js'), {S}=await import('./js/state.js'), MO=await import('./js/morale.js'); const d=duo('Sevro','Victra'); BT.fightBattle(d.cf); 
          const mor=MO.M.base.slice(), W=window.__BD.W(), P=W.L.find(x=>x.a.name.startsWith('Sevro')); if (!P) return {mor, none:true}; S.time=Math.max(S.time,1); const mine=()=>S.ships.filter(s=>P.a.recs.includes(s.campRef));
          P.b.ship.hp=P.b.ship.def.hp*.3; W.next=0; BD.fieldTick(); const help=mine().filter(s=>s.helmT>S.time).length; P.b.ship.dead=true; W.next=0; BD.fieldTick(); const g=mine().filter(s=>s.gunT>S.time&&s.gunK>=1.2&&s.loyT>S.time).length;
          return {mor, help, g, n:mine().length};}""")
        check(r['mor'][0] >= 5, f"the friendship is in our morale ({r['mor']})")
        check(not r.get('none') and r['help'] == r['n'] == r['g'] == 5, f"a friend in trouble, then dead: his fleet speeds up, then fights harder ({r})")
        await pg.close(); await b.close()
    for e in errs: print(e)
    check(not errs, 'the page throws nothing')
    print('FAILED: ' + '; '.join(FAILS) if FAILS else 'bonds: all good'); sys.exit(1 if FAILS else 0)
if __name__ == '__main__': asyncio.run(main())
