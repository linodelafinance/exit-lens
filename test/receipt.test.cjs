const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
require('../src/core.js');require('../src/receipt.js');
const archive=require('../evidence/horizon.json');
const {preview,statement,validate}=globalThis.ExitReceipt;
const data=(s)=>crypto.createHash('sha256').update(s).digest('base64');

test('wallet / same spot, different outcomes at the actual position size',()=>{
  const [a,b]=archive.pools.map(p=>preview(p,100,0,20));
  assert.equal(a.misleadingPass,false);assert.equal(b.misleadingPass,true);
  assert.equal(b.extrapolatedXlm,'99.3023900');assert.equal(b.excessXlm,'28.1085271');
  assert.equal(b.outputXlm,'71.1938629');assert.equal(b.tradeAuthorized,false);
});
test('wallet / one unit has no scaling error',()=>{
  for(const p of archive.pools)for(const bp of [0,1903,9000]){
    const v=preview(p,1,bp,20);assert.equal(v.excessXlm,'0.0000000');assert.equal(v.misleadingPass,false);
  }
});
test('receipts / exact encoded bytes and opposite decisions at the boundary',()=>{
  for(const [kind,bp] of [['pass',1902],['fail',1903]]){
    const s=statement(archive,bp);
    assert.deepEqual(fs.readFileSync(path.join(__dirname,'..','public','EL-'+kind+'.txt')),Buffer.from(s));
    assert.equal(JSON.parse(s).result.meetsFloor,kind==='pass');
    assert.equal(s.at(-1),'\n');
  }
  assert.notEqual(data(statement(archive,1902)),data(statement(archive,1903)));
});
test('receipts / unsupported or malformed references are rejected',()=>{
  for(const bad of [{network:'mainnet'},{ledger:1.75},{hash:'abc'}]){
    assert.throws(()=>statement({...archive,...bad},1902));
  }
});
test('receipts / mismatched digest, issuer, name, success, hash or extra operation never verify',()=>{
  const val=data(statement(archive,1902));
  const d={hash:'f'.repeat(64),account:archive.pools[0].issuer,name:'ExitLens:v1:pass'};
  const op={type:'manage_data',transaction_hash:d.hash,source_account:d.account,name:d.name,transaction_successful:true,value:val};
  const check=(...records)=>validate({_embedded:{records}},d,val);
  assert.equal(check(op),true);assert.equal(check(op,op),false);assert.equal(check(),false);
  for(const patch of [{type:'payment'},{transaction_hash:'a'.repeat(64)},{source_account:archive.pools[1].issuer},
    {name:'ExitLens:v1:fail'},{transaction_successful:false},{value:data(statement(archive,1903))}]){
    assert.equal(check({...op,...patch}),false);
  }
});
