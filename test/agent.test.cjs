'use strict';
// These tests exercise a real subprocess and the raw stdio wire protocol.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const snapshot = require('../evidence/horizon.json');
const filename = path.join(__dirname, '../tools/agent.cjs');
const meta = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientCapabilities': {}
};
const request = (id, method, params) => ({ jsonrpc: '2.0', id, method, params });
const args = { market: 'BOTH', quantity: 100, withdrawalPct: 0, tolerancePct: 20 };
const call = (id, overrides = {}, modern = true) => request(id, 'tools/call', {
  ...(modern ? { _meta: meta } : {}), name: 'exit_lens_simulate', arguments: { ...args, ...overrides }
});
function exchange(...messages) {
  const input = messages.map(m => typeof m === 'string' ? m : JSON.stringify(m)).join('\n') + '\n';
  const client = spawnSync(process.execPath, [filename], { encoding: 'utf8', input, timeout: 5000 });
  assert.ifError(client.error);
  assert.equal(client.status, 0, client.stderr);
  assert.equal(client.stderr, '');
  return client.stdout.trimEnd().split('\n').map(line => JSON.parse(line));
}

test('modern discover and list lead to a reproducible two-issuer testnet comparison', () => {
  const [discovery, list, reply] = exchange(
    request('first', 'server/discover', { _meta: meta }), request(2, 'tools/list', { _meta: meta }), call(3)
  );
  assert.equal(discovery.id, 'first');
  assert.deepEqual(discovery.result.supportedVersions, ['2026-07-28']);
  assert.deepEqual(discovery.result.capabilities, { tools: {} });
  assert.equal(list.result.tools.length, 1);
  assert.equal(list.result.tools[0].annotations.readOnlyHint, true);
  assert.equal(list.result.tools[0].inputSchema.additionalProperties, false);
  const {withdrawalPct, quantity, tolerancePct} = list.result.tools[0].inputSchema.properties;
  assert.equal(withdrawalPct.type, 'number');
  assert.equal(withdrawalPct.multipleOf, 0.01);
  assert.equal(withdrawalPct.minimum, 0);
  assert.equal(withdrawalPct.maximum, 90);
  assert.equal(quantity.type, 'integer');
  assert.equal(tolerancePct.type, 'integer');
  assert.equal(reply.result.resultType, 'complete');
  assert.equal(reply.result.isError, false);
  const out = reply.result.structuredContent;
  assert.deepEqual(JSON.parse(reply.result.content[0].text), out);
  assert.equal(out.source, 'archived');
  assert.equal(out.network, 'stellar-testnet');
  assert.equal(out.tradeAuthorized, false);
  assert.equal(out.ledgerHash, snapshot.hash);
  assert.equal(out.ledger, snapshot.ledger);
  assert.equal(out.closedAt, snapshot.closedAt);
  const [a, b] = out.results.map(row => row.assessment);
  assert.notEqual(a.issuer, b.issuer);
  assert.equal(a.minimumXlm, '80.0000000');
  assert.equal(a.outputXlm, '83.1248957');
  assert.equal(b.outputXlm, '71.1938629');
  assert.equal(a.meetsFloor, true);
  assert.equal(b.meetsFloor, false);
  assert.equal(a.maxTotalWithdrawalBp, 1902);
  assert.equal(b.maxTotalWithdrawalBp, null);
  assert.equal(a.misleadingPass, false);
  assert.equal(b.misleadingPass, true);
});

test('one basis point changes the outcome exactly as in the two published reports', () => {
  const frames = exchange(call(1, {market:'A', withdrawalPct:19.02}),
    call(2, {market:'A', withdrawalPct:19.03}));
  for (const [index, name] of ['EL-pass.txt','EL-fail.txt'].entries()) {
    const report = JSON.parse(readFileSync(path.join(__dirname, '../public', name), 'utf8'));
    const { structuredContent: out, content, isError } = frames[index].result;
    assert.equal(isError, false);
    assert.deepEqual(JSON.parse(content[0].text), out);
    assert.equal(out.ledgerHash, report.ledgerHash);
    assert.equal(out.ledger, report.ledger);
    assert.deepEqual(out.results, [{market:'A',assessment:report.result}]);
    assert.equal(out.results[0].assessment.meetsFloor, index===0);
    assert.equal(out.results[0].assessment.misleadingPass, index===1);
    assert.equal(out.results[0].assessment.tradeAuthorized, false);
  }
});

// Keep the raw JSON number, including digits JSON.stringify would otherwise drop.
const exactCall = (id, numberToken) => JSON.stringify(call(id))
  .replace('"withdrawalPct":0', '"withdrawalPct":'+numberToken);

test('decimal steps, exact scientific notation and old integer inputs round-trip', () => {
  const values = ['0', '0.01', '0.29', '1.1', '19.0200', '1.903e1', '1902e-2', '89.99', '90'];
  const frames=exchange(...values.map((v,i)=>exactCall(i,v)));
  assert.equal(frames.length,values.length);
  for (const [i,frame] of frames.entries()) {
    assert.equal(frame.result.isError,false);
    for (const row of frame.result.structuredContent.results)
      assert.equal(row.assessment.withdrawalPct,Number(values[i]));
  }
});

test('the wire rejects sub-basis-point values even if binary parsing would hide them', () => {
  const bad=['19.021','19.029','-0.01','90.01','1e-3','1e-500','1e500',
    '19.020000000000000001','90.000000000000001','0.00999999999999999999'];
  const frames=exchange(...bad.map((v,i)=>exactCall(i,v)));
  assert.equal(frames.length,bad.length);
  for (const frame of frames) {
    assert.equal(frame.result.isError,true);
    assert.equal(frame.result.structuredContent,undefined);
  }
});

test('quantity and tolerance accept whole values in exact decimal and exponent forms', () => {
  const tokens = [
    ['1.00e+2','2000e-2'], ['2e2','9.0e1'], ['0.0001E+4','1.00000000'],
    ['1'+'0'.repeat(400)+'e-398','20.0000000000000000000']
  ];
  const frames = exchange(...tokens.map(([quantity,tolerance],id)=>JSON.stringify(call(id))
    .replace('"quantity":100','"quantity":'+quantity)
    .replace('"tolerancePct":20','"tolerancePct":'+tolerance)));
  assert.equal(frames.length,tokens.length);
  for(const [i,frame] of frames.entries()) {
    assert.equal(frame.result.isError,false);
    const row=frame.result.structuredContent.results[0].assessment;
    assert.equal(row.quantity,Number(tokens[i][0]));
    assert.equal(row.tolerancePct,Number(tokens[i][1]));
  }
});

test('fractional or out-of-range integers cannot pass by binary rounding on the wire', () => {
  const tokens = ['100.00000000000000001','19.99999999999999999','0.99999999999999999999',
    '2.00000000000000001e1','899999999999999999999e-19','1e-500','-1e-500','1e500',
    '90.000000000000000001','200.000000000000000001','1e'+'9'.repeat(1000)];
  const requests = tokens.flatMap((token,index)=>['quantity','tolerancePct'].map((key,i)=>
    JSON.stringify(call(2*index+i)).replace('"'+key+'":'+args[key],'"'+key+'":'+token)));
  const replies=exchange(...requests,call(requests.length));
  assert.equal(replies.length,requests.length+1);
  for(const frame of replies.slice(0,-1)) {
    assert.equal(frame.result.isError,true);
    assert.equal(frame.result.structuredContent,undefined);
  }
  assert.equal(replies.at(-1).result.isError,false);
});

test('legacy init, notification, ping, scoped simulation and stress case', () => {
  const frames = exchange(
    request(0, 'initialize', { protocolVersion: '2025-11-25', clientInfo: { name: 'test', version: '1' }, capabilities: {} }),
    request(1, 'tools/list'), request(undefined, 'notifications/initialized'), request(2, 'ping'),
    call(3, { market: 'A', withdrawalPct: 50 }, false), call(4, { market: 'B', withdrawalPct: 50 }, false),
    call(5, { market: 'A', withdrawalPct: 19.03 }, false)
  );
  assert.equal(frames.length, 6);
  assert.equal(frames[0].result.protocolVersion, '2025-11-25');
  assert.equal(frames[1].error.code, -32600);
  assert.deepEqual(frames[2].result, {});
  assert.equal(frames[5].result.structuredContent.results[0].assessment.misleadingPass, true);
  for (const [i, market] of ['A', 'B'].entries()) {
    const data = frames[3 + i].result.structuredContent.results;
    assert.equal(data.length, 1);
    assert.equal(data[0].market, market);
    assert.equal(data[0].assessment.meetsFloor, false);
  }
});

test('invalid inputs never yield estimates, extra fields are never echoed', () => {
  const bad = [
    { quantity: 0 }, { quantity: 201 }, { quantity: '5' }, { quantity: 0.1 },
    { market: 'FLUTTER' }, { market: null }, { withdrawalPct: 91 }, { tolerancePct: false },
    { withdrawalPct:'19.02' }, { withdrawalPct: null }, { withdrawalPct:true }, { tolerancePct:1.1 },
    { tolerancePct: 0 }, { tolerancePct: 91 }, { unexpected: 'do-not-echo' }
  ];
  const frames = exchange(...bad.map((patch, i) => call(i, patch)));
  assert.equal(frames.length, bad.length);
  for (const frame of frames) {
    assert.equal(frame.result.isError, true);
    assert.equal(frame.result.structuredContent, undefined);
    assert.ok(!JSON.stringify(frame).includes('do-not-echo'));
  }
});

test('invalid framing, metadata and methods fail safely, stream then recovers', () => {
  const frames = exchange(
    '{', 'x'.repeat(70000), [], request(1, 'tools/list'),
    request(2, 'tools/list', { _meta: { ...meta, 'io.modelcontextprotocol/protocolVersion': '2030-01-01' } }),
    request(3, 'tools/call', { _meta: meta, name: 'place_order' }),
    request(4, 'wallet/sign', { _meta: meta }), call(5)
  );
  assert.deepEqual(frames.slice(0, -1).map(r => r.error.code), [-32700,-32600,-32600,-32602,-32022,-32602,-32601]);
  assert.equal(frames.at(-1).result.isError, false);
});
