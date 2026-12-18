/* Read-only verifier for exactly these two V1 ManageData envelopes.
   Signature + hash authenticate the transaction contents, not ledger inclusion.
   The observed ledger, time and result are archival consistency checks only. */
(() => {
  'use strict';
  const utf8 = new TextEncoder();
  const testnet = 'Test SDF Network ; September 2015';
  const expected = [
    ['pass', '1fc582082012310c735315d5a2425e302610441951111119c3f8765b50f0633a', 6316138, '2026-12-18T14:32:25Z'],
    ['fail', '7ce5931c81c248cddfc4a3248cdfb0743df733b331ac2abcd503bc65031b299d', 6316142, '2026-12-18T14:32:45Z']
  ];
  function check(condition) { if (!condition) throw Error('INVALID_ATTESTATION'); }
  const hash = async bytes => new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',bytes));
  const hex = bytes => Array.from(bytes, b=>b.toString(16).padStart(2,'0')).join('');
  function bytes(s,length) {
    check(typeof s === 'string' && s.length === 4*Math.ceil(length/3));
    const binary = atob(s);
    check(binary.length === length && btoa(binary) === s);
    return Uint8Array.from(binary, c=>c.charCodeAt(0));
  }
  function strKey(pub) {
    const raw = Uint8Array.of(48,...pub);
    let crc = 0;
    for (const byte of raw) {
      crc ^= byte << 8;
      for (let i=0;i<8;i++) crc=((crc<<1) ^ (crc&0x8000 ? 0x1021 : 0)) & 65535;
    }
    let out='', bits=0, buf=0;
    for (const b of [...raw,crc&255,crc>>8]) {
      buf=(buf<<8)|b; bits+=8;
      while(bits>=5) { bits-=5; out+='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[(buf>>>bits)&31]; }
    }
    return out;
  }
  async function verify(rows,manifest,rawReports) {
    check([rows,manifest?.transactions,rawReports].every(a=>Array.isArray(a) && a.length===2));
    check(globalThis.crypto?.subtle && manifest.transactions[0].hash !== manifest.transactions[1].hash);
    const networkId = await hash(utf8.encode(testnet));
    let previous;
    for(const [i,[kind,id,ledger,created]] of expected.entries()) {
      const row=rows[i], ref=manifest.transactions[i], raw=rawReports[i];
      check(id===ref.hash && ref.url==='https://horizon-testnet.stellar.org/transactions/'+id);
      check(row.hash===id && row.ledger===ledger && row.created_at===created && row.successful===true &&
        row.operation_count===1 && row.source_account===manifest.address && row.fee_charged==='100');
      check([manifest.network,row.network].every(n=>n===undefined||n==='testnet'));
      check(typeof raw==='string' && JSON.parse(raw).network==='testnet');
      const x=bytes(row.envelope_xdr,228), view=new DataView(x.buffer);
      const n=k=>view.getUint32(k,false), q=k=>view.getBigUint64(k,false);
      const pub=x.slice(8,40);
      // Envelope type, unmuxed account, fee, signed sequence, time bounds, no memo.
      check(n(0)===2 && n(4)===0 && strKey(pub)===manifest.address && n(40)===1000);
      check(String(q(44))===row.source_account_sequence && (i===0||q(44)===previous+1n));
      previous=q(44);
      check(n(52)===1 && q(56)===0n && q(64)>=BigInt(Date.parse(created)/1000) && n(72)===0);
      // Single source-inherited ManageData, 16-byte name, 32-byte value, no extensions.
      check(n(76)===1 && n(80)===0 && n(84)===10 && n(88)===16 && n(108)===1 &&
        n(112)===32 && n(148)===0 && String.fromCharCode(...x.slice(92,108))==='ExitLens:v1:'+kind);
      check(hex(x.slice(116,148))===hex(await hash(utf8.encode(raw))));
      check(n(152)===1 && n(156)===n(36) && n(160)===64);
      const digest=await hash(Uint8Array.of(...networkId,...x.slice(0,152)));
      check(hex(digest)===id);
      const key=await globalThis.crypto.subtle.importKey('raw',pub,'Ed25519',false,['verify']);
      check(await globalThis.crypto.subtle.verify('Ed25519',key,x.slice(164),digest));
      // TransactionResult: 100 stroops, txSUCCESS, one opINNER / MANAGE_DATA_SUCCESS.
      const res=new DataView(bytes(row.result_xdr,32).buffer);
      check([0,100,0,1,0,10,0,0].every((v,k)=>res.getUint32(4*k,false)===v));
    }
    return true;
  }
  globalThis.ExitOffline=Object.freeze({verify});
})();
