const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {check}=require('../tools/verify.cjs');
const archive=require('../evidence/horizon.json');
const address=archive.pools[0].issuer;
const transactions=['a','b'].map(c=>({hash:c.repeat(64)}));
const manifest={address,transactions};
const fixture=(patch={})=>async path=>{
  if(path==='')return {network_passphrase:'Test SDF Network ; September 2015',...patch.root};
  const hash=path.split('/')[1],i=transactions.findIndex(t=>t.hash===hash);
  assert.notEqual(i,-1);
  if(!path.includes('operations'))return {ledger:13,hash,successful:true,operation_count:1,source_account:address,...patch.tx};
  const value=crypto.createHash('sha256').update(ExitReceipt.statement(archive,1902+i)).digest('base64');
  return {_embedded:{records:[{type:'manage_data',source_account:address,transaction_hash:hash,transaction_successful:true,
    name:'ExitLens:v1:'+(i?'fail':'pass'),value,...patch.op}]}};
};
test('attachment / accepts two matching synthetic records and rewrites untrusted links',async()=>{
  const result=await check({...manifest,privateField:true},fixture());
  assert.equal(result.transactions.length,2);
  assert.equal(result.privateField,undefined);
  assert.ok(result.transactions[1].url.startsWith('https://horizon-testnet.stellar.org/transactions/'));
});
test('attachment / partial, duplicate or unconfirmed references cannot be installed',async()=>{
  for(const data of [{...manifest,pending:{}},{...manifest,transactions:[transactions[0],transactions[0]]},
    {address,transactions:[]},{...manifest,address:'invalid'}]) await assert.rejects(check(data,fixture()));
  for(const p of [{tx:{successful:false}},{root:{network_passphrase:'other'}},{tx:{operation_count:2}},
     {tx:{source_account:archive.pools[1].issuer}},{op:{value:'not-the-digest'}},{op:{type:'payment'}}])
    await assert.rejects(check(manifest,fixture(p)));
});
