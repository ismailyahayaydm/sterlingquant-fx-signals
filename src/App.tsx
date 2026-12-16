import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  LayoutDashboard,
  Moon,
  Radio,
  Settings,
  Sun,
  UserCircle2,
} from 'lucide-react';
import { BacktestView } from './components/BacktestView';
import { DeskView } from './components/DeskView';
import { JournalView } from './components/JournalView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { SettingsView } from './components/SettingsView';
import { SignalsView } from './components/SignalsView';
import { useFirebase } from './contexts/FirebaseContext';
import type {
  DashboardSnapshot,
  PairSymbol,
  Timeframe,
  WorkspaceSettings,
} from './types/trading';

type NavTab = 'desk' | 'signals' | 'backtest' | 'journal' | 'settings';

const DEFAULT_SETTINGS: WorkspaceSettings = {
  defaultPair: 'GBP/USD',
  defaultTimeframe: 'M15',
  defaultRiskPct: 1.0,
  defaultBalance: 25000,
  defaultSpreadMultiplier: 1.0,
};

function loadInitialSettings(): WorkspaceSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem('sq-settings');
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<WorkspaceSettings>;
    return {
      defaultPair: parsed.defaultPair || DEFAULT_SETTINGS.defaultPair,
      defaultTimeframe: parsed.defaultTimeframe || DEFAULT_SETTINGS.defaultTimeframe,
      defaultRiskPct:
        typeof parsed.defaultRiskPct === 'number'
          ? Math.min(5, Math.max(0.1, parsed.defaultRiskPct))
          : DEFAULT_SETTINGS.defaultRiskPct,
      defaultBalance:
        typeof parsed.defaultBalance === 'number' && parsed.defaultBalance >= 1000
          ? parsed.defaultBalance
          : DEFAULT_SETTINGS.defaultBalance,
      defaultSpreadMultiplier:
        typeof parsed.defaultSpreadMultiplier === 'number'
          ? parsed.defaultSpreadMultiplier
          : DEFAULT_SETTINGS.defaultSpreadMultiplier,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export default function App() {
  const { user, signIn, signOut, mirrorSignalsToCloud, profile } = useFirebase();
  const [settings, setSettings] = useState<WorkspaceSettings>(loadInitialSettings);
  const [activeTab, setActiveTab] = useState<NavTab>('desk');
  const [selectedPair, setSelectedPair] = useState<PairSymbol>(settings.defaultPair);
  const [timeframe, setTimeframe] = useState<Timeframe>(settings.defaultTimeframe);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [streamMode, setStreamMode] = useState<'SSE' | 'POLL'>('SSE');
  const [tickLoading, setTickLoading] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.localStorage.getItem('sq-alerts') === 'true' &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    );
  });
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const saved = window.localStorage.getItem('sq-theme');
    return saved ? saved === 'dark' : true;
  });

  const pollTimerRef = useRef<number | null>(null);
  const notifiedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      window.localStorage.setItem('sq-theme', 'dark');
    } else {
      root.classList.remove('dark');
      window.localStorage.setItem('sq-theme', 'light');
    }
  }, [isDark]);

  useEffect(() => {
    try {
      window.localStorage.setItem('sq-settings', JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  useEffect(() => {
    if (profile?.preferredTimeframe) {
      setTimeframe(profile.preferredTimeframe);
      setSettings((prev) => ({
        ...prev,
        defaultTimeframe: profile.preferredTimeframe,
        defaultRiskPct: profile.defaultRiskPct ?? prev.defaultRiskPct,
      }));
    }
  }, [profile?.preferredTimeframe, profile?.defaultRiskPct]);

  const handleUpdateSettings = useCallback((patch: Partial<WorkspaceSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    if (patch.defaultPair) {
      setSelectedPair(patch.defaultPair);
    }
    if (patch.defaultTimeframe) {
      setTimeframe(patch.defaultTimeframe);
    }
  }, []);

  const handleResetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
    setSelectedPair(DEFAULT_SETTINGS.defaultPair);
    setTimeframe(DEFAULT_SETTINGS.defaultTimeframe);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const handleToggleAlerts = useCallback(async () => {
    if (typeof Notification === 'undefined') {
      showToast('Browser notifications are not supported in this browser');
      return;
    }
    if (alertsEnabled) {
      setAlertsEnabled(false);
      window.localStorage.setItem('sq-alerts', 'false');
      showToast('Push alerts muted');
      return;
    }
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm === 'granted') {
      setAlertsEnabled(true);
      window.localStorage.setItem('sq-alerts', 'true');
      showToast('Push alerts enabled for confirmed setups');
    } else {
      showToast('Notification permission denied in browser settings');
    }
  }, [alertsEnabled, showToast]);

  const fetchDashboardOnce = useCallback(async () => {
    try {
      const res = await fetch('/api/dashboard');
      if (!res.ok) return;
      const data = (await res.json()) as DashboardSnapshot;
      setSnapshot(data);
    } catch {
      // Handled gracefully by offline/retry indicator
    }
  }, []);

  // Connect SSE stream with automatic 2.2s polling fallback
  useEffect(() => {
    let es: EventSource | null = null;
    let disposed = false;

    fetchDashboardOnce();

    const startPolling = () => {
      setStreamMode('POLL');
      if (pollTimerRef.current !== null) return;
      pollTimerRef.current = window.setInterval(() => {
        if (!disposed) fetchDashboardOnce();
      }, 2200);
    };

    const stopPolling = () => {
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };

    if (typeof EventSource !== 'undefined') {
      es = new EventSource('/api/quotes/stream');
      es.addEventListener('snapshot', (event) => {
        if (disposed) return;
        try {
          const data = JSON.parse((event as MessageEvent).data) as DashboardSnapshot;
          setSnapshot(data);
          setStreamMode('SSE');
          stopPolling();
        } catch {
          // Ignore malformed event
        }
      });
      es.onerror = () => {
        if (!disposed) startPolling();
      };
    } else {
      startPolling();
    }

    return () => {
      disposed = true;
      stopPolling();
      es?.close();
    };
  }, [fetchDashboardOnce]);

  // Cross-session Firestore signal feed mirroring + Push Alert dispatch
  useEffect(() => {
    if (!snapshot?.signals || snapshot.signals.length === 0) return;

    if (user) {
      mirrorSignalsToCloud(snapshot.signals);
    }

    if (alertsEnabled && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      for (const sig of snapshot.signals) {
        if (
          (sig.status === 'PENDING' || sig.status === 'ACTIVE') &&
          !notifiedIdsRef.current.has(sig.id)
        ) {
          notifiedIdsRef.current.add(sig.id);
          try {
            new Notification(`SterlingQuant: ${sig.pair} ${sig.direction}`, {
              body: `${sig.classification} @ ${sig.entryPrice} · SL ${sig.stopLoss} · TP1 ${sig.takeProfit1}`,
              icon: '/pwa-192x192.png',
            });
          } catch {
            // Ignore notification errors in restricted contexts
          }
        }
      }
    }
  }, [user, alertsEnabled, snapshot?.signals, mirrorSignalsToCloud]);

  const handleManualTick = async () => {
    setTickLoading(true);
    try {
      const res = await fetch('/api/tick', { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as DashboardSnapshot;
        setSnapshot(data);
      }
    } finally {
      setTickLoading(false);
    }
  };

  const navItems: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'desk', label: 'Desk', icon: LayoutDashboard },
    { id: 'signals', label: 'Signals', icon: Radio },
    { id: 'backtest', label: 'Backtest', icon: BarChart3 },
    { id: 'journal', label: 'Journal', icon: BookOpen },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const traderLabel = profile?.displayName || user?.displayName || user?.email?.split('@')[0] || null;

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-[#E8C766] via-[#DFB749] to-[#D1A534] dark:from-[#C99E2C] dark:via-[#B88C1E] dark:to-[#A47914] text-slate-950 dark:text-slate-100">
      {/* Two-Tier Top Header: Brand + Auth on Row 1, All 5 Icons/Tabs Fully Visible on Row 2 */}
      <header className="border-b border-amber-900/20 dark:border-slate-800 bg-white/95 dark:bg-[#0F172A]">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6">
          {/* Row 1: App Name on Left, Profile Chip + Sign In/Out on Right */}
          <div className="h-12 sm:h-14 flex items-center justify-between gap-3 border-b border-slate-200/80 dark:border-slate-800/80">
            <button
              type="button"
              onClick={() => setActiveTab('desk')}
              className="flex items-center gap-2 font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
            >
              <span>SterlingQuant</span>
              <span className="hidden sm:inline-block text-[11px] font-mono font-medium text-slate-500 dark:text-slate-400">
                5-Pair SMC
              </span>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                title="Open Trader Profile & Settings"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'settings'
                    ? 'border-blue-500/50 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <UserCircle2 className="w-3.5 h-3.5" />
                <span className="max-w-[96px] sm:max-w-[160px] truncate">
                  {traderLabel || 'Profile'}
                </span>
              </button>

              {user ? (
                <button
                  type="button"
                  onClick={signOut}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  Sign Out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={signIn}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-600 text-xs font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
                >
                  Sign In
                </button>
              )}
            </div>
          </div>

          {/* Row 2: Dedicated Navigation Strip — All 5 Icons Visible Without Scroll */}
          <nav
            aria-label="Primary navigation"
            className="grid grid-cols-5 sm:flex sm:items-center sm:gap-2"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-2 sm:py-2.5 sm:px-3.5 border-b-2 text-[11px] sm:text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'border-blue-600 text-blue-600 dark:text-white'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Workspace Utility Bar */}
      <div className="border-b border-amber-950/15 bg-amber-950/10 dark:bg-black/25">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-950 dark:text-amber-50 font-mono tabular-nums font-medium">
            <span>5-Pair SMC Portfolio</span>
            <span aria-hidden="true">·</span>
            <span>{streamMode === 'SSE' ? 'Live SSE Stream' : 'Live 2.2s Poll'}</span>
            {snapshot && (
              <>
                <span aria-hidden="true">·</span>
                <span>Feed {snapshot.feedHealth.primarySource}</span>
                <span aria-hidden="true">·</span>
                <span>{new Date(snapshot.serverTime).toISOString().slice(11, 19)} UTC</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label="Toggle color theme"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {isDark ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'desk' && snapshot && (
          <DeskView
            snapshot={snapshot}
            selectedPair={selectedPair}
            onSelectPair={setSelectedPair}
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
            onManualTick={handleManualTick}
            tickLoading={tickLoading}
            isDark={isDark}
            onToggleTheme={() => setIsDark((d) => !d)}
            alertsEnabled={alertsEnabled}
            onToggleAlerts={handleToggleAlerts}
            onSavedToJournal={showToast}
          />
        )}

        {activeTab === 'desk' && !snapshot && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-12 text-center space-y-2">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Hydrating 5-pair interbank feeds and OHLC history...
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Connecting Swissquote BBO, TradingView Scanner, and Yahoo Finance multi-timeframe history.
            </p>
          </div>
        )}

        {activeTab === 'signals' && (
          <SignalsView
            liveSignals={snapshot?.signals ?? []}
            onSavedToJournal={showToast}
          />
        )}

        {activeTab === 'backtest' && (
          <BacktestView
            defaultBalance={settings.defaultBalance}
            defaultRiskPct={settings.defaultRiskPct}
            defaultSpreadMultiplier={settings.defaultSpreadMultiplier}
          />
        )}

        {activeTab === 'journal' && <JournalView />}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onResetSettings={handleResetSettings}
            isDark={isDark}
            onSetTheme={setIsDark}
            alertsEnabled={alertsEnabled}
            onToggleAlerts={handleToggleAlerts}
            snapshot={snapshot}
            onNotify={showToast}
          />
        )}
      </main>

      {toastMsg && (
        <div className="fixed bottom-4 right-4 z-50 rounded-lg border border-emerald-500/40 bg-emerald-600 px-4 py-2 text-xs font-medium text-white shadow-sm">
          {toastMsg}
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
