import type { CurrencyCode, PairSymbol } from '../src/types/trading.js';

export const PAIRS: PairSymbol[] = [
  'GBP/USD',
  'EUR/USD',
  'USD/JPY',
  'USD/CAD',
  'AUD/USD',
];

export interface PairSpec {
  pair: PairSymbol;
  base: CurrencyCode;
  quote: CurrencyCode;
  pipSize: number;
  decimals: number;
  minSlBufferPips: number;
  defaultSpreadPips: number;
  swissquotePath: string;
  tradingViewSymbol: string;
  yahooSymbol: string;
  twelveDataSymbol: string;
}

export const PAIR_SPECS: Record<PairSymbol, PairSpec> = {
  'GBP/USD': {
    pair: 'GBP/USD',
    base: 'GBP',
    quote: 'USD',
    pipSize: 0.0001,
    decimals: 5,
    minSlBufferPips: 15,
    defaultSpreadPips: 1.1,
    swissquotePath: 'GBP/USD',
    tradingViewSymbol: 'FX:GBPUSD',
    yahooSymbol: 'GBPUSD=X',
    twelveDataSymbol: 'GBP/USD',
  },
  'EUR/USD': {
    pair: 'EUR/USD',
    base: 'EUR',
    quote: 'USD',
    pipSize: 0.0001,
    decimals: 5,
    minSlBufferPips: 10,
    defaultSpreadPips: 0.8,
    swissquotePath: 'EUR/USD',
    tradingViewSymbol: 'FX:EURUSD',
    yahooSymbol: 'EURUSD=X',
    twelveDataSymbol: 'EUR/USD',
  },
  'USD/JPY': {
    pair: 'USD/JPY',
    base: 'USD',
    quote: 'JPY',
    pipSize: 0.01,
    decimals: 3,
    minSlBufferPips: 15,
    defaultSpreadPips: 0.9,
    swissquotePath: 'USD/JPY',
    tradingViewSymbol: 'FX:USDJPY',
    yahooSymbol: 'USDJPY=X',
    twelveDataSymbol: 'USD/JPY',
  },
  'USD/CAD': {
    pair: 'USD/CAD',
    base: 'USD',
    quote: 'CAD',
    pipSize: 0.0001,
    decimals: 5,
    minSlBufferPips: 15,
    defaultSpreadPips: 1.3,
    swissquotePath: 'USD/CAD',
    tradingViewSymbol: 'FX:USDCAD',
    yahooSymbol: 'USDCAD=X',
    twelveDataSymbol: 'USD/CAD',
  },
  'AUD/USD': {
    pair: 'AUD/USD',
    base: 'AUD',
    quote: 'USD',
    pipSize: 0.0001,
    decimals: 5,
    minSlBufferPips: 10,
    defaultSpreadPips: 1.0,
    swissquotePath: 'AUD/USD',
    tradingViewSymbol: 'FX:AUDUSD',
    yahooSymbol: 'AUDUSD=X',
    twelveDataSymbol: 'AUD/USD',
  },
};

export const DAILY_SIGNAL_CAP = 0; // 0 = No daily signal cap (uncapped quality setups)
export const DAILY_LOSS_LIMIT = 6;
export const PENDING_EXPIRATION_MS = 4 * 60 * 60 * 1000; // 4 hours intraday limit window
export const NEWS_BLACKOUT_MS = 30 * 60 * 1000; // +- 30 minutes
export const PRE_NEWS_CANCEL_MS = 15 * 60 * 1000; // 15 minutes before high-impact news
export const SLIPPAGE_PIPS = 0.5;
export const TD_STAGGER_MS = 8500;
export const TD_MAX_DAILY_CALLS = 750;
export const QUOTE_TIMEOUT_MS = 2200;

export function isValidPair(value: string): value is PairSymbol {
  return (PAIRS as string[]).includes(value);
}

export function priceToPips(pair: PairSymbol, priceDiff: number): number {
  return priceDiff / PAIR_SPECS[pair].pipSize;
}

export function pipsToPrice(pair: PairSymbol, pips: number): number {
  return pips * PAIR_SPECS[pair].pipSize;
}

export function roundPrice(pair: PairSymbol, price: number): number {
  const factor = Math.pow(10, PAIR_SPECS[pair].decimals);
  return Math.round(price * factor) / factor;
}
