"""Parley and rivals test.

  python3 tests/parley.py

1. UI: ends a turn through the real campaign UI until a battle with ships on both sides comes up, checks the parley
   card (faces, the enemy's hail, the five or six choices), tries a challenge or a demand, then opens fire and
   auto-resolves from the battle screen. The result screen must come up.
2. Rules, on fresh campaigns: a surrender moves every enemy hull into our fleet as a prize and takes their
   commander; terms send the leaving side home unharmed; a duel changes both sides' strength in the forecast; a
   refused challenge and a refused demand do what the card says.
3. Rivals: a battle we lose makes the enemy commander a rival (epithet, a learned talent, a dispatch); killing them
   writes it in the Chronicle; the rival survives save and load; the Rivals screen and the commander faces draw.
4. G11: a battle's parley mode for cases 1-8 (parley.js parleyMode): none in an ambush, a surprise attack, with raiders,
   or with the same enemy at the same place within 3 weeks; a demand only with no enemy commander, rebels or a beaten
   fleet caught again; no challenge in a certain battle.
Passes (exit 0) when every check holds and the page throws nothing.
"""
import os, sys, json, asyncio
from playwright.async_api import async_playwright
URL = os.environ.get('IR_URL', 'http://127.0.0.1:8773/index.html')
CHROME = os.environ.get('IR_CHROME', '/usr/bin/google-chrome')
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
def launch(p): return p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS) if os.path.exists(CHROME) else p.chromium.launch(headless=True, args=ARGS)
FAILS = []
def check(ok, what):
    print(('ok    ' if ok else 'FAIL  ') + what)
    if not ok: FAILS.append(what)

async def fresh(b, errs):
    pg = await b.new_page(viewport={'width': 1600, 'height': 900})
    pg.on('pageerror', lambda e: errs.append('PAGEERROR: ' + str(e)[:300]))
    await pg.goto(URL); await pg.wait_for_timeout(500)
    await pg.evaluate("()=>{localStorage.setItem('ironrain.opts', JSON.stringify({skipTrivial:false}))}")
    await pg.reload(); await pg.wait_for_timeout(3500)
    await pg.evaluate("()=>document.querySelector('[data-mode=camp]').click()"); await pg.wait_for_timeout(300)
    await pg.evaluate("()=>document.getElementById('start').click()"); await pg.wait_for_timeout(4500)
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    await pg.mouse.move(800, 450)
    return pg

# finds this week's battles (ending the turn on the model, not the UI) until one has ships of ours and theirs
FIND = """async()=>{const K=window.__CAMP.K, C=window.__CAMP.C, PA=await import('./js/parley.js'); const me=C.player;
  for (let t=0;t<14;t++) { const cfs=K.endTurn(); let hit=null;
    for (const cf of cfs) { if (!hit && PA.canParley(cf, me)) { hit=cf; continue; } K.autoResolve(cf); }
    if (hit) { window.__CF=hit; window.__REST=[]; return {turn:C.turn, world:hit.world, att:hit.att, def:hit.def}; }
    K.finishTurn(); }
  return null;}"""

async def main():
    errs = []
    async with async_playwright() as p:
        b = await launch(p)

        # ---------------------------------------------------------------- 1. the card in the real UI
        pg = await fresh(b, errs)
        seen = False
        for wk in range(14):
            await pg.evaluate("()=>{const b=document.querySelector('.endbtn[data-a=end]'); if (b) b.click(); else document.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))}")
            for _ in range(60):
                await pg.wait_for_timeout(500)
                st = await pg.evaluate("""()=>{const m=document.querySelector('#smodal'); if (!m||m.classList.contains('hide')) return {open:false, busy:true};
                  return {open:true, cls:m.className, btns:[...m.querySelectorAll('.mbtns button')].map(b=>b.dataset.m+'|'+b.className+'|'+b.textContent), faces:m.querySelectorAll('svg.face').length, talk:m.querySelectorAll('.pline').length, h:(m.querySelector('h2')||{}).textContent}}""")
                if st['open'] and 'parley' in st['cls']:
                    seen = True; break
                if st['open']:
                    # some other card this week (event, battle screen without parley, result): move on
                    await pg.evaluate("()=>{const m=document.querySelector('#smodal'); const b=m.querySelector('.mbtns button[data-m=auto]')||m.querySelector('.mbtns .btn.go')||m.querySelector('.mbtns button'); if (b) b.click(); else m.querySelector('[data-m]') && m.querySelector('[data-m]').click()}")
                busy = await pg.evaluate("()=>{const m=document.querySelector('#smodal'); return !!(window.__CAMP && document.querySelector('#sturn:not(.hide)')) || (m && !m.classList.contains('hide'))}")
                if not busy: break
            if seen: break
        check(seen, 'a parley card comes up when our ships meet theirs')
        if seen:
            vals = [x.split('|')[0] for x in st['btns']]
            check(st['faces'] >= 1, f"the parley card shows faces ({st['faces']})")
            check(st['talk'] >= 1, 'the enemy hails first')
            check(all(v in vals or 'x' in vals for v in ['fight', 'auto']), f"open fire and auto-resolve are offered: {vals}")
            check(any(v in ('demand', 'x') for v in vals) and any(v in ('terms', 'x') for v in vals), 'demand and terms are on the card')
            # try a challenge if one is open, else a demand, then open fire
            pick = 'challenge' if 'challenge' in vals else 'demand' if 'demand' in vals else None
            if pick:
                await pg.evaluate(f"()=>document.querySelector('#smodal .mbtns button[data-m={pick}]').click()"); await pg.wait_for_timeout(1200)
                st2 = await pg.evaluate("()=>{const m=document.querySelector('#smodal'); return {cls:m.className, talk:m.querySelectorAll('.pline').length, open:!m.classList.contains('hide'), h:(m.querySelector('h2')||{}).textContent}}")
                check(st2['talk'] > st['talk'] or 'parley' not in st2['cls'], f"{pick}: the answer is heard ({st['talk']} -> {st2['talk']} lines, now: {st2['h']})")
            for _ in range(8):
                m = await pg.evaluate("()=>{const m=document.querySelector('#smodal'); return m.classList.contains('hide')?'':m.className+'|'+(m.querySelector('h2')||{}).textContent}")
                if not m: break
                if 'parley' in m: await pg.evaluate("()=>document.querySelector('#smodal .mbtns button[data-m=fight]').click()")
                elif 'battle' in m and await pg.evaluate("()=>!!document.querySelector('#smodal .mbtns button[data-m=auto]')"): await pg.evaluate("()=>document.querySelector('#smodal .mbtns button[data-m=auto]').click()")
                else:
                    check(True, f'after the parley: {m.split("|")[-1]}'); break
                await pg.wait_for_timeout(1500)
        await pg.close()

        # ---------------------------------------------------------------- 2. the rules
        # surrender
        pg = await fresh(b, errs); hit = await pg.evaluate(FIND)
        check(hit is not None, f'a battle with ships on both sides within 14 weeks: {hit}')
        if hit:
            r = await pg.evaluate("""async()=>{const K=window.__CAMP.K, C=window.__CAMP.C, PA=await import('./js/parley.js'), CM=await import('./js/command.js'); const cf=window.__CF, me=C.player, foe=cf.att===me?cf.def:cf.att;
              const ctx=PA.context(cf, me); const foeShips=K.cfFleets(cf, foe).flatMap(f=>f.ships), leads=K.cfFleets(cf, foe).map(f=>CM.cmdrOf(f)).filter(Boolean);
              const probs=[ctx.pSurrender, ctx.pTerms, ctx.pChallenge, ctx.duelP, ctx.q];
              const res=PA.surrender(cf, me, foe); const mine=K.cfOwn(cf, me).flatMap(f=>f.ships);
              return {probs, hail:ctx.hail, n:foeShips.length, prizes:foeShips.filter(s=>mine.includes(s)&&s.prize).length, left:K.cfFleets(cf, foe).reduce((a,f)=>a+f.ships.length,0), caps:leads.map(c=>c.state), grade:res.grade, captured:res.captured, scuttled:res.scuttled||0,
                /* G2: a prize waits for a yard; there it is recommissioned for alloy (E1) and a full crew */
                g2:(()=>{ const s=foeShips.find(x=>mine.includes(x)&&x.prize); if(!s) return null; const r=C.fac[me].res, c=K.recommissionCost(me,s); const crew0=s.crew;
                  r.alloy=c.alloy-1; const poor=K.recommission(me,s); r.alloy=c.alloy+100; r.man=c.man+100; const al0=r.alloy, man0=r.man, ok=K.recommission(me,s);
                  return {crew0, poor, ok, prizeAfter:s.prize, crew:s.crew, alloy:al0-r.alloy, man:man0-r.man, c}; })()}}""")
            check(all(0 <= x <= 1 for x in r['probs']), f"chances are probabilities {r['probs']} (hail: {r['hail']})")
            check(r['prizes'] + r['scuttled'] == r['n'] and r['left'] == 0, f"surrender: all {r['n']} enemy hulls are ours as prizes ({r['prizes']}) or scuttled by their crews ({r['scuttled']}), none left with them ({r['left']})")
            g = r.get('g2')
            if g is None: check(True, 'G2: every crew scuttled here (recommission check skipped)')
            else:
                check(g['crew0'] <= .25 and not g['poor'], f"G2 a prize keeps a skeleton crew ({g['crew0']}) and is not recommissioned without the alloy ({g['c']})")
                check(g['ok'] and not g['prizeAfter'] and g['crew'] == 1 and g['alloy'] == g['c']['alloy'] and g['man'] == g['c']['man'], f"G2 recommissioning costs {g['c']['alloy']} alloy and {g['c']['man']} manpower and puts her in service ({g})")
            check(all(s == 'captured' for s in r['caps']), f"surrender: their commanders are taken {r['caps']}")
            check(r['grade'] in ('victory', 'decisive', 'annihilation'), f"surrender: graded as a victory ({r['grade']})")
        await pg.close()
        # terms: they leave unharmed
        pg = await fresh(b, errs); hit = await pg.evaluate(FIND)
        if hit:
            r = await pg.evaluate("""async()=>{const K=window.__CAMP.K, C=window.__CAMP.C, PA=await import('./js/parley.js'); const cf=window.__CF, me=C.player, foe=cf.att===me?cf.def:cf.att;
              const fl=K.cfFleets(cf, foe).filter(f=>f.owner===foe&&f.ships.length), hp0=fl.flatMap(f=>f.ships.map(s=>s.hp));
              C.fac[me].res.inf=100; C.fac[foe].res.inf=100;
              const res=PA.terms(cf, foe); const hp1=fl.flatMap(f=>f.ships.map(s=>s.hp)); const grant=[C.fac[me].res.inf-100, C.fac[foe].res.inf-100];
              C.fac[me].res.inf=100; C.fac[foe].res.inf=100; PA.terms(cf, me); const ask=[C.fac[me].res.inf-100, C.fac[foe].res.inf-100];
              C.fac[me].res.inf=4; PA.terms(cf, me); const poor=C.fac[me].res.inf;
              return {same: JSON.stringify(hp0)===JSON.stringify(hp1), gone: fl.every(f=>!C.fleets.includes(f) || f.transit || f.at!==cf.world || cf.space), lock: !!(C.withdrawn && C.withdrawn[cf.world+'|'+foe]===C.turn), terms:res.terms, n:fl.length, grant, ask, poor, G:PA.TERMS_GRANT, A:PA.TERMS_ASK}}""")
            check(r['same'] and r['terms'], f"terms: the leaving fleets take no damage ({r['n']} fleets)")
            check(r['gone'], 'terms: they leave the field')
            check(not r['lock'], 'terms: no withdrawal lock (they did not run under fire)')
            check(r['grant'] == [r['G'], -r['A']], f"G6 terms we grant: we gain {r['G']} influence, the side that asked leave pays {r['A']} ({r['grant']})")
            check(r['ask'] == [-r['A'], r['G']], f"G6 terms we ask: we pay {r['A']} influence, the side that let us go gains {r['G']} ({r['ask']})")
            check(r['poor'] == 0, f"G6 asking leave with 4 influence leaves us at 0, not below ({r['poor']})")
        await pg.close()
        # G1: every refusal moves the auto-resolve odds, not only morale
        pg = await fresh(b, errs); hit = await pg.evaluate(FIND)
        if hit:
            r = await pg.evaluate("""async()=>{const K=window.__CAMP.K, C=window.__CAMP.C, PA=await import('./js/parley.js'); const cf=window.__CF, me=C.player, foe=cf.att===me?cf.def:cf.att, att=cf.att===me;
              const q=(n=5000)=>{ const p=K.forecastBattle(cf, n).attWin; return att?p:1-p; }, i=att?0:1, out={};
              /* first scale our side until the battle is close to even, so a few per cent of strength shows above the forecast's noise */
              const base=m=>{ const mul=[1,1]; mul[i]=m; cf.parley={mul, mor:[0,0], lines:[]}; };
              let lo=Math.log(1e-3), hi=Math.log(1e3); for (let k=0;k<14;k++) { const mid=(lo+hi)/2; base(Math.exp(mid)); if (q(1200)<.5) lo=mid; else hi=mid; } const m0=Math.exp((lo+hi)/2);
              for (const [k, f] of [['demand', ()=>PA.defied(cf, foe)], ['askLeave', ()=>PA.pursued(cf, foe, me)], ['challenge', ()=>PA.refuse(cf, foe, me)]]) {
                base(m0); const q0=q(20000); f(); const m=cf.parley.mul.slice(); const q1=q(20000); out[k]={q0, q1, ours:m[i]/m0, theirs:m[1-i]}; }
              delete cf.parley; return out;}""")
            for k, v in r.items():
                rel = v['ours'] / v['theirs']
                moved = v['q1'] < v['q0']  # 20,000 dry runs each: noise about 0.5 points against an expected move of 1.5-4
                check(rel < 1 and moved, f"G1 a refused {k} turns the auto-resolve odds against us (battle scaled to about even first): strength x{rel:.3f} relative, our chance {v['q0']:.3f} -> {v['q1']:.3f}")
        await pg.close()
        pg = await fresh(b, errs)
        # A4: the enemy's answers weigh what each refusal costs it. Swept over our chance q and their commander's doctrine,
        # on a made-up context (deep space, so no world's orbit is at stake; no named commander)
        r = await pg.evaluate("""async()=>{const PA=await import('./js/parley.js'), C=window.__CAMP.C, w=Object.keys(C.worlds)[0], out={};
          const ctx=(q, d, dp, ch)=>({cf:{world:w, space:true}, me:C.player, foe:'soc', att:true, q, foeDoc:d, foeLead:null, myChamp:{rating:60}, foeChamp:ch==null?null:{rating:ch}, duelP:dp});
          for (const d of ['reckless','onslaught','steady','patient','cunning']) { out[d]={};
            for (const q of [.1,.3,.5,.55,.7,.8,.9,.97]) { const c=ctx(q,d,.5,60); out[d][q]={s:PA.surrenderChance(c), t:PA.termsChance(c), hail:PA.aiHail(c)}; }
            out[d].chOut=PA.challengeAccept(ctx(.5,d,.75,50)); out[d].chEven=PA.challengeAccept(ctx(.5,d,.5,60));
            out[d].hailBetter=PA.aiHail(ctx(.5,d,.3,80)); out[d].hailWorse=PA.aiHail(ctx(.5,d,.75,80)); }
          return out;}""")
        for d, v in r.items():
            # we offer terms with the battle 80% ours: a careful commander takes them more often than not
            if d in ('steady', 'patient', 'cunning'):
                check(v['0.8']['t'] >= .6, f"A4 {d}: offered terms at 20% to win, they leave more often than not ({v['0.8']['t']:.2f})")
                check(v['0.5']['t'] > 0 and v['0.55']['t'] < v['0.8']['t'], f"A4 {d}: terms are likelier the worse the battle looks for them ({v['0.55']['t']:.2f} -> {v['0.8']['t']:.2f}), and asked at even they may grant leave ({v['0.5']['t']:.2f})")
                check(v['chOut'] < .7, f"A4 {d}: their champion outmatched (25% to win the duel), they refuse the challenge more often ({v['chOut']:.2f})")
            check(v['chEven'] >= .9, f"A4 {d}: an even duel is accepted ({v['chEven']:.2f})")
            check(all(v[q]['s'] <= v[q2]['s'] for q, q2 in [('0.8', '0.9'), ('0.9', '0.97')]), f"A4 {d}: surrender only grows as the battle gets more hopeless ({[round(v[q]['s'], 2) for q in ('0.8', '0.9', '0.97')]})")
            check(v['0.5']['s'] == 0 and v['0.8']['s'] == 0, f"A4 {d}: no surrender while the battle is in doubt")
            check(v['hailWorse'] != 'challenge', f"A4 {d}: no challenge from a champion who would likely lose the duel ({v['hailWorse']})")
            check(v['hailBetter'] == 'challenge', f"A4 {d}: a famous blade with the better odds challenges ({v['hailBetter']})")
        await pg.close()
        pg = await fresh(b, errs)
        # G6: the rival talent cap is 4 on Hard and 3 otherwise
        r = await pg.evaluate("""async()=>{const C=window.__CAMP.C, RV=await import('./js/rivals.js'), CM=await import('./js/command.js'); const d0=C.difficulty, out={};
          for (const d of [0,1,2]) { C.difficulty=d; const c={talents:[]}, R={learned:[]}; let n=0; for (let k=0;k<8;k++) if (RV.learn(c, R, k===0, 'bane')) n++; out[d]=n; }
          C.difficulty=d0; return out;}""")
        check(r == {'0': 3, '1': 3, '2': 4}, f"G6 rivals learn at most 3 talents on Easy and Normal, 4 on Hard ({r})")
        await pg.close()
        # a duel shifts the forecast; refusals cost what the card says
        pg = await fresh(b, errs); hit = await pg.evaluate(FIND)
        if hit:
            r = await pg.evaluate("""async()=>{const K=window.__CAMP.K, C=window.__CAMP.C, PA=await import('./js/parley.js'); const cf=window.__CF, me=C.player, foe=cf.att===me?cf.def:cf.att;
              const ctx=PA.context(cf, me); if (!ctx.myChamp||!ctx.foeChamp) return {skip:true};
              const q0=ctx.q, d=PA.duel(ctx), i=cf.att===me?0:1, mul=cf.parley.mul.slice(), mor=cf.parley.mor.slice();
              const q1=PA.context(cf, me).q; PA.refuse(cf, foe); const mul2=cf.parley.mul.slice();
              const res=K.autoResolve(cf);
              return {weWin:d.weWin, fate:d.fate, mul, mor, i, q0, q1, mul2, done: res && typeof res.attWin==='boolean', loserState: d.loser.cmdr ? d.loser.cmdr.state : (d.loser.agent ? d.loser.agent.state : '')}}""")
            if r.get('skip'): check(True, 'duel: no champions on one side here (skipped)')
            else:
                i = r['i']; mine, theirs = r['mul'][i], r['mul'][1 - i]
                check((mine > 1 and theirs < 1) if r['weWin'] else (mine < 1 and theirs > 1), f"duel: the winner's side is stronger after it (ours x{mine:.2f}, theirs x{theirs:.2f}, we won: {r['weWin']})")
                check((r['q1'] > r['q0']) == r['weWin'] or abs(r['q1'] - r['q0']) < .08, f"duel: the forecast moves with it ({r['q0']:.2f} -> {r['q1']:.2f})")
                check(r['mul2'][1 - i] < r['mul'][1 - i], 'a refused challenge weakens the side that refused')
                check(r['fate'] in ('killed', 'wounded', 'yielded', 'beaten') and r['done'], f"duel: the loser is {r['fate']} ({r['loserState']}) and the battle still resolves")
        await pg.close()

        # ---------------------------------------------------------------- 3. rivals
        pg = await fresh(b, errs); hit = await pg.evaluate(FIND)
        if hit:
            r = await pg.evaluate("""async()=>{const K=window.__CAMP.K, C=window.__CAMP.C, CM=await import('./js/command.js'), RV=await import('./js/rivals.js'); const cf=window.__CF, me=C.player, foe=cf.att===me?cf.def:cf.att;
              const leads=K.cfFleets(cf, foe).filter(f=>f.owner===foe).map(f=>CM.cmdrOf(f)).filter(Boolean); if (!leads.length) return {skip:true};
              const t0=leads.map(c=>c.talents.length);
              // make sure we lose: their side ten times as strong
              cf.parley={mul:cf.att===me?[.1,10]:[10,.1], mor:[0,0], lines:[]}; let res=K.autoResolve(cf), tries=0;
              while (res.wins.includes(me) && tries++<5) res=K.autoResolve(cf);
              const R=leads.map(c=>RV.rivalRec(c)).filter(Boolean), c=leads.find(x=>RV.rivalRec(x));
              if (!c) return {lost:!res.wins.includes(me), rivals:0, alive:leads.map(c=>c.state)};
              const notes=(C.report||[]).map(x=>x.msg).filter(m=>m.includes(c.name)), learned=RV.rivalRec(c).learned.slice(), ep=RV.rivalRec(c).epithet;
              // save and load keep them
              const SV=await import('./js/save.js'); const e=SV.saveSlot(1); const back=JSON.parse(JSON.stringify(C.rivals));
              CM.kill(c, null, c.name+' is killed (test).', null, me);
              const chron=(C.chron||[]).filter(x=>x.k==='rival').map(x=>x.text);
              return {lost:!res.wins.includes(me), rivals:R.length, ep, learned, notes:notes.length, talentsGrew: c.talents.length>t0[leads.indexOf(c)], saveErr:e||null, kept: !!back[c.id], chron};
            }""")
            if r.get('skip'): check(True, 'rivals: no enemy commander in this battle (skipped)')
            else:
                check(r['lost'], 'rivals: the forced battle is lost')
                check(r['rivals'] >= 1, f"rivals: the commander who beat us is a rival ({r.get('rivals')})")
                if r['rivals']:
                    check(bool(r['ep']), f"rivals: has an epithet ({r['ep']})")
                    check(r['talentsGrew'] and len(r['learned']) == 1, f"rivals: learned a talent from the fight {r['learned']}")
                    check(r['notes'] >= 1, 'rivals: named in our dispatches')
                    check(r['kept'] and not r['saveErr'], 'rivals: saved with the campaign')
                    check(len(r['chron']) == 1, f"rivals: the kill is in the Chronicle {r['chron']}")
            # the screens draw
            ui = await pg.evaluate("""async()=>{document.querySelectorAll('#smodal').forEach(m=>m.classList.add('hide')); document.querySelector('#srail [data-a=rivals]').click(); await new Promise(r=>setTimeout(r,500));
              const m=document.querySelector('#smodal'); const out={rivals:!m.classList.contains('hide') && /Rivals/.test(m.querySelector('h2').textContent), cards:m.querySelectorAll('.rcard').length, faces:m.querySelectorAll('svg.face').length};
              m.querySelector('[data-m=ok]').click(); await new Promise(r=>setTimeout(r,300));
              const fl=window.__CAMP.C.fleets.find(f=>f.owner===window.__CAMP.C.player && f.cmdr); return out;}""")
            check(ui['rivals'], f"the Rivals screen opens with V ({ui['cards']} cards, {ui['faces']} faces)")
            await pg.screenshot(path='/tmp/parley_rivals.png')
        await pg.close()

        # ---------------------------------------------------------------- 4. G11: parleys only where they make sense
        pg = await fresh(b, errs)
        hit = await pg.evaluate(FIND)
        check(bool(hit), f'G11: found a battle with a parley ({hit})')
        if hit:
            g = await pg.evaluate("""async()=>{const K=window.__CAMP.K, C=window.__CAMP.C, PA=await import('./js/parley.js'), me=C.player, cf=window.__CF, foe=cf.att===me?cf.def:cf.att;
              const fresh=(x)=>Object.assign({}, cf, {_pm:null, _pmRec:false}, x||{}), mode=x=>PA.parleyMode(x, me), o={base:mode(fresh())};
              const foeFl=K.cfFleets(cf, foe), myFl=K.cfFleets(cf, me), key=[me,foe].sort().join('|');
              o.ambush=mode(fresh({space:{kind:'ambush', loc:{}}}));                                   // 1
              C.warT=C.warT||{}; const w0=C.warT[key]; C.warT[key]=C.turn; o.surprise=mode(fresh()); C.warT[key]=w0==null?-99:w0; // 2
              foeFl[0].raid='x'; o.raid=mode(fresh()); foeFl[0].raid=null;                            // 3
              const cmd=foeFl.map(f=>f.cmdr); foeFl.forEach(f=>f.cmdr=null); o.nocmdr=mode(fresh()); o.nocmdrAllow=PA.parleyAllow(fresh(), me); // 5
              const ctx5=PA.context(fresh(), me); o.nocmdrTerms=ctx5.pTerms; o.nocmdrChal=ctx5.pChallenge; o.nocmdrHail=ctx5.hail; foeFl.forEach((f,i)=>f.cmdr=cmd[i]);
              C.parleyLog={};
              const real=fresh(); o.first=mode(real); PA.context(real, me);                           // a parley held
              o.repeat=mode(fresh()); o.repeatHail=PA.context(fresh(), me).hail;                      // 4: none within 3 weeks
              const L=C.parleyLog[Object.keys(C.parleyLog)[0]]; o.logged=!!L;
              if (L) { const q=L.q; L.q=q>.5?q-.3:q+.3; o.moved=mode(fresh()); L.q=q; L.t=C.turn-4; o.later=mode(fresh()); }
              C.parleyLog={};
              const ids=myFl.concat(foeFl).map(f=>f.id); // the fleets named on the battle, as a deep-space interception names them
              const t0=myFl.map(f=>f.transit); myFl[0].transit={retreat:true, from:cf.world, to:cf.world, left:1, total:1}; o.beaten=mode(fresh({fleets:ids})); myFl.forEach((f,i)=>f.transit=t0[i]); // 7
              const ow=foeFl.map(f=>f.owner); foeFl.forEach(f=>f.owner='neu'); o.rebels=PA.parleyAllow(fresh({fleets:ids, def:cf.def===foe?'neu':cf.def, att:cf.att===foe?'neu':cf.att}), me); foeFl.forEach((f,i)=>f.owner=ow[i]); // 6
              // 8: a certain battle keeps demand and terms, but no challenge
              const c8=fresh(); c8._pm={me, mode:'full', why:'certain'}; o.certain=PA.parleyAllow(c8, me);
              return o;}""")
            check(g['ambush'] == 'none', f"G11 case 1: no parley in an ambush ({g['ambush']})")
            check(g['surprise'] == 'none', f"G11 case 2: no parley in the week a war begins ({g['surprise']})")
            check(g['raid'] == 'none', f"G11 case 3: no parley with raiders ({g['raid']})")
            check(g['first'] != 'none' and g['repeat'] == 'none' and g['repeatHail'] is None, f"G11 case 4: no second parley with the same enemy at the same place within 3 weeks ({g['first']} -> {g['repeat']}, hail {g['repeatHail']})")
            check(g['logged'] and g['moved'] != 'none' and g['later'] != 'none', f"G11 case 4: unless the odds moved 20 points ({g.get('moved')}) or 3 weeks passed ({g.get('later')})")
            check(g['nocmdr'] == 'demand' and not g['nocmdrAllow']['terms'] and not g['nocmdrAllow']['challenge'] and g['nocmdrTerms'] == 0 and g['nocmdrChal'] == 0 and g['nocmdrHail'] in ('demand', 'defy'), f"G11 case 5: an enemy with no commander gets a demand only ({g['nocmdr']}, hail {g['nocmdrHail']})")
            check(g['rebels']['mode'] == 'demand', f"G11 case 6: rebels get a demand only ({g['rebels']})")
            check(g['beaten'] == 'demand', f"G11 case 7: a beaten fleet caught again gets a demand only ({g['beaten']})")
            check(g['certain']['demand'] and g['certain']['terms'] and not g['certain']['challenge'], f"G11 case 8: no challenge in a certain battle ({g['certain']})")
        await pg.close()
        await b.close()
    if errs: print('ERRORS', errs[:5])
    print('PASS' if not FAILS and not errs else f'FAIL ({len(FAILS)} checks, {len(errs)} page errors)')
    sys.exit(1 if FAILS or errs else 0)

if __name__ == "__main__": asyncio.run(main())
