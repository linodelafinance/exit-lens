"""Optional offline UI checks. Requires Python Playwright, Chromium and Node.js 22+."""
import json
import os
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
APP = (ROOT / 'index.html').as_uri()
WIDTHS = (320, 375, 430, 611, 768, 852, 1000, 1025, 1300, 1440)
TABS = ('stress', 'payment', 'live', 'replay')
HORIZON = 'https://horizon-testnet.stellar.org/'


def check(condition, message):
    if not condition:
        raise AssertionError(message)


def check_routes_and_layout(page, lang):
    page.goto(f'{APP}#{lang}-routes')
    expect(page.locator('html')).to_have_attribute('lang', lang)
    expect(page.locator('#live')).to_have_attribute('aria-current', 'page')
    minimum = page.locator('#demoRoutesMin')
    expect(minimum).to_have_value('0.0700000' if lang == 'en' else '0,0700000')
    verdict = page.locator('#demoRoutesChart .pathverdict b')
    expect(verdict).to_contain_text('1 / 4')
    page.click('#demoRoutesDrop')
    expect(verdict).to_contain_text('0 / 3')
    expect(page.locator('#demoRoutesChart .pathrow.removed')).to_have_count(1)
    page.click('#demoRoutesDrop')
    expect(verdict).to_contain_text('1 / 4')
    minimum.fill('0.00000001')
    expect(minimum).to_have_attribute('aria-invalid', 'true')
    expect(verdict).to_have_count(0)
    page.click('#routeArchive')
    expect(verdict).to_contain_text('1 / 4')

    for width in WIDTHS:
        page.set_viewport_size({'width': width, 'height': 905})
        for tab in TABS:
            page.click(f'#{tab}')
            expect(page.locator(f'#{tab}')).to_have_attribute('aria-current', 'page')
            extra = page.evaluate('document.documentElement.scrollWidth - innerWidth')
            check(extra <= 0, f'{lang}/{tab} at {width}px overflows by {extra}px')
    print(f'{lang}: archived paths 1/4 -> 0/3 -> 1/4, {len(WIDTHS) * len(TABS)} layout checks')


def check_export(page, provenance, decisions):
    with page.expect_download() as download:
        page.click('#payExport')
    raw = download.value.path().read_bytes()
    command = ['node', str(ROOT / 'tools/check-payment.cjs'), '--verify', '-']
    result = json.loads(subprocess.check_output(command, input=raw, timeout=10))
    check(result['provenance'] == provenance and result['passes'] == decisions, result)
    check(result['calculationsMatch'] and result['tradeAuthorized'] is False, result)
    changed = json.loads(raw)
    changed['results'][0]['calculation']['output'] = '80.0000000'
    rejected = subprocess.run(command, input=json.dumps(changed).encode(), capture_output=True, timeout=10)
    check(rejected.returncode == 1 and not rejected.stdout and json.loads(rejected.stderr)['error'],
          'The verifier did not reject a modified payout as expected')
    print(f'{provenance}: verified {decisions} and rejected the altered payout')
    return raw


def check_controls(page):
    page.click('#fr')
    page.click('#live')
    page.fill('#symbol', 'FLUTTER123456')
    page.fill('#qty', '2,77')
    page.click('#submit')
    expect(page.locator('#results .bad')).to_be_visible()
    page.click('#replay')
    page.click('#live')
    expect(page.locator('#qty')).to_have_value('2.77')
    expect(page.locator('#symbol')).to_have_value('FLUTTER123456')
    page.click('#stress')
    page.click('#jump')
    page.click('#fromStress')
    expect(page.locator('#payBp')).to_have_value('1903')
    page.fill('#payQty', '100,00000001')
    expect(page.locator('#payExport')).to_be_disabled()
    expect(page.locator('.payCard')).to_have_count(0)
    page.fill('#payQty', '0,0000001')
    expect(page.locator('#payExport')).to_be_enabled()
    page.fill('#payMinimum', '80,00')
    page.fill('#payQty', '100')
    page.click('#payPass')
    expect(page.locator('.payOutput').first).to_contain_text('80,0010503')
    check_export(page, 'matches-bundled-archive', [True, False])
    page.click('#en')
    page.click('#payFail')
    expect(page.locator('.payOutput').first).to_contain_text('79.9990982')
    check_export(page, 'matches-bundled-archive', [False, False])
    page.click('#stress')
    page.click('#proofPanel summary')
    page.click('#verifyLocal')
    expect(page.locator('#localStatus.gain')).to_contain_text('2/2')
    page.click('#replay')
    page.click('#prevOk')
    expect(page.locator('#pending .callout .ok')).to_be_visible()
    page.click('#prevBad')
    expect(page.locator('#pending .callout .bad')).to_be_visible()


def check_mock_import(page):
    page.click('#live')
    page.click('#loadA')
    page.fill('#qty', '100')
    page.click('#sample')
    holder = page.input_value('#holder')
    check(holder, 'Missing sample holder')
    archive = json.loads((ROOT / 'evidence/horizon.json').read_bytes())
    pool = archive['pools'][0]
    ledger = archive['ledger'] + 100
    paths = next(s['paths'] for s in pool['samples'] if s['quantity'] == 100)
    responses = {
        '/accounts/' + pool['issuer']: pool['issuerAccount'],
        '/accounts/' + holder: {'account_id': holder, 'balances': [
            {'asset_type': 'native', 'balance': '55.0000000'}]},
        '/liquidity_pools': {'_embedded': {'records': [pool['poolRecord']]}},
        '/paths/strict-send': {'_embedded': {'records': paths}},
        '/paths/strict-receive': {'_embedded': {'records': []}},
        f'/ledgers/{ledger}': {'sequence': ledger, 'hash': 'ab' * 32,
                               'closed_at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')},
    }

    def respond(route):
        path = urlsplit(route.request.url).path
        if route.request.method != 'GET' or path not in responses:
            return route.fallback()  # The context blocks and records every unexpected request.
        route.fulfill(json=responses[path], headers={
            'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'latest-ledger',
            'latest-ledger': str(ledger)})

    page.route(HORIZON + '**', respond)
    page.click('#submit')
    expect(page.locator('#results')).to_contain_text('cannot sell')
    expect(page.locator('#quotePathsChart .pathverdict')).to_contain_text('1 / 1')
    page.click('#toPayment')
    expect(page.locator('#root')).to_contain_text('Frozen')
    expect(page.locator('#root')).not_to_contain_text(holder)
    raw = check_export(page, 'unverified-snapshot', [False])
    check(holder.encode() not in raw, 'Holder address appeared in the payment export')


def main():
    errors = []

    def block(route):
        errors.append('Unexpected HTTP request: ' + route.request.url)
        route.abort()

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('EXIT_LENS_CHROMIUM') or None)
        context = browser.new_context(offline=True, service_workers='block')
        context.route(re.compile(r'^https?://'), block)
        context.on('page', lambda page: page.on('pageerror', lambda error: errors.append(str(error))))
        try:
            for lang in ('en', 'fr'):
                page = context.new_page()
                page.set_default_timeout(7000)
                check_routes_and_layout(page, lang)
                if lang == 'fr':
                    check_controls(page)
                    check_mock_import(page)
                page.close()
            check(not errors, errors)
        finally:
            context.close()
            browser.close()
    print('Offline browser checks passed. All Horizon responses were simulated.')


if __name__ == '__main__':
    main()
