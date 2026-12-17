export type PairSymbol = 'GBP/USD' | 'EUR/USD' | 'USD/JPY' | 'USD/CAD' | 'AUD/USD';
export type CurrencyCode = 'GBP' | 'EUR' | 'USD' | 'JPY' | 'CAD' | 'AUD';
export type Timeframe = 'M5' | 'M15' | 'H1' | 'H4';
export type Direction = 'BUY' | 'SELL';
export type BiasDirection = 'BUY' | 'SELL' | 'NEUTRAL';
export type SessionName = 'LONDON' | 'NEW_YORK' | 'OFF_SESSION';

export type QuoteSource = 'SWISSQUOTE' | 'TRADINGVIEW' | 'YAHOO' | 'FRANKFURTER' | 'CACHE';

export interface Candle {
  time: number; // Unix timestamp in ms (bar open time)
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface LiveQuote {
  pair: PairSymbol;
  bid: number;
  ask: number;
  mid: number;
  spreadPips: number;
  source: QuoteSource;
  timestamp: number;
  changePct?: number;
}

export interface OrderBlockZone {
  id: string;
  direction: Direction;
  high: number;
  low: number;
  impulseAtrRatio: number;
  formedAt: number;
  touches: number;
  mitigated: boolean;
}

export interface FairValueGap {
  id: string;
  timeframe: 'M5' | 'M15';
  direction: Direction;
  top: number;
  bottom: number;
  midpoint: number;
  formedAt: number;
  sizePips: number;
  filled: boolean;
}

export interface LiquiditySweep {
  direction: Direction;
  method: 'METHOD_A_WICK' | 'METHOD_B_RECLAIM' | 'M5_FRACTAL_FALLBACK';
  sweptLevel: number;
  wickExtreme: number;
  timestamp: number;
}

export type EntryClassification =
  | 'M15 CONFIRMED'
  | 'M5 CONFIRMED'
  | 'WAITING FOR M5 BOS'
  | 'WAITING FOR FVG'
  | 'INVALID SETUP';

export type SignalStatus =
  | 'PENDING'
  | 'ACTIVE'
  | 'TP1_BE'
  | 'TP2_HIT'
  | 'SL_HIT'
  | 'EXPIRED'
  | 'CANCELLED';

export interface NewsEvent {
  id: string;
  currency: CurrencyCode;
  title: string;
  impact: 'HIGH' | 'MEDIUM';
  timestamp: number;
}

export interface FilterBreakdown {
  filter1: {
    passed: boolean;
    bias: BiasDirection;
    price: number;
    ema50: number;
    ema200: number;
    detail: string;
  };
  filter2: {
    passed: boolean;
    activeZone: OrderBlockZone | null;
    zonesFound: number;
    detail: string;
  };
  filter3: {
    passed: boolean;
    sweep: LiquiditySweep | null;
    detail: string;
  };
  filter4: {
    passed: boolean;
    classification: EntryClassification;
    m15Bos: boolean;
    m5Bos: boolean;
    activeFvg: FairValueGap | null;
    detail: string;
  };
  filter5: {
    passed: boolean;
    session: SessionName;
    inKillzone: boolean;
    newsBlocked: boolean;
    newsDetail: string;
    dailySignalsUsed: number;
    dailyLosses: number;
    halted: boolean;
    detail: string;
  };
}

export interface TradeSignal {
  id: string;
  pair: PairSymbol;
  direction: Direction;
  classification: 'M15 CONFIRMED' | 'M5 CONFIRMED';
  entryMode: 'M15_CONFIRMED' | 'M5_CONFIRMED';
  status: SignalStatus;
  entryPrice: number;
  stopLoss: number;
  activeStopLoss: number;
  takeProfit1: number;
  takeProfit2: number;
  riskPips: number;
  slBufferPips: number;
  spreadPips: number;
  pnlPips: number;
  rMultiple: number;
  session: SessionName;
  createdAt: number;
  expiresAt: number;
  activatedAt?: number;
  tp1HitAt?: number;
  closedAt?: number;
  rationale: string;
  orderBlock?: OrderBlockZone;
  fvg?: FairValueGap;
  sweep?: LiquiditySweep;
}

export interface PairEngineState {
  pair: PairSymbol;
  quote: LiveQuote;
  bias: BiasDirection;
  classification: EntryClassification;
  filters: FilterBreakdown;
  activeSignal: TradeSignal | null;
  candles: Record<Timeframe, Candle[]>;
  ema50H4: number[];
  ema200H4: number[];
  lastEvaluatedAt: number;
}

export interface DashboardSnapshot {
  pairs: Record<PairSymbol, PairEngineState>;
  signals: TradeSignal[];
  newsCalendar: NewsEvent[];
  dailyStats: {
    dateUtc: string;
    signalsToday: number;
    dailyCap: number | null;
    lossesToday: number;
    maxLosses: number;
    halted: boolean;
  };
  feedHealth: {
    primarySource: string;
    twelveDataConfigured: boolean;
    twelveDataCallsToday: number;
    twelveDataCooldownUntil: number | null;
    lastTickAt: number;
  };
  serverTime: number;
}

export type BacktestMode = 'M15_ONLY' | 'M5_WITH_M15_CONTEXT' | 'M15_WITH_M5_REFINEMENT';

export interface BacktestRequest {
  pairs?: PairSymbol[];
  startDate?: string;
  endDate?: string;
  riskPerTradePct?: number;
  initialBalance?: number;
  spreadMultiplier?: number;
}

export interface BacktestTrade {
  id: string;
  mode: BacktestMode;
  pair: PairSymbol;
  direction: Direction;
  session: SessionName;
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit1: number;
  takeProfit2: number;
  exitPrice: number;
  outcome: 'TP2_HIT' | 'TP1_BE' | 'SL_HIT';
  grossPips: number;
  costPips: number;
  netPips: number;
  rMultiple: number;
  pnlUsd: number;
  balanceAfter: number;
  sampleSplit: 'IN_SAMPLE' | 'OUT_OF_SAMPLE';
}

export interface BacktestFunnel {
  h4TrendBars: number;
  h1OrderBlockBars: number;
  liquiditySweepBars: number;
  bosConfirmedCount: number;
  fvgTriggeredOrders: number;
  filledTrades: number;
}

export interface BacktestModeSummary {
  mode: BacktestMode;
  label: string;
  description: string;
  totalTrades: number;
  wins: number;
  breakEvens: number;
  losses: number;
  winRatePct: number;
  profitFactor: number;
  expectancyPips: number;
  expectancyR: number;
  netPips: number;
  netReturnPct: number;
  maxDrawdownPct: number;
  avgRR: number;
  falseBreakoutRatePct: number;
  inSample: {
    trades: number;
    winRatePct: number;
    profitFactor: number;
    netPips: number;
    expectancyR: number;
  };
  outOfSample: {
    trades: number;
    winRatePct: number;
    profitFactor: number;
    netPips: number;
    expectancyR: number;
  };
  sessions: {
    LONDON: { trades: number; winRatePct: number; netPips: number };
    NEW_YORK: { trades: number; winRatePct: number; netPips: number };
  };
  perPair: Record<PairSymbol, { trades: number; winRatePct: number; netPips: number; profitFactor: number }>;
  funnel: BacktestFunnel;
  equityCurve: Array<{ time: number; balance: number; drawdownPct: number; split: 'IN_SAMPLE' | 'OUT_OF_SAMPLE' }>;
  trades: BacktestTrade[];
}

export interface BacktestComparisonResult {
  generatedAt: number;
  overlapStart: number;
  overlapEnd: number;
  totalBarsEvaluated: number;
  initialBalance: number;
  riskPerTradePct: number;
  slippagePips: number;
  modes: Record<BacktestMode, BacktestModeSummary>;
}

export interface TradeJournalEntry {
  id: string;
  ownerId: string;
  pair: PairSymbol;
  direction: Direction;
  entryMode: 'M15_CONFIRMED' | 'M5_CONFIRMED' | 'MANUAL';
  entryPrice: number;
  stopLoss: number;
  takeProfit1: number;
  takeProfit2: number;
  outcome: SignalStatus;
  pnlPips: number;
  rMultiple: number;
  session: SessionName;
  notes: string;
  signalId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceSettings {
  defaultPair: PairSymbol;
  defaultTimeframe: Timeframe;
  defaultRiskPct: number;
  defaultBalance: number;
  defaultSpreadMultiplier: number;
}

