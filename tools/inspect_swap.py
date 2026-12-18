#!/usr/bin/env python3
"""Verify one public, single-operation, direct Stellar Testnet AMM swap."""
import argparse
import concurrent.futures
import http.client
import json
import re
import sys
import urllib.error
import urllib.request

sys.dont_write_bytecode = True
import replay as rp


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError('Horizon redirect refused')


def fetch(url):
    rp.check(url.startswith(rp.HOST + '/'), 'unexpected source')
    opener = urllib.request.build_opener(NoRedirect())
    with opener.open(url, timeout=15) as response:
        rp.check(response.status == 200 and response.geturl() == url, 'unexpected response')
        raw = response.read(2_000_001)
    rp.check(len(raw) <= 2_000_000, 'response too large')
    return json.loads(raw)


def hex64(value):
    return isinstance(value, str) and bool(re.fullmatch(r'[0-9a-fA-F]{64}', value))


def verify_swap(tx_hash, read=fetch):
    rp.check(hex64(tx_hash), 'expected a 64-digit hexadecimal public transaction hash')
    tx_hash = tx_hash.lower()
    # Do not dereference hyperlinks supplied by the caller or Horizon.
    records = read(f'{rp.HOST}/transactions/{tx_hash}/operations?limit=2')['_embedded']['records']
    rp.check(len(records) == 1, 'requires one successful operation')
    candidate = records[0]
    rp.check(candidate['transaction_hash'] == tx_hash and
             candidate['type'] == 'path_payment_strict_send' and candidate['path'] == [],
             'expected a direct strict-send payment')
    opid = candidate['id']
    rp.check(re.fullmatch(r'[1-9][0-9]{0,18}', opid), 'unexpected operation id')
    url = f'{rp.HOST}/operations/{opid}'
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as threads:
        op, effects = threads.map(read, [url + '?join=transactions', url + '/effects?limit=200'])
        rp.check(op['transaction_hash'] == tx_hash and op['transaction']['operation_count'] == 1,
                 'transaction identity or size mismatch')
        rows = effects['_embedded']['records']
        pools = [e['liquidity_pool']['id'] for e in rows if e['type'] == 'liquidity_pool_trade']
        rp.check(len(pools) == 1 and hex64(pools[0]), 'requires one pool trade')
        pool = pools[0]
        rp.check(len(rows) == 3 and all(e['paging_token'] == f'{opid}-{i}'
                 and e['created_at'] == op['created_at'] and e['account'] == op['from']
                 for i, e in enumerate(rows, 1)), 'unsupported effect sequence')
        for e in rows:
            if e['type'] == 'account_credited':
                rp.check(rp.asset(e) == rp.asset(op) and e['amount'] == op['amount'], 'credit mismatch')
            if e['type'] == 'account_debited':
                rp.check(rp.asset(e) == rp.asset(op, 'source_') and e['amount'] == op['source_amount'],
                         'debit mismatch')
        urls = rp.sources(opid, pool)
        prior, ledger = threads.map(read, [urls['priorEffectsUrl'], urls['ledgerUrl']])
    rp.check(prior['_embedded']['records'], 'previous pool state unavailable')
    rp.check(hex64(ledger['hash']), 'missing ledger hash')
    trade = rp.make_trade(opid, pool, [op, effects, prior, ledger])
    q, out = rp.units(trade['amountIn']), rp.units(trade['amountOut'])
    rp.check(trade['exact'] and out > 0 and out >= rp.units(trade['destinationMin']),
             'prediction or minimum mismatch')
    before, after = trade['before'], trade['after']
    rp.check(rp.units(before['in']) + q == rp.units(after['in']) and
             rp.units(before['out']) - out == rp.units(after['out']), 'reserves mismatch')
    return {'status': 'verified', 'network': 'testnet', 'trade': trade}


def self_test():
    """Exercise the CLI's happy path and rejection cases without network access."""
    t = json.loads(rp.FIXTURE.read_text(encoding='utf-8'))['trades'][1]
    pool, oid, h = t['pool'], t['operationId'], t['hash']
    asset, issuer = t['assetIn'].split(':')
    credit = dict(asset_type='credit_alphanum4', asset_code=asset, asset_issuer=issuer)
    op = dict(id=oid, transaction_hash=h, transaction_successful=True, path=[],
              type='path_payment_strict_send', created_at=t['closedAt'], to='test',
              source_amount=t['amountIn'], asset_type='native', amount=t['amountOut'],
              destination_min=t['destinationMin'], **{'from': 'test'},
              **{'source_' + k: v for k, v in credit.items()})
    op['transaction'] = dict(successful=True, hash=h, ledger=t['ledger'], created_at=t['closedAt'],
                             fee_account='test', operation_count=1, fee_charged='100')

    def reserves(pair):
        return dict(id=pool, type='constant_product', fee_bp=30,
                    reserves=[dict(asset='native', amount=pair['out']),
                              dict(asset=t['assetIn'], amount=pair['in'])])

    rows = [dict(type='account_credited', asset_type='native', amount=t['amountOut']),
            dict(type='account_debited', amount=t['amountIn'], **credit),
            dict(type='liquidity_pool_trade', liquidity_pool=reserves(t['after']),
                 bought=dict(asset=t['assetIn'], amount=t['amountIn']),
                 sold=dict(asset='native', amount=t['amountOut']))]
    for i, row in enumerate(rows, 1):
        row.update(paging_token=f'{oid}-{i}', created_at=t['closedAt'], account='test')
    old = dict(type='liquidity_pool_trade', liquidity_pool=reserves(t['before']),
               paging_token=t['previousEffect'])
    pages = {f'{rp.HOST}/transactions/{h}/operations?limit=2': {'_embedded': {'records': [op]}},
             t['operationUrl']: op, t['effectsUrl']: {'_embedded': {'records': rows}},
             t['priorEffectsUrl']: {'_embedded': {'records': [old]}},
             t['ledgerUrl']: dict(sequence=t['ledger'], closed_at=t['closedAt'], hash=t['ledgerHash'])}
    rp.check(verify_swap(h, pages.__getitem__)['trade'] == t, 'fixture replay failed')
    cases = [(op, 'id', '../malformed'), (op, 'transaction_hash', '0' * 64),
             (op, 'path', ['other']), (rows[1], 'amount', '0.0000001'),
             (old, 'type', 'liquidity_pool_removed'), (op, 'destination_min', '99.0000000'),
             (rows[2]['liquidity_pool']['reserves'][0], 'amount', '2000.4745655')]
    for target, key, wrong in cases:
        previous = target[key]
        target[key] = wrong
        try:
            verify_swap(h, pages.__getitem__)
        except ValueError:
            pass
        else:
            raise RuntimeError(f'accepted corrupt {key}')
        finally:
            target[key] = previous
    return {'status': 'self_test_passed', 'networkRequests': 0, 'negativeTests': len(cases)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('hash', nargs='?', help='public Stellar Testnet transaction hash')
    parser.add_argument('--self-test', action='store_true', help='verify synthetic responses offline')
    args = parser.parse_args()
    if args.self_test == (args.hash is not None):
        parser.error('provide either a public hash or --self-test')
    try:
        result = self_test() if args.self_test else verify_swap(args.hash)
    except (OSError, ValueError, IndexError, KeyError, TypeError, RecursionError,
            http.client.HTTPException) as exc:
        reason = str(exc) if type(exc) is ValueError else 'Horizon or fixture unavailable or malformed'
        print(json.dumps({'status': 'unverified', 'network': 'testnet', 'reason': reason}))
        return 1
    print(json.dumps(result, indent=2))
    return 0


if __name__ == '__main__':
    sys.exit(main())
