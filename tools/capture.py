#!/usr/bin/env python3
"""Archive or recheck Horizon Testnet quotes for the two Exit Lens fixtures.

Python 3.9+, standard library only. Default is offline. No key, wallet or POST.
"""
import argparse
import base64
import concurrent.futures
import hashlib
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / 'evidence' / 'horizon.json'
HOST = 'https://horizon-testnet.stellar.org/'
CODE = 'FLUTTER'
UNITS = 10_000_000
FIXTURES = (
    ('00493f44da8f39c103330bdbf5bf2c82b833433218b8af9dbc737c6b542670f8',
     'GBLB2C6NYMVEYGCAV2DKNNVPKPOEKP3E2KOSP4NII3LDUZB6WAILNEXI'),
    ('018f300a4f1d66f68b3234572698cfea707c20308285d611ae0e8fefe8d9a0d1',
     'GBMJ7VZBGSXCIX2IIJDLBURKVVSZOICPUBCXA6EGRW3TABWTNZ5SV77H'),
)
SIZES = (1, 10, 50, 100, 200)
FLAGS = ('auth_required', 'auth_revocable', 'auth_immutable', 'auth_clawback_enabled')
ROUNDS = 3


def require(cond, message):
    if not cond:
        raise ValueError(message)


def parse(s):
    """Parse a nonnegative fixed-point Stellar amount. No binary floats."""
    require(isinstance(s, str) and re.fullmatch(r'(?:0|[1-9][0-9]{0,11})\.[0-9]{7}', s),
            'Invalid Stellar amount: ' + repr(s))
    n = int(s.replace('.', ''))
    require(n < (1 << 63), 'Out-of-range Stellar amount')
    return n


def amount(n):
    return f'{n // UNITS}.{n % UNITS:07d}'


def estimate(pool, n):
    """Exact-in constant-product output, rounded down once at 10^-7 XLM."""
    x = parse(pool['reserveIn'])
    y = parse(pool['reserveOut'])
    require(min(x, y) > 0, 'Empty pool')
    effective = n * UNITS * (10_000 - pool['feeBp'])
    return y * effective // (10_000 * x + effective)


def quote_url(issuer, n):
    return HOST + 'paths/strict-send?' + urllib.parse.urlencode({
        'source_asset_type': 'credit_alphanum12', 'source_asset_code': CODE,
        'source_asset_issuer': issuer, 'source_amount': n, 'destination_assets': 'native',
    })


def endpoints(pool_id, issuer):
    return [HOST + 'liquidity_pools/' + pool_id, HOST + 'accounts/' + issuer,
            *(quote_url(issuer, n) for n in SIZES)]


def fetch(url):
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args):
            return None

    request = urllib.request.Request(url, headers={
        'Accept': 'application/json', 'User-Agent': 'ExitLens/1.0 (Testnet observation)',
        'Cache-Control': 'no-cache',
    }, method='GET')
    with urllib.request.build_opener(NoRedirect).open(request, timeout=15) as result:
        require(result.geturl() == url, 'Unexpected redirect')
        body = json.load(result)
        source = {'url': url, 'date': result.headers['Date']}
        if not url.startswith(HOST + 'ledgers/'):
            seq = result.headers.get('Latest-Ledger', '')
            require(seq.isdigit(), 'Horizon gave no Latest-Ledger header')
            source['ledger'] = int(seq)
        return body, source


def consistent_responses():
    """Never merge separate ledgers. Re-fetch the lagging subset on skew."""
    urls = [url for pair in FIXTURES for url in endpoints(*pair)]
    results = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(urls)) as executor:
        for i in range(ROUNDS):
            if i:
                time.sleep(1.0)
            missing = [url for url in urls if url not in results]
            for url, response in zip(missing, executor.map(fetch, missing)):
                results[url] = response
            latest = max(source['ledger'] for _, source in results.values())
            results = {url: data for url, data in results.items() if data[1]['ledger'] == latest}
            if len(results) == len(urls):
                return latest, results
            print(f'Ledger split, {len(results)}/{len(urls)} on {latest}.', file=sys.stderr)
    raise ValueError('No common ledger across all observations. Try again later.')


def compare(pool, n, paths):
    predicted = estimate(pool, n)
    direct = [parse(p['destination_amount']) for p in paths if not p['path']]
    best = [parse(p['destination_amount']) for p in paths]
    return {
        'poolEstimate': amount(predicted),
        'bestDirect': amount(max(direct)) if direct else None,
        'bestReturned': amount(max(best)) if best else None,
        'directMinusPoolUnits': max(direct) - predicted if direct else None,
    }


def capture():
    seq, responses = consistent_responses()
    ledger, ledger_source = fetch(HOST + 'ledgers/' + str(seq))
    data = {
        'network': 'testnet', 'ledger': seq, 'closedAt': ledger['closed_at'],
        'hash': ledger['hash'], 'ledgerSource': ledger_source,
        'ledgerRecord': {k: ledger[k] for k in ('sequence', 'closed_at', 'hash', 'header_xdr',
                                                'protocol_version')}, 'pools': [],
    }
    for pid, issuer in FIXTURES:
        pool_url, account_url, *_ = endpoints(pid, issuer)
        p, source = responses[pool_url]
        account, account_source = responses[account_url]
        reserves = {r['asset']: r['amount'] for r in p['reserves']}
        pool = {
            'id': p['id'], 'issuer': issuer, 'code': CODE, 'feeBp': p['fee_bp'],
            'reserveIn': reserves[CODE + ':' + issuer], 'reserveOut': reserves['native'],
            'issuerAccount': {k: account[k] for k in ('account_id', 'last_modified_ledger', 'flags')},
            'poolRecord': {k: p[k] for k in ('id', 'type', 'fee_bp', 'reserves', 'last_modified_ledger',
                                             'total_trustlines', 'total_shares')},
            'poolSource': source, 'issuerSource': account_source, 'samples': [],
        }
        for n in SIZES:
            record, quote_source = responses[quote_url(issuer, n)]
            paths = record['_embedded']['records']
            pool['samples'].append({'quantity': n, 'paths': paths, 'source': quote_source,
                                    'comparison': compare(pool, n, paths)})
        data['pools'].append(pool)
    return data


def ledger_sequence(header):
    """Read through LedgerHeader.ledgerSeq only (see Stellar-ledger.x)."""
    offset = 76  # fixed fields through StellarValue.closeTime

    def word():
        nonlocal offset
        require(offset + 4 <= len(header), 'Truncated ledger header')
        offset += 4
        return int.from_bytes(header[offset-4:offset], 'big')

    def skip_opaque(limit):
        nonlocal offset
        length = word()
        require(length <= limit, 'Oversized ledger field')
        offset += (length + 3) & ~3

    count = word()
    require(count <= 6, 'Too many ledger upgrades')
    for _ in range(count):
        skip_opaque(128)
    ext = word()
    require(ext in range(5), 'Unsupported StellarValue extension')
    if ext in (3, 4):
        offset += 8  # milliseconds
    if ext in (2, 4):
        offset += 68  # proposed tx set, previous hash and version
    if ext:
        require(word() == 0, 'Unknown node key type')
        offset += 32
        skip_opaque(64)
    offset += 64  # txSetResultHash and bucketListHash
    return word()


def verify(data):
    """Check ledger attribution, fixture identities and price arithmetic offline."""
    seq = data['ledger']
    require(data['network'] == 'testnet' and type(seq) is int and seq > 0, 'Wrong network or ledger')
    record = data['ledgerRecord']
    require(data['ledgerSource']['url'] == HOST + 'ledgers/' + str(seq)
            and record['sequence'] == seq and record['closed_at'] == data['closedAt'],
            'Inconsistent ledger metadata')
    header = base64.b64decode(record['header_xdr'], validate=True)
    require(hashlib.sha256(header).hexdigest() == record['hash'] == data['hash'],
            'Ledger header hash mismatch')
    require(ledger_sequence(header) == seq and
            int.from_bytes(header[:4], 'big') == record['protocol_version'],
            'Invalid sequence or protocol version in ledger header')
    # LedgerHeader starts with version (4), previous hash (32), tx set hash (32),
    # and close time (8). No variable-length fields precede the close time.
    utc = datetime.fromisoformat(data['closedAt'].replace('Z', '+00:00'))
    require(utc.tzinfo is not None and int.from_bytes(header[68:76], 'big') == utc.timestamp(),
            'Wrong ledger close time')
    require(len(data['pools']) == len(FIXTURES), 'Expected two pools')
    misses = 0
    print(f"Testnet ledger {seq}, closed {data['closedAt']}, {data['hash']}")
    for pool, (pid, issuer) in zip(data['pools'], FIXTURES):
        raw = pool['poolRecord']
        require(pool['id'] == raw['id'] == pid and pool['issuer'] == issuer and pool['code'] == CODE,
                'Wrong pool or asset')
        require(raw['type'] == 'constant_product' and raw['fee_bp'] == pool['feeBp'] == 30
                and raw['last_modified_ledger'] <= seq, 'Unexpected pool state')
        require(len(raw['reserves']) == 2 and
                {r['asset']: r['amount'] for r in raw['reserves']} ==
                {CODE + ':' + issuer: pool['reserveIn'], 'native': pool['reserveOut']},
                'Wrong reserves')
        acc = pool['issuerAccount']
        require(acc['account_id'] == issuer and acc['last_modified_ledger'] <= seq
                and all(type(acc['flags'][k]) is bool for k in FLAGS), 'Invalid issuer')
        samples = pool['samples']
        require([s['quantity'] for s in samples] == list(SIZES), 'Unexpected sizes')
        sources = [pool['poolSource'], pool['issuerSource'], *(s['source'] for s in samples)]
        for source, url in zip(sources, endpoints(pid, issuer)):
            require(source['url'] == url and source['ledger'] == seq and source['date'],
                    'Mixed ledgers or wrong endpoint')
        print(f'{CODE}:{issuer}  | pool {pid}')
        print('  size    pool estimate  best direct    best returned  direct - pool (10^-7 XLM)')
        for s in samples:
            n, paths = s['quantity'], s['paths']
            require(isinstance(paths, list), 'Missing paths')
            for p in paths:
                require(p['source_asset_type'] == 'credit_alphanum12'
                        and p['source_asset_code'] == CODE and p['source_asset_issuer'] == issuer
                        and parse(p['source_amount']) == n * UNITS
                        and p['destination_asset_type'] == 'native'
                        and isinstance(p['path'], list), 'Bad strict-send record')
            c = compare(pool, n, paths)
            require(s['comparison'] == c, 'Archived comparison mismatch')
            delta = c['directMinusPoolUnits']
            if delta != 0:
                misses += 1
            print(f"  {n:4}    {c['poolEstimate']:13}  {c['bestDirect'] or 'absent':13}"
                  f"  {c['bestReturned'] or 'absent':13}  {delta if delta is not None else 'absent'}")
    total = len(FIXTURES) * len(SIZES)
    print(f'{total - misses}/{total} exact matches against best direct quotes. No trading.')
    return misses


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--check', metavar='FILE', type=Path, default=SNAPSHOT,
                      help='Check a local file only. Default: bundled evidence/horizon.json')
    mode.add_argument('--capture', metavar='NEW_FILE', type=Path,
                      help='GET fresh public Testnet observations. Never overwrite an existing file.')
    args = parser.parse_args()
    if args.capture:
        require(not args.capture.exists(), 'Choose a new file to preserve prior evidence.')
        data = capture()
    else:
        data = json.loads(args.check.read_text(encoding='utf-8'))
    differences = verify(data)
    if args.capture:
        with args.capture.open('x', encoding='utf-8', newline='\n') as file:
            json.dump(data, file, indent=2, allow_nan=False)
            file.write('\n')
        print('Wrote', args.capture)
    return 2 if differences else 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (OSError, KeyError, TypeError, ValueError, urllib.error.URLError) as exc:
        sys.exit(f'Capture check failed: {exc}')
