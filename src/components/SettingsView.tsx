import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  LogIn,
  LogOut,
  Moon,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Sun,
  User,
} from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import { PWAInstallButton } from './PWAInstallButton';
import type {
  DashboardSnapshot,
  PairSymbol,
  Timeframe,
  WorkspaceSettings,
} from '../types/trading';

interface SettingsViewProps {
  settings: WorkspaceSettings;
  onUpdateSettings: (patch: Partial<WorkspaceSettings>) => void;
  onResetSettings: () => void;
  isDark: boolean;
  onSetTheme: (dark: boolean) => void;
  alertsEnabled: boolean;
  onToggleAlerts: () => void;
  snapshot: DashboardSnapshot | null;
  onNotify: (msg: string) => void;
}

const ALL_PAIRS: PairSymbol[] = ['GBP/USD', 'EUR/USD', 'USD/JPY', 'USD/CAD', 'AUD/USD'];
const TIMEFRAMES: Timeframe[] = ['M5', 'M15', 'H1', 'H4'];

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
  onResetSettings,
  isDark,
  onSetTheme,
  alertsEnabled,
  onToggleAlerts,
  snapshot,
  onNotify,
}) => {
  const { user, profile, authError, signIn, signOut, updateProfilePrefs } = useFirebase();

  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [riskDraft, setRiskDraft] = useState(String(settings.defaultRiskPct));
  const [balanceDraft, setBalanceDraft] = useState(String(settings.defaultBalance));

  useEffect(() => {
    if (profile?.displayName) {
      setDisplayName(profile.displayName);
    }
  }, [profile?.displayName]);

  useEffect(() => {
    setRiskDraft(String(settings.defaultRiskPct));
  }, [settings.defaultRiskPct]);

  useEffect(() => {
    setBalanceDraft(String(settings.defaultBalance));
  }, [settings.defaultBalance]);

  const handleSaveProfileName = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = displayName.trim().slice(0, 80);
    if (!cleaned || !user) return;
    setSavingProfile(true);
    try {
      await updateProfilePrefs({ displayName: cleaned });
      onNotify('Trader display name updated');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRiskCommit = async (nextVal: number) => {
    const clamped = Math.min(5.0, Math.max(0.1, Number(nextVal) || 1.0));
    onUpdateSettings({ defaultRiskPct: clamped });
    if (user) {
      await updateProfilePrefs({ defaultRiskPct: clamped });
    }
    onNotify(`Default risk per trade set to ${clamped}%`);
  };

  const handleTimeframeSelect = async (tf: Timeframe) => {
    onUpdateSettings({ defaultTimeframe: tf });
    if (user) {
      await updateProfilePrefs({ preferredTimeframe: tf });
    }
    onNotify(`Default chart timeframe set to ${tf}`);
  };

  const handleBalanceCommit = () => {
    const parsed = Math.max(1000, Math.round(Number(balanceDraft) || 25000));
    setBalanceDraft(String(parsed));
    onUpdateSettings({ defaultBalance: parsed });
    onNotify(`Default account balance set to $${parsed.toLocaleString()}`);
  };

  const initials = (profile?.displayName || user?.displayName || user?.email || 'SQ')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-4 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Trader Profile & Desk Settings
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Configure account identity, risk sizing, default chart pair/timeframe, notifications, and workspace appearance.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            onResetSettings();
            onNotify('Workspace settings restored to defaults');
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Defaults
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 5 cols: Account & Trader Profile */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <User className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Trader Account & Cloud Sync
            </div>

            {user ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-10 w-10 rounded-full bg-blue-600 text-white font-semibold text-sm flex items-center justify-center shrink-0">
                      {initials || 'SQ'}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {profile?.displayName || user.displayName || 'Trader'}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {profile?.email || user.email}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={signOut}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>

                <form onSubmit={handleSaveProfileName} className="space-y-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Trader Display Name
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={80}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Enter trader name"
                      className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      disabled={savingProfile || !displayName.trim()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingProfile ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Your display name, risk %, preferred timeframe, Trade Journal, and signal snapshots sync automatically to Firestore.
                  </p>
                </form>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Sign in with Google to save your trader profile, Trade Journal entries, and cross-session signal feed in Firestore. Local desk preferences below still apply immediately.
                </p>
                {authError && (
                  <p className="text-xs text-red-600 dark:text-red-400">{authError}</p>
                )}
                <button
                  type="button"
                  onClick={signIn}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 transition-colors"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Sign In with Google
                </button>
              </div>
            )}
          </div>

          {/* Alerts & App Install */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Bell className="w-4 h-4 text-amber-500 dark:text-amber-400" />
              Notifications, Appearance & App
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              <div className="py-3 first:pt-0 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    Push Signal Alerts
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Browser alert when a 5-filter M15/M5 setup arms
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onToggleAlerts}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                    alertsEnabled
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {alertsEnabled ? 'Enabled' : 'Enable'}
                </button>
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    Interface Theme
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Switch desk panels between Dark and Light surfaces
                  </div>
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => onSetTheme(true)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      isDark
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Moon className="w-3 h-3" />
                    Dark
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetTheme(false)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      !isDark
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Sun className="w-3 h-3" />
                    Light
                  </button>
                </div>
              </div>

              <div className="pt-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    Installable PWA App
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Launch SterlingQuant standalone on mobile or desktop
                  </div>
                </div>
                <PWAInstallButton />
              </div>
            </div>
          </div>
        </div>

        {/* Right 7 cols: Trading Desk, Risk & Backtester Defaults */}
        <div className="lg:col-span-7 space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Sliders className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Desk, Risk & Backtester Preferences
            </div>

            {/* Default Pair */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Default Desk Instrument
              </label>
              <div className="flex flex-wrap gap-2">
                {ALL_PAIRS.map((pair) => {
                  const active = settings.defaultPair === pair;
                  return (
                    <button
                      key={pair}
                      type="button"
                      onClick={() => {
                        onUpdateSettings({ defaultPair: pair });
                        onNotify(`Default instrument set to ${pair}`);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        active
                          ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {active && <Check className="w-3 h-3" />}
                      {pair}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Default Timeframe */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Preferred Chart Timeframe
              </label>
              <div className="flex flex-wrap gap-2">
                {TIMEFRAMES.map((tf) => {
                  const active = settings.defaultTimeframe === tf;
                  return (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => handleTimeframeSelect(tf)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-mono font-medium border transition-colors ${
                        active
                          ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {active && <Check className="w-3 h-3" />}
                      {tf}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Risk %, Balance, Spread Multiplier */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Default Risk / Trade (%)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0.1}
                    max={5}
                    step={0.1}
                    value={riskDraft}
                    onChange={(e) => setRiskDraft(e.target.value)}
                    onBlur={() => handleRiskCommit(Number(riskDraft))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => handleRiskCommit(Number(riskDraft))}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Apply
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Range: 0.1% – 5.0%</p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Backtest Starting Balance ($)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1000}
                    step={1000}
                    value={balanceDraft}
                    onChange={(e) => setBalanceDraft(e.target.value)}
                    onBlur={handleBalanceCommit}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={handleBalanceCommit}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Apply
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Used by simulation equity curve</p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Default Spread Stress
                </label>
                <select
                  value={settings.defaultSpreadMultiplier}
                  onChange={(e) => {
                    const mult = Number(e.target.value);
                    onUpdateSettings({ defaultSpreadMultiplier: mult });
                    onNotify(`Backtest spread multiplier set to ${mult.toFixed(1)}x`);
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                >
                  <option value={1}>1.0x Standard</option>
                  <option value={1.5}>1.5x Stressed</option>
                  <option value={2}>2.0x Illiquid</option>
                </select>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Includes +0.5p slippage</p>
              </div>
            </div>
          </div>

          {/* Institutional Engine Governance Summary */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Institutional 5-Filter Engine Rules & Feed Status
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs font-mono tabular-nums">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-slate-500 dark:text-slate-400">Portfolio Mode</div>
                <div className="mt-1 font-semibold text-slate-900 dark:text-white">5 Independent Pairs</div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-slate-500 dark:text-slate-400">Killzones (GMT)</div>
                <div className="mt-1 font-semibold text-slate-900 dark:text-white">06–12 & 12–22</div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-slate-500 dark:text-slate-400">News Blackout</div>
                <div className="mt-1 font-semibold text-slate-900 dark:text-white">±30m (6 CCYs)</div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-slate-500 dark:text-slate-400">Daily Risk Limits</div>
                <div className="mt-1 font-semibold text-slate-900 dark:text-white">
                  {snapshot?.dailyStats.dailyCap
                    ? `${snapshot.dailyStats.dailyCap} Signals`
                    : 'No Signal Cap'}{' '}
                  / {snapshot?.dailyStats.maxLosses ?? 6} SL Guard
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-slate-500 dark:text-slate-400">R:R Targets</div>
                <div className="mt-1 font-semibold text-emerald-600 dark:text-emerald-400">TP1 1.5R (BE) · TP2 3.0R</div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-slate-500 dark:text-slate-400">Active Spot Feed</div>
                <div className="mt-1 font-semibold text-slate-900 dark:text-white">
                  {snapshot?.feedHealth.primarySource ?? 'SWISSQUOTE'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
