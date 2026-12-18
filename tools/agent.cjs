#!/usr/bin/env node
'use strict';
// Local replay adapter. No network, wallet, disk writes, shell, or trading methods.
const { once } = require('node:events');
require('../src/core.js');
require('../src/receipt.js');
const archive = require('../evidence/horizon.json');
const info = { name: 'exit-lens', version: '1.0.0' };
const capabilities = { tools: {} };
const current = '2026-07-28';
const legacy = '2025-11-25';
const ns = 'io.modelcontextprotocol/';
const tool = {
  name: 'exit_lens_simulate',
  title: 'Replay an archived Stellar testnet exit',
  description: 'Model a hypothetical FLUTTER to XLM sale in either or both archived test pools. Never live. No transaction or trade authorization.',
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  inputSchema: {
    type: 'object', additionalProperties: false,
    required: ['market', 'quantity', 'withdrawalPct', 'tolerancePct'],
    properties: {
      market: { type: 'string', enum: ['A', 'B', 'BOTH'], description: 'Pinned test issuers A (GBLB…NEXI) and B (GBMJ…V77H).' },
      quantity: { type: 'integer', minimum: 1, maximum: 200, description: 'Whole FLUTTER units per pool. Do not combine pools.' },
      withdrawalPct: { type: 'number', minimum: 0, maximum: 90, multipleOf: 0.01, description: 'Percentage removed from both reserves before the sale, in steps of 0.01 percentage point.' },
      tolerancePct: { type: 'integer', minimum: 1, maximum: 90, description: 'Maximum discount vs. the original pool spot price, in percent.' }
    }
  }
};
const pinned = {
  A: ['GBLB2C6NYMVEYGCAV2DKNNVPKPOEKP3E2KOSP4NII3LDUZB6WAILNEXI', '00493f44da8f39c103330bdbf5bf2c82b833433218b8af9dbc737c6b542670f8'],
  B: ['GBMJ7VZBGSXCIX2IIJDLBURKVVSZOICPUBCXA6EGRW3TABWTNZ5SV77H', '018f300a4f1d66f68b3234572698cfea707c20308285d611ae0e8fefe8d9a0d1']
};
const object = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const errorText = text => ({ isError: true, content: [{ type: 'text', text }] });

// Convert a nonnegative JSON number to bounded units using decimal digits.
// The exponent only moves the decimal point. Never allocate an exponent-sized string.
function scaledInteger(source, places, max) {
  if (source.startsWith('-')) return /^-0(?:\.0+)?(?:e[+-]?\d+)?$/i.test(source) ? 0 : null;
  const [mantissa, exponent = '0'] = source.toLowerCase().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const digits = (whole + fraction).replace(/^0+/, '');
  if (!digits) return 0;
  const width = digits.length + Number(exponent) - fraction.length + places;
  if (width < 1 || width > String(max).length || /[1-9]/.test(digits.slice(width))) return null;
  const n = Number(digits.slice(0, width).padEnd(width, '0'));
  return n <= max ? n : null;
}
const basisPoints = source => scaledInteger(source, 2, 9000);

// Inspect the original numeric token before JS rounding can silently turn
// 19.020000000000000001 into 19.02 or 1e-500 into zero. Node 22+ supplies source.
function exactInput(key, value, context) {
  if (!['withdrawalPct', 'quantity', 'tolerancePct'].includes(key) || typeof value !== 'number') return value;
  if (!context?.source) return null;
  if (key === 'withdrawalPct') {
    const bp = basisPoints(context.source);
    return bp === null ? null : bp / 100;
  }
  return scaledInteger(context.source, 0, tool.inputSchema.properties[key].maximum);
}

function validate(args) {
  const { properties, required } = tool.inputSchema;
  if (!object(args) || Object.keys(args).length !== required.length) return false;
  return required.every(key => {
    const field = properties[key];
    const value = args[key];
    if (!Object.hasOwn(args, key)) return false;
    if (field.enum) return field.enum.includes(value);
    if (!Number.isFinite(value) || value < field.minimum || value > field.maximum) return false;
    return key === 'withdrawalPct' ? basisPoints(String(value)) !== null : Number.isSafeInteger(value);
  });
}

function simulate(args) {
  if (!validate(args)) return errorText('Use only market (A, B or BOTH), whole quantity (1–200), withdrawalPct (0–90, up to two decimal places) and whole tolerancePct (1–90).');
  const removedBp = basisPoints(String(args.withdrawalPct));
  const { ledger, closedAt, pools } = archive;
  if (archive.network !== 'testnet' || !Number.isSafeInteger(ledger) || ledger <= 0 ||
      !Number.isFinite(Date.parse(closedAt)) || archive.ledgerRecord.sequence !== ledger ||
      archive.ledgerRecord.closed_at !== closedAt || archive.ledgerRecord.hash !== archive.hash ||
      !Array.isArray(pools) || pools.length !== 2) throw Error('Invalid archive');
  const results = [];
  for (const [market, [issuer, id]] of Object.entries(pinned)) {
    const pool = pools.find(p => p.issuer === issuer && p.id === id);
    const record = pool.poolRecord;
    if (pool.code !== 'FLUTTER' || pool.feeBp !== 30 || pool.poolSource.ledger !== ledger ||
        record.type !== 'constant_product' || record.id !== id || record.fee_bp !== pool.feeBp ||
        record.reserves.length !== 2 || record.reserves[0].asset !== 'native' ||
        record.reserves[0].amount !== pool.reserveOut || record.reserves[1].amount !== pool.reserveIn ||
        record.reserves[1].asset !== 'FLUTTER:' + issuer) throw Error('Wrong market');
    if (args.market !== 'BOTH' && args.market !== market) continue;
    const assessment = globalThis.ExitReceipt.preview(pool, args.quantity, removedBp, args.tolerancePct);
    results.push({ market, assessment });
  }
  const structuredContent = {
    network: 'stellar-testnet', source: 'archived', ledger, closedAt, ledgerHash: archive.hash, tradeAuthorized: false,
    limitations: 'Pool fee included. Floor is relative to each original reserve ratio. No network fees, live routing, holder checks or execution guarantee. Separate issuers. Never add outputs.',
    results
  };
  return { isError: false, structuredContent, content: [{ type: 'text', text: JSON.stringify(structuredContent) }] };
}

// A legacy handshake selects session semantics. Modern requests carry their own version.
let session = 'new';
function handle(message) {
  if (!object(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string')
    return failure(null, -32600, 'Invalid request');
  const { id, method, params = {} } = message;
  if (!Object.hasOwn(message, 'id')) {
    if (method === 'notifications/initialized' && session === 'initializing') session = 'ready';
    return; // Notifications never have replies.
  }
  if (!(typeof id === 'string' || Number.isSafeInteger(id))) return failure(null, -32600, 'Invalid request id');
  const invalid = () => failure(id, -32602, 'Invalid parameters');
  if (!object(params)) return invalid();
  const success = result => ({ jsonrpc: '2.0', id, result });
  if (method === 'initialize' && session === 'new') {
    if (typeof params.protocolVersion !== 'string' || !object(params.capabilities) ||
        typeof params.clientInfo?.name !== 'string' || typeof params.clientInfo?.version !== 'string') return invalid();
    session = 'initializing';
    return success({ protocolVersion: legacy, capabilities, serverInfo: info });
  }
  const modern = session === 'new';
  if (modern) {
    const version = params._meta?.[ns + 'protocolVersion'];
    if (typeof version !== 'string' || !object(params._meta?.[ns + 'clientCapabilities'])) return invalid();
    if (version !== current) return failure(id, -32022, 'Unsupported protocol version', { requested: version, supported: [current] });
  } else if (session !== 'ready' && method !== 'ping') {
    return failure(id, -32600, 'Expected notifications/initialized');
  }
  const complete = value => success(modern
    ? { resultType: 'complete', _meta: { [ns + 'serverInfo']: info }, ...value }
    : value);
  if (method === 'server/discover' && modern) return complete({ supportedVersions: [current], capabilities });
  if (method === 'ping') return complete({});
  if (method === 'tools/list') return params.cursor === undefined ? complete({ tools: [tool] }) : invalid();
  if (method !== 'tools/call') return failure(id, -32601, 'Method not found');
  if (params.name !== tool.name || (params.arguments !== undefined && !object(params.arguments))) return invalid();
  try { return complete(simulate(params.arguments)); }
  catch { return complete(errorText('Archive or model check failed. No estimate available.')); }
}

function failure(id, code, message, data) {
  return { jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } };
}

// Bound each line, discard oversized input through its delimiter, and never echo raw input.
async function run() {
  const maxBytes = 65536;
  let pieces = [], size = 0;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for await (const chunk of process.stdin) {
    for (let start = 0; start < chunk.length;) {
      const end = chunk.indexOf(10, start);
      const part = chunk.subarray(start, end === -1 ? chunk.length : end);
      size += part.length;
      if (size <= maxBytes && part.length) pieces.push(part);
      if (end === -1) break;
      start = end + 1;
      let response;
      if (size > maxBytes) response = failure(null, -32600, 'Frame too large');
      else {
        try { response = handle(JSON.parse(decoder.decode(Buffer.concat(pieces)), exactInput)); }
        catch { response = failure(null, -32700, 'Parse error'); }
      }
      size = 0;
      pieces = [];
      if (response && !process.stdout.write(JSON.stringify(response) + '\n')) await once(process.stdout, 'drain');
    }
  }
}

if (require.main === module) run().catch(() => { process.exitCode = 1; });
