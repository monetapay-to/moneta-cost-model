/**
 * moneta-cost-model
 *
 * Models what a payment through a SeraPay-style integration actually costs,
 * and who pays it.
 *
 * The mechanics encoded here were read from primary sources, not from
 * marketing copy. See README.md for the citation of each one.
 */

'use strict';

/** Cost application modes supported by Sera's quote endpoint. */
const MODE = Object.freeze({
  /** Cost added to the payer's input. The merchant receives the full amount. */
  PAY_MORE: 'pay_more',
  /** Cost taken out of the output. The merchant receives less. */
  RECEIVE_LESS: 'receive_less',
});

/** Payment routes. A same-currency payment never touches the order book. */
const ROUTE = Object.freeze({
  /** Payer already holds the currency the merchant keeps. Plain transfer. */
  DIRECT_TRANSFER: 'direct_transfer',
  /** Currency mismatch. Converts through the router, so a swap cost applies. */
  SWAP: 'swap',
});

/**
 * Decide which route a payment takes.
 * This is the single most important branch in the whole model: the swap cost
 * is a property of a currency mismatch, not a property of the product.
 */
function routeFor(payerCurrency, merchantCurrency) {
  if (typeof payerCurrency !== 'string' || typeof merchantCurrency !== 'string') {
    throw new TypeError('routeFor requires two currency strings');
  }
  return payerCurrency.trim().toUpperCase() === merchantCurrency.trim().toUpperCase()
    ? ROUTE.DIRECT_TRANSFER
    : ROUTE.SWAP;
}

/**
 * Cost of one payment.
 *
 * @param {object} o
 * @param {number} o.invoice          amount the merchant is billing, in the merchant's currency
 * @param {string} o.payerCurrency
 * @param {string} o.merchantCurrency
 * @param {number} [o.swapCost=1.00]  flat execution cost of a swap, in the same unit as invoice
 * @param {number} [o.transferCost=0.01] network fee for a plain transfer
 * @param {string} [o.mode=MODE.PAY_MORE]
 * @returns {{route:string, mode:string, invoice:number, merchantReceives:number,
 *            payerSends:number, cost:number, borneBy:string, costPct:number}}
 */
function quotePayment(o) {
  const {
    invoice,
    payerCurrency,
    merchantCurrency,
    swapCost = 1.0,
    transferCost = 0.01,
    mode = MODE.PAY_MORE,
  } = o || {};

  if (!Number.isFinite(invoice) || invoice <= 0) {
    throw new RangeError('invoice must be a positive finite number');
  }
  if (mode !== MODE.PAY_MORE && mode !== MODE.RECEIVE_LESS) {
    throw new RangeError(`unknown mode: ${mode}`);
  }

  const route = routeFor(payerCurrency, merchantCurrency);
  const cost = route === ROUTE.SWAP ? swapCost : transferCost;

  // A transfer's network fee is paid by whoever broadcasts it, which is the
  // payer, in both modes. Only the swap cost has a mode.
  const payerBears = route === ROUTE.DIRECT_TRANSFER || mode === MODE.PAY_MORE;

  const merchantReceives = payerBears ? invoice : invoice - cost;
  const payerSends = payerBears ? invoice + cost : invoice;

  return {
    route,
    mode,
    invoice: round(invoice),
    merchantReceives: round(merchantReceives),
    payerSends: round(payerSends),
    cost: round(cost),
    borneBy: payerBears ? 'payer' : 'merchant',
    costPct: round((cost / invoice) * 100, 4),
  };
}

/**
 * Ticket size at which a flat cost stops being worse than a percentage fee.
 * Below the breakeven the flat rail loses; above it, it wins.
 */
function breakeven(flatCost, comparisonRate) {
  if (!Number.isFinite(flatCost) || flatCost <= 0) {
    throw new RangeError('flatCost must be a positive finite number');
  }
  if (!Number.isFinite(comparisonRate) || comparisonRate <= 0 || comparisonRate >= 1) {
    throw new RangeError('comparisonRate must be a fraction between 0 and 1');
  }
  return round(flatCost / comparisonRate);
}

/**
 * Effective cost when many payments are settled and then converted in one go,
 * which is the only thing that makes a flat cost sane at small ticket sizes.
 */
function batched(ticketSizes, swapCost = 1.0) {
  if (!Array.isArray(ticketSizes) || ticketSizes.length === 0) {
    throw new TypeError('ticketSizes must be a non-empty array');
  }
  const total = ticketSizes.reduce((a, b) => a + b, 0);
  return {
    payments: ticketSizes.length,
    total: round(total),
    costIfEachConverted: round(swapCost * ticketSizes.length),
    costIfConvertedOnce: round(swapCost),
    pctIfEachConverted: round(((swapCost * ticketSizes.length) / total) * 100, 4),
    pctIfConvertedOnce: round((swapCost / total) * 100, 4),
  };
}

/** Read the flat execution cost out of a real quote response. */
function costFromQuote(quote) {
  const fb = quote && quote.fee_breakdown;
  if (!fb) throw new TypeError('quote has no fee_breakdown');
  const gas = Number(fb.gas_cost_usd);
  if (!Number.isFinite(gas)) throw new TypeError('fee_breakdown.gas_cost_usd is not a number');
  return gas;
}

function round(n, dp = 2) {
  const f = 10 ** dp;
  return Math.round((n + Number.EPSILON) * f) / f;
}

module.exports = { MODE, ROUTE, routeFor, quotePayment, breakeven, batched, costFromQuote };
