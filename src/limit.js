/* An absolute payout target for one constant-product pool. All amounts use
 * the asset's seven-decimal precision. No account, order book or network fee.
 */
(() => {
  'use strict';
  const { units, decimal, createPool } = globalThis.ExitCore;
  const MAX = (1n << 63n) - 1n;
  const BPS = 10000n;
  const ceilDiv = (a, b) => (a + b - 1n) / b;

  function requiredInput(pool, target, removedBp) {
    // Reserves stay rational in units of 1/10000 of an atomic unit.
    const kept = BPS - BigInt(removedBp);
    const x = units(pool.reserveIn) * kept;
    const y = units(pool.reserveOut) * kept;
    const payout = BPS * target;
    if (y <= payout) return null;

    // Smallest q such that (x + q * feeFactor) * (y - payout) >= x * y.
    // The full input, including its fee, must fit in the new reserve.
    const feeFactor = BPS - BigInt(pool.feeBp);
    const q = ceilDiv(x * payout, feeFactor * (y - payout));
    return q + ceilDiv(x, BPS) <= MAX ? decimal(q) : null;
  }

  function analyze(pool, quantity, minimum, removedBp) {
    if (!Number.isSafeInteger(removedBp) || removedBp < 0 || removedBp > 10000) throw Error('RANGE');
    const q = units(quantity), target = units(minimum);
    if (!q) throw Error('QUANTITY');
    if (!target) throw Error('MINIMUM');
    const model = createPool(pool);
    // An overflowing baseline invalidates the comparison, even if a smaller
    // reserve would give the input enough room after the hypothetical shock.
    const baseline = model.output(q, 0), output = model.output(q, removedBp);
    const passes = output >= target;
    let breakpoint = null;
    if (baseline >= target) {
      // Output cannot rise as both reserves shrink. With no liquidity left,
      // every positive target fails. Equal outputs may span several steps.
      let good = 0, bad = 10000;
      while (bad - good > 1) {
        const mid = (good + bad) >> 1;
        if (model.output(q, mid) >= target) good = mid;
        else bad = mid;
      }
      breakpoint = good;
    }
    return {
      quantity: decimal(q), minimum: decimal(target), removedBp,
      output: decimal(output), passes, gap: decimal(passes ? output - target : target - output),
      breakpoint, requiredQuantity: requiredInput(pool, target, removedBp), baseline: decimal(baseline)
    };
  }

  globalThis.ExitLimit = Object.freeze({ analyze });
})();
