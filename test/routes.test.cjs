'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const archive=require('../evidence/horizon.json');
globalThis.fetch=()=>{throw Error('Offline tests must not request data')};
require('../src/core.js');
require('../src/risk.js');
require('../src/live.js');
const {combine,paths,compareSales,urls,base}=globalThis.ExitLive;
const {units}=globalThis.ExitCore;
const sample=require('../evidence/routes.json');
const [A,B]=archive.pools;
const args={code:A.code,issuer:A.issuer,amount:'100',loss:50};
const direct=A.samples.find(s=>s.quantity===100).paths[0];
const envelope=records=>({_embedded:{records}});
// The FLUTTER tests extend one archived direct quote with synthetic paths.
const leg=(code,issuer=B.issuer)=>({
  asset_type:code.length<=4?'credit_alphanum4':'credit_alphanum12',
  asset_code:code,asset_issuer:issuer
});
const sale=(amount,...path)=>({...direct,destination_amount:amount,path});
const read=(sales,buys=[])=>combine(
  [A.issuerAccount,envelope([]),envelope(sales),envelope(buys)]
    .map(data=>({ledger:archive.ledger,data})),args);

test('routes / four public Testnet quotes for one ARS reproduce both exact differences',()=>{
  const issuer='GDMVY5CPSEY6IDQBEX7KMJSOVFNHMOMT5QY4MTOCSDFORV24AOFYDDGS';
  assert.equal(sample.ledger,6318303);
  assert.equal(sample.hash,'9a3c9db0e82ea56128d77525d3cda754359d5d90bb031842ebfc9c3b88a0f748');
  assert.equal(sample.closedAt,'2026-12-18T17:32:50Z');
  assert.equal(sample.issuer,issuer);
  assert.equal(sample.code,'ARS');
  assert.equal(sample.quantity,'1.0000000');
  assert.equal(sample.url,base+urls({...sample,amount:'1',loss:0})[2]);
  assert.equal(sample.records.length,4);
  const sales=paths(envelope(sample.records),sample,units(sample.quantity),true);
  assert.deepEqual(sales,[
    {xlm:'0.0731902',via:['EXT:'+issuer]},
    {xlm:'0.0693380',via:['EUR:'+issuer]},
    {xlm:'0.0690582',via:['USDy:'+issuer]},
    {xlm:'0.0666969',via:[]}
  ]);
  assert.deepEqual(compareSales(sales),{
    best:sales[0],alternative:sales[0],direct:sales[3],
    gainOverDirectXlm:'0.0064933',gapToSecondXlm:'0.0038522'
  });
  assert.throws(()=>paths(envelope(sample.records),sample,units(sample.quantity)+1n,true),/BAD_DATA/);
  assert.throws(()=>paths(envelope(sample.records),{...sample,issuer:A.issuer},units('1'),true),/BAD_DATA/);
  assert.throws(()=>paths(envelope([]),{...sample,issuer:'unknown'},units('1'),true),/INPUT/);
});

test('routes / no path, direct only and indirect only preserve missing comparisons',()=>{
  const missing={best:null,direct:null,alternative:null,gainOverDirectXlm:null,gapToSecondXlm:null};
  assert.deepEqual(read([]).sellRoutes,missing);
  const plain={xlm:direct.destination_amount,via:[]};
  assert.deepEqual(read([direct]).sellRoutes,{...missing,best:plain,direct:plain});
  const alt={xlm:'1.0000000',via:['USD:'+B.issuer]};
  assert.deepEqual(read([sale('1',leg('USD'))]).sellRoutes,{...missing,best:alt,alternative:alt});
  const two=read([sale('1',leg('USD')),sale('0.9999999',leg('EUR'))]);
  assert.deepEqual(two.sellRoutes,{...missing,best:alt,alternative:alt,gapToSecondXlm:'0.0000001'});
});

test('routes / the runner-up and direct path can differ by one unit above Number precision',()=>{
  const data=read([sale('922337203685.4775805'),sale('922337203685.4775807',leg('AAA')),
    sale('922337203685.4775806',leg('AAA',A.issuer))]);
  const [best,second,plain]=data.sellPaths;
  assert.deepEqual(best.via,['AAA:'+B.issuer]);
  assert.deepEqual(second.via,['AAA:'+A.issuer]);
  assert.deepEqual(plain.via,[]);
  assert.deepEqual(data.sellRoutes,{best,direct:plain,alternative:best,
    gainOverDirectXlm:'0.0000002',gapToSecondXlm:'0.0000001'});
  assert.doesNotThrow(()=>JSON.stringify(data));
});

test('routes / direct winner has zero gain over direct, even when the runner-up pays less',()=>{
  const data=read([sale('83.1248956',leg('USD')),direct]);
  assert.equal(data.sellRoutes.best,data.sellRoutes.direct);
  assert.equal(data.sellRoutes.alternative,data.sellPaths[1]);
  assert.equal(data.sellRoutes.gainOverDirectXlm,'0.0000000');
  assert.equal(data.sellRoutes.gapToSecondXlm,'0.0000001');
});

test('routes / ties favor shorter paths, then compare full IDs independently of input order',()=>{
  const rows=[sale('1',leg('ABC'),leg('DEF')),sale('1',leg('DEF')),sale('1',leg('ABC')),sale('1')];
  const data=read(rows);
  assert.deepEqual(data.sellPaths.map(r=>r.via),[[],['ABC:'+B.issuer],['DEF:'+B.issuer],
    ['ABC:'+B.issuer,'DEF:'+B.issuer]]);
  assert.deepEqual(read(rows.toReversed()).sellRoutes,data.sellRoutes);
  assert.equal(data.sellRoutes.gapToSecondXlm,'0.0000000');
  assert.equal(data.sellRoutes.gainOverDirectXlm,'0.0000000');
});

test('routes / only identical ordered asset sequences collapse, conflicting quotes fail',()=>{
  const ab=sale('1',leg('ABC'),leg('DEF')),ba=sale('1',leg('DEF'),leg('ABC'));
  const data=read([ab,{...ab,destination_amount:'1.0000000'},ba,direct,direct]);
  assert.equal(data.sellPaths.length,3);
  assert.equal(data.sellRoutes.gapToSecondXlm,'82.1248957');
  for(const row of [ab,direct]){
    assert.throws(()=>read([row,{...row,destination_amount:'2'}]),/BAD_DATA/);
  }
});

test('routes / identity includes case, issuer and asset type across all five intermediates',()=>{
  const via=[leg(A.code),leg(A.code.toLowerCase(),A.issuer),leg('USD'),leg('USD',A.issuer),leg('XLM')];
  const route=read([sale('0.0000001',...via)]).sellRoutes.best;
  assert.deepEqual(route.via,via.map(a=>a.asset_code+':'+a.asset_issuer));
  assert.throws(()=>read([sale('1',...via,leg('SIX'))]),/BAD_DATA/);
  for(let i=0;i<via.length;i++){
    const bad=via.with(i,{...via[i],asset_issuer:B.issuer.slice(0,-1)+'0'});
    assert.throws(()=>read([direct,sale('1',...bad)]),/BAD_DATA/);
  }
});

test('routes / reject cycles, substituted endpoints and amount mismatches even on lower-ranked rows',()=>{
  const other=sale('1',leg('USD'));
  for(const row of [
    sale('1',{asset_type:'native'}),sale('1',leg(A.code,A.issuer)),
    sale('1',leg('USD'),leg('EUR'),leg('USD')),
    {...other,source_amount:'100.0000001'},{...other,source_asset_issuer:B.issuer},
    {...other,destination_asset_issuer:B.issuer},{...other,path:[leg('X:LM')]}
  ])assert.throws(()=>read([direct,row]),/BAD_DATA/);
});

test('routes / buy paths are independent, least expensive first and subject to the same checks',()=>{
  const buy={source_asset_type:'native',source_amount:'99',destination_asset_type:'credit_alphanum12',
    destination_asset_code:A.code,destination_asset_issuer:A.issuer,destination_amount:'100',path:[]};
  const indirect={...buy,source_amount:'98',path:[leg('USD')]};
  const data=read([direct],[buy,indirect,indirect]);
  assert.deepEqual(data.buyPaths,[{xlm:'98.0000000',via:['USD:'+B.issuer]},{xlm:'99.0000000',via:[]}]);
  assert.equal(data.sellRoutes.alternative,null);
  assert.throws(()=>read([direct],[buy,{...indirect,path:[{asset_type:'native'}]}]),/BAD_DATA/);
});
