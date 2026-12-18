
const $=id=>document.getElementById(id);
const {units,decimal,UNIT,assessAtBp,createPool}=ExitCore;
const {base}=ExitLive;
const [A,B]=Archive.pools;
const models=Archive.pools.map(createPool);
const state={q:100,bp:0,tol:20,tab:location.hash.endsWith('-routes')?'live':location.hash.endsWith('-payment')?'payment':'stress',lang:/^#fr(?:-|$)/.test(location.hash)?'fr':'en'};
let observer, controller, fetched, lastConfig, expiry;
let priorSale='0.0000000';
const T=(en,fr)=>state.lang==='fr'?fr:en;
const esc=text=>String(text).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const short=id=>id.slice(0,5)+'…'+id.slice(-5);
function fmt(n,d=2){return Number(n).toLocaleString(T('en-US','fr-FR'),{minimumFractionDigits:d,maximumFractionDigits:d})}
const exact=s=>T(s,s.replace('.',','));
const bpText=bp=>fmt(bp/100,bp%100===0?0:2)+T('%',' %');
const external=(url,title)=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title)} ↗</a>`;
const kv=(name,value)=>`<div class="between kv"><span>${name}</span><strong>${value}</strong></div>`;
const flag=v=>v===true?T('Enabled','Activé'):v===false?T('Off','Désactivé'):T('Unknown','Inconnu');
const chip=(txt,style='')=>`<span class="pill ${style}">${txt}</span>`;
const button=(id,txt,cls='')=>`<button type="button" class="${cls}" id="${id}">${txt}</button>`;
const mark=(id,label)=>`<button type="button" id="${id}" class="${state.tab===id?'active':''}" ${state.tab===id?'aria-current="page"':''}>${label}</button>`;
const archiveUrl=base+'ledgers/'+Archive.ledger;
const hero=(title,desc,action='')=>`<div class="hero between"><div><h1>${title}</h1><p>${desc}</p></div>${action}</div>`;
const download=(file,obj)=>{
  const a=document.createElement('a');
  const url=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}));
  a.href=url;a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
};
function mount(){
  observer?.disconnect();controller?.abort();controller=null;clearTimeout(expiry);
  document.documentElement.lang=state.lang;
  $('head').innerHTML=`<div class="bar"><div class="logo"><i class="symbol"></i>Exit Lens</div>
    <nav aria-label="${T('Views','Vues')}">${mark('stress',T('Stress test','Simulation'))}${mark('payment',T('Payment check','Paiement'))}${mark('live',T('Live check','Routes et direct'))}${mark('replay',T('Trade replay','Relecture'))}</nav>
    <div class="row"><span class="net">Stellar Testnet</span>
      <div class="lang">${['en','fr'].map(lang=>button(lang,lang.toUpperCase(),lang===state.lang?'active':'')).join('')}</div>
    </div></div>`;
  $('foot').innerHTML=`<div>${T('Test assets have no monetary value. Read-only. No wallet connection, signing or trading.','Les actifs de test n’ont aucune valeur monétaire. Lecture seule, sans connexion de portefeuille, signature ni ordre.')}</div>`;
  for(const id of ['stress','payment','live','replay']) $(id).onclick=()=>{if(id===state.tab)return;if(state.tab==='live')lastConfig=readForm();state.tab=id;mount()};
  for(const lang of ['en','fr']) $(lang).onclick=()=>{
    if(state.lang===lang)return;
    const values=state.tab==='live'?readForm():null;
    const opened=$('evidence')?.open, showedProofs=$('proofPanel')?.open;
    state.lang=lang;mount();
    if(values)fill(values);
    if(opened&&$('evidence'))$('evidence').open=true;
    if(showedProofs&&$('proofPanel'))$('proofPanel').open=true;
  };
  if(state.tab==='stress')stress();else if(state.tab==='live')live();else if(state.tab==='payment')payment();else replay();
}
function range(id,label,min,max,value,step=1){
  return `<div><div class="between"><label for="${id}">${label}</label><output id="${id}Out" for="${id}"></output></div><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}">`;
}
function setRange(id,value,txt){
  const r=$(id);r.value=value;
  r.style.setProperty('--pct',(100*(value-r.min)/(r.max-r.min))+'%');
  $(id+'Out').textContent=txt;
  r.setAttribute('aria-valuetext',txt);
}
function stress(){
  $('root').innerHTML=hero(T('Same price. Different exits.','Même prix, deux sorties.'),
    T('Two FLUTTER assets, two issuers. Both start at 1 XLM per token. Can you sell at your minimum?',
      'Deux jetons FLUTTER, deux émetteurs. Tous deux valent théoriquement 1 XLM. Quel montant peux-tu récupérer ?'),
    button('export',T('Export scenario ↓','Exporter le scénario ↓'),'action'))+
    `<div class="dashboard">
    <article class="panel chartpanel">
      <div class="between"><h2>${T('Estimated proceeds','Montant estimé')}</h2><div id="badge"></div></div>
      <div class="metrics" id="amounts" aria-live="polite"></div>
      <div class="between plotlabel"><span>${T('XLM received','XLM reçus')}</span><span id="floor" class="dash"></span></div>
      <div class="plot"><canvas id="graph" role="img"></canvas></div>
      <div class="plotlabel center">${T('Share of liquidity removed','Part de liquidité retirée')}</div>
      <div id="outcome" class="callout"></div>
    </article>
    <aside class="panel controls">
      <div class="between"><h2>${T('Exit conditions','Conditions de sortie')}</h2>${button('reset',T('Reset','Réinitialiser'),'link')}</div>
      ${range('q',T('Tokens to sell','Jetons à vendre'),1,200,state.q)}
      <div class="choices">${[1,10,50,100,200].map(n=>button('q'+n,n)).join('')}</div></div>
      <hr>
      ${range('tol',T('Max. discount from spot','Décote maximale'),1,90,state.tol)}
      <p class="nudge" id="tolDesc"></p></div>
      ${range('bp',T('Liquidity removed','Liquidité retirée'),0,9000,state.bp)}
      <div class="choices">${[0,25,50,75].map(n=>button('b'+n,n+'%')).join('')}</div></div>
      <div id="reserves" class="reserves"></div>
      ${button('jump','', 'primary toggle')}
    </aside>
    </div>
    <div class="between actionbar"><span class="small">${T('Archived Testnet data','Données archivées du Testnet')} · ${external(archiveUrl,'#'+Archive.ledger)} · ${Archive.closedAt.replace('T',' ').replace('Z',' UTC')}</span>
    <span class="small">${T('0.30% pool fee included · Network fees excluded','Frais de pool de 0,30 % inclus · Hors frais réseau')}</span></div>
    <section class="panel pad wallet" id="wallet" aria-live="polite"></section>
    ${evidence()}
    ${receiptPanel()}`;
  for(const k of ['q','tol','bp']) $(k).oninput=e=>{state[k]=Number(e.target.value);paint()};
  for(const n of [1,10,50,100,200]) $('q'+n).onclick=()=>{state.q=n;paint()};
  for(const n of [0,25,50,75]) $('b'+n).onclick=()=>{state.bp=n*100;paint()};

  $('reset').onclick=()=>{Object.assign(state,{q:100,bp:0,tol:20});paint()};
  bindReceipts();
  $('raw').onclick=()=>download('exit-lens-horizon.json',Archive);
  $('export').onclick=()=>download('exit-lens-scenario.json',{
    schema:'exit-lens/1',network:'testnet',source:'archive',ledger:Archive.ledger,hash:Archive.hash,
    closedAt:Archive.closedAt,tradeAuthorized:false,
    model:'Separate constant product pools. Proportional liquidity removal. 30 bp pool fee. No network fee, order book, holder check or routing.',
    results:scenarios(),observations:Archive.pools.map(p=>({issuer:p.issuer,pool:p.poolRecord,source:p.poolSource}))
  });
  const canvas=$('graph');
  function scrub(e){
    const ratio=(e.clientX-canvas.getBoundingClientRect().left-36)/(canvas.clientWidth-53);
    state.bp=Math.max(0,Math.min(9000,Math.round(ratio*9000)));paint();
  }
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);scrub(e)};
  canvas.onpointermove=e=>{if(canvas.hasPointerCapture(e.pointerId))scrub(e)};
  observer=new ResizeObserver(()=>draw(scenarios()));observer.observe(canvas.parentElement);paint();
}
function scenarios(){return Archive.pools.map(p=>ExitReceipt.preview(p,state.q,state.bp,state.tol))}
function paint(){
  const {q,tol,bp}=state,results=scenarios();
  setRange('q',q,String(q));setRange('tol',tol,bpText(tol*100));setRange('bp',bp,bpText(bp));
  for (const [prefix,values,val] of [['q',[1,10,50,100,200],q],['b',[0,25,50,75],bp/100]]){
    for(const n of values){
      const b=$(prefix+n);b.classList.toggle('active',n===val);b.setAttribute('aria-pressed',String(n===val));
    }
  }
  const floor=fmt(results[0].minimumXlm);
  $('tolDesc').textContent=T('Require at least ','Minimum de ')+fmt(1-tol/100)+T(' XLM per token.',' XLM par jeton.');
  $('floor').textContent=T('Minimum ','Minimum ')+floor+' XLM';
  const recorded=!bp&&A.samples.some(s=>s.quantity===q);
  $('badge').innerHTML=chip(recorded?T('Archived quote','Devis archivé'):T('Pool simulation','Simulation de pool'));
  $('amounts').innerHTML=results.map((r,i)=>{
    const close=Math.abs(Number(r.outputXlm)-Number(r.minimumXlm))<0.01;
    return `<div class="metric"><div class="row"><i class="dot"></i>Pool ${i?'B':'A'} <span class="mono">${short(r.issuer)}</span></div>
      <div class="big ${close?'precise':''}">${fmt(r.outputXlm,close?7:q<5?4:2)} <small>XLM</small></div>
      ${chip(r.meetsFloor?T('Meets minimum','Seuil atteint'):T('Below minimum','Sous le seuil'),r.meetsFloor?'ok':'bad')}
      <p class="cap">${T('Max. size in whole tokens','Maximum en jetons entiers')} <b>${r.maxWholeTokens}</b></p></div>`;
  }).join('');
  $('reserves').innerHTML='<div class="small">'+T('XLM left in each pool','Réserves de XLM restantes')+'</div>'+Archive.pools.map((p,i)=>{
    const remaining=Number(p.reserveOut)*(1-bp/10000);
    return '<div class="res"><b>'+(i?'B':'A')+'</b><div><i style="width:'+remaining/5+'%"></i></div><span>'+fmt(remaining,Number.isInteger(remaining)?0:2)+'</span></div>';
  }).join('');
  const cut=results[0].maxTotalWithdrawalBp;
  let desc, action, next;
  if(cut===null){
    desc=T('Both pools miss your minimum even at their initial reserves. Reduce the size to test a smaller sale.','Les deux pools sont sous le seuil avant même le retrait. Réduis le nombre de jetons pour tester une vente plus petite.');
    action=T('Reset the scenario','Revenir au scénario initial'); next=0;
  }else if(cut>=9000){
    desc=T('Pool A can still meet this minimum after a 90% withdrawal. The modeled limit is ','Le pool A atteint encore ce minimum après un retrait de 90 %. La limite calculée est de ')+bpText(cut)+'.';
    action=bp===9000?T('Restore liquidity','Rétablir la liquidité'):T('Simulate a 90% withdrawal','Simuler un retrait de 90 %');next=bp===9000?0:9000;
  }else{
    desc=T('Pool A tolerates ','Le pool A tolère ')+
      '<b>'+bpText(cut)+'</b>'+T(' removal. At ',' de retrait. À ')+'<b>'+bpText(cut+1)+'</b>'+
      T(', both pools fall below ',', les deux pools passent sous ')+floor+' XLM.';
    next=bp>cut?cut:cut+1;
    action=T('Set withdrawal to ','Simuler un retrait de ')+bpText(next)+' →';
  }

  $('jump').onclick=()=>{if(cut===null)$('reset').click();else{state.bp=next;paint()}};
  $('jump').textContent=action;
  $('outcome').innerHTML=desc;
  paintWallet(results);
  draw(results);
}
function paintWallet(results){
  const failed=results.filter(r=>r.misleadingPass).length;
  $('wallet').innerHTML=`<div class="between"><h2>${T('What would a wallet show?','Qu’afficherait un portefeuille ?')}</h2>
  ${chip(failed?T('Misleading estimate','Estimation trompeuse'):T('Preview comparison','Comparaison'),failed?'bad':'')}</div>
  <p class="compact">${T('Compare a one-token estimate multiplied by the balance with selling the entire amount at once. Both use the selected pool conditions.',
    'Compare le devis d’un jeton multiplié par le solde à une vente de toute la quantité en une seule fois. Les deux utilisent les conditions choisies.')}</p>
  <div class="cols mt">${results.map((r,i)=>{
    const pct=v=>Math.min(100,Number(v)*100/state.q);
    const bar=(v,cls)=>`<div class="strip"><i class="${cls}" style="width:${pct(v)}%"></i><b style="left:${100-state.tol}%"></b></div>`;
    return `<div class="idblock"><div class="between"><h3>Pool ${i?'B':'A'} · ${short(r.issuer)}</h3>
      ${r.misleadingPass?chip(T('False pass','Faux positif'),'bad'):chip(T('Same verdict','Même verdict'))}</div>
      ${kv(T('1 token × ','1 jeton × ')+r.quantity,exact(r.extrapolatedXlm)+' XLM')}${bar(r.extrapolatedXlm,'basebar')}
      ${kv(T('Full sale','Vente complète'),exact(r.outputXlm)+' XLM')}${bar(r.outputXlm,i?'purplebar':'mintbar')}
      <p class="compact">${T('Difference','Écart')} <b>${exact(r.excessXlm)} XLM</b> · ${T('Marker at ','Repère à ')}${fmt(r.minimumXlm)} XLM</p></div>`;
    }).join('')}</div>
    <div class="actionbar"><span class="compact">${T('Hypothetical wallet preview. No wallet app is being tested.','Exemple de calcul théorique, sans évaluation d’un portefeuille particulier.')}</span>
    <div class="meta">${button('tryWallet',T('Load 100-token example','Exemple de 100 jetons'),'action')}
    ${button('fromStress',T('Test this minimum →','Tester ce minimum →'),'action')}</div></div>`;
  $('tryWallet').onclick=()=>$('reset').click();
  $('fromStress').onclick=()=>{
    selectPaymentArchive(String(state.q),results[0].minimumXlm,state.bp);
    state.tab='payment';mount();window.scrollTo(0,0);
  };
}
function draw(results){
  const el=$('graph');if(!el)return;
  const w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;
  const d=window.devicePixelRatio||1;
  el.width=Math.round(w*d);el.height=Math.round(h*d);
  const c=el.getContext('2d');c.scale(d,d);
  const {bp,q,tol}=state,top=13,bottom=h-28,left=36,right=w-17,
        position=b=>left+(right-left)*b/9000,y=f=>bottom-(bottom-top)*f;
  c.font='11px system-ui';c.textBaseline='middle';
  function line(a,b,x,z,color,dashes=[]){
    c.beginPath();c.setLineDash(dashes);c.moveTo(a,b);c.lineTo(x,z);c.strokeStyle=color;c.lineWidth=1;c.stroke();c.setLineDash([]);
  }
  c.fillStyle='#a1aec4';c.textAlign='right';
  for(let i=0;i<5;i++){
    const n=q*i/4;
    line(left,y(i/4),right,y(i/4),'#2b3545');
    c.fillText(fmt(n,Number.isInteger(n)?0:2),left-6,y(i/4));
  }
  c.textAlign='center';
  for(const x of (w<460?[0,30,60,90]:[0,15,30,45,60,75,90]))c.fillText(x+'%',position(x*100),h-10);
  const floor=y(1-tol/100);
  line(left,floor,right,floor,'#bac5d8',[5,5]);
  line(position(bp),top,position(bp),bottom,'#8397b3',[3,3]);
  const cut=results[0].maxTotalWithdrawalBp;
  if(cut!==null&&cut<9000){
    const x=position(cut);
    line(x,floor,x,bottom,'#81b5a6',[2,4]);
    c.fillStyle='#f6faf8';c.beginPath();c.arc(x,floor,4.2,0,Math.PI*2);c.fill();
    c.textAlign=x>right-70?'right':'left';c.fillText(bpText(cut),x+(x>right-70?-7:7),Math.max(9,floor-12));
  }
  models.forEach((m,i)=>{
    const color=i?'#b3a0ff':'#6de7c6',qty=BigInt(q)*UNIT;
    const cy=b=>y(Number(m.output(qty,b))/Number(qty));
    c.beginPath();for(let x=0;x<=9000;x+=50)c[x===0?'moveTo':'lineTo'](position(x),cy(x));
    c.lineWidth=2.8;c.strokeStyle=color;c.stroke();
    c.lineTo(right,bottom);c.lineTo(left,bottom);c.closePath();
    const g=c.createLinearGradient(0,top,0,bottom);
    g.addColorStop(0,color+'26');g.addColorStop(1,color+'01');c.fillStyle=g;c.fill();
    c.beginPath();c.arc(position(bp),cy(bp),5.5,0,Math.PI*2);c.fillStyle=color;c.fill();c.lineWidth=2;c.strokeStyle='#131a26';c.stroke();
  });
  el.setAttribute('aria-label',T('XLM at the chosen withdrawal, pools A then B. ','XLM au retrait choisi pour les pools A puis B. ')+results.map(r=>exact(r.outputXlm)).join(' / '));
}
function evidence(){
  let count=0;
  const rows=A.samples.map((s,i)=>{
    const cells=Archive.pools.map((p,j)=>{
      const sample=p.samples[i];
      const direct=sample.paths.filter(a=>!a.path.length).map(a=>units(a.destination_amount)).reduce((a,b)=>a>b?a:b,0n);
      const eq=direct===models[j].output(BigInt(s.quantity)*UNIT);
      if(eq)count++;
      return '<td>'+external(sample.source.url,exact(decimal(direct)))+(eq?' ✓':' ×')+'</td>';
    });
    return '<tr><td>'+s.quantity+'</td>'+cells.join('')+'</tr>';
  }).join('');
  return `<details class="panel" id="evidence"><summary>${T('Check the evidence','Vérifier les données')}${chip(count+'/10 '+T('quotes matched','devis reproduits'),count===10?'ok':'bad')}</summary>
    <div class="body">
      <p>${T('These archived direct quotes were fetched from Horizon at the same ledger as both pools. Links request the current state, which may change after a Testnet reset.',
        'Les devis directs archivés et les deux pools correspondent au même registre Horizon. Les liens consultent l’état actuel, susceptible de changer après une réinitialisation du réseau.')}</p>
      <div class="tablewrap"><table><thead><tr><th>FLUTTER</th><th>Pool A · XLM</th><th>Pool B · XLM</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="cols mt">${Archive.pools.map((p,i)=>{
        const risk=ExitRisk.inspect(p.issuerAccount,null,p);
        return `<div class="idblock"><h3>Pool ${i?'B':'A'} · ${p.code} / XLM</h3>
        <code>${p.issuer}</code>
        ${external(p.poolSource.url,fmt(p.reserveOut,0)+' XLM')} · ${external(p.issuerSource.url,T('Issuer flags','Droits de l’émetteur'))}
        ${kv(T('Revocation','Révocation'),flag(risk.rights.revocable))}${kv(T('Issuer clawback flag','Récupération par l’émetteur'),flag(risk.rights.clawback))}</div>`;
      }).join('')}</div>
      <p class="mt">${T('Each curve models a single constant-product pool after proportional withdrawal, assuming the seller already holds transferable tokens. The floor is relative to the initial reserve price. No account or other routes are included. Direct quotes can also use order books. A match does not prove which venue would execute a sale.',
      'Chaque courbe représente un pool à produit constant après retrait proportionnel, pour des jetons déjà détenus et transférables. Le seuil dépend du prix initial. Le calcul exclut les autres routes et les restrictions de compte. Les devis directs peuvent aussi utiliser le carnet d’ordres. Une égalité ne prouve pas le lieu d’exécution.')}</p>
      <div class="actionbar">${external('https://developers.stellar.org/docs/build/guides/transactions/path-payments',T('Stellar documentation','Documentation Stellar'))}${button('raw',T('Download snapshot ↓','Télécharger les données ↓'))}</div>
    </div></details>`;
}


const sampleHolder='GBBMWJ5AYTUDCRHZX7IXBUIBZEWEK2C5M5C5MNXMDRFWMZ33T7BX672Q';
const defaults=p=>({code:p.code,issuer:p.issuer,amount:'100',holder:'',loss:50});
function readForm(){
  return {code:$('symbol').value.trim(),issuer:$('issuer').value.trim(),holder:$('holder').value.trim(),
    amount:$('qty').value.trim().replace(',','.'),loss:Number($('remove').value)};
}
function fill(cfg){
  $('symbol').value=cfg.code;$('issuer').value=cfg.issuer;$('holder').value=cfg.holder;
  $('qty').value=cfg.amount;setRange('remove',cfg.loss,bpText(cfg.loss*100));
}
function empty(){
  return `<div class="empty center"><i class="symbol"></i><h2>${T('Compare both directions','Compare les deux sens')}</h2>
  <p>${T('See the XLM required to acquire a fixed amount, the quote to sell it, and how the pool responds to a liquidity shock.',
    'Compare le coût d’acquisition et le devis de vente pour une même quantité. Observe ensuite l’effet d’un retrait de liquidité.')}</p>
  </div>
  ${kv(T('Data source','Source'),'Horizon · Testnet')}
  ${kv(T('Consistency','Cohérence'),T('One ledger per check','Un seul registre par analyse'))}
  ${kv(T('Account access','Accès au compte'),T('None','Aucun'))}
  <p class="compact mt">${T('The optional public address only checks this asset’s trustline and available balance. Leave it empty for a market-only quote.',
   'L’adresse publique facultative sert à lire les droits et le solde disponible sur cette ligne de confiance. Laisse ce champ vide pour analyser uniquement le marché.')}</p>`;
}
function live(){
  const input=(key,label,placeholder)=>`<label>${label}<input type="text" id="${key}" placeholder="${placeholder}" autocomplete="off" spellcheck="false" autocapitalize="off"></label>`;
  $('root').innerHTML=hero(T('Compare Stellar paths','Comparer les routes Stellar'),
   T('Look up a classic asset by code and issuer. All network requests go to Stellar Testnet.',
   'Recherche un actif classique par code et émetteur. Seul le réseau de test Stellar est interrogé.'))+
   `<div class="livegrid">
   <form id="lookup" autocomplete="off" class="panel pad">
   <div class="between"><h2>${T('Market','Marché')}</h2><div class="meta">${button('loadA','Pool A')}${button('loadB','Pool B')}</div></div>
   <div class="formgrid">${input('symbol',T('Asset code','Code du jeton'),'FLUTTER')}${input('qty',T('Quantity','Quantité'),'100')}</div>
   ${input('issuer',T('Issuer · public address','Émetteur · adresse publique'),'G…')}
   ${input('holder',T('Holder · optional public address','Détenteur · adresse publique facultative'),'G…')}
   <div class="between">${button('sample',T('Use sample holder','Compte exemple'),'link')}${button('clear',T('Clear holder','Effacer le compte'),'link')}</div>
   ${range('remove',T('Simulate withdrawal','Retrait simulé'),0,90,50,5)}</div>
   <button id="submit" class="primary" type="submit">${T('Check on Testnet','Interroger le Testnet')} →</button>
   <p class="small">${T('Only enter public Testnet addresses starting with G. The check sends them to Horizon. No keys or funds required.',
     'Saisis uniquement des adresses publiques de test commençant par G. Elles seront transmises à Horizon. Aucune clé ni somme à fournir.')}</p>
   ${button('routeArchive',T('Show four archived paths','Voir les quatre routes archivées'),'action')}
   </form>
   <article id="results" class="panel pad" aria-live="polite">${routeShell('demoRoutes',true)}</article>
   </div>`;
  fill(lastConfig||{...defaults(RouteArchive),amount:'1'});
  attachRoutes('demoRoutes',loadRoutes(),true);
  function invalidate(){
    if(controller){controller.abort();controller=null}
    $('submit').disabled=false;
    fetched=null;lastConfig=null;$('results').innerHTML=empty();
  }
  $('lookup').oninput=()=>{setRange('remove',Number($('remove').value),bpText($('remove').value*100));invalidate()};
  $('sample').onclick=()=>{$('holder').value=sampleHolder;invalidate()};
  $('clear').onclick=()=>{$('holder').value='';invalidate()};
  for (const [k,p] of [['loadA',A],['loadB',B]]) $(k).onclick=()=>{
    fill({...readForm(),code:p.code,issuer:p.issuer});invalidate();
  };
  const showArchive=()=>{
    invalidate();$('results').innerHTML=routeShell('demoRoutes',true);attachRoutes('demoRoutes',loadRoutes(),true);
  };
  $('routeArchive').onclick=showArchive;
  if(fetched) showLive(fetched);
  $('lookup').onsubmit=async e=>{
    e.preventDefault();invalidate();
    const ctrl=new AbortController();controller=ctrl;
    const cfg=readForm();
    const timer=setTimeout(()=>ctrl.abort(),22000);
    $('submit').disabled=true;
    $('results').innerHTML=`<div class="center empty"><h2>${T('Checking the ledger…','Lecture du registre…')}</h2><p>${T('Comparing paths, reserves and issuer flags.','Comparaison des routes, des réserves et des droits de l’émetteur.')}</p></div>`;
    try{
      const data=await ExitLive.query(cfg,ctrl.signal);
      if(controller!==ctrl||state.tab!=='live')return;
      fetched=data;lastConfig=cfg;showLive(data);
    }catch(error){
      if(controller!==ctrl||state.tab!=='live')return;
      const code=error.message;
      const msg=['INPUT','QUANTITY','DECIMAL','OVERFLOW'].includes(code)?
        T('Check the code, the 56-character G addresses and a positive quantity with at most seven decimals.','Vérifie le code, les adresses G de 56 caractères et la quantité positive de sept décimales au maximum.'):
        code==='POOL_ID'?T('Pool ID does not match this asset and issuer.','L’identifiant du pool ne correspond pas au jeton et à son émetteur.'):
        code==='CRYPTO'?T('Use HTTPS or localhost in a browser with Web Crypto to validate the pool.','Utilise HTTPS ou localhost avec un navigateur compatible Web Crypto pour vérifier le pool.'):
        code==='STALE'?T('Snapshot outside the freshness window. Check your clock and retry.','Relevé trop ancien ou daté du futur. Vérifie ton horloge et réessaie.'):
        code==='HTTP 404'?T('A Testnet account or ledger was not found. The network may have reset.','Compte ou registre de test introuvable. Une réinitialisation est possible.'):
        code==='SKEW'||code==='LEDGER'?T('The data could not be tied to a single ledger. Try again.','Les données ne correspondent pas à un registre unique. Réessaie.'):
        T('The check could not be completed. Check your connection or retry later. The archived simulation remains available.','Vérification impossible. Vérifie ta connexion ou réessaie plus tard. La simulation archivée reste disponible.');
      $('results').innerHTML=`${chip(T('No verified result','Aucun résultat vérifié'),'bad')}<p class="mt">${msg}</p>`;
    }finally{
      clearTimeout(timer);
      if(controller===ctrl&&state.tab==='live'){$('submit').disabled=false;controller=null}
    }
  };
}
function pressure(d){
  if(!d.pool)return '';
  const model=createPool(d.pool), n=units(d.quantity);
  const cap=model.breakpoint(n,state.tol);
  const min=model.minimum(n,state.tol);
  const floor=(min/UNIT)+'.'+String(min%UNIT).padStart(7,'0');
  return kv(T('Minimum at '+state.tol+'% tolerance','Minimum avec '+state.tol+' % de décote'),exact(floor)+' XLM')+
    kv(T('Max. total withdrawal','Retrait total maximal'),cap===null?T('Already below minimum','Déjà sous le seuil'):bpText(cap))+
    '<p class="small mt">'+T('The discount is measured from the initial pool price. Adjust it in Stress test.','La décote est mesurée par rapport au prix initial du pool. Elle se règle dans Simulation.')+'</p>';
}
function showLive(d){
  clearTimeout(expiry);
  const ms=Date.parse(d.closedAt)+60000-Date.now();
  function expire(){
    if(state.tab!=='live'||fetched!==d)return;
    fetched=null;
    $('results').innerHTML=chip(T('Snapshot expired','Relevé expiré'),'bad')+'<p class="mt">'+
      T('Refresh to check the latest ledger. Live quotes expire after 60 seconds.','Relance l’analyse pour obtenir le dernier registre. Les devis expirent après 60 secondes.')+'</p>';
  }
  if(ms<=0||ms>75000)return expire();
  expiry=setTimeout(expire,ms);
  const r=d.risk,sell=d.sellPaths[0],buy=d.buyPaths[0];
  const states={
    unverified:T('Not checked','Non vérifiée'),issuer:T('Issuer account','Compte émetteur'),
    frozen:T('Not authorized','Non autorisée'),limited:T('Liabilities only','Engagements existants seuls'),
    authorized:T('Authorized','Autorisée'),no_line:T('No trustline','Aucune ligne'),unknown:T('Unknown','Inconnue')
  };
  const pathList=paths=>paths.map(p=>`<div class="between route"><span class="mono">${p.via.length?p.via.map(v=>esc(v)).join(' → '):T('Direct','Directe')}</span><b>${exact(p.xlm)} XLM</b></div>`).join('')||T('None returned','Aucune route renvoyée');
  const box=(label,v)=>`<div class="metric"><div class="row"><i class="dot"></i>${label}</div><div class="big">${v?exact(v.xlm)+' <small>XLM</small>':'—'}</div></div>`;
  let hint=!sell?T('No sell path returned. No exit is inferred.','Aucune route de vente obtenue. La sortie reste indéterminée.'):
   T('Market quote only. Holder eligibility is unverified.','Devis de marché seul. La capacité du détenteur reste à vérifier.');
  if(['frozen','limited','no_line'].includes(r.holder))hint=T('The holder cannot sell through this trustline, regardless of the market quote.','Le détenteur ne peut pas vendre via cette ligne, quel que soit le devis du marché.');
  if(d.holderCoverage==='insufficient')hint=T('The available holder balance is too low for this amount.','Le solde disponible du détenteur est insuffisant pour cette quantité.');
  if(sell&&d.holderCoverage==='sufficient')hint=T('The trustline covers the amount. Execution would still depend on fees, other offers and the next ledger.','La ligne couvre cette quantité. L’exécution dépend encore des frais, des autres offres et du prochain registre.');
  $('results').innerHTML=`<div class="between"><h2>${esc(d.code)} / XLM</h2>${external(base+'ledgers/'+d.ledger,'#'+d.ledger)}</div>
    <p class="compact">${T('Snapshot','Relevé')} · ${esc(d.closedAt.replace('T',' ').replace('Z',' UTC'))} · ${esc(short(d.issuer))}</p>
    <div class="metrics">${box(T('Cost to buy','Coût d’achat'),buy)}${box(T('Proceeds to sell','Produit de vente'),sell)}</div>
    <p class="small">${T('Independent quotes for the same quantity at the stated ledger. An actual purchase changes the pool. Network fees excluded.',
    'Devis indépendants pour la même quantité au registre indiqué. Un achat modifie les réserves. Hors frais réseau.')}</p>
    <div class="callout">${hint}</div>
    <div class="mt">${kv(T('Issuer can revoke','Révocation possible'),flag(r.rights.revocable))}
    ${kv(T('Issuer clawback flag','Récupération par l’émetteur'),flag(r.rights.clawback))}
    ${kv(T('Holder trustline','Ligne du détenteur'),states[r.holder])}
    ${r.holder==='authorized'?kv(T('Available to sell','Disponible à la vente'),r.spendable===null?'—':exact(r.spendable))+
    kv(T('Trustline clawback','Récupération sur cette ligne'),flag(r.clawbackEnabled)):''}</div>
    ${routeShell('quotePaths',false)}
    <h3 class="mt">${T('Pool-only simulation','Simulation du pool seul')}</h3>
    ${d.pool?kv(T('Output at observed reserves','Sortie aux réserves observées'),exact(d.poolOnlyXlm)+' XLM')+
    kv(T('After removing ','Après retrait de ')+bpText(d.withdrawalPct*100),exact(d.stressedPoolXlm)+' XLM'):
    '<p class="muted">'+T('No supported direct XLM pool returned.','Aucun pool direct XLM compatible reçu.')+'</p>'}
    ${pressure(d)}
    ${d.pool?button('toPayment',T('Test a minimum payout →','Tester un montant minimum →'),'action mt'):''}
    <details class="panel"><summary>${T('Inspect routes','Examiner les routes')} · ${d.buyPaths.length+d.sellPaths.length}</summary>
    <div class="body"><b>${T('Sell via','Vente via')}</b>${pathList(d.sellPaths)}<br><b>${T('Buy via','Achat via')}</b>${pathList(d.buyPaths)}
    <p class="small mt">${T('Direct paths may use the order book, a pool or both. Paths can overlap and are never added together.','Une route directe peut utiliser le carnet, le pool ou les deux. Des routes peuvent se recouper. Leurs montants ne sont jamais additionnés.')}</p></div></details>
    <div class="actionbar">${external(base+'accounts/'+d.issuer,T('Issuer','Émetteur'))}${d.pool?external(base+'liquidity_pools/'+d.pool.id,'Pool'):''}${button('saveLive',T('Export result ↓','Exporter le résultat ↓'))}</div>`;
  function stillFresh(){
    const age=Date.now()-Date.parse(d.closedAt);
    if(fetched!==d || age>=60000 || age< -15000){expire();return false}
    return true;
  }
  attachRoutes('quotePaths',d,false,stillFresh);
  if(d.pool)$('toPayment').onclick=()=>{
    if(!stillFresh())return;
    selectPaymentSnapshot(d);
    state.tab='payment';mount();window.scrollTo(0,0);
  };
  $('saveLive').onclick=()=>stillFresh()&&download('exit-lens-testnet-'+d.ledger+'.json',{...d,tolerancePct:state.tol,
    maxTotalWithdrawalBp:d.pool?createPool(d.pool).breakpoint(units(d.quantity),state.tol):null,tradeAuthorized:false});
}
function reproduce(r){
  const pool=createPool({reserveIn:r.before.in,reserveOut:r.before.out,feeBp:r.feeBps});
  const receive=pool.output(units(r.amountIn));
  return {value:decimal(receive),match:receive===units(r.amountOut)&&
      units(r.before.in)+units(r.amountIn)===units(r.after.in)&&
      units(r.before.out)-receive===units(r.after.out)&&receive>=units(r.destinationMin)};
}
function replay(){
  const rr=Replay.roundTrip,tr=Replay.trades,proofs=tr.map(reproduce);
  const step=(title,value,unit,foot,cls='')=>`<div class="step"><div class="upper">${title}</div><strong class="${cls}">${exact(value)} <small>${unit}</small></strong><div class="small">${foot}</div></div>`;
  const checks=proofs.filter(p=>p.match).length;
  $('root').innerHTML=hero(T('Five seconds, two trades','Deux échanges en cinq secondes'),
    T('Replay public Testnet trades from their prior pool reserves. These are third-party transactions, separate from the FLUTTER simulation.',
    'Recalcule des échanges publics à partir des réserves précédentes. Ces transactions de tiers sont distinctes de la simulation FLUTTER.'),
    button('source',T('Export receipts ↓','Exporter les preuves ↓'),'action'))+
    `<section class="panel pad">
      <div class="between"><h2>${T('Round trip · Testnet','Aller-retour · Testnet')}</h2>${chip('17 Dec 2026 · UTC')}</div>
      <div class="track">${step(T('Sent','Envoyé'),rr.inputXlm,'XLM','14:57:34 · #6299160')}<span class="arr">→</span>
      ${step(T('Received','Reçu'),tr[0].amountOut,'USD',T('Test asset · no dollar value','Actif de test sans valeur en dollars'))}<span class="arr">→</span>
      ${step(T('Returned','Récupéré'),rr.grossReturnXlm,'XLM','14:57:39 · #6299161','gain')}</div>
      <div class="callout">${T('Network fees for both trades','Frais réseau des deux échanges')} <b>${exact(rr.networkFeesXlm)} XLM</b> &nbsp; · &nbsp; ${T('Net return','Montant net')} <b>${exact(rr.netReturnXlm)} XLM</b> &nbsp; · &nbsp; ${T('Shortfall','Perte')} <strong class="down">${exact(rr.shortfallXlm)} XLM</strong></div>
    </section>
    <section class="panel pad" id="pending"></section>
    <section class="panel pad">
      <div class="between"><h2>${T('Recalculate from reserves','Recalcul à partir des réserves')}</h2>${chip(checks+'/3 '+T('matched','reproduits'),checks===3?'ok':'bad')}</div>
      <div class="tablewrap mt"><table id="receiptTable"><thead><tr><th>${T('Operation','Opération')}</th><th>${T('Sent','Envoyé')}</th><th>${T('Model output','Modèle')}</th><th>${T('Recorded output','Observé')}</th><th>${T('Transaction','Transaction')}</th></tr></thead>
      <tbody>${tr.map((r,i)=>`<tr><td>${[T('Entry','Entrée'),T('Exit','Sortie'),T('Separate example','Autre exemple')][i]}</td><td>${exact(r.amountIn)} ${r.assetIn.split(':')[0]}</td>
      <td>${exact(proofs[i].value)}</td><td>${exact(r.amountOut)} ${r.assetOut.split(':')[0]}</td><td>${external(r.transactionUrl,short(r.hash))}</td></tr>`).join('')}</tbody></table></div>
      <p class="compact mt">${T('Each calculation uses the previous pool effect, the input and the 0.30% fee. The output and both resulting reserves must match exactly. The third example is a single operation in a separate transaction.',
      'Chaque calcul utilise l’état précédent du pool, le montant envoyé et 0,30 % de frais. La sortie et les deux nouvelles réserves doivent concorder exactement. La troisième opération est indépendante.')}</p>
      ${tr.map((r,i)=>`<details class="panel"><summary>#${r.ledger} · ${r.assetIn.split(':')[0]} → ${r.assetOut.split(':')[0]}</summary>
      <div class="body"><code>${r.assetIn} → ${r.assetOut}</code>
      ${kv(T('Input reserve','Réserve d’entrée'),exact(r.before.in)+' → '+exact(r.after.in))}
      ${kv(T('Output reserve','Réserve de sortie'),exact(r.before.out)+' → '+exact(r.after.out))}
      ${kv(T('Required minimum','Minimum exigé'),exact(r.destinationMin))}
      <p class="hash mt">${r.hash}</p><div class="actionbar">${external(r.priorEffectsUrl,T('Previous state','État précédent'))}${external(r.operationUrl,T('Operation','Opération'))}${external(r.effectsUrl,T('Effects','Effets'))}${external(r.transactionUrl,'Transaction')}</div>
      </div></details>`).join('')}
      <p class="small mt">${T('The archive survives Testnet resets. External links can expire. Online verification is available in tools/replay.py.','L’archive reste consultable après une réinitialisation du Testnet. Les liens externes peuvent expirer. Vérification en ligne via tools/replay.py.')}</p>
    </section>`;
  paintDelay();
  $('source').onclick=()=>download('exit-lens-replay.json',Replay);
}

function paintDelay(){
  const target=$('pending');
  let r;
  try { r=ExitMargin.run(Replay,priorSale) }
  catch{target.textContent=T('The archived pair could not be reconciled.','Impossible de vérifier l’enchaînement des deux échanges.');return}
  const choice=(id,label,v)=>button(id,label,v===priorSale?'active':'');
  const cell=(title,v,c='')=>`<div class="step"><div class="upper">${title}</div><strong class="${c}">${exact(v)} <small>XLM</small></strong></div>`;
  target.innerHTML=`<div class="between"><h2>${T('What if someone sold first?','Et si quelqu’un vendait avant toi ?')}</h2>
    ${chip(T('What-if · single pool','Simulation · un seul pool'))}</div>
    <p class="preview-copy">${T('Insert a sale of test USD between the two recorded operations. One last decimal flips the exit from the exact minimum to a failed payment.',
    'Insère une vente de USD de test entre les deux échanges. Une unité sur la dernière décimale suffit à faire passer la sortie du seuil exact à un échec.')}</p>
    <div class="choices">
    ${choice('actual',T('No prior sale','Aucune vente avant'),'0.0000000')}
    ${choice('prevOk',T('Sell ','Vente de ')+exact(r.lastPassTokens)+' USD',r.lastPassTokens)}
    ${choice('prevBad',T('Sell ','Vente de ')+exact(r.firstFailTokens)+' USD',r.firstFailTokens)}</div>
    <div class="track" aria-live="polite">${cell(T('Recorded exit','Sortie observée'),Replay.trades[1].amountOut)}<span class="arr">→</span>
    ${cell(T('Projected quote','Devis simulé'),r.outputXlm,r.meetsFloor?'gain':'down')}<span class="arr">${r.meetsFloor?'≥':'&lt;'}</span>
    ${cell(T('Required minimum','Minimum exigé'),r.minimumXlm)}</div>
    <div class="callout">${r.meetsFloor?chip(T('Meets minimum','Seuil atteint'),'ok'):chip(T('Would fail','Échec simulé'),'bad')} &nbsp;
    ${r.meetsFloor?T('The modeled quote clears the recorded minimum.','Le devis calculé respecte le minimum enregistré.'):
    T('This pool alone would miss the minimum. The projected quote would not be paid.','Ce pool seul passerait sous le minimum. Le montant simulé ne serait pas versé.')}</div>
    <p class="compact mt">${T('Using pre-purchase reserves would give ','Un calcul réalisé avant l’achat donnerait ')}${exact(r.naiveXlm)} XLM.
    ${T('We update both reserves after each swap. Only the no-prior-sale case was observed. Network fees excluded.','Les deux réserves sont recalculées après chaque échange. Seul le scénario sans vente intermédiaire a été observé. Hors frais réseau.')}</p>`;
  for(const [id,value] of [['actual','0.0000000'],['prevOk',r.lastPassTokens],['prevBad',r.firstFailTokens]]){
    $(id).setAttribute('aria-pressed',String(priorSale===value));
    $(id).onclick=()=>{priorSale=value;paintDelay();$(id).focus({preventScroll:true})};
  }
}
function anchors(){
  if(!ExitRisk.isAccountId(Proofs.address)||Proofs.transactions.length!==2)return [];
  const rows=Proofs.transactions.map((r,i)=>({hash:r.hash,account:Proofs.address,
    bp:1902+i,name:'ExitLens:v1:'+(i?'fail':'pass')}));
  return rows.every(r=>/^[0-9a-f]{64}$/.test(r.hash))&&rows[0].hash!==rows[1].hash?rows:[];
}
function receiptPanel(){
  const refs=anchors();
  return `<details class="panel" id="proofPanel"><summary>${T('Reproduce the two boundary reports','Reproduire les deux rapports de seuil')}
    ${chip(refs.length?T('Testnet references','Références Testnet'):T('Local reports','Rapports locaux'))}</summary>
    <div class="body">
      <p>${T('A wallet team can check which minimum and reserves produced a result. These two fixed reports always use pool A, 100 tokens and an 80 XLM minimum. The controls above do not change them.',
      'Une équipe peut vérifier le seuil et les réserves associés au résultat. Ces deux rapports fixes utilisent le pool A, 100 jetons et un minimum de 80 XLM. Les réglages ci-dessus ne les modifient pas.')}</p>
      <div class="cols mt">${[1902,1903].map((bp,i)=>`<div class="idblock"><h3>${bpText(bp)} → ${exact(ExitReceipt.preview(A,100,bp,20).outputXlm)} XLM</h3>
      <code class="hash" id="digest${i}"></code><div class="actionbar">${button('report'+i,T('Get report ↓','Rapport ↓'))}
      ${refs.length?external(base+'transactions/'+refs[i].hash,T('Project receipt','Reçu du projet')):''}</div></div>`).join('')}</div>
      <p class="compact mt">${refs.length?T('Verification compares the SHA-256 of each local report to its Stellar manage_data value. This checks report integrity only. Neither simulation was submitted as a trade.','La vérification compare les empreintes SHA-256 aux valeurs manage_data sur Stellar. Elle contrôle l’intégrité des rapports. Aucune vente simulée n’a été exécutée.'):T('Local SHA-256 digests only. These files have no confirmed on-chain reference.','Empreintes SHA-256 locales. Ces fichiers n’ont pas de référence confirmée sur le réseau.')}</p>
      ${refs.length?`<div class="proofChecks">
        <div>${button('verifyProofs',T('Verify both on Testnet','Vérifier sur le Testnet'),'primary')}<span role="status" id="proofStatus">${T('Read both operations from Stellar Horizon.','Lire les deux opérations sur Stellar Horizon.')}</span></div>
        <div>${button('verifyLocal',T('Check signatures offline','Contrôler les signatures hors ligne'),'action')}<span role="status" id="localStatus">${T('Check archived signatures only. Ledger inclusion requires a live check.','Contrôle des signatures archivées. La confirmation réseau exige un accès en ligne.')}</span></div>
      </div>`:''}
    </div></details>`;
}
async function digestReport(str){
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str)));
  return {hex:Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(''),b64:btoa(String.fromCharCode(...bytes))};
}
function bindReceipts(){
  const refs=anchors();
  for(let i=0;i<2;i++){
    const raw=ExitReceipt.statement(Archive,1902+i), label=$('digest'+i);
    digestReport(raw).then(d=>label.textContent='SHA-256 · '+d.hex).catch(()=>label.textContent=T('Digest unavailable','Empreinte indisponible'));
    $('report'+i).onclick=()=>{
      const a=document.createElement('a'),url=URL.createObjectURL(new Blob([raw],{type:'text/plain'}));
      a.href=url;a.download='EL-'+(i?'fail':'pass')+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
    };
  }
  if(!refs.length)return;
  $('verifyLocal').onclick=async()=>{
    const btn=$('verifyLocal'),txt=$('localStatus');
    btn.disabled=true;txt.textContent=T('Checking…','Contrôle…');txt.className='';
    try{
      const reports=refs.map(d=>ExitReceipt.statement(Archive,d.bp));
      if(await ExitOffline.verify(Published,Proofs,reports)!==true)throw Error('MISMATCH');
      txt.textContent=T('2/2 signatures valid. Offline check only.','2/2 signatures valides. Contrôle hors ligne uniquement.');
      txt.className='gain';
    }catch{
      txt.textContent=T('Unverified. Check the original files and browser support for Ed25519.','Non vérifié. Contrôle les fichiers et la prise en charge d’Ed25519 par le navigateur.');
      txt.className='down';
    }finally{btn.disabled=false}
  };
  $('verifyProofs').onclick=async()=>{
    const btn=$('verifyProofs'),txt=$('proofStatus'),ctrl=new AbortController();
    const timeout=setTimeout(()=>ctrl.abort(),14000);
    controller=ctrl;btn.disabled=true;txt.className='';txt.textContent=T('Checking…','Contrôle…');
    try{
      const passed=await Promise.all(refs.map(async descriptor=>{
        const expected=await digestReport(ExitReceipt.statement(Archive,descriptor.bp));
        const res=await fetch(base+'transactions/'+descriptor.hash+'/operations?limit=2',
          {signal:ctrl.signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
        if(!res.ok)throw Error('HTTP');
        return ExitReceipt.validate(await res.json(),descriptor,expected.b64);
      }));
      txt.className=passed.every(Boolean)?'gain':'down';
      txt.textContent=passed.every(Boolean)?T('2/2 report digests match Testnet.','2/2 empreintes confirmées sur le Testnet.'):
        T('Mismatch. Do not rely on these reports.','Écart constaté. Ne te fie pas à ces rapports.');
    }catch{txt.className='down';txt.textContent=T('Testnet unavailable. Try the offline check.','Testnet inaccessible. Essaie le contrôle hors ligne.')}
    finally{clearTimeout(timeout);btn.disabled=false;if(controller===ctrl)controller=null}
  };
}
mount();
