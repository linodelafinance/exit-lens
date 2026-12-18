#!/usr/bin/env python3
"""Replay three read-only Stellar Testnet specimens. Offline unless --online."""
import argparse
import concurrent.futures
import copy
import datetime as dt
import json
from pathlib import Path
import re
import sys
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / 'evidence' / 'replay.json'
HOST = 'https://horizon-testnet.stellar.org'
USD_POOL = 'e43ad412e5b2cdaac9fc110e3273617b11494f60907c0ad6c94a29a87ddee10d'
SCOPE_POOL = 'c406f70933f7ce6a3f79c78289477a7b448eeb0a12780a8b29162d99a43ff774'
# Operation IDs are strings. They exceed JavaScript's safe integer range.
SAMPLES = [('27054686192295937', USD_POOL),
           ('27054690487279617', USD_POOL),
           ('27124569605193730', SCOPE_POOL)]
SCALE = 10_000_000


def check(ok, message):
    if not ok:
        raise ValueError(message)


def units(s):
    check(re.fullmatch(r'(?:0|[1-9][0-9]*)\.[0-9]{7}', s), 'invalid quantity')
    return int(s.replace('.', ''))


def amount(n):
    check(n >= 0, 'negative amount')
    return f'{n // SCALE}.{n % SCALE:07d}'


def quote(before, quantity, fee):
    """Stellar constant-product exact input, integer division only at the end."""
    x, y = units(before['in']), units(before['out'])
    check(x > 0 and y > 0 and quantity > 0 and fee == 30, 'unexpected pool')
    adjusted = quantity * (10_000 - fee)
    return y * adjusted // (x * 10_000 + adjusted)


def sources(opid, pool):
    op = f'{HOST}/operations/{opid}'
    lp = f'{HOST}/liquidity_pools/{pool}'
    return dict(operationUrl=op + '?join=transactions',
                effectsUrl=op + '/effects?limit=200',
                priorEffectsUrl=lp + '/effects?order=desc&cursor=' + opid + '-1&limit=10',
                ledgerUrl=f'{HOST}/ledgers/{int(opid) >> 32}')


def get(url):
    # Only called with the hard-coded specimen IDs above, never a URL from a file.
    with urllib.request.urlopen(url, timeout=20) as response:
        check(response.geturl() == url, 'unexpected redirect')
        return json.load(response)


def asset(op, prefix=''):
    if op[prefix + 'asset_type'] == 'native':
        return 'native'
    return op[prefix + 'asset_code'] + ':' + op[prefix + 'asset_issuer']


def make_trade(opid, pool, pages):
    op, effects, prior, ledger = pages
    tx = op['transaction']
    check(op['id'] == opid and op['transaction_successful'] and tx['successful']
          and tx['hash'] == op['transaction_hash'], 'invalid transaction')
    check(ledger['sequence'] == tx['ledger'] == int(opid) >> 32
          and ledger['closed_at'] == op['created_at'] == tx['created_at'], 'ledger mismatch')
    check(op['type'] == 'path_payment_strict_send' and op['path'] == [], 'indirect route')
    check(op['from'] == op['to'] == tx['fee_account'], 'payer or recipient changed')
    records = effects['_embedded']['records']
    check(sorted(e['type'] for e in records) ==
          ['account_credited', 'account_debited', 'liquidity_pool_trade'], 'not a single pool')
    trade = next(e for e in records if e['type'] == 'liquidity_pool_trade')
    check(trade['paging_token'] == opid + '-3', 'wrong operation')
    a, b = asset(op, 'source_'), asset(op)
    check(trade['bought'] == {'asset': a, 'amount': op['source_amount']} and
          trade['sold'] == {'asset': b, 'amount': op['amount']}, 'operation/effects mismatch')
    # This first result precedes the whole operation, not merely the trade effect.
    previous = prior['_embedded']['records'][0]
    check(previous['type'] == 'liquidity_pool_trade' and
          int(previous['paging_token'].split('-')[0]) < int(opid), 'unexpected predecessor')

    def reserves(effect):
        p = effect['liquidity_pool']
        check(p['id'] == pool and p['type'] == 'constant_product'
              and p['fee_bp'] == 30, 'pool identity mismatch')
        pair = {r['asset']: r['amount'] for r in p['reserves']}
        check(set(pair) == {a, b}, 'asset identity mismatch')
        return {'in': pair[a], 'out': pair[b]}

    before = reserves(previous)
    after = reserves(trade)
    prediction = amount(quote(before, units(op['source_amount']), 30))
    return dict(operationId=opid, hash=tx['hash'], ledger=tx['ledger'], closedAt=tx['created_at'],
                ledgerHash=ledger['hash'], transactionUrl=HOST + '/transactions/' + tx['hash'],
                **sources(opid, pool), pool=pool, poolUrl=HOST + '/liquidity_pools/' + pool,
                previousEffect=previous['paging_token'], currentEffect=trade['paging_token'],
                assetIn='XLM' if a == 'native' else a, assetOut='XLM' if b == 'native' else b,
                amountIn=op['source_amount'], amountOut=op['amount'], destinationMin=op['destination_min'],
                modelOut=prediction, before=before, after=after, feeBps=30, route='direct',
                transactionFeeXlm=amount(int(tx['fee_charged'])), operationCount=tx['operation_count'],
                exact=prediction == op['amount'])


def round_trip(trades):
    a, b = trades[:2]
    check(a['operationCount'] == b['operationCount'] == 1 and
          a['pool'] == b['pool'] and a['assetIn'] == b['assetOut'] == 'XLM' and
          a['assetOut'] == b['assetIn'] and a['amountOut'] == b['amountIn']
          and a['currentEffect'] == b['previousEffect']
          and a['after'] == {'in': b['before']['out'], 'out': b['before']['in']},
          'round-trip continuity failed')
    def stamp(t):
        return dt.datetime.fromisoformat(t['closedAt'].replace('Z', '+00:00'))

    start, gross = units(a['amountIn']), units(b['amountOut'])
    fees = units(a['transactionFeeXlm']) + units(b['transactionFeeXlm'])
    return dict(inputXlm=amount(start), grossReturnXlm=amount(gross), networkFeesXlm=amount(fees),
                netReturnXlm=amount(gross - fees), shortfallXlm=amount(start - gross + fees),
                elapsedSeconds=int((stamp(b) - stamp(a)).total_seconds()))


def capture():
    urls = [url for args in SAMPLES for url in sources(*args).values()]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as threads:
        pages = list(threads.map(get, urls))
    check(pages[0]['from'] == pages[4]['from'], 'different round-trip accounts')
    trades = [make_trade(*args, pages[i*4:i*4+4]) for i, args in enumerate(SAMPLES)]
    return dict(network='testnet', method='Prior pool effect + strict-send path payment + post-trade effect',
                trades=trades, roundTrip=round_trip(trades))


def verify(data):
    trades = data['trades']
    check(data['network'] == 'testnet' and len(trades) == len(SAMPLES), 'sample mismatch')
    for t, (opid, pool) in zip(trades, SAMPLES):
        check(t['pool'] == pool and t['operationId'] == opid and t['ledger'] == int(opid) >> 32
              and t['route'] == 'direct' and all(t[k] == v for k, v in sources(opid, pool).items()),
              'receipt identity mismatch')
        before, after = t['before'], t['after']
        q, out = units(t['amountIn']), units(t['amountOut'])
        check(quote(before, q, t['feeBps']) == out == units(t['modelOut'])
              and t['exact'] is True and out >= units(t['destinationMin']), 'output mismatch')
        check(units(before['in']) + q == units(after['in']) and
              units(before['out']) - out == units(after['out']), 'reserves mismatch')
    check(round_trip(trades) == data['roundTrip'], 'round-trip totals mismatch')


def negative_tests(saved):
    """Corrupt one detail at a time, including single-stroop discrepancies."""
    mutations = dict(modelOut='1.9739681', amountOut='1.9739681', destinationMin='1.9739683',
                     feeBps=0, route='multi', operationId='2', currentEffect='1-3',
                     after={'in': '2020.3559241', 'out': '198.0260318'})
    for field, value in mutations.items():
        bad = copy.deepcopy(saved)
        bad['trades'][0][field] = value
        try:
            verify(bad)
        except ValueError:
            continue
        raise RuntimeError(f'unexpected acceptance of modified {field}')
    print(f'Negative tests OK. Rejected {len(mutations)} modified receipts.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--online', action='store_true', help='also cross-check public Horizon records (12 GET requests)')
    parser.add_argument('--self-test', action='store_true', help='also run eight offline negative checks')
    args = parser.parse_args()
    saved = json.loads(FIXTURE.read_text(encoding='utf-8'))
    verify(saved)
    for t in saved['trades']:
        print(t['ledger'], t['amountIn'], t['assetIn'].split(':')[0], '->',
              t['amountOut'], t['assetOut'].split(':')[0], 'exact')
    print('Offline arithmetic OK. Round-trip shortfall including fees:', saved['roundTrip']['shortfallXlm'], 'test XLM.')
    if args.self_test:
        negative_tests(saved)
    if args.online:
        current = capture()
        verify(current)
        check(current == saved, 'Horizon records differ from the saved evidence')
        print('Online check OK. All three archived operations reproduced from Horizon.')


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, IndexError) as error:
        sys.exit(f'Replay not confirmed: {error}')
