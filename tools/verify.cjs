/* Read-only check of both project reports against Stellar Testnet Horizon. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
require('../src/core.js');require('../src/risk.js');require('../src/receipt.js');
const root=path.join(__dirname,'..'), H='https://horizon-testnet.stellar.org/';
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const readJSON=p=>JSON.parse(read(p));
const valid=c=>{if(!c)throw Error('Missing or inconsistent receipt')};
async function get(rel){
  const res=await fetch(H+rel,{redirect:'error',signal:AbortSignal.timeout(15000),cache:'no-store',credentials:'omit'});
  if(!res.ok)throw Error('Testnet HTTP '+res.status);
  return res.json();
}
async function check(receipts,source=get){
  const {address,transactions}=receipts;
  valid(ExitRisk.isAccountId(address)&&!receipts.pending&&transactions?.length===2&&
    transactions[0].hash!==transactions[1].hash);
  valid((await source('')).network_passphrase==='Test SDF Network ; September 2015');
  const bundles=[];
  for(const [i,kind] of ['pass','fail'].entries()){
    const raw=ExitReceipt.statement(readJSON('evidence/horizon.json'),1902+i);
    valid(raw===read('public/EL-'+kind+'.txt'));
    const digest=crypto.createHash('sha256').update(raw).digest('base64');
    const {hash}=transactions[i];
    valid(typeof hash==='string'&&/^[0-9a-f]{64}$/.test(hash));
    const rel='transactions/'+hash;
    const [tx,ops]=await Promise.all([source(rel),source(rel+'/operations?limit=2')]);
    valid(tx.source_account===address&&tx.hash===hash&&tx.operation_count===1&&tx.successful===true&&
      Number.isSafeInteger(tx.ledger)&&tx.ledger>0);
    valid(ExitReceipt.validate(ops,{hash,account:address,name:'ExitLens:v1:'+kind},digest));
    bundles.push({hash,url:H+rel});
  }
  return {address,transactions:bundles};
}
async function main(){
  valid(process.argv.length===2);
  const result=await check(readJSON('evidence/attestations.json'));
  console.log('2/2 Stellar Testnet receipts verified.');
  for(const row of result.transactions)console.log(row.url);
}
if(require.main===module)main().catch(e=>{console.error('Unverified:',e.message);process.exitCode=1});
module.exports={check};
