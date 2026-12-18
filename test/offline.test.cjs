'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
require('../src/offline.js');
const {verify}=globalThis.ExitOffline;
const original=[require('../evidence/published.json'),require('../evidence/attestations.json'),
  ['pass','fail'].map(k=>fs.readFileSync(path.join(__dirname,'../public/EL-'+k+'.txt'),'utf8'))];
test('offline / two real public Stellar Testnet V1 envelopes and exact LF reports', async()=>{
  assert.equal(await verify(...original),true);
});
test('offline / reject substituted files, identity, network and duplicated references',async()=>{
  for(const change of [
    (r,m,f)=>{ f[0]=f[0].trim(); },(r,m,f)=>f.reverse(),r=>r.reverse(),r=>r.pop(),
    (r,m)=>{ m.transactions[1]=m.transactions[0]; },(r,m)=>{m.address='G';},
    (r,m)=>{m.transactions[0].url+='x';},r=>{r[1].hash=r[0].hash;},r=>{r[0].network='public';},
    r=>{r[0].source_account_sequence='3';}, r=>{r[0].successful=false;},
    r=>{r[1].ledger++;},r=>{r[0].created_at=r[1].created_at;},r=>{r[1].result_xdr='';}
  ]){
    const fixture=structuredClone(original);
    change(...fixture);
    await assert.rejects(verify(...fixture));
  }
});
test('offline / reject malformed XDR and signature-only alterations on both envelopes',async()=>{
  for(const i of [0,1]) for(const k of [0,4,8,40,44,52,56,71,72,76,80,84,88,92,108,112,116,148,152,156,160,164,227,228]){
    const fixture=structuredClone(original);
    const row=fixture[0][i], bytes=Buffer.from(row.envelope_xdr,'base64');
    bytes[k]^=1;
    row.envelope_xdr=(k===228?Buffer.concat([bytes,Buffer.of(0)]):bytes).toString('base64');
    await assert.rejects(verify(...fixture),'Envelope '+i+' offset '+k);
  }
});
