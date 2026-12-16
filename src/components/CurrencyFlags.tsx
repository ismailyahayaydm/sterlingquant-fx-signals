import React from 'react';
import type { CurrencyCode, PairSymbol } from '../types/trading';

const PAIR_CURRENCIES: Record<PairSymbol, [CurrencyCode, CurrencyCode]> = {
  'GBP/USD': ['GBP', 'USD'],
  'EUR/USD': ['EUR', 'USD'],
  'USD/JPY': ['USD', 'JPY'],
  'USD/CAD': ['USD', 'CAD'],
  'AUD/USD': ['AUD', 'USD'],
};

export const PAIR_FULL_NAMES: Record<PairSymbol, string> = {
  'GBP/USD': 'British Pound / US Dollar',
  'EUR/USD': 'Euro / US Dollar',
  'USD/JPY': 'US Dollar / Japanese Yen',
  'USD/CAD': 'US Dollar / Canadian Dollar',
  'AUD/USD': 'Australian Dollar / US Dollar',
};

const FlagIcon: React.FC<{ currency: CurrencyCode }> = ({ currency }) => {
  switch (currency) {
    case 'GBP':
      return (
        <svg viewBox="0 0 24 16" className="w-4 h-2.5 sm:w-5 sm:h-3.5 rounded-[2px] shrink-0" aria-hidden="true">
          <rect width="24" height="16" fill="#012169" />
          <path d="M0 0L24 16M24 0L0 16" stroke="#FFFFFF" strokeWidth="3" />
          <path d="M0 0L24 16M24 0L0 16" stroke="#C8102E" strokeWidth="1.4" />
          <path d="M12 0V16M0 8H24" stroke="#FFFFFF" strokeWidth="4.5" />
          <path d="M12 0V16M0 8H24" stroke="#C8102E" strokeWidth="2.5" />
        </svg>
      );
    case 'EUR':
      return (
        <svg viewBox="0 0 24 16" className="w-4 h-2.5 sm:w-5 sm:h-3.5 rounded-[2px] shrink-0" aria-hidden="true">
          <rect width="24" height="16" fill="#003399" />
          <circle cx="12" cy="8" r="4.5" fill="none" stroke="#FFCC00" strokeWidth="1.3" strokeDasharray="1.1 1.3" />
        </svg>
      );
    case 'USD':
      return (
        <svg viewBox="0 0 24 16" className="w-4 h-2.5 sm:w-5 sm:h-3.5 rounded-[2px] shrink-0" aria-hidden="true">
          <rect width="24" height="16" fill="#FFFFFF" />
          <rect y="0" width="24" height="2.3" fill="#B22234" />
          <rect y="4.6" width="24" height="2.3" fill="#B22234" />
          <rect y="9.2" width="24" height="2.3" fill="#B22234" />
          <rect y="13.7" width="24" height="2.3" fill="#B22234" />
          <rect width="10.5" height="9.2" fill="#3C3B6E" />
        </svg>
      );
    case 'JPY':
      return (
        <svg viewBox="0 0 24 16" className="w-4 h-2.5 sm:w-5 sm:h-3.5 rounded-[2px] shrink-0 border border-slate-300/40" aria-hidden="true">
          <rect width="24" height="16" fill="#FFFFFF" />
          <circle cx="12" cy="8" r="4.2" fill="#BC002D" />
        </svg>
      );
    case 'CAD':
      return (
        <svg viewBox="0 0 24 16" className="w-4 h-2.5 sm:w-5 sm:h-3.5 rounded-[2px] shrink-0" aria-hidden="true">
          <rect width="24" height="16" fill="#FFFFFF" />
          <rect width="6" height="16" fill="#FF0000" />
          <rect x="18" width="6" height="16" fill="#FF0000" />
          <path d="M12 3.5L13.2 6.8L15.8 6.2L14 8.6L15.4 10.6L12.6 10.2L12 12.6L11.4 10.2L8.6 10.6L10 8.6L8.2 6.2L10.8 6.8Z" fill="#FF0000" />
        </svg>
      );
    case 'AUD':
      return (
        <svg viewBox="0 0 24 16" className="w-4 h-2.5 sm:w-5 sm:h-3.5 rounded-[2px] shrink-0" aria-hidden="true">
          <rect width="24" height="16" fill="#00008B" />
          <rect width="11" height="8" fill="#012169" />
          <path d="M0 0L11 8M11 0L0 8" stroke="#FFFFFF" strokeWidth="1.5" />
          <path d="M5.5 0V8M0 4H11" stroke="#FFFFFF" strokeWidth="2.4" />
          <path d="M5.5 0V8M0 4H11" stroke="#C8102E" strokeWidth="1.3" />
          <circle cx="17.5" cy="5.5" r="1" fill="#FFFFFF" />
          <circle cx="19.5" cy="9" r="0.9" fill="#FFFFFF" />
          <circle cx="16.5" cy="11.5" r="1.1" fill="#FFFFFF" />
          <circle cx="6" cy="12" r="1.5" fill="#FFFFFF" />
        </svg>
      );
  }
};

export const PairFlagStack: React.FC<{ pair: PairSymbol }> = ({ pair }) => {
  const [base, quote] = PAIR_CURRENCIES[pair];
  return (
    <div className="inline-flex items-center gap-0.5 sm:gap-1 shrink-0">
      <div className="flex flex-col gap-0.5">
        <FlagIcon currency={base} />
        <FlagIcon currency={quote} />
      </div>
      <span className="text-slate-400 dark:text-slate-500 text-[10px] sm:text-xs font-medium leading-none">/</span>
    </div>
  );
};
