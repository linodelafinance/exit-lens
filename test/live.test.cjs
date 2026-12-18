'use strict';
// This file never opens a socket. The fetch guard stays in place even between tests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const archive = require('../evidence/horizon.json');
globalThis.fetch = () => { throw new Error('Unexpected request in the offline test suite'); };
require('../src/core.js');
require('../src/risk.js');
require('../src/live.js');
const { combine, urls, query, poolId, base } = globalThis.ExitLive;

const [A, B] = archive.pools;
const H = 'GBBMWJ5AYTUDCRHZX7IXBUIBZEWEK2C5M5C5MNXMDRFWMZ33T7BX672Q';
const args = { code:A.code, issuer:A.issuer, amount:'100', loss:50 };
const withHolder = { ...args, holder:H };
const envelope = records => ({ _embedded:{records} });
const rows = item => item.data._embedded.records;
const sample = A.samples.find(s => s.quantity === 100);

// The sale, pool and issuer records come from the archive. Purchase and holder
// records deliberately model hypothetical scenarios, never observed trades.
function records(includeHolder = false) {
  const purchase = {
    source_asset_type:'native', source_amount:'125.3761284',
    destination_asset_type:'credit_alphanum12', destination_asset_code:A.code,
    destination_asset_issuer:A.issuer, destination_amount:'100.0000000', path:[]
  };
  const payloads = [A.issuerAccount, envelope([A.poolRecord]),
    envelope(sample.paths), envelope([purchase])];
  if (includeHolder) payloads.push({
    account_id:H,
    balances:[{ asset_type:'credit_alphanum12', asset_code:A.code, asset_issuer:A.issuer,
      balance:'110.0000000', selling_liabilities:'10.0000000',
      is_authorized:true, is_authorized_to_maintain_liabilities:true },
      {asset_type:'native', balance:'50.0000000'}]
  });
  return payloads.map(data => ({ ledger:archive.ledger, data:structuredClone(data) }));
}

test('live / both directions use the same exact issued quantity and native XLM', () => {
  assert.equal(base, 'https://horizon-testnet.stellar.org/');
  assert.equal(urls(args).length,4);
  const routes = urls(withHolder).map(route => new URL(route,base));
  assert.deepEqual(routes.map(x => x.pathname),['/accounts/'+A.issuer,'/liquidity_pools',
    '/paths/strict-send','/paths/strict-receive','/accounts/'+H]);
  assert.equal(routes[1].searchParams.get('reserves'),'native,'+A.code+':'+A.issuer);
  assert.deepEqual(Object.fromEntries(routes[2].searchParams), {
    source_asset_type:'credit_alphanum12', source_asset_code:A.code,
    source_asset_issuer:A.issuer, source_amount:'100', destination_assets:'native'
  });
  assert.deepEqual(Object.fromEntries(routes[3].searchParams), {
    destination_asset_type:'credit_alphanum12', destination_asset_code:A.code,
    destination_asset_issuer:A.issuer, destination_amount:'100', source_assets:'native'
  });
  const usd = urls({...args,code:'uSd4',amount:'0.0000001'});
  assert.match(usd[2], /source_asset_type=credit_alphanum4&source_asset_code=uSd4&/);
  assert.match(usd[3], /destination_amount=0\.0000001&/);
});

test('live / reject malformed IDs, code, quantity and shocks before requesting data', async t => {
  const fake = t.mock.method(globalThis,'fetch', () => { throw new Error('unexpected network'); });
  assert.throws(() => urls(null),/INPUT/);
  await assert.rejects(query(undefined),/INPUT/);
  const invalid = [
    {code:undefined},{code:null},{code:123},{code:['USD']},{code:false},
    {code:''},{code:'ABC/XYZ'},{code:'A'.repeat(13)},{code:'x&amt=10'},
    {issuer:A.issuer.slice(0,-1)+'0'}, {holder:'https://example.invalid/'},{holder:0},{holder:false},
    {amount:'0'},{amount:'-1'},{amount:100},{amount:'1e2'},{amount:'0.00000001'},
    {amount:'922337203685.4775808'}, {loss:91},{loss:-1},{loss:0.1},{loss:'50'}
  ];
  for (const patch of invalid) {
    const bad = {...args,...patch};
    assert.throws(() => urls(bad),/INPUT|DECIMAL|QUANTITY|OVERFLOW/);
    await assert.rejects(query(bad),/INPUT|DECIMAL|QUANTITY|OVERFLOW/);
  }
  assert.equal(fake.mock.callCount(),0);
});

test('live / direct quote, pool estimate and stress remain independent', () => {
  const input = records();
  rows(input[1]).unshift(structuredClone(B.poolRecord));
  rows(input[1])[1].reserves.reverse();
  const data = combine(input,args);
  assert.equal(data.network,'testnet');
  assert.equal(data.quantity,'100.0000000');
  assert.equal(data.risk.holder,'unverified');
  assert.equal(data.holderCoverage,'unverified');
  assert.equal(data.pool.id,A.id);
  assert.equal(data.poolOnlyXlm,'83.1248957');
  assert.equal(data.stressedPoolXlm,'71.2753788');
  assert.deepEqual(data.sellPaths,[{xlm:'83.1248957',via:[]}]);
  assert.deepEqual(data.buyPaths,[{xlm:'125.3761284',via:[]}]);
  assert.doesNotThrow(() => JSON.stringify(data));
});

test('live / keep exact intermediary issuers and sort sales high, buys low', () => {
  const input = records();
  const sale = rows(input[2]), buy = rows(input[3]);
  const via = issuer => [{asset_type:'credit_alphanum4',asset_code:'USD',asset_issuer:issuer}];
  sale.push({...sale[0],destination_amount:'83.1248958',path:via(B.issuer)});
  sale.push({...sale[0],destination_amount:'9.0000000',path:via(A.issuer)});
  buy.push({...buy[0],source_amount:'99.9999999',path:via(A.issuer)});
  const data = combine(input,args);
  assert.deepEqual(data.sellPaths, [
    {xlm:'83.1248958',via:['USD:'+B.issuer]}, {xlm:'83.1248957',via:[]},
    {xlm:'9.0000000',via:['USD:'+A.issuer]}
  ]);
  assert.equal(data.buyPaths[0].xlm,'99.9999999');
  assert.equal(data.poolOnlyXlm,'83.1248957');
});

test('live / no route is never filled in with a modeled pool output', () => {
  const input = records();
  input[2].data = envelope([]);
  input[3].data = envelope([]);
  const data = combine(input,args);
  assert.deepEqual(data.sellPaths,[]);
  assert.deepEqual(data.buyPaths,[]);
  assert.equal(data.poolOnlyXlm,'83.1248957');
  input[2].data = {};
  assert.throws(() => combine(input,args),/BAD_DATA/);
});

test('live / no matching nonempty pool means no pool predictions, even with a quote', () => {
  const input = records();
  const empty = structuredClone(A.poolRecord);
  empty.reserves[0].amount = '0.0000000';
  for (const pools of [[],[B.poolRecord],[empty],[{...A.poolRecord,fee_bp:10}]]) {
    input[1].data = envelope(pools);
    const data = combine(input,args);
    assert.equal(data.pool,null);
    assert.equal(data.poolOnlyXlm,null);
    assert.equal(data.stressedPoolXlm,null);
    assert.ok(data.sellPaths.length);
  }
  for (const pools of [[A.poolRecord,A.poolRecord],[{...A.poolRecord,id:'bad'}]]) {
    input[1].data = envelope(pools);
    assert.throws(() => combine(input,args),/BAD_DATA/);
  }
});

test('live / reject substituted assets, wrong quantity and invalid route legs', () => {
  const invalid = [
    [2,{source_asset_type:'native'}],[3,{destination_asset_type:'credit_alphanum4'}],
    [2,{destination_asset_code:'XLM'}],[2,{destination_asset_issuer:A.issuer}],
    [3,{source_asset_code:'XLM'}],[3,{source_asset_issuer:B.issuer}],
    [2,{path:[null]}],[2,{path:[{asset_type:'native',asset_code:'XLM'}]}],
    [3,{path:[{asset_type:'native',asset_issuer:A.issuer}]}],
    [2,{path:[{asset_type:'credit_alphanum12',asset_code:'USD',asset_issuer:B.issuer}]}],
    [3,{path:[{asset_type:'credit_alphanum4',asset_code:'FLUTTER',asset_issuer:B.issuer}]}],
    [3,{path:[{asset_type:'credit_alphanum4',asset_code:123,asset_issuer:B.issuer}]}],
    [2,{source_asset_code:'flutter'}],[2,{source_asset_issuer:B.issuer}],
    [2,{destination_asset_type:'credit_alphanum4'}],[2,{source_amount:'99.9999999'}],
    [2,{destination_amount:'0'}],[3,{source_asset_type:'credit_alphanum4'}],
    [3,{destination_asset_code:'USD'}],[3,{destination_asset_issuer:B.issuer}],
    [3,{destination_amount:'99.9999999'}],[3,{source_amount:'0.0000000'}],
    [2,{path:[{asset_type:'credit_alphanum4',asset_code:'USD',asset_issuer:'bad'}]}],
    [3,{path:Array(6).fill({asset_type:'native'})}],[3,{path:null}]
  ];
  for (const [index,patch] of invalid) {
    const input = records();
    Object.assign(rows(input[index])[0],patch);
    assert.throws(() => combine(input,args),/BAD_DATA/);
  }
});

test('live / reject skew, missing records and account substitution', () => {
  assert.throws(() => combine([...records(true),{}],withHolder),/BAD_DATA/);
  assert.throws(() => combine(null,args),/BAD_DATA/);
  assert.throws(() => combine(records().slice(0,3),args),/BAD_DATA/);
  assert.throws(() => combine(records(),withHolder),/BAD_DATA/);
  assert.throws(() => combine(records(true),args),/BAD_DATA/);
  for (let i=0;i<5;i++) {
    const input = records(true);
    input[i].ledger++;
    assert.throws(() => combine(input,withHolder),/SKEW/);
  }
  for (const i of [0,4]) {
    const input = records(true);
    input[i].data.id = B.issuer;
    assert.throws(() => combine(input,withHolder),/IDENTITY/);
    delete input[i].data.id;
    input[i].data.account_id = B.issuer;
    assert.throws(() => combine(input,withHolder),/IDENTITY/);
  }
});

test('live / matching headers cannot rescue a record modified after the snapshot', () => {
  for (const pick of [r=>r[0].data,r=>rows(r[1])[0],r=>r[4].data,r=>r[4].data.balances[0]]) {
    const input=records(true);
    pick(input).last_modified_ledger=archive.ledger+1;
    assert.throws(()=>combine(input,withHolder),/SKEW/);
    pick(input).last_modified_ledger=archive.ledger;
    assert.equal(combine(input,withHolder).ledger,archive.ledger);
  }
});

test('live / spendable after liabilities must cover the exact amount, including the last unit', () => {
  const input = records(true);
  const line = input[4].data.balances[0];
  assert.equal(combine(input,withHolder).holderCoverage,'sufficient');
  line.selling_liabilities = '10.0000001';
  assert.equal(combine(input,withHolder).holderCoverage,'insufficient');
  delete line.selling_liabilities;
  assert.equal(combine(input,withHolder).holderCoverage,'unverified');
  line.is_authorized = false;
  const limited = combine(input,withHolder);
  assert.equal(limited.risk.holder,'limited');
  assert.equal(limited.holderCoverage,'unverified');
  line.is_authorized_to_maintain_liabilities = false;
  assert.equal(combine(input,withHolder).risk.holder,'frozen');
  line.asset_issuer = B.issuer;
  assert.equal(combine(input,withHolder).risk.holder,'no_line');
});

test('live / incomplete or duplicated native rows cannot produce a sufficient holder verdict', () => {
  const input = records(true);
  const [line,native] = input[4].data.balances;
  for (const balances of [[line], [line,native,native], [line,{...native,balance:'invalid'}]]) {
    input[4].data.balances = balances;
    const data = combine(input,withHolder);
    assert.equal(data.holderCoverage,'unverified');
    assert.equal(data.risk.spendable,null);
    assert.equal(data.sellPaths.length,1);
  }
});

test('live / derive XLM pair IDs from two archived pools and both XDR credit widths', async () => {
  for (const p of [A,B]) assert.equal(await poolId(p.code,p.issuer),p.id);
  // Independent vectors from Python struct.pack, base64.b32decode and SHA-256.
  for (const [code,issuer,id] of [
    ['F',A.issuer,'25fc18f7073ecdb7005db0f7459905fae4a0c2a140dba5c1e96c12e03ba3e589'],
    ['uSd4',A.issuer,'49318d6a1915cfb2b62518f139d2318c6abbc4b2eb2dd6e62e886664fe83d53b'],
    ['uSd4',B.issuer,'f807c8017d7d9ccab93bbd7af46927738bff91aa56a5ef6fe111c474608b4030'],
    ['ABCDE',B.issuer,'d6fcba6ec18f86f5f9a05740f7e3512b5a4feffa22ddee0b4c680d5d4e7e8250'],
    ['ABCDEFGHIJKL',B.issuer,'8de02dfc0daf3941645356485b7134ba3eeef8b6202da2ecb679ea14236a0853']
  ]) assert.equal(await poolId(code,issuer),id);
  assert.notEqual(await poolId('FLUTTER',A.issuer),await poolId('Flutter',A.issuer));
  for (const code of ['', 'A'.repeat(13), 'a,b', 'ABC ', null]) await assert.rejects(poolId(code,A.issuer),/INPUT/);
  await assert.rejects(poolId(A.code,A.issuer.slice(0,-1)+'0'),/INPUT/);
});

// A synthetic response factory with a per-request patch hook. The ledger lookup
// always receives a fixed sequence/hash from the archive.
function mockHorizon(t, params, patch = () => ({})) {
  t.mock.method(Date,'now',()=>Date.parse(archive.closedAt)+5000);
  const routes = urls(params);
  const calls = [];
  const input = records(Boolean(params.holder));
  t.mock.method(globalThis,'fetch', async (url,init) => {
    const route = url.slice(base.length);
    assert.ok(url.startsWith(base));
    assert.equal(init.method || 'GET','GET');
    assert.equal(init.body,undefined);
    assert.equal(init.credentials,'omit');
    assert.equal(init.referrerPolicy,'no-referrer');
    assert.equal(init.redirect,'error');
    assert.equal(init.cache,'no-store');
    const index = routes.indexOf(route);
    if (index === -1) assert.equal(route,'ledgers/'+archive.ledger);
    const round = Math.floor(calls.length / routes.length);
    calls.push({route,index,signal:init.signal});
    const reply = {
      status:200, latest:String(archive.ledger),
      body:index === -1 ? archive.ledgerRecord : input[index].data,
      ...patch(index, round)
    };
    return {ok:reply.status===200,status:reply.status,
      headers:{get:name => name.toLowerCase()==='latest-ledger' ? reply.latest : null},
      json:async () => structuredClone(reply.body)};
  });
  return calls;
}

test('live / GET-only coherent read returns matching ledger evidence and optional holder', async t => {
  const calls = mockHorizon(t,withHolder);
  const control = new AbortController();
  const data = await query(withHolder,control.signal);
  assert.equal(data.hash,archive.hash);
  assert.equal(data.closedAt,archive.closedAt);
  assert.equal(data.ledger,archive.ledger);
  assert.equal(data.holderCoverage,'sufficient');
  assert.deepEqual(calls.map(c=>c.index),[0,1,2,3,4,-1]);
  assert.ok(calls.every(c => c.signal===control.signal));
});

test('live / reject a well-formed ID from another pool before returning a quote', async t => {
  let pools=[{...A.poolRecord,id:B.id}];
  const calls=mockHorizon(t,args,i=>i===1?{body:envelope(pools)}:{});
  await assert.rejects(query(args),/POOL_ID/);
  assert.equal(calls.some(c=>c.index===-1),false);
  pools=[{...A.poolRecord,reserves:A.poolRecord.reserves.toReversed()}];
  assert.equal((await query(args)).pool.id,A.id);
  pools=[];
  assert.equal((await query(args)).pool,null);
});

test('live / transient skew discards the entire first round', async t => {
  const calls = mockHorizon(t,args,(i,round) => {
    if (round === 0 && i === 1) return {latest:String(archive.ledger-1)};
    if (round === 0 && i === 2) return {body:envelope([])};
  });
  const data = await query(args);
  assert.equal(data.sellPaths[0].xlm,'83.1248957');
  assert.deepEqual(calls.map(c=>c.index),[0,1,2,3,0,1,2,3,-1]);
});

test('live / coherent but stale or future ledger fails the live freshness gate', async t => {
  let age;
  mockHorizon(t,args,i=>i===-1?{body:{
    ...archive.ledgerRecord,closed_at:new Date(Date.now()-age).toISOString()
  }}:{});
  for (age of [60001,-15001]) await assert.rejects(query(args),/STALE/);
  for (age of [60000,-15000]) assert.equal((await query(args)).ledger,archive.ledger);
  // Offline reproductions are deliberately independent of wall time.
  assert.equal(combine(records(),args).ledger,archive.ledger);
});

test('live / a delayed response cannot be paired with subsequently edited inputs', async t => {
  const form={...args};
  mockHorizon(t,form);
  const pending=query(form);
  form.loss=0;
  assert.equal((await pending).withdrawalPct,args.loss);
});

test('live / persistent skew fails after three complete rounds without attesting a ledger', async t => {
  const calls = mockHorizon(t,args,i => i===1 ? {latest:String(archive.ledger-1)} : {});
  await assert.rejects(query(args),/SKEW/);
  assert.equal(calls.length,12);
  assert.ok(calls.every(c=>c.index!==-1));
});

test('live / HTTP failures, missing ledger headers and mismatched ledger metadata fail closed', async t => {
  let target, change;
  mockHorizon(t,args,i => i===target ? change : {});
  for (const [index,patch,error] of [
    [0,{status:404},/HTTP 404/],[1,{status:429},/HTTP 429/],[-1,{status:503},/HTTP 503/],
    [2,{latest:null},/LEDGER/],[3,{latest:'0'},/LEDGER/],[1,{latest:'1.5'},/LEDGER/],
    [2,{latest:'4294967296'},/LEDGER/],[3,{latest:'1e2'},/LEDGER/],
    [-1,{body:{...archive.ledgerRecord,sequence:archive.ledger+1}},/BAD_DATA/],
    [-1,{body:{...archive.ledgerRecord,hash:'invalid'}},/BAD_DATA/],
    [-1,{body:{...archive.ledgerRecord,hash:[archive.hash]}},/BAD_DATA/],
    [-1,{body:{...archive.ledgerRecord,closed_at:123}},/BAD_DATA/],
    [-1,{body:{...archive.ledgerRecord,closed_at:'2026-02-31T12:00:00Z'}},/BAD_DATA/],
    [-1,{body:{...archive.ledgerRecord,closed_at:'not a date'}},/BAD_DATA/]
  ]) {
    target = index;
    change = patch;
    await assert.rejects(query(args),error);
  }
});

test('live / caller timeout aborts all pending reads without returning partial results', async t => {
  const control = new AbortController();
  const deadline = new Error('deadline exceeded');
  let ended = 0;
  t.mock.method(globalThis,'fetch',(_url,{signal}) => new Promise((_resolve,reject) => {
    assert.equal(signal,control.signal);
    signal.addEventListener('abort',()=>{ ended++; reject(signal.reason); },{once:true});
  }));
  const pending = query(args,control.signal);
  control.abort(deadline);
  await assert.rejects(pending,err => err===deadline);
  assert.equal(ended,4);
});
