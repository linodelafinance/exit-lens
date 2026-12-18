/* A reproducible description of a wallet preview. No account data or network writes. */
(() => {
  'use strict';
  const {createPool,assessAtBp,UNIT,units,decimal}=globalThis.ExitCore;
  function preview(pool,q,bp,tol){
    const sale=assessAtBp(pool,q,bp,tol);
    const small=createPool(pool).output(UNIT,bp);
    const scaled=small*BigInt(q), full=units(sale.outputXlm), floor=units(sale.minimumXlm);
    const delta=scaled-full;
    return { ...sale, singleUnitXlm:decimal(small), extrapolatedXlm:decimal(scaled),
      excessXlm:(delta<0n?'-':'')+decimal(delta<0n?-delta:delta),
      misleadingPass:scaled>=floor && full<floor, tradeAuthorized:false };
  }
  function statement(archive,bp){
    if(archive.network!=='testnet'||!Number.isInteger(archive.ledger)||!/^([a-f0-9]{64})$/.test(archive.hash))throw Error('ARCHIVE');
    const pool=archive.pools[0];
    const report=preview(pool,100,bp,20);
    if(!/^([a-f0-9]{64})$/.test(report.poolId)||!/^G[A-Z2-7]{55}$/.test(report.issuer)||report.code!=='FLUTTER')throw Error('ASSET');
    return JSON.stringify({schema:'exit-lens/receipt-v1',network:'testnet',ledger:archive.ledger,
      ledgerHash:archive.hash, model:'single-pool-proportional-withdrawal',
      reserveIn:pool.reserveIn,reserveOut:pool.reserveOut,removedBp:bp,networkFeesIncluded:false,
      result:report})+'\n';
  }
  function validate(rows,descriptor,b64){
    const ops=rows?._embedded?.records;
    if(!Array.isArray(ops)||ops.length!==1)return false;
    const o=ops[0];
    return !!o && o.type==='manage_data' && o.transaction_successful===true &&
      o.transaction_hash===descriptor.hash && o.source_account===descriptor.account &&
      o.name===descriptor.name && o.value===b64;
  }
  globalThis.ExitReceipt=Object.freeze({preview,statement,validate});
})();
