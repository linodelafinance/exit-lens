'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../src/risk.js');
const {isAccountId, inspect} = globalThis.ExitRisk;

// Public Testnet identifiers. All balances, flags and combinations are synthetic.
const A = 'GBLB2C6NYMVEYGCAV2DKNNVPKPOEKP3E2KOSP4NII3LDUZB6WAILNEXI';
const B = 'GBMJ7VZBGSXCIX2IIJDLBURKVVSZOICPUBCXA6EGRW3TABWTNZ5SV77H';
const H = 'GBBMWJ5AYTUDCRHZX7IXBUIBZEWEK2C5M5C5MNXMDRFWMZ33T7BX672Q';
const asset = {code:'FLUTTER', issuer:A};
const issuer = {account_id:A, flags:{
  auth_revocable:true, auth_required:true,
  auth_immutable:true, auth_clawback_enabled:true
}};
const line = {
  asset_type:'credit_alphanum12', asset_code:asset.code, asset_issuer:A,
  is_authorized:true, is_authorized_to_maintain_liabilities:true,
  balance:'100.1230001', selling_liabilities:'0.1230000', buying_liabilities:'70'
};
const native = {asset_type:'native', balance:'10.0000000'};
const user = (...lines) => ({account_id:H, balances:[native, ...lines]});
const result = overrides => inspect(issuer, user({...line, ...overrides}), asset);

test('risk / a public StrKey must have the Ed25519 account version and checksum', () => {
  for (const address of [A,B,H,'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF']) {
    assert.equal(isAccountId(address), true);
  }
  for (const bad of [null, 1, {}, A.toLowerCase(), A + '\n', A.slice(0,-1),
                     'M'+A.slice(1), 'S'+A.slice(1), A.slice(0,-1)+'0']) {
    assert.equal(isAccountId(bad), false);
  }
  for (let i=1; i<A.length; i++) {
    const bad = A.slice(0,i) + (A[i]==='A'?'B':'A') + A.slice(i+1);
    assert.equal(isAccountId(bad), false);
  }
});

test('risk / issuer rights alone never certify a holder freeze', () => {
  assert.deepEqual(inspect(issuer, null, asset), {
    issuerStatus:'known',
    rights:{revocable:true, required:true, immutable:true, clawback:true},
    holder:'unverified', spendable:null, clawbackEnabled:null
  });
  assert.equal(inspect(issuer, {}, asset).holder, 'unknown');
  assert.equal(inspect(issuer, issuer, asset).holder, 'issuer');
  assert.equal(inspect(issuer, issuer, asset).spendable, null);
});

test('risk / full authorization takes precedence over maintenance capability', () => {
  assert.equal(result({}).holder, 'authorized');
  assert.equal(result({}).spendable, '100.0000001');
  assert.equal(result({selling_liabilities:line.balance}).spendable, '0.0000000');
  assert.equal(result({is_authorized_to_maintain_liabilities:false}).holder, 'authorized');
});

test('risk / a holder snapshot needs one valid native balance independently of the trustline', () => {
  const check = balances => inspect(issuer,{account_id:H,balances},asset);
  for (const balances of [
    [line], [line, native, native], [native, native], [{...line,asset_issuer:B}],
    [line, {asset_type:'native'}], [{...native,balance:'-1'}, line],
    [line, {...native,balance:'0.00000001'}], [line, {...native,asset_issuer:B}]
  ]) {
    assert.equal(check(balances).holder,'unknown');
    assert.equal(check(balances).spendable,null);
  }
  assert.equal(check([native]).holder,'no_line');
  assert.equal(check([line,native]).spendable,'100.0000001');
  // XLM fee coverage is outside this issued-token inventory estimate.
  assert.equal(check([line,{...native,balance:'0'}]).spendable,'100.0000001');
});

test('risk / unauthorized and maintenance-only states disallow a new sale', () => {
  for (const maintain of [true,false]) {
    const data = result({is_authorized:false, is_authorized_to_maintain_liabilities:maintain});
    assert.equal(data.holder, maintain ? 'limited' : 'frozen');
    assert.equal(data.spendable, '0.0000000');
  }
  for (const bad of [{is_authorized:'false'}, {is_authorized:null},
                     {is_authorized:false, is_authorized_to_maintain_liabilities:undefined}]) {
    assert.equal(result(bad).holder, 'unknown');
    assert.equal(result(bad).spendable, null);
  }
});

test('risk / a trustline clawback flag is independent from issuer defaults', () => {
  assert.equal(result({}).clawbackEnabled, null);
  assert.equal(result({is_clawback_enabled:'false'}).clawbackEnabled, null);
  assert.equal(result({is_clawback_enabled:false}).clawbackEnabled, false);
  const updated = {...issuer,flags:{...issuer.flags,auth_clawback_enabled:false}};
  const data = inspect(updated,user({...line,is_clawback_enabled:true}),asset);
  assert.equal(data.rights.clawback,false);
  assert.equal(data.clawbackEnabled,true);
});

test('risk / trustlines match both exact code and issuer, excluding LP shares', () => {
  const b = {...line, asset_issuer:B, balance:'1000'};
  const other = {...line, asset_code:'Flutter'};
  const lp = {asset_type:'liquidity_pool_shares', liquidity_pool_id:'example'};
  const absent = inspect(issuer,user(b,other,lp),asset);
  assert.equal(absent.holder,'no_line');
  assert.equal(absent.spendable,'0.0000000');
  assert.equal(inspect(issuer,user(b,other,lp,line),asset).spendable,'100.0000001');
  const short = {...line, asset_type:'credit_alphanum4',asset_code:'USD'};
  assert.equal(inspect(issuer,user(short),{...asset,code:'USD'}).holder,'authorized');
});

test('risk / invalid and ambiguous accounts or lines return unknown', () => {
  for (const malformed of [user(line,line), user(null), {account_id:H}, {account_id:H,balances:[]},
       {...user(line), id:B}, {...user(line), account_id:H+'A'},
       user({...line,asset_type:'credit_alphanum4'}),user({...line,asset_issuer:null})]) {
    const data = inspect(issuer,malformed,asset);
    assert.equal(data.holder,'unknown');
    assert.equal(data.spendable,null);
  }
  for (const bad of [null, {}, {issuer:A,code:'bad value'}, {...asset,issuer:A.toLowerCase()}]) {
    assert.equal(inspect(issuer,user(line),bad).spendable,null);
  }
  assert.equal(inspect(issuer,user(line),{...asset,holder:B}).holder,'unknown');
});

test('risk / missing, contradictory or mismatched issuer evidence blocks spendable', () => {
  for (const raw of [null, {...issuer,account_id:B}, {...issuer,id:B},
      {...issuer,flags:{...issuer.flags,auth_required:'false'}},
      {...issuer,flags:{...issuer.flags,auth_revocable:false}}, {account_id:A,flags:{}}]) {
    const data = inspect(raw,user(line),asset);
    assert.equal(data.issuerStatus,'unknown');
    assert.equal(data.spendable,null);
  }
  assert.equal(inspect({...issuer,account_id:B},null,asset).rights.revocable,null);
});

test('risk / buying obligations reduce headroom but never get subtracted twice', () => {
  assert.equal(result({limit:'170.1230001'}).spendable,'100.0000001');
  assert.equal(result({limit:'170.1230000'}).spendable,null);
  assert.equal(result({limit:'90',buying_liabilities:undefined}).spendable,null);
  assert.equal(result({limit:'not a number'}).spendable,null);
  assert.equal(result({buying_liabilities:'-1'}).spendable,null);
});

test('risk / seven decimal places preserved through the signed 64-bit limit', () => {
  assert.equal(result({balance:'922337203685.4775807',
    selling_liabilities:'922337203685.4775806',buying_liabilities:'0'}).spendable,'0.0000001');
  assert.equal(result({balance:'0.3',selling_liabilities:'0.2'}).spendable,'0.1000000');
  for (const invalid of ['922337203685.4775808', '1.00000001', '01', '-1', '+1', '1e1',
                         '2.1 ', '', 0, true, undefined, null, NaN]) {
    assert.equal(result({balance:invalid}).spendable,null);
    assert.equal(result({selling_liabilities:invalid}).spendable,null);
  }
  assert.equal(result({balance:'5',selling_liabilities:'6'}).spendable,null);
});
