/* A wallet regression case. Only the pool and its ledger enter the export.
 * Leaving Live check freezes the sample. It cannot become a live quote here.
 */
let paymentInput;
function selectPaymentArchive(q='100',minimum='80',bp=1902){
  paymentInput={source:'archive',sample:Archive,q,minimum,bp};
}
function selectPaymentSnapshot(data){
  const {ledger,hash,closedAt,pool,quantity,withdrawalPct}=data;
  const target=createPool(pool).minimum(units(quantity),state.tol);
  paymentInput={source:'snapshot',sample:{ledger,hash,closedAt,pools:[pool]},
    q:quantity,minimum:target>0n&&target<(1n<<63n)?decimal(target):'',bp:withdrawalPct*100};
}
function payment(){
  if(!paymentInput)selectPaymentArchive();
  const form=paymentInput;
  const {sample,source}=form;
  const isArchive=source==='archive';
  const code=esc(sample.pools[0].code);
  const decimalInput=(id,label)=>`<label for="${id}">${label}<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" id="${id}"></label>`;
  $('root').innerHTML=hero(T('Will the payment clear?','Le montant suffit-il ?'),
     T('Set a minimum in test XLM. Find the smallest token amount that reaches it after a liquidity withdrawal.',
       'Fixe un minimum en XLM de test. Calcule la quantité de jetons nécessaire après un retrait de liquidité.'),
     button('payExport',T('Export payment test ↓','Exporter le test ↓'),'action'))+
    `<div class="payout">
      <form class="panel pad payForm" id="payForm">
        <div class="between"><h2>${T('Payment terms','Conditions')}</h2>${button('payReset',T('Reset','Réinitialiser'),'link')}</div>
        ${decimalInput('payQty',T('Tokens available','Jetons disponibles')+' · '+code)}
        ${decimalInput('payMinimum',T('Minimum to receive','Minimum à recevoir')+' · XLM')}
        ${range('payBp',T('Liquidity removed','Liquidité retirée'),0,10000,form.bp)}</div>
        <div class="choices" id="payChoices">
          ${button('payZero',bpText(0))}${button('payPass',bpText(1902))}${button('payFail',bpText(1903))}${button('payHalf',bpText(5000))}
        </div>
        <p class="compact">${T('The model removes the same percentage of both reserves. It includes a 0.30% pool fee.','Le modèle réduit les deux réserves du même pourcentage et inclut les frais du pool de 0,30 %.')}</p>
        <hr>
        <p class="small">${T('For a different asset, use Live check and select “Test a minimum payout”.','Pour un autre actif, ouvre Analyse en direct et sélectionne « Tester un montant minimum ».')}</p>
      </form>
      <section id="payView" aria-live="polite" aria-atomic="true"></section>
    </div>
    <div class="actionbar paySource">
      <span class="compact">${isArchive?T('Testnet archive','Archive Testnet'):T('Frozen Testnet snapshot','Relevé de test figé')} ·
      ${external(base+'ledgers/'+sample.ledger,'#'+sample.ledger)} · ${esc(sample.closedAt.replace('T',' ').replace('Z',' UTC'))}</span>
      ${button('payExample',T('Load the 80 XLM example','Charger l’exemple à 80 XLM'),'action')}
    </div>
    <details class="panel"><summary>${T('What does this test cover?','Que couvre ce test ?')}</summary>
      <div class="body">
        <p>${T('Each result models one pool at a fixed ledger. It ignores order books, alternate paths, network fees and holder permissions. A payout above the minimum cannot guarantee execution. The required quantity is a mathematical threshold.','Chaque résultat simule un pool à un registre donné. Les carnets, les autres routes, les frais réseau et les autorisations du détenteur sont exclus. Le seuil mathématique ne garantit aucune exécution.')}</p>
        <p>${T('Export a JSON case. With Node.js 22+ at the project root, check the file locally using','Exporte un cas JSON. Avec Node.js 22 ou plus à la racine du projet, vérifie le fichier localement avec')} <code>node tools/check-payment.cjs --verify exit-lens-payment.json</code>.</p>
        <p>${T('The file contains public pool data and inputs. It omits holder details. Recomputing a frozen snapshot verifies arithmetic only.','Le fichier contient les données publiques du pool et les paramètres, sans données du détenteur. Le recalcul d’un relevé figé vérifie uniquement les calculs.')}</p>
        ${sample.pools.map(p=>`<div class="idblock mt"><h3>${esc(p.code)} / XLM</h3><code>${esc(p.issuer)}</code><code>${esc(p.id)}</code></div>`).join('')}
      </div>
    </details>`;
  $('payQty').value=exact(form.q);
  $('payMinimum').value=exact(form.minimum);
  $('payForm').onsubmit=e=>e.preventDefault();
  $('payForm').oninput=()=>{
    form.q=$('payQty').value.trim().replace(',','.');
    form.minimum=$('payMinimum').value.trim().replace(',','.');
    form.bp=Number($('payBp').value);update();
  };
  $('payExample').onclick=()=>{selectPaymentArchive();payment()};
  $('payReset').onclick=()=>{Object.assign(form,form.start);payment()};
  if(!form.start)form.start={q:form.q,minimum:form.minimum,bp:form.bp};
  const picks=[['payZero',0],['payPass',1902],['payFail',1903],['payHalf',5000]];
  for(const [id,bp] of picks)$(id).onclick=()=>{form.bp=bp;update()};
  function update(){
    setRange('payBp',form.bp,bpText(form.bp));
    for(const [id,bp] of picks){
      $(id).classList.toggle('active',bp===form.bp);
      $(id).setAttribute('aria-pressed',String(bp===form.bp));
    }
    const save=$('payExport');
    save.disabled=true;save.onclick=null;
    const valid=s=>{try{return units(s)>0n}catch{return false}};
    $('payQty').setAttribute('aria-invalid',String(!valid(form.q)));
    $('payMinimum').setAttribute('aria-invalid',String(!valid(form.minimum)));
    let results;
    try{
      results=sample.pools.map(({code,issuer,id,feeBp,reserveIn,reserveOut})=>{
        const pool={code,issuer,id,feeBp,reserveIn,reserveOut};
        return {pool,calculation:ExitLimit.analyze(pool,form.q,form.minimum,form.bp)};
      });
    }catch(error){
      const errorText=error.message==='OVERFLOW'?
        T('Amount or reserve exceeds the supported range.','Montant ou réserve hors limites.'):
        T('Enter positive amounts with up to seven decimals.','Saisis des montants positifs avec sept décimales au maximum.');
      $('payView').innerHTML=`<div class="panel pad down" role="alert">${errorText}</div>`;
      return;
    }
    const {ledger,hash,closedAt}=sample;
    const file={schema:'exit-lens/payment-v1',network:'testnet',source,ledger,hash,closedAt,tradeAuthorized:false,results};
    save.onclick=()=>download('exit-lens-payment.json',file);save.disabled=false;
    renderPayments(results,isArchive);
  }
  update();
}
function renderPayments(results,isArchive){
  const first=results[0].calculation;
  const unit=' XLM';
  const rounded=s=>{const c=(units(s)+50000n)/100000n;return exact((c/100n)+'.'+String(c%100n).padStart(2,'0'))};
  const fixed=s=>exact(s.replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,''));
  const close=results.find(({calculation:r})=>rounded(r.output)===rounded(r.minimum)&&r.output!==r.minimum);
  const title=isArchive?T('Two issuers, one target','Deux émetteurs, un objectif'):T('Frozen pool simulation','Simulation sur relevé figé');
  const lead=close?T('Rounding hides the difference','L’arrondi masque l’écart'):title;
  const subtitle=close?
    T('The target and the modeled payout for ','Le seuil et la sortie simulée pour ')+
      (isArchive?(close===results[0]?'A':'B'):esc(close.pool.code))+
      T(' both round to ',' s’arrondissent tous deux à ')+rounded(first.minimum)+
      T(' XLM. The full seven decimals determine the result.',' XLM. Les sept décimales déterminent le résultat.'):
    isArchive?T('Each issuer is a separate asset. You cannot combine the two balances.','Les jetons des deux émetteurs sont distincts. Leurs soldes ne se cumulent pas.'):
    T('Uses a saved pool state. Permissions, balances and live quotes are excluded.','Calcul sur réserves figées, sans les droits, soldes ni devis en direct.');
  $('payView').innerHTML=`<article class="panel pad payHeading"><div class="between"><h2>${lead}</h2>${chip(T('Simulation','Simulation'))}</div>
    <p class="compact">${subtitle}</p></article>
    <div class="payCards ${isArchive?'':'one'}">${results.map(({pool,calculation:r},i)=>{
      const u=esc(pool.code), style=r.passes?'ok':'bad';
      const msg=r.passes?T('Minimum met','Seuil atteint'):T('Below minimum','Sous le seuil');
      const sign=r.passes?'+':'−';
      const fraction=r.passes?100:Number(units(r.output)*10000n/units(r.minimum))/100;
      const limit=r.breakpoint===null?T('Already short at 0%','Insuffisant à 0 %'):bpText(r.breakpoint);
      const req=r.requiredQuantity===null?T('Unreachable','Inaccessible'):fixed(r.requiredQuantity)+' '+u;
      return `<article class="panel pad payCard" data-pool="${i}" data-pass="${r.passes}">
        <div class="between"><h3><span class="dot"></span> ${isArchive?(i?'Pool B':'Pool A'):u}</h3>${chip(msg,style)}</div>
        <div class="mono muted">${u} · ${esc(short(pool.issuer))}</div>
        <div class="payOutput">${exact(r.output)} <small>XLM</small></div>
        <div class="payBar"><span style="width:${fraction}%"></span></div>
        <div class="payDelta ${r.passes?'gain':'down'}">${sign}${exact(r.gap)} XLM ${T('vs target','par rapport au seuil')}</div>
        ${kv(T('Minimum','Seuil'),fixed(r.minimum)+unit)}
        ${kv(T('Before withdrawal','Avant retrait'),fixed(r.baseline)+unit)}
        ${kv(T('Max. withdrawal','Retrait maximal'),limit)}
        <div class="need"><div class="compact">${T('Minimum tokens required','Quantité minimale requise')}</div>
          <strong>${req}</strong></div>
      </article>`;
    }).join('')}</div>
    <p class="compact payFoot">${T('Pool math only. No account checks, network fees or other routes.','Calcul limité au pool, hors contraintes de compte, frais réseau et autres routes.')}</p>`;
}
