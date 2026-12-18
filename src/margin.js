/* Counterfactual replay. No transaction, account data or network access.
 * All returns are gross of network fees, as is the recorded destination minimum.
 */
(() => {
  'use strict';
  const { units, decimal, createPool } = globalThis.ExitCore;
  const MAX = (1n << 63n) - 1n;
  const pool = (x, y) => createPool({ reserveIn: decimal(x), reserveOut: decimal(y), feeBp: 30 });
  function verify(ok) {
    if (!ok) throw Error('REPLAY');
  }

  function checkLeg(t) {
    verify(t?.route === 'direct' && t.feeBps === 30 && t.before && t.after);
    const x = units(t.before.in), y = units(t.before.out);
    const q = units(t.amountIn), received = units(t.amountOut), min = units(t.destinationMin);
    verify(min > 0n && received >= min && pool(x, y).output(q) === received);
    verify(x + q === units(t.after.in) && y - received === units(t.after.out));
    return { x, y, q, received, min };
  }

  function run(replay, priorSale) {
    verify(replay?.network === 'testnet' && Array.isArray(replay.trades));
    const [buy, sell] = replay.trades;
    const entry = checkLeg(buy);
    const { x, y, q, received, min } = checkLeg(sell);
    verify(/^[a-f0-9]{64}$/.test(buy.pool) && sell.pool === buy.pool);
    verify(buy.assetIn === 'XLM' && sell.assetOut === 'XLM' && sell.assetIn === buy.assetOut &&
           /^USD:G[A-Z2-7]{55}$/.test(sell.assetIn));
    verify(Number.isSafeInteger(buy.ledger) && Number.isSafeInteger(sell.ledger) &&
           sell.ledger > buy.ledger && buy.currentEffect && buy.currentEffect === sell.previousEffect);
    verify(q === entry.received && x === entry.y - entry.received && y === entry.x + entry.q);

    const prior = units(priorSale);
    const room = MAX - x - q;
    if (prior > room) throw Error('OVERFLOW');
    const beforeExit = pool(x, y);
    function exitAfter(n) {
      if (n === 0n) return received;
      const paid = beforeExit.output(n);
      // A dust sale with no proceeds could not create a new market state.
      if (paid === 0n) return received;
      // The entire input stays in the pool, including the swap fee.
      return pool(x + n, y - paid).output(q);
    }
    if (prior && !beforeExit.output(prior)) throw Error('DUST');

    // With increasing intervening sales, x rises and y never rises. The exit
    // estimate is non-increasing, including plateaus caused by rounding down.
    let lo = 0n, hi = q < room ? q : room;
    while (exitAfter(hi) >= min) {
      if (hi === room) throw Error('NO_BREAKPOINT');
      lo = hi;
      hi = 2n * hi < room ? 2n * hi : room;
    }
    while (hi - lo > 1n) {
      const mid = (hi + lo) / 2n;
      if (exitAfter(mid) >= min) lo = mid;
      else hi = mid;
    }

    const output = exitAfter(prior);
    return {
      outputXlm: decimal(output), minimumXlm: decimal(min),
      firstFailTokens: decimal(hi), lastPassTokens: decimal(lo),
      naiveXlm: decimal(pool(entry.y, entry.x).output(q)),
      meetsFloor: output >= min, priorSale: decimal(prior)
    };
  }
  globalThis.ExitMargin = Object.freeze({ run });
})();
