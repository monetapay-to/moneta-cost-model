'use strict';
const assert = require('assert');
const { MODE, ROUTE, routeFor, quotePayment, breakeven, batched, costFromQuote } = require('../src/cost');

let passed = 0;
function it(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { console.error('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
}

console.log('routing');
it('same currency routes as a direct transfer', () => {
  assert.strictEqual(routeFor('USDC', 'USDC'), ROUTE.DIRECT_TRANSFER);
});
it('routing ignores case and whitespace', () => {
  assert.strictEqual(routeFor(' usdc ', 'USDC'), ROUTE.DIRECT_TRANSFER);
});
it('different currencies route through a swap', () => {
  assert.strictEqual(routeFor('USDC', 'MYRT'), ROUTE.SWAP);
});

console.log('incidence, which is the thing everyone gets wrong');
it('pay_more preserves the merchant amount exactly', () => {
  const r = quotePayment({ invoice: 230, payerCurrency: 'USDC', merchantCurrency: 'MYRT', swapCost: 4.3 });
  assert.strictEqual(r.merchantReceives, 230);
  assert.strictEqual(r.payerSends, 234.3);
  assert.strictEqual(r.borneBy, 'payer');
});
it('receive_less moves the cost onto the merchant', () => {
  const r = quotePayment({ invoice: 230, payerCurrency: 'USDC', merchantCurrency: 'MYRT', swapCost: 4.3, mode: MODE.RECEIVE_LESS });
  assert.strictEqual(r.merchantReceives, 225.7);
  assert.strictEqual(r.payerSends, 230);
  assert.strictEqual(r.borneBy, 'merchant');
});
it('a same-currency payment costs the network fee, not the swap cost', () => {
  const r = quotePayment({ invoice: 15, payerCurrency: 'MYRT', merchantCurrency: 'MYRT', swapCost: 4.3, transferCost: 0.01 });
  assert.strictEqual(r.route, ROUTE.DIRECT_TRANSFER);
  assert.strictEqual(r.cost, 0.01);
  assert.strictEqual(r.merchantReceives, 15);
});
it('a transfer is paid by the payer even in receive_less', () => {
  const r = quotePayment({ invoice: 15, payerCurrency: 'MYRT', merchantCurrency: 'MYRT', mode: MODE.RECEIVE_LESS });
  assert.strictEqual(r.borneBy, 'payer');
});

console.log('why a flat cost behaves badly at the bottom');
it('a flat cost is punitive on a small ticket', () => {
  const r = quotePayment({ invoice: 15, payerCurrency: 'USDC', merchantCurrency: 'MYRT', swapCost: 4.3 });
  assert.ok(r.costPct > 28 && r.costPct < 29, 'expected about 28.7%, got ' + r.costPct);
});
it('and negligible on a large one', () => {
  const r = quotePayment({ invoice: 2000, payerCurrency: 'USDC', merchantCurrency: 'MYRT', swapCost: 4.3 });
  assert.ok(r.costPct < 0.25, 'expected under 0.25%, got ' + r.costPct);
});

console.log('breakeven');
it('a $1 flat cost breaks even against a 2% card at $50', () => {
  assert.strictEqual(breakeven(1.0, 0.02), 50);
});
it('and against a 3% card at about $33', () => {
  assert.strictEqual(breakeven(1.0, 0.03), 33.33);
});

console.log('batching');
it('converting once instead of per sale collapses the cost', () => {
  const day = new Array(60).fill(33.33);
  const b = batched(day, 1.0);
  assert.strictEqual(b.payments, 60);
  assert.strictEqual(b.costIfEachConverted, 60);
  assert.strictEqual(b.costIfConvertedOnce, 1);
  assert.ok(b.pctIfConvertedOnce < 0.06, 'expected about 0.05%, got ' + b.pctIfConvertedOnce);
});

console.log('reading a real quote');
it('pulls the flat cost out of a quote response', () => {
  assert.strictEqual(costFromQuote({ fee_breakdown: { gas_cost_usd: '1.00' } }), 1);
});
it('rejects a quote with no fee_breakdown', () => {
  assert.throws(() => costFromQuote({}), TypeError);
});

console.log('guards');
it('rejects a zero or negative invoice', () => {
  assert.throws(() => quotePayment({ invoice: 0, payerCurrency: 'A', merchantCurrency: 'B' }), RangeError);
});
it('rejects an unknown mode', () => {
  assert.throws(() => quotePayment({ invoice: 10, payerCurrency: 'A', merchantCurrency: 'B', mode: 'free' }), RangeError);
});
it('rejects a nonsense comparison rate', () => {
  assert.throws(() => breakeven(1, 2), RangeError);
});

console.log('\n' + passed + ' passing');
