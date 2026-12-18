#!/usr/bin/env node
'use strict';
// Offline comparison only. No account data, signature, network call or transaction.
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual: same } = require('node:util');
require('../src/core.js');
require('../src/limit.js');
require('../src/risk.js');
const { units } = globalThis.ExitCore;
const { analyze } = globalThis.ExitLimit;
const archive = require('../evidence/horizon.json');
const PIN = '09deed2c2e758a70cdbb7a74ca9178ad233bc7aa9c3f3467914edb3924ac84ae';
const MAX_FILE = 65536;
const poolKeys = ['code', 'issuer', 'id', 'feeBp', 'reserveIn', 'reserveOut'];
const pools = archive.pools.map(p => Object.fromEntries(poolKeys.map(k => [k, p[k]])));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
function check(ok) {
  if (!ok) throw Error('INVALID_PAYMENT');
}
function shape(obj, keys) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k)));
}

function checkPool(pool) {
  shape(pool, poolKeys);
  const { code, issuer, feeBp, id, reserveIn, reserveOut } = pool;
  const key = ExitRisk.publicKeyBytes(issuer);
  check(key && typeof code === 'string' && /^[A-Za-z0-9]{1,12}$/.test(code));
  check(feeBp === 30 && units(reserveIn) > 0n && units(reserveOut) > 0n);
  // XDR LiquidityPoolParameters with native asset A and issued asset B.
  // Zero words encode constant product, native XLM and the Ed25519 key type.
  const width = code.length <= 4 ? 4 : 12;
  const xdr = Buffer.alloc(52 + width);
  xdr.writeUInt32BE(width === 4 ? 1 : 2, 8);
  xdr.write(code, 12, width, 'ascii');
  xdr.set(key, 16 + width);
  xdr.writeUInt32BE(feeBp, 48 + width);
  check(sha256(xdr) === id);
}

function checkContext(report) {
  const { ledger, hash, closedAt, network, tradeAuthorized, source } = report;
  check(network === 'testnet' && tradeAuthorized === false);
  check(Number.isSafeInteger(ledger) && ledger >= 1 && ledger <= 0xffffffff);
  check(typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash) && hash !== '0'.repeat(64));
  check(typeof closedAt === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(closedAt));
  const time = Date.parse(closedAt);
  check(Number.isFinite(time) && new Date(time).toISOString().slice(0, 19) === closedAt.slice(0, 19));
  if (source === 'archive' || hash === archive.hash) {
    check(ledger === archive.ledger && hash === archive.hash && closedAt === archive.closedAt);
  }
}

function verify(bytes) {
  check(Buffer.isBuffer(bytes) && bytes.length <= MAX_FILE);
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const report = JSON.parse(raw);
  // Exports contain only whitespace-free identifiers, amounts, dates and keys.
  // Matching the compact serialization rejects duplicate keys, escaped aliases
  // and decimals silently rounded by JSON.parse to valid integer fields.
  check(JSON.stringify(report) === raw.replace(/[ \t\r\n]/g, ''));
  shape(report, ['schema', 'network', 'source', 'ledger', 'hash', 'closedAt', 'tradeAuthorized', 'results']);
  const { schema, source, ledger, hash, results } = report;
  check(schema === 'exit-lens/payment-v1' && (source === 'archive' || source === 'snapshot'));
  const archived = source === 'archive';
  checkContext(report);
  check(Array.isArray(results) && results.length === (archived ? 2 : 1));
  let inputs;
  for (const [i, row] of results.entries()) {
    shape(row, ['pool', 'calculation']);
    const { pool, calculation } = row;
    checkPool(pool);
    if (archived) check(same(pool, pools[i]));
    else if (hash === archive.hash) {
      const known = pools.find(p => p.id === pool.id);
      if (known) check(same(pool, known));
    }
    const { quantity, minimum, removedBp } = calculation;
    const args = [quantity, minimum, removedBp];
    if (inputs) check(same(args, inputs));
    inputs = args;
    check(same(calculation, analyze(pool, ...args)));
  }
  return {
    network: 'testnet', source, ledger, hash, tradeAuthorized: false, calculationsMatch: true,
    provenance: archived ? 'matches-bundled-archive' : 'unverified-snapshot',
    passes: results.map(r => r.calculation.passes), fileSha256: sha256(bytes)
  };
}

function readReport(file) {
  // Bound actual reads as well as advertised size. Never open pipes as files.
  const stdin = file === '-';
  if (!stdin) check(fs.statSync(file).isFile());
  const fd = stdin ? 0 : fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  try {
    if (!stdin) {
      const st = fs.fstatSync(fd);
      check(st.isFile() && st.size <= MAX_FILE);
    }
    const bytes = Buffer.alloc(MAX_FILE + 1);
    let size = 0;
    while (size < bytes.length) {
      const n = fs.readSync(fd, bytes, size, bytes.length - size, null);
      if (!n) break;
      size += n;
    }
    check(size <= MAX_FILE);
    return bytes.subarray(0, size);
  } finally {
    if (!stdin) fs.closeSync(fd);
  }
}

function run(argv) {
  check(sha256(JSON.stringify(archive)) === PIN);
  if (argv.length === 2 && argv[0] === '--verify') return verify(readReport(argv[1]));
  const [market, quantity, minimum, bp] = argv;
  check(argv.length === 4 && (market === 'A' || market === 'B') && /^(?:0|[1-9]\d{0,4})$/.test(bp));
  const pool = pools[market === 'A' ? 0 : 1];
  checkPool(pool);
  const { network, ledger, hash, closedAt } = archive;
  return {
    network, source: 'archive', ledger, hash, closedAt, tradeAuthorized: false,
    market, pool, calculation: analyze(pool, quantity, minimum, Number(bp))
  };
}

try {
  console.log(JSON.stringify(run(process.argv.slice(2))));
} catch {
  // Never echo raw input or paths in logs.
  console.error(JSON.stringify({
    error: 'Invalid inputs, inconsistent report, or unreadable file.',
    usage: 'node tools/check-payment.cjs A|B quantity minimumXlm removedBp   or   --verify file.json'
  }));
  process.exitCode = 1;
}
