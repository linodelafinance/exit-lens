/* All network reads are opt-in. The user supplies a classic asset, never a URL. */
(() => {
  'use strict';
  const base='https://horizon-testnet.stellar.org/';
  const {units,decimal,createPool}=globalThis.ExitCore;
  const {isAccountId,publicKeyBytes,inspect}=globalThis.ExitRisk;
  const fail=reason=>{throw Error(reason)};
  const typeOfCode=code=>code.length<=4?'credit_alphanum4':'credit_alphanum12';
  const isHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
  const isLedger=value=>Number.isSafeInteger(value)&&value>=1&&value<=0xffffffff;
  function validate(args){
    if (!args||typeof args.code!=='string'||!/^[a-zA-Z0-9]{1,12}$/.test(args.code)||!isAccountId(args.issuer)||
        (args.holder!=null&&args.holder!==''&&!isAccountId(args.holder))) fail('INPUT');
    if (!units(args.amount)) fail('QUANTITY');
    if (!Number.isInteger(args.loss)||args.loss<0||args.loss>90) fail('INPUT');
  }
  async function get(route,signal){
    const res=await fetch(base+route,{method:'GET',credentials:'omit',cache:'no-store',
      redirect:'error',referrerPolicy:'no-referrer',signal});
    if(!res.ok) fail('HTTP '+res.status);
    const header=res.headers.get('latest-ledger');
    if(typeof header!=='string'||!/^[1-9]\d{0,9}$/.test(header)||!isLedger(Number(header))) fail('LEDGER');
    const ledger=Number(header);
    return {ledger,data:await res.json()};
  }
  function paths(data,asset,q,sell){
    if(typeof asset?.code!=='string'||!/^[a-zA-Z0-9]{1,12}$/.test(asset.code)||
      !isAccountId(asset.issuer)||typeof q!=='bigint'||q<=0n||typeof sell!=='boolean')fail('INPUT');
    const rows=data?._embedded?.records;
    if(!Array.isArray(rows)) fail('BAD_DATA');
    const left=sell?'source':'destination',right=sell?'destination':'source';
    const routes=new Map();
    for(const p of rows){
      if(!p||p[left+'_asset_type']!==typeOfCode(asset.code)||p[right+'_asset_issuer']!=null||p[right+'_asset_code']!=null||p[left+'_asset_code']!==asset.code||p[left+'_asset_issuer']!==asset.issuer||
        p[right+'_asset_type']!=='native'||units(p[left+'_amount'])!==q||!Array.isArray(p.path)||p.path.length>5)fail('BAD_DATA');
      const amount=units(p[right+'_amount']);
      if(!amount)fail('BAD_DATA');
      // Native XLM is already an endpoint. Every intermediate must be
      // credit and distinct from the other endpoint and earlier legs.
      const seen=new Set([asset.code+':'+asset.issuer]),via=[];
      for(const a of p.path){
        if(typeof a?.asset_code!=='string'||a.asset_type!==typeOfCode(a.asset_code)||!isAccountId(a.asset_issuer)||!/^[a-zA-Z0-9]{1,12}$/.test(a.asset_code))fail('BAD_DATA');
        const id=a.asset_code+':'+a.asset_issuer;
        if(seen.has(id))fail('BAD_DATA');
        seen.add(id);
        via.push(id);
      }
      // Both endpoints and the issued quantity are fixed. An identical
      // sequence cannot justify two conflicting payouts in one snapshot.
      const key=via.join(',');
      if(routes.has(key)&&routes.get(key).amount!==amount)fail('BAD_DATA');
      routes.set(key,{amount,via,key});
    }
    return [...routes.values()].sort((a,b)=>{
      if(a.amount!==b.amount)return (a.amount>b.amount?1:-1)*(sell?-1:1);
      return a.via.length-b.via.length||(a.key<b.key?-1:a.key>b.key?1:0);
    }).map(({amount,via})=>({xlm:decimal(amount),via}));
  }
  function compareSales(routes){
    const best=routes[0]??null;
    const direct=routes.find(r=>!r.via.length)??null;
    const alternative=routes.find(r=>r.via.length)??null;
    const gap=route=>decimal(units(best.xlm)-units(route.xlm));
    return {
      best,direct,alternative,
      gainOverDirectXlm:direct&&alternative?gap(direct):null,
      gapToSecondXlm:routes.length>1?gap(routes[1]):null
    };
  }
  function marketPool(data,asset){
    const rows=data?._embedded?.records;
    if(!Array.isArray(rows))fail('BAD_DATA');
    const name=asset.code+':'+asset.issuer;
    const matches=rows.filter(r=>r?.type==='constant_product'&&r.fee_bp===30&&
      Array.isArray(r.reserves)&&r.reserves.length===2&&r.reserves.some(v=>v?.asset===name)&&r.reserves.some(v=>v?.asset==='native'));
    if(!matches.length)return null;
    if(matches.length!==1||!isHash(matches[0].id))fail('BAD_DATA');
    const r=matches[0];
    const x=r.reserves.find(v=>v.asset===name).amount,y=r.reserves.find(v=>v.asset==='native').amount;
    if(!units(x)||!units(y))return null;
    return {code:asset.code,issuer:asset.issuer,id:r.id,feeBp:r.fee_bp,reserveIn:x,reserveOut:y};
  }
  // The ID binds the two assets and the fee. It cannot authenticate reserves.
  // Stellar XDR sorts native before both classic credit asset types.
  async function poolId(code,issuer){
    const key=publicKeyBytes(issuer);
    if(!key||typeof code!=='string'||!/^[a-zA-Z0-9]{1,12}$/.test(code))fail('INPUT');
    if(!globalThis.crypto?.subtle)fail('CRYPTO');
    const width=code.length<=4?4:12;
    // LiquidityPoolParameters: constant-product (0), native (0), credit
    // type (1 or 2), padded code, Ed25519 (0), public key, fee in bp.
    const xdr=new Uint8Array(52+width);
    const view=new DataView(xdr.buffer);
    view.setUint32(8,width===4?1:2);
    xdr.set(new TextEncoder().encode(code),12);
    xdr.set(key,16+width);
    view.setUint32(48+width,30);
    const hash=await globalThis.crypto.subtle.digest('SHA-256',xdr);
    return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  }
  // Synchronous decoding only. query() checks the reported pool ID
  // against the expected parameters before returning a live observation.
  function combine(records,args){
    validate(args);
    if(!Array.isArray(records)||records.length!==(args.holder?5:4))fail('BAD_DATA');
    const [issuer,book,sale,buy,holder]=records;
    if(!issuer||!book||!sale||!buy||!!args.holder!==!!holder)fail('BAD_DATA');
    if(!isLedger(issuer.ledger)||records.some(r=>r.ledger!==issuer.ledger))fail('SKEW');
    const matches=(a,id)=>a?.account_id===id&&(a.id===undefined||a.id===id);
    if(!matches(issuer.data,args.issuer)||(holder&&!matches(holder.data,args.holder)))fail('IDENTITY');
    // An object can be older than the snapshot, never newer.
    function checkRevision(row){
      const rev=row?.last_modified_ledger;
      if(rev!==undefined&&(!isLedger(rev)||rev>issuer.ledger))fail('SKEW');
    }
    checkRevision(issuer.data);
    checkRevision(holder?.data);
    if(Array.isArray(holder?.data.balances))holder.data.balances.forEach(checkRevision);
    if(Array.isArray(book.data?._embedded?.records))book.data._embedded.records.forEach(checkRevision);
    const q=units(args.amount);
    const pool=marketPool(book.data,args);
    const risk=inspect(issuer.data,holder?.data,args);
    const sellPaths=paths(sale.data,args,q,true),buyPaths=paths(buy.data,args,q,false);
    const model=pool&&createPool(pool);
    return {
      network:'testnet',source:'Horizon',ledger:issuer.ledger,code:args.code,issuer:args.issuer,quantity:decimal(q),
      risk,holderCoverage:risk.holder==='authorized'&&risk.spendable!==null?
        (units(risk.spendable)>=q?'sufficient':'insufficient'):'unverified',
      sellPaths,sellRoutes:compareSales(sellPaths),buyPaths,pool,withdrawalPct:args.loss,
      poolOnlyXlm:model?decimal(model.output(q)):null,
      stressedPoolXlm:model?decimal(model.output(q,args.loss*100)):null,
      scope:'Market quotes are independent. No execution, no future exit guarantee. Excludes network fees.'
    };
  }
  function urls(args){
    validate(args);
    const {issuer,holder,amount,code}=args;
    const type=code.length<=4?'credit_alphanum4':'credit_alphanum12';
    const routes=['accounts/'+issuer,'liquidity_pools?reserves='+encodeURIComponent('native,'+code+':'+issuer),
      'paths/strict-send?'+new URLSearchParams({source_asset_type:type,source_asset_code:code,
        source_asset_issuer:issuer,source_amount:amount,destination_assets:'native'}),
      'paths/strict-receive?'+new URLSearchParams({destination_asset_type:type,destination_asset_code:code,
        destination_asset_issuer:issuer,destination_amount:amount,source_assets:'native'})];
    if(holder) routes.push('accounts/'+holder);
    return routes;
  }
  async function query(input,signal){
    // Pair posted form values with their own responses even if the caller edits them.
    const args={...input};
    const routes=urls(args);
    for(let i=0;i<3;i++){
      signal?.throwIfAborted?.();
      const rows=await Promise.all(routes.map(r=>get(r,signal)));
      if(rows.every(r=>r.ledger===rows[0].ledger)){
        const result=combine(rows,args);
        if(result.pool && result.pool.id!==await poolId(args.code,args.issuer))fail('POOL_ID');
        signal?.throwIfAborted?.();
        const res=await fetch(base+'ledgers/'+result.ledger,{signal,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
        if(!res.ok)fail('HTTP '+res.status);
        const chain=await res.json();
        signal?.throwIfAborted?.();
        if(chain?.sequence!==result.ledger||typeof chain.closed_at!=='string'||
           !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(chain.closed_at)||
           !isHash(chain.hash))fail('BAD_DATA');
        const closed=Date.parse(chain.closed_at);
        if(!Number.isFinite(closed)||new Date(closed).toISOString().slice(0,19)!==chain.closed_at.slice(0,19))fail('BAD_DATA');
        // A stalled indexer can return fully consistent yet stale observations.
        // Apply this freshness gate only on new network reads, never on archives.
        const age=Date.now()-closed;
        if(age>60000||age< -15000)fail('STALE');
        return {...result,closedAt:chain.closed_at,hash:chain.hash};
      }
      if(i<2)await new Promise(r=>setTimeout(r,350));
    }
    fail('SKEW');
  }
  globalThis.ExitLive=Object.freeze({query,urls,combine,poolId,base,paths,compareSales});
})();
