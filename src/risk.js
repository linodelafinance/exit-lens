/* Stellar classic issued assets only. Pure functions, no network or signer. */
(() => {
  'use strict';
  const base32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const scale = 10000000n;
  const maxAmount = (1n << 63n) - 1n;

  // SEP-23. Only a public Ed25519 account ID (G...) is accepted here.
  // This checks formatting and transmission errors, not account ownership.
  function publicKeyBytes(value) {
    if (typeof value !== 'string' || value.length !== 56 || value[0] !== 'G') return null;
    const bytes = new Uint8Array(35);
    let offset = 0, pending = 0, bits = 0;
    for (const ch of value) {
      const digit = base32.indexOf(ch);
      if (digit < 0) return null;
      pending = (pending << 5) | digit;
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        bytes[offset++] = pending >>> bits;
        pending &= (1 << bits) - 1;
      }
    }
    if (bytes[0] !== (6 << 3)) return null;
    // CRC16-XModem over version + key, recorded little-endian.
    let crc = 0;
    for (let i = 0; i < 33; i++) {
      crc ^= bytes[i] << 8;
      for (let j = 0; j < 8; j++) {
        crc = ((crc << 1) ^ ((crc & 0x8000) ? 0x1021 : 0)) & 0xffff;
      }
    }
    if (crc !== (bytes[33] | (bytes[34] << 8))) return null;
    return bytes.slice(1, 33);
  }

  function isAccountId(value) {
    return publicKeyBytes(value) !== null;
  }

  function accountId(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const id = raw.account_id === undefined ? raw.id : raw.account_id;
    if (raw.id !== undefined && raw.id !== id) return null;
    return isAccountId(id) ? id : null;
  }

  function parseAmount(text) {
    if (typeof text !== 'string' || !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,7})?$/.test(text)) return null;
    const [whole, fraction = ''] = text.split('.');
    const units = BigInt(whole) * scale + BigInt(fraction.padEnd(7, '0'));
    return units <= maxAmount ? units : null;
  }

  function decimal(units) {
    return String(units / scale) + '.' + String(units % scale).padStart(7, '0');
  }

  const flag = x => typeof x === 'boolean' ? x : null;
  const validCode = x => typeof x === 'string' && /^[A-Za-z0-9]{1,12}$/.test(x);
  const assetType = code => code.length <= 4 ? 'credit_alphanum4' : 'credit_alphanum12';

  function inspect(issuerAccount, holderAccount, asset) {
    const result = {
      issuerStatus: 'unknown',
      rights: {revocable: null, clawback: null, required: null, immutable: null},
      holder: holderAccount == null ? 'unverified' : 'unknown',
      spendable: null,
      clawbackEnabled: null
    };
    if (!asset || !validCode(asset.code) || !isAccountId(asset.issuer)) return result;

    if (accountId(issuerAccount) === asset.issuer) {
      const flags = issuerAccount.flags || {};
      result.rights = {
        revocable: flag(flags.auth_revocable),
        clawback: flag(flags.auth_clawback_enabled),
        required: flag(flags.auth_required),
        immutable: flag(flags.auth_immutable)
      };
      // The protocol requires the revocable flag when issuer clawback is set.
      if (result.rights.clawback && result.rights.revocable === false) {
        result.rights.revocable = null;
      }
      if (!Object.values(result.rights).includes(null)) result.issuerStatus = 'known';
    }

    const id = accountId(holderAccount);
    if (!id || (asset.holder && id !== asset.holder)) return result;
    if (id === asset.issuer) {
      result.holder = 'issuer';
      return result;
    }
    // A complete classic account has exactly one native XLM balance.
    // Do not infer either sufficient inventory or a missing trustline from a partial response.
    if (!Array.isArray(holderAccount.balances) || !holderAccount.balances.length) return result;

    let line = null, nativeSeen = false;
    for (const item of holderAccount.balances) {
      if (!item || typeof item !== 'object') return result;
      if (item.asset_type === 'native' || item.asset_type === 'liquidity_pool_shares') {
        if (item.asset_code != null || item.asset_issuer != null) return result;
        if (item.asset_type === 'native') {
          if (nativeSeen || parseAmount(item.balance) === null) return result;
          nativeSeen = true;
        }
        continue;
      }
      if (!validCode(item.asset_code) || item.asset_type !== assetType(item.asset_code) ||
          !isAccountId(item.asset_issuer)) return result;
      if (item.asset_code !== asset.code || item.asset_issuer !== asset.issuer) continue;
      if (line) return result;  // Two entries for one trustline are ambiguous.
      line = item;
    }
    if (!nativeSeen) return result;
    if (!line) {
      result.holder = 'no_line';
      result.spendable = decimal(0n);
      return result;
    }

    // Issuer defaults do not prove the clawback rights on an existing line.
    result.clawbackEnabled = flag(line.is_clawback_enabled);
    if (flag(line.is_authorized) === null) return result;
    if (!line.is_authorized) {
      const maintain = flag(line.is_authorized_to_maintain_liabilities);
      if (maintain === null) return result;
      result.holder = maintain ? 'limited' : 'frozen';
      result.spendable = decimal(0n);
      return result;
    }

    // Horizon can report BOTH booleans true for fully authorized lines.
    result.holder = 'authorized';
    const balance = parseAmount(line.balance);
    const locked = parseAmount(line.selling_liabilities);
    if (balance === null || locked === null || locked > balance ||
        result.issuerStatus !== 'known') return result;
    // Buying liabilities consume credit headroom, not the available inventory.
    // Reject internally impossible snapshots rather than imply sufficient funds.
    const limit = line.limit === undefined ? maxAmount : parseAmount(line.limit);
    const buying = line.buying_liabilities === undefined ? 0n : parseAmount(line.buying_liabilities);
    if (limit === null || buying === null || balance + buying > limit) return result;
    result.spendable = decimal(balance - locked);
    return result;
  }

  globalThis.ExitRisk = Object.freeze({isAccountId, publicKeyBytes, inspect});
})();
