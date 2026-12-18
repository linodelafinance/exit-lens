#!/usr/bin/env python3
"""Independent audit of Exit Lens v1 reports. Offline unless --online is given."""
import argparse
import base64
import binascii
from fractions import Fraction
import hashlib
import http.client
import json
from pathlib import Path
import re
import sys
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
HOST = 'https://horizon-testnet.stellar.org'
PINS = (
    ('pass', 1902, 'a2ceb4e1f784fa9388592fd074a17f738351b315a00c549f2d7f54a920026dea'),
    ('fail', 1903, 'cad1dd2360f557b1aa00055cbb9fa30ba25f3d4999dcae94d28b4819e0734af7'),
)
SCALE = 10_000_000


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def no_duplicates(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), 'duplicate JSON key')
    return result


def decode(raw):
    return json.loads(raw, object_pairs_hook=no_duplicates)


def account(address):
    if not isinstance(address, str) or not re.fullmatch(r'G[A-Z2-7]{55}', address):
        return False
    data = base64.b32decode(address)
    return data[0] == 48 and binascii.crc_hqx(data[:-2], 0).to_bytes(2, 'little') == data[-2:]


def fixed(units):
    return f'{units // SCALE}.{units % SCALE:07d}'


def reports(archive):
    pool = archive['pools'][0]
    ledger = archive['ledgerRecord']
    require(archive['network'] == 'testnet' and
            ledger['sequence'] == archive['ledger'] == pool['poolSource']['ledger'] and
            hashlib.sha256(base64.b64decode(ledger['header_xdr'], validate=True)).hexdigest()
            == ledger['hash'] == archive['hash'], 'archive ledger mismatch')
    rec = pool['poolRecord']
    token = pool['code'] + ':' + pool['issuer']
    require(pool['code'] == 'FLUTTER' and account(pool['issuer']) and
            rec['type'] == 'constant_product' and rec['id'] == pool['id']
            and rec['fee_bp'] == pool['feeBp'] == 30 and len(rec['reserves']) == 2 and
            {r['asset']: r['amount'] for r in rec['reserves']} ==
            {token: pool['reserveIn'], 'native': pool['reserveOut']}, 'pool mismatch')
    x, y = Fraction(pool['reserveIn']), Fraction(pool['reserveOut'])
    require(x == y == 500, 'unexpected archived reserves')

    def received(q, bp):
        # Solve (x + net input) * (y - output) = x * y on rational reserves.
        kept = Fraction(10000 - bp, 10000)
        net = Fraction(q * 997, 1000)
        return int(SCALE * (y * kept - (x * kept * y * kept) / (x * kept + net)))

    def minimum(q):
        return int(q * SCALE * Fraction(4, 5))  # equal reserves, 20% discount

    # Deliberately exhaustive to check the JS search and closed-form size limit.
    last_bp = max(bp for bp in range(10001) if received(100, bp) >= minimum(100))
    require(last_bp == 1902, 'withdrawal breakpoint mismatch')
    for kind, bp, pin in PINS:
        # Even the full 500 XLM reserve cannot cover the minimum above 625 units.
        cap = max(q for q in range(1, 626) if received(q, bp) >= minimum(q))
        out, one, floor = received(100, bp), received(1, bp), minimum(100)
        result = dict(code=pool['code'], issuer=pool['issuer'], poolId=pool['id'],
                      quantity=100, withdrawalPct=bp/100, tolerancePct=20, feeBp=30,
                      outputXlm=fixed(out), minimumXlm=fixed(floor), maxWholeTokens=cap,
                      maxTotalWithdrawalBp=last_bp, meetsFloor=out >= floor,
                      singleUnitXlm=fixed(one), extrapolatedXlm=fixed(100*one),
                      excessXlm=fixed(100*one-out), misleadingPass=out < floor <= 100*one,
                      tradeAuthorized=False)
        doc = dict(schema='exit-lens/receipt-v1', network='testnet', ledger=archive['ledger'],
                   ledgerHash=archive['hash'], model='single-pool-proportional-withdrawal',
                   reserveIn=pool['reserveIn'], reserveOut=pool['reserveOut'], removedBp=bp,
                   networkFeesIncluded=False, result=result)
        expected = (json.dumps(doc, separators=(',', ':')) + '\n').encode('utf-8')
        actual = (ROOT / 'public' / f'EL-{kind}.txt').read_bytes()
        digest = hashlib.sha256(actual).digest()
        require(actual == expected and digest.hex() == pin, f'{kind} bytes or pinned hash mismatch')
        print(f'{kind}: {fixed(out)} test XLM, cap {cap}, SHA-256 {pin}')
        yield kind, base64.b64encode(digest).decode('ascii')


def references(manifest):
    address, txs = manifest['address'], manifest['transactions']
    require(account(address) and isinstance(txs, list) and len(txs) == 2 and
            'pending' not in manifest, 'two published Testnet references required')
    hashes = [t['hash'] for t in txs]
    require(all(isinstance(h, str) and re.fullmatch(r'[a-f0-9]{64}', h) for h in hashes)
            and hashes[0] != hashes[1], 'invalid or duplicate hashes')
    for h, row in zip(hashes, txs):
        require(row.get('url') == f'{HOST}/transactions/{h}', 'unofficial transaction URL')
    return address, hashes


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError('redirect blocked')


def fetch(path):
    # Only the constant hostname and prevalidated hex hashes enter the URL.
    url = HOST + path
    with urllib.request.build_opener(NoRedirect()).open(url, timeout=15) as response:
        require(response.status == 200 and response.geturl() == url, 'Horizon request failed')
        raw = response.read(2_000_001)
    require(len(raw) <= 2_000_000, 'oversize response')
    return decode(raw)


def validate(address, h, kind, value, tx, records):
    require(tx['source_account'] == address and tx['hash'] == h and tx['successful'] is True
            and type(tx['ledger']) is int and tx['ledger'] > 0
            and type(tx['operation_count']) is int and tx['operation_count'] == 1
            and isinstance(records, list) and len(records) == 1, 'transaction mismatch')
    op = records[0]
    require(op['transaction_hash'] == h and op['transaction_successful'] is True
            and op['source_account'] == address and op['type'] == 'manage_data'
            and op['name'] == f'ExitLens:v1:{kind}' and op['value'] == value,
            'Manage Data operation mismatch')


def online(manifest, digests):
    address, hashes = references(manifest)  # Fail before any GET if not published.
    require(fetch('/')['network_passphrase'] == 'Test SDF Network ; September 2015',
            'wrong Stellar network')
    for h, (kind, value) in zip(hashes, digests):
        path = '/transactions/' + h
        tx = fetch(path)
        ops = fetch(path + '/operations?limit=2')['_embedded']['records']
        validate(address, h, kind, value, tx, ops)
    print('Both published digest records matched Stellar Testnet Horizon. No swaps implied.')


def self_test(digests):
    # Synthetic local values only. Nothing here is an actual transaction reference.
    address, h = 'fixture-source', 'fixture-reference'
    tx = dict(source_account=address, hash=h, successful=True, ledger=1, operation_count=1)
    op = dict(transaction_hash=h, transaction_successful=True, source_account=address,
              type='manage_data', name='ExitLens:v1:pass', value=digests[0][1])
    validate(address, h, *digests[0], tx, [op])
    bad = [([], tx), ([op, op], tx), ([op], dict(tx, successful=False)),
           ([op], dict(tx, source_account='other')), ([dict(op, value=digests[1][1])], tx),
           ([dict(op, type='payment')], tx), ([dict(op, name='ExitLens:v1:fail')], tx)]
    for records, header in bad:
        try:
            validate(address, h, *digests[0], header, records)
        except ValueError:
            continue
        raise RuntimeError('corrupt fixture accepted')
    print(f'Offline receipt self-test passed, {len(bad)} synthetic mismatches rejected.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--online', action='store_true', help='require published references and check Horizon')
    mode.add_argument('--self-test', action='store_true', help='also test synthetic receipt mismatches offline')
    args = parser.parse_args()
    digests = list(reports(decode((ROOT / 'evidence/horizon.json').read_bytes())))
    if args.online:
        online(decode((ROOT / 'evidence/attestations.json').read_bytes()), digests)
    else:
        if args.self_test:
            self_test(digests)
        print('Local report math and bytes verified only. No on-chain check performed.')


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, IndexError, ArithmeticError, RecursionError,
            AttributeError, http.client.HTTPException) as exc:
        sys.exit(f'Unverified: {exc}')
