/* Pool math: atomic units, 7 decimal places. No DOM, I/O or wallet. */
(() => {
  'use strict';
  const UNIT = 10000000n;
  const MAX = (1n << 63n) - 1n;
  const BPS = 10000n;
  function units(s) {
    if (typeof s !== 'string' || !/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,7})?$/.test(s)) throw Error('DECIMAL');
    const [whole, fraction=''] = s.split('.');
    const n = BigInt(whole)*UNIT + BigInt(fraction.padEnd(7,'0'));
    if (n>MAX) throw Error('OVERFLOW');
    return n;
  }
  function decimal(n) {
    if (typeof n !== 'bigint' || n<0n) throw Error('UNITS');
    return (n/UNIT)+'.'+String(n%UNIT).padStart(7,'0');
  }
  function checkInteger(n,min,max) {
    if (!Number.isSafeInteger(n) || n<min || n>max) throw Error('RANGE');
  }
  function createPool(pool) {
    const x=units(pool.reserveIn), y=units(pool.reserveOut);
    if (!x || !y || pool.feeBp!==30) throw Error('INVALID_POOL');
    const f=BPS-BigInt(pool.feeBp);
    // Proportional shock: both reserves scaled by the same fraction.
    // Keep virtual reserves rational until the final round-down.
    function output(q, removedBp=0) {
      checkInteger(removedBp,0,10000);
      if (typeof q!=='bigint' || q<=0n || q>MAX) throw Error('QUANTITY');
      const kept=BPS-BigInt(removedBp);
      if (q+((x*kept+BPS-1n)/BPS)>MAX) throw Error('OVERFLOW');
      return y*kept*q*f / (x*kept*BPS + q*f*BPS);
    }
    function minimum(q, discount) {
      if (typeof q!=='bigint' || q<=0n || q>MAX) throw Error('QUANTITY');
      checkInteger(discount,1,90);
      const n=y*q*BigInt(100-discount);
      return (n+x*100n-1n)/(x*100n);
    }
    // Largest number of basis points that can leave and still clear the original floor.
    function breakpoint(q,discount) {
      const min=minimum(q,discount);
      if(output(q,0)<min) return null;
      let a=0, b=10000;
      while(b-a>1) {
        const m=(a+b)>>1;
        if(output(q,m)>=min) a=m;
        else b=m;
      }
      return a;
    }
    // The archive uses equal reserves. Only return a whole-token cap where
    // the floor per whole token is exactly representable in atomic units.
    function wholeCap(removedBp,discount) {
      checkInteger(removedBp,0,10000);
      checkInteger(discount,1,90);
      if (y*UNIT*BigInt(100-discount)%(x*100n)) return null;
      const kept=BPS-BigInt(removedBp);
      const tolerance=BigInt(100-discount);
      const cap=x*kept*(100n*f-tolerance*BPS)/(BPS*f*tolerance*UNIT);
      const overflowCap=(MAX-((x*kept+BPS-1n)/BPS))/UNIT;
      return Number(cap<overflowCap ? cap : overflowCap);
    }
    return Object.freeze({output,minimum,breakpoint,wholeCap});
  }
  function assess(pool,quantity,loss,discount) {
    checkInteger(loss,0,90);
    return assessAtBp(pool,quantity,loss*100,discount);
  }
  function assessAtBp(pool,quantity,removedBp,discount) {
    checkInteger(quantity,1,200);
    checkInteger(removedBp,0,9000);
    const model=createPool(pool), q=BigInt(quantity)*UNIT;
    const min=model.minimum(q,discount), got=model.output(q,removedBp);
    return {
      code:pool.code,issuer:pool.issuer,poolId:pool.id,quantity,withdrawalPct:removedBp/100,
      tolerancePct:discount,feeBp:pool.feeBp,outputXlm:decimal(got),minimumXlm:decimal(min),
      maxWholeTokens:model.wholeCap(removedBp,discount),
      maxTotalWithdrawalBp:model.breakpoint(q,discount),meetsFloor:got>=min
    };
  }
  globalThis.ExitCore=Object.freeze({UNIT,units,decimal,createPool,assess,assessAtBp});
})();
