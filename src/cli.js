#!/usr/bin/env node
'use strict';

const { MODE, quotePayment, breakeven, batched } = require('./cost');

function num(v, fallback) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }

function parse(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (!t.startsWith('--')) continue;
    const k = t.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) { a[k] = true; } else { a[k] = next; i++; }
  }
  return a;
}

const HELP = `
moneta-cost-model

  What a payment actually costs, and who pays it.

usage
  node src/cli.js --invoice 230 --from USDC --to MYRT [options]

options
  --invoice   <n>   amount billed, in the merchant's currency   (required)
  --from      <s>   currency the payer holds                    (required)
  --to        <s>   currency the merchant keeps                 (required)
  --swap-cost <n>   flat execution cost of a swap   (default 1.00)
  --fee       <n>   network fee for a plain transfer (default 0.01)
  --mode      <s>   pay_more | receive_less          (default pay_more)
  --vs        <n>   compare against a card rate, e.g. 0.02
  --day       <n>   model n tickets of this size settled in one day

Every default is documented in README.md with its source. Nothing here
calls a network. Pass real numbers off a quote if you have one.
`.trim();

function main() {
  const a = parse(process.argv.slice(2));
  if (a.help || a.h || process.argv.length <= 2) { console.log(HELP); return; }

  const invoice = num(a.invoice, NaN);
  if (!Number.isFinite(invoice)) { console.error('error: --invoice is required and must be a number\n'); console.log(HELP); process.exitCode = 1; return; }
  if (!a.from || !a.to) { console.error('error: --from and --to are required\n'); console.log(HELP); process.exitCode = 1; return; }

  const swapCost = num(a['swap-cost'], 1.0);
  const r = quotePayment({
    invoice,
    payerCurrency: String(a.from),
    merchantCurrency: String(a.to),
    swapCost,
    transferCost: num(a.fee, 0.01),
    mode: a.mode === MODE.RECEIVE_LESS ? MODE.RECEIVE_LESS : MODE.PAY_MORE,
  });

  console.log('');
  console.log(`  route              ${r.route}`);
  console.log(`  mode               ${r.mode}`);
  console.log(`  invoice            ${r.invoice}`);
  console.log(`  merchant receives  ${r.merchantReceives}`);
  console.log(`  payer sends        ${r.payerSends}`);
  console.log(`  cost               ${r.cost}  (${r.costPct}%, borne by the ${r.borneBy})`);

  if (a.vs) {
    const rate = num(a.vs, NaN);
    if (Number.isFinite(rate) && rate > 0 && rate < 1) {
      const be = breakeven(r.cost, rate);
      const verdict = invoice >= be ? 'this rail is cheaper' : 'the percentage fee is cheaper';
      console.log('');
      console.log(`  vs ${(rate * 100).toFixed(2)}%       breakeven at ${be}, so at ${invoice}, ${verdict}`);
    }
  }

  if (a.day) {
    const n = Math.max(1, Math.floor(num(a.day, 1)));
    const b = batched(new Array(n).fill(invoice), swapCost);
    console.log('');
    console.log(`  ${b.payments} payments of ${r.invoice} in a day, total ${b.total}`);
    console.log(`    converting each one    ${b.costIfEachConverted}  (${b.pctIfEachConverted}%)`);
    console.log(`    converting once        ${b.costIfConvertedOnce}  (${b.pctIfConvertedOnce}%)`);
  }
  console.log('');
}

main();
