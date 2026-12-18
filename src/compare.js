/* A quote disappearing is a sensitivity test. Never sum overlapping routes. */
function routeCase(data, minimum, excludeBest){
  const threshold=ExitCore.units(minimum);
  if(!threshold || typeof excludeBest!=='boolean')throw Error('TARGET');
  const included=data.slice(excludeBest?1:0);
  const passing=included.filter(p=>ExitCore.units(p.xlm)>=threshold);
  return {minimum:ExitCore.decimal(threshold),excludeBest,remaining:included.length,
    count:passing.length, best:included[0]??null,
    direct:included.find(p=>p.via.length===0)??null,tradeAuthorized:false};
}
function loadRoutes(){
  const r=RouteArchive;
  const paths=ExitLive.paths({_embedded:{records:r.records}},r,ExitCore.units(r.quantity),true);
  return {...r,sellPaths:paths,sellRoutes:ExitLive.compareSales(paths)};
}
function routeShell(id,archived){
  return `<section class="pathcase" id="${id}">
    <div class="between"><h2>${T('Would another path clear?','Une autre route suffit-elle ?')}</h2>${chip(archived?T('Testnet archive','Archive Testnet'):T('Live quote','Devis en direct'))}</div>
    <p class="compact" id="${id}Info"></p>
    <div class="pathcontrols"><label for="${id}Min">${T('Minimum in XLM','Minimum en XLM')}
    <input type="text" inputmode="decimal" autocomplete="off" id="${id}Min" maxlength="20"></label>
    ${button(id+'Drop',T('Remove best path','Retirer la meilleure route'),'action')}</div>
    <div aria-live="polite" id="${id}Chart"></div>
    <details><summary>${T('Path identities & limits','Identité des actifs et limites')}</summary><div id="${id}Ids" class="small body"></div></details>
    ${archived?button('tryRoute',T('Load this asset in the form ↑','Charger cet actif dans le formulaire ↑'),'link'):''}
    </section>`;
}
function attachRoutes(id,data,archived,stillFresh){
  const rows=data.sellPaths;
  const min=$(id+'Min'),drop=$(id+'Drop'),chart=$(id+'Chart');
  const label=p=>[data.code,...p.via.map(a=>a.split(':')[0]),'XLM'].map(esc).join(' → ');
  const pathIds=[data.code+':'+data.issuer,...new Set(rows.flatMap(r=>r.via))];
  const stamp=esc(data.closedAt.replace('T',' ').replace('Z',' UTC'));
  $(id+'Info').innerHTML=exact(data.quantity)+' '+esc(data.code)+' · '+external(base+'ledgers/'+data.ledger,'#'+data.ledger)+' · '+stamp;
  $(id+'Ids').innerHTML=pathIds.map(asset=>'<div class="mono">'+esc(asset)+'</div>').join('')+
    '<p class="mt">'+T('A direct quote can use orders, pools or both. This test hides the top result and keeps the remaining quotes unchanged. Paths may share liquidity. No execution, network fees or holder check is implied.',
    'Un devis direct peut utiliser le carnet et des pools. Le test masque le meilleur résultat sans modifier les autres devis. Les routes peuvent partager la même liquidité. Exécution, frais réseau et solde du détenteur restent à vérifier.')+'</p>';
  min.value=archived?exact('0.0700000'):exact(rows[0]?.xlm||'');
  let excluded=false;
  drop.disabled=!rows.length;
  function paintPaths(){
    if(!archived&&!stillFresh())return;
    drop.textContent=excluded?T('Restore best path','Rétablir la meilleure route'):T('Remove best path','Retirer la meilleure route');
    drop.setAttribute('aria-pressed',String(excluded));
    if(!rows.length){min.disabled=true;chart.textContent=T('No path returned.','Aucune route renvoyée.');return}
    let scenario;
    try{scenario=routeCase(rows,min.value.trim().replace(',','.'),excluded)}
    catch{min.setAttribute('aria-invalid','true');chart.textContent=T('Enter a positive amount with up to 7 decimal places.','Saisis un montant positif avec 7 décimales au maximum.');return}
    min.removeAttribute('aria-invalid');
    const threshold=units(scenario.minimum);
    const top=units(rows[0].xlm);
    const scale=top>threshold?top:threshold;
    const percent=x=>Number(x*10000n/scale)/100;
    const bars=rows.map((p,i)=>{
      const x=units(p.xlm),hidden=excluded&&!i,pass=x>=threshold;
      return `<div class="pathrow${hidden?' removed':''}"><div class="between"><strong>${label(p)}</strong><span>${exact(p.xlm)} XLM ${chip(hidden?T('Excluded','Retirée'):pass?T('Meets','Atteint'):T('Short','Sous le seuil'),hidden?'':pass?'ok':'bad')}</span></div>
        <div class="pathbar"><div style="width:${percent(x)}%;background:var(--${pass?'mint':'purple'})"></div><i style="left:${percent(threshold)}%"></i></div></div>`;
    }).join('');
    let explain=T('No other quote to compare.','Aucun autre devis disponible.');
    if(scenario.best){
      const diff=units(scenario.best.xlm)-threshold;
      explain=(diff<0n?T('Short by ','Manque de '):T('Margin of ','Marge de '))+exact(decimal(diff<0n?-diff:diff))+' XLM';
    }
    const lead=scenario.count+' / '+scenario.remaining+' '+T('above or at the floor','au seuil ou au-dessus');
    const gap=data.sellRoutes.gainOverDirectXlm;
    chart.innerHTML=bars+'<div class="pathverdict"><b>'+lead+'</b><span>'+explain+'</span></div>'+
      (gap!==null&&!excluded?'<p class="small mt">'+T('Best quote over direct path','Écart entre meilleur devis et trajet direct')+' · +'+exact(gap)+' XLM</p>':'');
  }
  min.oninput=paintPaths;
  drop.onclick=()=>{excluded=!excluded;paintPaths()};
  if(archived)$('tryRoute').onclick=()=>{
    fill({...defaults(data),amount:data.quantity});$('symbol').dispatchEvent(new Event('input',{bubbles:true}));
    $('submit').focus();
  };
  paintPaths();
}
