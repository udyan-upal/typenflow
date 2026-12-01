import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppRule,
  AppRuleMode,
  AppSettings,
  CodeEditorMode,
  GhostColorPreset,
  HelperStatus,
  PersonalizationData,
  Snippet,
  StatsSummary,
  SuggestionLength,
  ThemeMode,
} from './types';
import { Onboarding } from './Onboarding';

type Tab =
  | 'onboarding'
  | 'general'
  | 'apps'
  | 'personalization'
  | 'snippets'
  | 'battery'
  | 'shortcuts'
  | 'stats'
  | 'diagnostics';

const GHOST_COLORS: Array<{
  id: GhostColorPreset;
  label: string;
  swatch: string;
  previewLight: string;
  previewDark: string;
}> = [
  {
    id: 'auto',
    label: 'Auto',
    swatch: 'linear-gradient(135deg, #d4d0c8 50%, #57534e 50%)',
    previewLight: 'rgba(104, 98, 89, 0.45)',
    previewDark: 'rgba(200, 194, 184, 0.45)',
  },
  {
    id: 'mist',
    label: 'Mist',
    swatch: '#9CA3AF',
    previewLight: 'rgba(130, 138, 150, 0.72)',
    previewDark: 'rgba(156, 163, 175, 0.72)',
  },
  {
    id: 'sky',
    label: 'Sky',
    swatch: '#7DD3FC',
    previewLight: 'rgba(56, 165, 224, 0.76)',
    previewDark: 'rgba(125, 211, 252, 0.78)',
  },
  {
    id: 'lavender',
    label: 'Lavender',
    swatch: '#C4B5FD',
    previewLight: 'rgba(139, 114, 232, 0.74)',
    previewDark: 'rgba(196, 181, 253, 0.80)',
  },
  {
    id: 'bronze',
    label: 'Bronze',
    swatch: '#B8865B',
    previewLight: 'rgba(184, 134, 91, 0.82)',
    previewDark: 'rgba(207, 160, 114, 0.82)',
  },
];

const TABS: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
  {
    id: 'onboarding',
    label: 'Setup',
    icon: (
      <svg
        className="h-[15px] w-[15px] shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M20.5 9.2A9 9 0 1 1 15.4 3.7" />
        <path d="M8.5 12.2l2.4 2.4L20 5.5" />
      </svg>
    ),
  },
  {
    id: 'general',
    label: 'General',
    icon: (
      <svg
        className="h-[15px] w-[15px] shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    ),
  },
  {
    id: 'apps',
    label: 'Apps',
    icon: (
      <svg
        className="h-[15px] w-[15px] shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    ),
  },
  {
    id: 'personalization',
    label: 'Personalization',
    icon: (
      <svg
        className="h-[15px] w-[15px] shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
      </svg>
    ),
  },
  {
    id: 'snippets',
    label: 'Snippets',
    icon: (
      <svg
        className="h-[15px] w-[15px] shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polyline points="16 18 22 12 16 6" />
        <polyline points="8 6 2 12 8 18" />
      </svg>
    ),
  },
  {
    id: 'battery',
    label: 'Battery',
    icon: (
      <svg
        className="h-[15px] w-[15px] shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="2" y="7" width="16" height="10" rx="2" />
        <line x1="22" y1="11" x2="22" y2="13" />
      </svg>
    ),
  },
  {
    id: 'shortcuts',
    label: 'Shortcuts',
    icon: (
      <svg
        className="h-[15px] w-[15px] shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="2" y="5" width="20" height="14" rx="2.5" />
        <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" />
      </svg>
    ),
  },
  {
    id: 'stats',
    label: 'Stats',
    icon: (
      <svg
        className="h-[15px] w-[15px] shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 20V10" />
        <path d="M10 20V4" />
        <path d="M16 20v-7" />
        <path d="M22 20v-4" />
      </svg>
    ),
  },
  {
    id: 'diagnostics',
    label: 'Diagnostics',
    icon: (
      <svg
        className="h-[15px] w-[15px] shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 12h4l3-7 4 14 3-7h4" />
      </svg>
    ),
  },
];

function BrandLogo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 38 38" fill="none" aria-hidden="true">
      <rect
        x="0.5"
        y="0.5"
        width="37"
        height="37"
        rx="9"
        fill="#FAF9F6"
        stroke="rgba(24,23,21,0.14)"
        strokeWidth="1"
      />
      <circle cx="6.2" cy="19" r="1.6" fill="#18181B" opacity="0.26" />
      <circle cx="11.2" cy="19" r="1.7" fill="#18181B" opacity="0.58" />
      <path d="M15.2 19H21.2" stroke="#18181B" strokeWidth="2.5" strokeLinecap="round" />
      <path
        d="M17.4 14.8L21.6 19L17.4 23.2"
        stroke="#18181B"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="26" y="10.8" width="4.8" height="10.6" rx="2.4" fill="#B8865B" />
      <path
        d="M24.2 19.3C24.2 21.8 26.1 23.6 28.4 23.6C30.7 23.6 32.6 21.8 32.6 19.3"
        stroke="#18181B"
        strokeWidth="1.7"
        strokeLinecap="round"
        opacity="0.85"
      />
      <path
        d="M28.4 23.6V27"
        stroke="#18181B"
        strokeWidth="1.7"
        strokeLinecap="round"
        opacity="0.85"
      />
    </svg>
  );
}

const FM_LABEL: Record<HelperStatus['fm'], string> = {
  available: 'Ready',
  notEnabled: 'Turned off',
  notEligible: 'Not supported on this Mac',
  notReady: 'Downloading',
  unsupportedOS: 'Needs macOS 26',
  unknown: 'Checking…',
};

function resolveEffectiveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export default function App() {
  const initialTab: Tab =
    new URLSearchParams(window.location.search).get('view') === 'onboarding'
      ? 'onboarding'
      : 'general';

  const [tab, setTab] = useState<Tab>(initialTab);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [status, setStatus] = useState<HelperStatus | null>(null);
  const [apps, setApps] = useState<AppRule[]>([]);
  const [appQuery, setAppQuery] = useState('');
  const [stats, setStats] = useState<StatsSummary | null>(null);
  const [personal, setPersonal] = useState<PersonalizationData>({ sampleCount: 0, vocab: [] });
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [newSnippetTrigger, setNewSnippetTrigger] = useState('');
  const [newSnippetBody, setNewSnippetBody] = useState('');
  const [newTerm, setNewTerm] = useState('');
  const [exportMsg, setExportMsg] = useState('');
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [onBattery, setOnBattery] = useState(false);
  const [diagnostics, setDiagnostics] = useState<Record<string, unknown> | null>(null);
  const [copied, setCopied] = useState(false);
  const [effectiveTheme, setEffectiveTheme] = useState<'light' | 'dark'>('light');

  const loadAll = useCallback(async () => {
    const [s, st, ap, stat, pers, snips, batt] = await Promise.all([
      window.typenflow.getSettings(),
      window.typenflow.getStatus(),
      window.typenflow.listApps(),
      window.typenflow.getStats(),
      window.typenflow.getPersonalization(),
      window.typenflow.listSnippets(),
      window.typenflow.getBatteryStatus(),
    ]);
    setSettings(s);
    setStatus(st);
    setApps(ap);
    setStats(stat);
    setPersonal(pers);
    setSnippets(snips);
    setOnBattery(batt.onBattery);
  }, []);

  useEffect(() => {
    void loadAll();
    const offStatus = window.typenflow.onStatusChanged((next) => {
      setStatus((prev) => ({ ...(prev ?? next), ...next }));
      if (typeof next.onBattery === 'boolean') setOnBattery(next.onBattery);
    });
    const offBatt = window.typenflow.onBatteryChanged(({ onBattery: b }) => {
      setOnBattery(b);
    });
    const offNav = window.typenflow.onNavigate((nextView) => {
      setTab(nextView === 'onboarding' ? 'onboarding' : 'general');
      void loadAll();
    });
    return () => {
      offStatus();
      offBatt();
      offNav();
    };
  }, [loadAll]);

  useEffect(() => {
    const mode = settings?.theme ?? 'system';
    const apply = () => {
      const resolved = resolveEffectiveTheme(mode);
      setEffectiveTheme(resolved);
      document.documentElement.setAttribute('data-theme', resolved);
    };
    apply();

    if (mode !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings?.theme]);

  useEffect(() => {
    if (tab === 'diagnostics') {
      void window.typenflow.getDiagnostics().then(setDiagnostics);
    } else if (tab === 'stats') {
      void window.typenflow.getStats().then(setStats);
    } else if (tab === 'apps') {
      void window.typenflow.listApps().then(setApps);
    } else if (tab === 'personalization') {
      void window.typenflow.getPersonalization().then(setPersonal);
      setConfirmWipe(false);
    } else if (tab === 'snippets') {
      void window.typenflow.listSnippets().then(setSnippets);
    } else if (tab === 'battery') {
      void window.typenflow.getBatteryStatus().then((b) => setOnBattery(b.onBattery));
    }
  }, [tab]);

  const filteredApps = useMemo(() => {
    const q = appQuery.trim().toLowerCase();
    if (!q) return apps;
    return apps.filter(
      (a) => a.name.toLowerCase().includes(q) || a.bundleId.toLowerCase().includes(q),
    );
  }, [apps, appQuery]);

  const patchSettings = async (patch: Partial<AppSettings>) => {
    const updated = await window.typenflow.updateSettings(patch);
    setSettings(updated);
  };

  if (!settings || !status) {
    return (
      <div
        className="flex h-screen items-center justify-center text-sm"
        style={{ color: 'var(--text-secondary)' }}
      >
        Loading typenflow…
      </div>
    );
  }

  const activeColorObj =
    GHOST_COLORS.find((c) => c.id === (settings.ghostColor ?? 'auto')) ?? GHOST_COLORS[0];
  const activeGhostPreview =
    effectiveTheme === 'dark' ? activeColorObj.previewDark : activeColorObj.previewLight;

  if (!settings.onboardingDone && tab === 'onboarding') {
    return (
      <div
        className="flex h-screen flex-col select-none"
        style={{ background: 'var(--window-bg)' }}
      >
        <header className="titlebar-drag flex h-12 shrink-0 items-center justify-center gap-2">
          <BrandLogo size={20} />
          <span className="text-[13px] font-semibold tracking-tight">Typenflow Setup</span>
        </header>
        <div className="min-h-0 flex-1">
          <Onboarding
            settings={settings}
            status={status}
            standalone
            patchSettings={patchSettings}
            onFinish={() => setTab('general')}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-screen select-none">
      {/* No title band: this strip only makes the top edge draggable (traffic lights sit in the sidebar). */}
      <div className="titlebar-drag absolute inset-x-0 top-0 z-10 h-7" />

      <div className="flex min-h-0 min-w-0 flex-1">
        {/* Sidebar */}
        <aside
          className="flex w-52 shrink-0 flex-col justify-between px-3 pb-3.5 pt-[52px]"
          style={{
            background: 'var(--sidebar-bg)',
            borderRight: '1px solid var(--border)',
          }}
        >
          <nav>
            <ul className="space-y-0.5">
              {TABS.map((t) => {
                const active = tab === t.id;
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => setTab(t.id)}
                      className="flex w-full items-center gap-2.5 rounded-[9px] px-3 py-2 text-left text-[13px] transition-all duration-150"
                      style={{
                        background: active ? 'var(--surface)' : 'transparent',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        fontWeight: active ? 600 : 500,
                        boxShadow: active ? 'var(--pill-shadow)' : 'none',
                      }}
                    >
                      <span style={{ color: active ? 'var(--accent)' : 'var(--text-tertiary)' }}>
                        {t.icon}
                      </span>
                      {t.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div
            className="grid grid-cols-3 gap-1 rounded-[10px] p-1"
            style={{
              background: 'var(--surface-subtle)',
              border: '1px solid var(--border)',
            }}
          >
            {(
              [
                {
                  id: 'light',
                  label: 'Light',
                  icon: (
                    <svg
                      className="h-3.5 w-3.5"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="12" r="4" />
                      <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41" />
                    </svg>
                  ),
                },
                {
                  id: 'dark',
                  label: 'Dark',
                  icon: (
                    <svg
                      className="h-3.5 w-3.5"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                    </svg>
                  ),
                },
                {
                  id: 'system',
                  label: 'Auto',
                  icon: (
                    <svg
                      className="h-3.5 w-3.5"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect x="2" y="3" width="20" height="14" rx="2" />
                      <path d="M8 21h8M12 17v4" />
                    </svg>
                  ),
                },
              ] as Array<{ id: ThemeMode; label: string; icon: React.ReactNode }>
            ).map((item) => {
              const active = (settings.theme ?? 'system') === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  onClick={() => void patchSettings({ theme: item.id })}
                  className="flex items-center justify-center gap-1 rounded-[7px] py-1.5 text-[11px] font-medium transition-all duration-150"
                  style={{
                    background: active ? 'var(--surface)' : 'transparent',
                    color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                    boxShadow: active ? 'var(--pill-shadow)' : 'none',
                  }}
                >
                  {item.icon}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Main Content Pane */}
        <main className="min-w-0 flex-1 overflow-y-auto px-8 py-7">
          {tab !== 'onboarding' && tab !== 'diagnostics' && !status.trusted && (
            <div
              className="tf-animate-in mx-auto mb-5 flex max-w-xl items-center justify-between gap-4 rounded-xl px-4 py-3"
              style={{ background: 'var(--accent-soft)' }}
            >
              <div className="min-w-0">
                <div className="text-[13px] font-semibold" style={{ color: 'var(--accent-text)' }}>
                  Accessibility permission is off
                </div>
                <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Typenflow can’t show suggestions until you allow it.
                </div>
              </div>
              <PrimaryButton onClick={() => setTab('onboarding')}>Fix it</PrimaryButton>
            </div>
          )}

          {tab === 'onboarding' && (
            <div key="onboarding" className="tf-animate-in">
              <Onboarding
                settings={settings}
                status={status}
                standalone={false}
                patchSettings={patchSettings}
                onFinish={() => setTab('general')}
              />
            </div>
          )}

          {tab === 'general' && (
            <div key="general" className="tf-animate-in mx-auto max-w-xl pb-6">
              <PageHeader
                title="General"
                subtitle="Tune how typenflow suggests, accepts, and styles inline ghost text."
              />

              <SectionLabel>Core Behavior</SectionLabel>
              <Card>
                <ToggleRow
                  label="Enable autocomplete"
                  description="Show inline ghost-text suggestions across allowed apps."
                  checked={settings.enabled}
                  onChange={(v) => void patchSettings({ enabled: v })}
                />
                <ToggleRow
                  label="Launch at login"
                  description="Start typenflow quietly in your menu bar when you sign in."
                  checked={settings.launchAtLogin}
                  onChange={(v) => void patchSettings({ launchAtLogin: v })}
                />
                <ToggleRow
                  label="Tab accepts whole suggestion"
                  description="Off: Tab accepts next word; ` or Shift+Tab accepts the full phrase."
                  checked={settings.tabAcceptsWholeLine}
                  onChange={(v) => void patchSettings({ tabAcceptsWholeLine: v })}
                />
              </Card>

              <SectionLabel>Writing Aids</SectionLabel>
              <Card>
                <ToggleRow
                  label="Inline typo correction"
                  description="Show a quick-fix pill (e.g. teh → the) and press Tab to replace."
                  checked={settings.typoFix}
                  onChange={(v) => void patchSettings({ typoFix: v })}
                />
                <ToggleRow
                  label="Word alternatives (1–5)"
                  description="Show numbered completions while typing mid-word."
                  checked={settings.alternatives}
                  onChange={(v) => void patchSettings({ alternatives: v })}
                />
                <ToggleRow
                  label="Emoji picker (:)"
                  description="Type :shortcode (e.g. :fire) to pick emojis with 1–5, Tab, or Enter."
                  checked={settings.emoji}
                  onChange={(v) => void patchSettings({ emoji: v })}
                />
              </Card>

              <SectionLabel>Appearance &amp; Timing</SectionLabel>
              <Card>
                <Row
                  title="Suggestion length"
                  description="Short (~3 words), Medium (~8 words), or full Sentence."
                >
                  <div
                    className="inline-flex gap-0.5 rounded-[10px] p-1"
                    style={{
                      background: 'var(--surface-subtle)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    {(['short', 'medium', 'sentence'] as SuggestionLength[]).map((len) => {
                      const active = settings.length === len;
                      return (
                        <button
                          key={len}
                          type="button"
                          onClick={() => void patchSettings({ length: len })}
                          className="rounded-[7px] px-3 py-1 text-xs font-medium capitalize transition-all duration-150"
                          style={{
                            background: active ? 'var(--surface)' : 'transparent',
                            color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                            boxShadow: active ? 'var(--pill-shadow)' : 'none',
                          }}
                        >
                          {len}
                        </button>
                      );
                    })}
                  </div>
                </Row>

                <Row
                  title="Typing pause delay"
                  description="Wait time after a keystroke before requesting a completion."
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={20}
                      max={300}
                      step={10}
                      value={settings.debounceMs}
                      onChange={(e) => void patchSettings({ debounceMs: Number(e.target.value) })}
                      className="tf-slider w-32"
                    />
                    <span
                      className="w-14 rounded-md py-0.5 text-center text-[11px] font-semibold tabular-nums"
                      style={{
                        background: 'var(--surface-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {settings.debounceMs} ms
                    </span>
                  </div>
                </Row>

                <div className="space-y-3.5 px-5 py-4">
                  <div className="flex items-baseline justify-between">
                    <div>
                      <div className="text-[13.5px] font-medium">Ghost text color</div>
                      <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                        Select a soft tint for inline suggestions or match the active app.
                      </div>
                    </div>
                    <span
                      className="text-[11px] font-medium"
                      style={{ color: 'var(--accent-text)' }}
                    >
                      {activeColorObj.label}
                    </span>
                  </div>

                  <div className="grid grid-cols-5 gap-2">
                    {GHOST_COLORS.map((c) => {
                      const active = (settings.ghostColor ?? 'auto') === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => void patchSettings({ ghostColor: c.id })}
                          className="group flex flex-col items-center gap-1.5 rounded-xl py-2.5 transition-all duration-150"
                          style={{
                            background: active ? 'var(--accent-soft)' : 'var(--surface-subtle)',
                            boxShadow: active
                              ? 'inset 0 0 0 1.5px var(--accent)'
                              : 'inset 0 0 0 1px var(--border)',
                          }}
                        >
                          <span
                            className="flex h-5 w-5 items-center justify-center rounded-full transition-transform duration-150 group-hover:scale-110"
                            style={{
                              background: c.swatch,
                              boxShadow: active
                                ? '0 0 0 2px var(--surface), 0 0 0 3.5px var(--accent)'
                                : 'inset 0 0 0 1px rgba(0,0,0,0.12)',
                            }}
                          />
                          <span
                            className="text-[11px] font-medium"
                            style={{
                              color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                            }}
                          >
                            {c.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div
                    className="flex items-center justify-between rounded-xl px-4 py-3 text-[13.5px]"
                    style={{
                      background: 'var(--surface-subtle)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div className="truncate">
                      <span>Thanks for sending over the</span>
                      <span className="tf-caret" />
                      <span style={{ color: activeGhostPreview }}> updated report today</span>
                    </div>
                    <kbd className="tf-kbd ml-3 shrink-0 !px-1.5 !py-0.5 !text-[10px]">Tab</kbd>
                  </div>
                </div>
              </Card>
            </div>
          )}

          {tab === 'apps' && (
            <div key="apps" className="tf-animate-in mx-auto max-w-xl pb-6">
              <PageHeader
                title="Apps"
                subtitle="Control where typenflow runs. Password managers are always off."
              />

              <SectionLabel>Developer Tools</SectionLabel>
              <Card>
                <Row
                  title="Code editors (VS Code, Cursor, Zed, JetBrains)"
                  description="Off by default so typenflow doesn't collide with code autocomplete."
                >
                  <select
                    value={settings.codeEditors}
                    onChange={(e) =>
                      void patchSettings({ codeEditors: e.target.value as CodeEditorMode })
                    }
                    className="tf-select"
                  >
                    <option value="off">Off</option>
                    <option value="chat_only">AI Chat Only</option>
                    <option value="everywhere">Everywhere</option>
                  </select>
                </Row>

                <ToggleRow
                  label="Terminal AI agents"
                  description="Auto-enable in terminals only when Claude Code, Codex, OpenCode, or Copilot CLI is detected."
                  checked={settings.terminalAgents}
                  onChange={(v) => void patchSettings({ terminalAgents: v })}
                />
              </Card>

              <div className="mb-2 mt-6 flex items-end justify-between gap-4">
                <div
                  className="ml-1 text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  Installed Apps ({filteredApps.length})
                </div>
                <input
                  type="search"
                  value={appQuery}
                  onChange={(e) => setAppQuery(e.target.value)}
                  placeholder="Filter apps…"
                  className="w-44 select-text rounded-lg px-3 py-1.5 text-xs outline-none"
                  style={{
                    background: 'var(--surface)',
                    border: '1px solid var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <Card>
                {filteredApps.length === 0 ? (
                  <div
                    className="px-5 py-8 text-center text-xs"
                    style={{ color: 'var(--text-tertiary)' }}
                  >
                    No matching installed apps.
                  </div>
                ) : (
                  filteredApps.map((rule) => (
                    <Row
                      key={rule.bundleId}
                      title={rule.name}
                      description={
                        rule.locked ? `${rule.bundleId} · Always off for security` : rule.bundleId
                      }
                    >
                      <select
                        value={rule.mode}
                        disabled={Boolean(rule.locked)}
                        onChange={async (e) => {
                          const next = await window.typenflow.setAppMode(
                            rule.bundleId,
                            e.target.value as AppRuleMode,
                            rule.name,
                          );
                          setApps(next);
                        }}
                        className="tf-select disabled:cursor-not-allowed disabled:opacity-55"
                      >
                        <option value="auto">Auto</option>
                        <option value="on">Always On</option>
                        <option value="off">Off</option>
                        <option value="chat_only">Chat Only</option>
                        <option value="agent_only">Agent Only</option>
                      </select>
                    </Row>
                  ))
                )}
              </Card>
            </div>
          )}

          {tab === 'personalization' && (
            <div key="personalization" className="tf-animate-in mx-auto max-w-xl pb-6">
              <PageHeader
                title="Personalization"
                subtitle="Opt-in local learning. Secrets are stripped and samples are encrypted with AES-256-GCM."
              />

              <SectionLabel>Learning &amp; Privacy</SectionLabel>
              <Card>
                <ToggleRow
                  label="Learn from my writing"
                  description="Records sanitized writing diffs locally after 3s idle to learn names and vocabulary."
                  checked={settings.learn}
                  onChange={(v) => void patchSettings({ learn: v })}
                />

                <ToggleRow
                  label="Screen context awareness"
                  description="Captures the active window once per context in RAM only (never saved to disk) to ground suggestions and extract domain vocabulary."
                  checked={settings.screenContext}
                  onChange={async (v) => {
                    await patchSettings({ screenContext: v });
                    if (v && !status.screenTrusted) {
                      await window.typenflow.promptScreenRecording();
                    }
                  }}
                />

                <ToggleRow
                  label="Chat history context"
                  description="For chat and mail only: reads the visible messages in the window into RAM so short replies have something to answer. Never saved or sent anywhere."
                  checked={settings.chatContext}
                  onChange={(v) => void patchSettings({ chatContext: v })}
                />

                {settings.screenContext && !status.screenTrusted && (
                  <div
                    className="tf-row flex items-center gap-3.5 px-5 py-3.5"
                    style={{ borderBottom: '1px solid var(--border)' }}
                  >
                    <div
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px]"
                      style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}
                    >
                      <svg
                        className="h-4 w-4"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <rect x="3" y="4.5" width="18" height="12.5" rx="2.5" />
                        <path d="M9 20.5h6M12 17v3.5" />
                      </svg>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-medium">Allow Screen Recording</div>
                      <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                        Lets Typenflow read what’s on screen for better context. Stays on this Mac.
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <QuietButton
                        title="Open System Settings › Privacy & Security"
                        onClick={() => void window.typenflow.openScreenRecording()}
                      >
                        Settings
                        <ExternalIcon />
                      </QuietButton>
                      <PrimaryButton onClick={() => void window.typenflow.promptScreenRecording()}>
                        Allow…
                      </PrimaryButton>
                    </div>
                  </div>
                )}

                <Row
                  title="Data retention"
                  description={`Currently storing ${personal.sampleCount} encrypted sample${personal.sampleCount === 1 ? '' : 's'}.`}
                >
                  <select
                    value={settings.retentionDays}
                    onChange={(e) => void patchSettings({ retentionDays: Number(e.target.value) })}
                    className="tf-select"
                  >
                    <option value={30}>30 days</option>
                    <option value={90}>90 days</option>
                    <option value={365}>1 year</option>
                    <option value={0}>Forever</option>
                  </select>
                </Row>

                <div className="px-5 py-4">
                  <label className="block text-[13.5px] font-medium">About me</label>
                  <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Optional role, name, or sign-off added to Apple Intelligence prompts.
                  </p>
                  <textarea
                    rows={2}
                    value={settings.aboutMe}
                    onChange={(e) => void patchSettings({ aboutMe: e.target.value })}
                    placeholder="e.g. Software engineer, concise and friendly tone."
                    className="mt-2.5 w-full select-text rounded-xl px-3.5 py-2.5 text-xs outline-none"
                    style={{
                      background: 'var(--surface-subtle)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </Card>

              <SectionLabel>Vocabulary ({personal.vocab.length})</SectionLabel>
              <Card>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const trimmed = newTerm.trim();
                    if (trimmed.length < 2) return;
                    const next = await window.typenflow.addVocab(trimmed, 'word');
                    setPersonal(next);
                    setNewTerm('');
                  }}
                  className="flex items-center gap-2 px-5 py-3.5"
                  style={{ borderBottom: '1px solid var(--border)' }}
                >
                  <input
                    type="text"
                    value={newTerm}
                    onChange={(e) => setNewTerm(e.target.value)}
                    placeholder="Add a name, product, or custom term…"
                    className="flex-1 select-text rounded-lg px-3 py-1.5 text-xs outline-none"
                    style={{
                      background: 'var(--surface-subtle)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <PrimaryButton onClick={() => {}}>Add Term</PrimaryButton>
                </form>

                {personal.vocab.length === 0 ? (
                  <div
                    className="px-5 py-7 text-center text-xs"
                    style={{ color: 'var(--text-tertiary)' }}
                  >
                    No vocabulary terms yet. Add terms manually or turn on &ldquo;Learn from my
                    writing&rdquo;.
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto">
                    {personal.vocab.map((item) => (
                      <div
                        key={item.term}
                        className="tf-row flex items-center justify-between gap-3 px-5 py-2.5 last:border-b-0"
                        style={{ borderBottom: '1px solid var(--border)' }}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[13px] font-medium ${item.blocked ? 'line-through opacity-50' : ''}`}
                          >
                            {item.term}
                          </span>
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                            style={{
                              background: 'var(--surface-subtle)',
                              color: 'var(--text-tertiary)',
                            }}
                          >
                            {item.kind} · {item.count}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              const next = await window.typenflow.pinVocab(item.term, !item.pinned);
                              setPersonal((p) => ({ ...p, vocab: next }));
                            }}
                            className="rounded-md px-2 py-1 text-[11px] font-medium transition"
                            style={{
                              background: item.pinned
                                ? 'var(--accent-soft)'
                                : 'var(--surface-subtle)',
                              color: item.pinned ? 'var(--accent-text)' : 'var(--text-secondary)',
                            }}
                          >
                            {item.pinned ? 'Pinned' : 'Pin'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const next = await window.typenflow.blockVocab(
                                item.term,
                                !item.blocked,
                              );
                              setPersonal((p) => ({ ...p, vocab: next }));
                            }}
                            className="rounded-md px-2 py-1 text-[11px] font-medium transition"
                            style={{
                              background: 'var(--surface-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {item.blocked ? 'Unblock' : 'Block'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const next = await window.typenflow.removeVocab(item.term);
                              setPersonal((p) => ({ ...p, vocab: next }));
                            }}
                            className="rounded-md px-2 py-1 text-[11px] font-medium transition"
                            style={{
                              background: 'var(--surface-subtle)',
                              color: 'var(--text-tertiary)',
                            }}
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <SectionLabel>Data Management</SectionLabel>
              <Card>
                <Row
                  title="Export learned data"
                  description={
                    exportMsg || 'Save your decrypted vocabulary and writing samples as JSON.'
                  }
                >
                  <SecondaryButton
                    onClick={async () => {
                      const res = await window.typenflow.exportLearnedData();
                      if (res.saved) {
                        setExportMsg(`Exported to ${res.path}`);
                      }
                    }}
                  >
                    Export JSON
                  </SecondaryButton>
                </Row>

                <Row
                  title="Wipe all learned data"
                  description="Permanently deletes all encrypted samples and learned vocabulary."
                >
                  {confirmWipe ? (
                    <div className="flex items-center gap-2">
                      <SecondaryButton onClick={() => setConfirmWipe(false)}>
                        Cancel
                      </SecondaryButton>
                      <button
                        type="button"
                        onClick={async () => {
                          const cleared = await window.typenflow.wipeLearnedData();
                          setPersonal(cleared);
                          setConfirmWipe(false);
                        }}
                        className="tf-btn-danger"
                      >
                        Confirm Wipe
                      </button>
                    </div>
                  ) : (
                    <SecondaryButton onClick={() => setConfirmWipe(true)}>Wipe All</SecondaryButton>
                  )}
                </Row>
              </Card>
            </div>
          )}

          {tab === 'battery' && (
            <div key="battery" className="tf-animate-in mx-auto max-w-xl space-y-5">
              <div className="flex items-start justify-between gap-4">
                <PageHeader
                  title="Battery"
                  subtitle="Reduce background on-device inference when your MacBook is unplugged."
                  noMargin
                />
                <span className={`tf-status mt-1 ${onBattery ? 'off' : 'ok'}`}>
                  {onBattery ? 'On battery' : 'Plugged in'}
                </span>
              </div>

              <Card>
                <ToggleRow
                  label="On-request only (⌥Tab)"
                  description="Pause automatic suggestions on battery and trigger completions manually with Option+Tab."
                  checked={settings.battery.onRequestOnly}
                  onChange={(v) =>
                    void patchSettings({
                      battery: { ...settings.battery, onRequestOnly: v },
                    })
                  }
                />
                <ToggleRow
                  label="Shorter suggestions on battery"
                  description="Automatically cap suggestion length to Short (~3 words) while unplugged."
                  checked={settings.battery.shorter}
                  onChange={(v) =>
                    void patchSettings({
                      battery: { ...settings.battery, shorter: v },
                    })
                  }
                />
              </Card>
            </div>
          )}

          {tab === 'snippets' && (
            <div key="snippets" className="tf-animate-in mx-auto max-w-xl space-y-5 pb-6">
              <PageHeader
                title="Snippets"
                subtitle="Type a short trigger (like ;sig or /email) anywhere and press Tab or Enter to expand."
              />

              <Card>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const trig = newSnippetTrigger.trim();
                    const body = newSnippetBody.trim();
                    if (trig.length < 2 || body.length === 0) return;
                    const updated = await window.typenflow.upsertSnippet(trig, body);
                    setSnippets(updated);
                    setNewSnippetTrigger('');
                    setNewSnippetBody('');
                  }}
                  className="space-y-3 p-5"
                >
                  <div className="grid grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      value={newSnippetTrigger}
                      onChange={(e) => setNewSnippetTrigger(e.target.value)}
                      placeholder="Trigger (e.g. ;sig)"
                      className="col-span-1 select-text rounded-lg px-3 py-2 text-xs outline-none"
                      style={{
                        background: 'var(--surface-subtle)',
                        border: '1px solid var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <input
                      type="text"
                      value={newSnippetBody}
                      onChange={(e) => setNewSnippetBody(e.target.value)}
                      placeholder="Expanded text (e.g. Best regards, Upal)"
                      className="col-span-2 select-text rounded-lg px-3 py-2 text-xs outline-none"
                      style={{
                        background: 'var(--surface-subtle)',
                        border: '1px solid var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                  <div className="flex justify-end">
                    <PrimaryButton onClick={() => {}}>Save Snippet</PrimaryButton>
                  </div>
                </form>
              </Card>

              <SectionLabel>Saved Snippets ({snippets.length})</SectionLabel>
              <Card>
                {snippets.length === 0 ? (
                  <div
                    className="px-5 py-8 text-center text-xs"
                    style={{ color: 'var(--text-tertiary)' }}
                  >
                    No snippets yet. Add a trigger like <kbd className="tf-kbd">;sig</kbd> or{' '}
                    <kbd className="tf-kbd">/cal</kbd> above.
                  </div>
                ) : (
                  snippets.map((snip) => (
                    <Row key={snip.trigger} title={snip.trigger} description={snip.body}>
                      <div className="flex items-center gap-2">
                        <SecondaryButton
                          onClick={() => {
                            setNewSnippetTrigger(snip.trigger);
                            setNewSnippetBody(snip.body);
                          }}
                        >
                          Edit
                        </SecondaryButton>
                        <button
                          type="button"
                          onClick={async () => {
                            const next = await window.typenflow.removeSnippet(snip.trigger);
                            setSnippets(next);
                          }}
                          className="rounded-lg px-2.5 py-1.5 text-xs font-medium transition"
                          style={{
                            background: 'var(--surface-subtle)',
                            color: 'var(--text-tertiary)',
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </Row>
                  ))
                )}
              </Card>
            </div>
          )}

          {tab === 'shortcuts' && (
            <div key="shortcuts" className="tf-animate-in mx-auto max-w-xl space-y-4">
              <PageHeader
                title="Shortcuts"
                subtitle="Keys are only intercepted while a suggestion, typo pill, or picker is visible."
              />

              <Card>
                {[
                  [
                    'Tab',
                    settings.tabAcceptsWholeLine
                      ? 'Accept whole suggestion or apply typo fix'
                      : 'Accept next word or apply typo fix',
                  ],
                  ['`', 'Accept whole suggestion'],
                  ['⇧ Tab', 'Accept whole suggestion'],
                  ['⌥ Tab', 'Request suggestion manually (Battery on-request mode)'],
                  ['1 – 5', 'Pick numbered word alternative or emoji'],
                  [':shortcode', 'Open emoji picker (e.g. :fire, :rocket)'],
                  ['↑ / ↓ / ↵', 'Navigate and insert emoji'],
                  ['Esc', 'Dismiss overlay'],
                ].map(([keys, desc]) => (
                  <Row key={keys} title={desc}>
                    <kbd className="tf-kbd">{keys}</kbd>
                  </Row>
                ))}
              </Card>
            </div>
          )}

          {tab === 'stats' && stats && (
            <div key="stats" className="tf-animate-in mx-auto max-w-xl pb-6">
              <PageHeader
                title="Stats"
                subtitle="What Typenflow wrote for you. Counted on this Mac — numbers only, never your words."
              />
              <StatsView stats={stats} />
            </div>
          )}

          {tab === 'diagnostics' && (
            <div key="diagnostics" className="tf-animate-in mx-auto max-w-xl pb-6">
              <div className="mb-5 flex items-end justify-between gap-4">
                <PageHeader
                  title="Diagnostics"
                  subtitle="How Typenflow is running on this Mac. Nothing you type is included."
                  noMargin
                />
                <SecondaryButton
                  onClick={() => {
                    void navigator.clipboard.writeText(JSON.stringify(diagnostics ?? {}, null, 2));
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? 'Copied ✓' : 'Copy report'}
                </SecondaryButton>
              </div>
              <DiagnosticsView
                status={status}
                stats={stats}
                diagnostics={diagnostics}
                onBattery={onBattery}
                screenContext={settings.screenContext}
                onFixAccessibility={() => setTab('onboarding')}
              />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function PageHeader({
  title,
  subtitle,
  noMargin = false,
}: {
  title: string;
  subtitle: string;
  noMargin?: boolean;
}) {
  return (
    <div className={noMargin ? '' : 'mb-5'}>
      <h1 className="text-[19px] font-semibold tracking-tight">{title}</h1>
      <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        {subtitle}
      </p>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="mb-2 ml-1 mt-6 text-[11px] font-semibold uppercase tracking-wider"
      style={{ color: 'var(--text-tertiary)' }}
    >
      {children}
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="tf-card">{children}</div>;
}

function StepBadge({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold"
      style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}
    >
      {children}
    </span>
  );
}

function Row({
  title,
  description,
  badge,
  children,
}: {
  title: string;
  description?: string;
  badge?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="tf-row flex items-center justify-between gap-4 px-5 py-3.5 last:border-b-0"
      style={{ borderBottom: '1px solid var(--border)' }}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          {badge && <StepBadge>{badge}</StepBadge>}
          <div className="truncate text-[13.5px] font-medium">{title}</div>
        </div>
        {description && (
          <div className="mt-0.5 truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
            {description}
          </div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label
      className="tf-row flex cursor-pointer items-center justify-between gap-4 px-5 py-3.5 last:border-b-0"
      style={{ borderBottom: '1px solid var(--border)' }}
    >
      <div>
        <div className="text-[13.5px] font-medium">{label}</div>
        <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
          {description}
        </div>
      </div>
      <span className="tf-switch">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="tf-switch-track" />
        <span className="tf-switch-knob" />
      </span>
    </label>
  );
}

function PrimaryButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  // type="submit" so it also submits the Add Term / Save Snippet forms it sits in.
  return (
    <button type="submit" onClick={onClick} className="tf-btn-primary">
      {children}
    </button>
  );
}

function SecondaryButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button type="button" onClick={onClick} className="tf-btn-secondary">
      {children}
    </button>
  );
}

function QuietButton({
  onClick,
  title,
  children,
}: {
  onClick: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button type="button" onClick={onClick} title={title} className="tf-btn-quiet">
      {children}
    </button>
  );
}

function ExternalIcon() {
  return (
    <svg
      className="h-[11px] w-[11px]"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 16L16 8M9.5 8H16v6.5" />
    </svg>
  );
}

/* ============================================================================
   Stats
   ============================================================================ */

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_NAMES_LONG = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
/** Average typing speed used to turn saved words into saved time. */
const TYPING_WPM = 50;
const WORDS_PER_PAGE = 250;

/** Same local-date key the events repo writes (YYYY-MM-DD). */
function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Rounds up to a tidy axis maximum: 231 -> 250, 48 -> 50, 0 -> 10. */
function niceMax(v: number): number {
  if (v <= 0) return 10;
  const pow = 10 ** Math.floor(Math.log10(v));
  return (Math.ceil((v / pow) * 2) / 2) * pow;
}

function formatSavedTime(words: number): string {
  const minutes = words / TYPING_WPM;
  if (minutes < 1) return 'Under a minute';
  if (minutes < 60) return `About ${Math.round(minutes)} min`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m ? `About ${h} h ${m} min` : `About ${h} h`;
}

function acceptanceLabel(shown: number, accepted: number): { big: string; small: string } {
  if (shown === 0) return { big: '—', small: 'no suggestions\nyet today' };
  const rate = Math.round((accepted / shown) * 100);
  if (rate > 0 && rate <= 50)
    return { big: `1 in ${Math.round(100 / rate)}`, small: 'suggestions\naccepted' };
  return { big: `${rate}%`, small: 'suggestions\naccepted' };
}

function StatsView({ stats }: { stats: StatsSummary }) {
  const now = new Date();
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i));
    const row = stats.last7Days.daily.find((r) => r.day === localDayKey(d));
    return { date: d, words: row?.wordsSaved ?? 0 };
  });
  const best = week.reduce((a, b) => (b.words > a.words ? b : a), week[0]);
  const ring = acceptanceLabel(stats.today.shown, stats.today.accepted);
  const ringPct = stats.today.shown ? (stats.today.accepted / stats.today.shown) * 100 : 0;
  const pages = stats.allTime.wordsSaved / WORDS_PER_PAGE;

  return (
    <>
      {/* Today */}
      <div className="tf-hero flex items-center justify-between gap-6 px-7 py-[26px]">
        <div className="min-w-0">
          <div
            className="text-[11px] font-semibold uppercase tracking-[0.08em]"
            style={{ color: 'var(--accent-text)' }}
          >
            Today · {DAY_NAMES_LONG[now.getDay()]}
          </div>
          <div
            className="mt-1.5 text-[64px] font-semibold leading-none tabular-nums"
            style={{ fontFamily: 'var(--font-display)', letterSpacing: '-0.045em' }}
          >
            {stats.today.wordsSaved.toLocaleString()}
          </div>
          <div className="mt-1.5 text-[13.5px]" style={{ color: 'var(--text-secondary)' }}>
            words written for you
          </div>
          <div
            className="mt-4 inline-flex items-center gap-[7px] rounded-full px-[11px] py-1.5 text-xs"
            style={{
              color: 'var(--text-secondary)',
              background: 'color-mix(in srgb, var(--surface) 70%, transparent)',
              border: '1px solid var(--border)',
            }}
          >
            <svg
              className="h-[13px] w-[13px]"
              style={{ color: 'var(--accent)' }}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
            <span>
              <b className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                {formatSavedTime(stats.today.wordsSaved)}
              </b>{' '}
              of typing you didn’t do
            </span>
          </div>
        </div>

        <div
          className="relative h-[132px] w-[132px] shrink-0"
          title={`Acceptance today: ${Math.round(ringPct)}%`}
        >
          <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
            <circle
              cx="60"
              cy="60"
              r="50"
              fill="none"
              strokeWidth="9"
              style={{ stroke: 'var(--surface-subtle)' }}
            />
            {ringPct > 0 && (
              <circle
                cx="60"
                cy="60"
                r="50"
                fill="none"
                strokeWidth="9"
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray={`${ringPct} 100`}
                className="tf-ring-fill"
                style={{ stroke: 'var(--accent)' }}
              />
            )}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <b className="text-xl font-semibold tracking-tight">{ring.big}</b>
            <span
              className="mt-0.5 whitespace-pre-line text-[10.5px] leading-[1.3]"
              style={{ color: 'var(--text-tertiary)' }}
            >
              {ring.small}
            </span>
          </div>
        </div>
      </div>

      {/* Week */}
      <div className="tf-card mt-4 px-5 pb-3 pt-[18px]">
        <div className="flex items-end justify-between gap-4">
          <div>
            <div className="text-[13.5px] font-semibold">This week</div>
            <div className="mt-[3px] text-xs" style={{ color: 'var(--text-secondary)' }}>
              <b className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                {stats.last7Days.wordsSaved.toLocaleString()}
              </b>{' '}
              words{' '}
              <span className="mx-1" style={{ color: 'var(--text-tertiary)' }}>
                ·
              </span>{' '}
              {stats.last7Days.acceptanceRate}% accepted
            </div>
          </div>
          {best.words > 0 && (
            <div className="text-xs tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
              Best day{' '}
              <b className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                {DAY_NAMES[best.date.getDay()]} · {best.words.toLocaleString()}
              </b>
            </div>
          )}
        </div>
        <WeekChart week={week} />
      </div>

      {/* Totals */}
      <div className="mt-4 grid grid-cols-3 gap-3">
        <StatTile
          label="All time"
          value={stats.allTime.wordsSaved.toLocaleString()}
          unit="words"
          note={
            pages >= 1
              ? `≈ ${Math.round(pages).toLocaleString()} pages of text`
              : 'less than a page so far'
          }
        />
        <StatTile
          label="Keystrokes skipped"
          value={stats.allTime.charsSaved.toLocaleString()}
          note="characters not typed"
        />
        <StatTile
          label="Response"
          value={stats.latency.sampleCount ? String(stats.latency.p50Ms) : '—'}
          unit={stats.latency.sampleCount ? 'ms' : undefined}
          note={
            stats.latency.sampleCount ? `typical · p95 ${stats.latency.p95Ms} ms` : 'no samples yet'
          }
        />
      </div>
    </>
  );
}

function WeekChart({ week }: { week: Array<{ date: Date; words: number }> }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const H = 168;
  const padL = 30;
  const padR = 12;
  const padT = 12;
  const padB = 26;
  const yMax = niceMax(Math.max(...week.map((d) => d.words)));
  const last = week.length - 1;
  const plotW = Math.max(1, width - padL - padR);
  const x = (i: number) => padL + (i * plotW) / last;
  const y = (v: number) => padT + (1 - v / yMax) * (H - padT - padB);
  const pts = week.map((d, i) => [x(i), y(d.words)] as const);
  const base = y(0);

  // Catmull-Rom -> cubic Bézier for a soft curve; clamp so the curve never dips under the baseline.
  let line = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < last; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1y = Math.min(base, p1[1] + (p2[1] - p0[1]) / 6);
    const c2y = Math.min(base, p2[1] - (p3[1] - p1[1]) / 6);
    line += ` C${p1[0] + (p2[0] - p0[0]) / 6},${c1y} ${p2[0] - (p3[0] - p1[0]) / 6},${c2y} ${p2[0]},${p2[1]}`;
  }
  const area = `${line} L${pts[last][0]},${base} L${pts[0][0]},${base} Z`;
  const slot = plotW / last;

  return (
    <div ref={hostRef} className="relative mt-2.5 h-[168px]" onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg
          viewBox={`0 0 ${width} ${H}`}
          className="block h-full w-full overflow-visible"
          role="img"
          aria-label={`Words written for you per day this week: ${week.map((d) => `${DAY_NAMES[d.date.getDay()]} ${d.words}`).join(', ')}`}
        >
          <defs>
            <linearGradient id="tf-week-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" style={{ stopColor: 'var(--accent)', stopOpacity: 0.28 }} />
              <stop offset="100%" style={{ stopColor: 'var(--accent)', stopOpacity: 0 }} />
            </linearGradient>
          </defs>
          {[0, yMax / 2, yMax].map((v) => (
            <g key={v}>
              <line
                x1={padL}
                x2={width - padR}
                y1={y(v)}
                y2={y(v)}
                strokeWidth={1}
                style={{ stroke: 'var(--border)' }}
              />
              <text
                x={padL - 8}
                y={y(v) + 3.5}
                textAnchor="end"
                fontSize={10}
                style={{ fill: 'var(--text-tertiary)' }}
              >
                {v.toLocaleString()}
              </text>
            </g>
          ))}
          <path d={area} fill="url(#tf-week-fill)" />
          <path
            d={line}
            fill="none"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ stroke: 'var(--accent)' }}
          />
          {week.map((d, i) => (
            <text
              key={i}
              x={x(i)}
              y={H - 6}
              textAnchor="middle"
              fontSize={11}
              fontWeight={i === last ? 600 : 400}
              style={{ fill: i === last ? 'var(--text-primary)' : 'var(--text-tertiary)' }}
            >
              {i === last ? 'Today' : DAY_NAMES[d.date.getDay()]}
            </text>
          ))}
          {hover !== null && (
            <line
              x1={pts[hover][0]}
              x2={pts[hover][0]}
              y1={padT}
              y2={base}
              strokeWidth={1}
              strokeDasharray="2 3"
              style={{ stroke: 'var(--border-strong)' }}
            />
          )}
          {[last, ...(hover !== null && hover !== last ? [hover] : [])].map((i) => (
            <circle
              key={i}
              cx={pts[i][0]}
              cy={pts[i][1]}
              r={4.5}
              strokeWidth={2}
              style={{ fill: 'var(--accent)', stroke: 'var(--surface)' }}
            />
          ))}
          {week.map((_, i) => (
            <rect
              key={i}
              x={x(i) - slot / 2}
              y={0}
              width={slot}
              height={H}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
            />
          ))}
        </svg>
      )}
      {hover !== null && (
        <div className="tf-tip" style={{ left: pts[hover][0], top: pts[hover][1] }}>
          {DAY_NAMES[week[hover].date.getDay()]} {week[hover].date.getDate()}{' '}
          {week[hover].date.toLocaleString('en', { month: 'short' })} ·{' '}
          <b className="font-semibold">{week[hover].words.toLocaleString()} words</b>
        </div>
      )}
    </div>
  );
}

function StatTile({
  label,
  value,
  unit,
  note,
}: {
  label: string;
  value: string;
  unit?: string;
  note: string;
}) {
  return (
    <div className="tf-card px-[18px] py-4">
      <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </div>
      <div
        className="mt-2 text-[22px] font-semibold tabular-nums"
        style={{ letterSpacing: '-0.025em' }}
      >
        {value}
        {unit && (
          <small
            className="ml-1 text-xs font-medium"
            style={{ color: 'var(--text-tertiary)', letterSpacing: 0 }}
          >
            {unit}
          </small>
        )}
      </div>
      <div className="mt-1 text-[11.5px] leading-snug" style={{ color: 'var(--text-tertiary)' }}>
        {note}
      </div>
    </div>
  );
}

/* ============================================================================
   Diagnostics
   ============================================================================ */

function DiagnosticsView({
  status,
  stats,
  diagnostics,
  onBattery,
  screenContext,
  onFixAccessibility,
}: {
  status: HelperStatus;
  stats: StatsSummary | null;
  diagnostics: Record<string, unknown> | null;
  onBattery: boolean;
  screenContext: boolean;
  onFixAccessibility: () => void;
}) {
  const issues: Array<{ text: string; action: string; run: () => void }> = [];
  if (!status.trusted) {
    issues.push({
      text: 'Accessibility is off, so suggestions can’t appear.',
      action: 'Fix it',
      run: onFixAccessibility,
    });
  }
  if (status.fm !== 'available') {
    issues.push({
      text: `Apple Intelligence: ${FM_LABEL[status.fm] ?? status.fm}.`,
      action: 'Open Settings',
      run: () => void window.typenflow.openAppleIntelligence(),
    });
  }
  if (!status.running) {
    issues.push({
      text: 'The helper process isn’t running.',
      action: 'Restart',
      run: () => void window.typenflow.relaunch(),
    });
  }
  const first = issues[0];
  const latency = stats?.latency;
  const electron = String(diagnostics?.electron ?? status.electronVersion ?? '—');
  const node = String(diagnostics?.node ?? '—');
  const quality = diagnostics?.quality as
    | {
        todayDrops?: Array<{ reason: string; count: number }>;
        ttft?: { p50Ms: number; p95Ms: number; sampleCount: number };
      }
    | undefined;
  const drops = quality?.todayDrops ?? [];
  const totalDrops = drops.reduce((sum, drop) => sum + drop.count, 0);
  const topDrop = [...drops].sort((a, b) => b.count - a.count)[0];
  const ttft = quality?.ttft;
  const promptVersion = String(diagnostics?.promptVersion ?? '—');
  const guardVersion = String(diagnostics?.guardVersion ?? '—');

  return (
    <>
      {/* Health summary */}
      <div className="tf-card flex items-center gap-3.5 px-5 py-[18px]">
        <div
          className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full"
          style={
            first
              ? { background: 'var(--accent-soft)', color: 'var(--accent-text)' }
              : { background: 'var(--success-soft)', color: 'var(--success)' }
          }
        >
          {first ? (
            <svg
              className="h-[18px] w-[18px]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7.5v5" />
              <path d="M12 16h.01" />
            </svg>
          ) : (
            <svg
              className="h-[18px] w-[18px]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[14.5px] font-semibold tracking-tight">
            {first
              ? `${issues.length} thing${issues.length === 1 ? '' : 's'} need${issues.length === 1 ? 's' : ''} attention`
              : 'Everything’s working'}
          </div>
          <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {first ? first.text : 'Permissions granted · on-device model ready'}
          </div>
        </div>
        {first && <PrimaryButton onClick={first.run}>{first.action}</PrimaryButton>}
      </div>

      <SectionLabel>Permissions</SectionLabel>
      <Card>
        <div className="tf-kv">
          <span style={{ color: 'var(--text-secondary)' }}>
            Accessibility
            <span className="mt-px block text-[11.5px]" style={{ color: 'var(--text-tertiary)' }}>
              Required · reads the field you type in
            </span>
          </span>
          {status.trusted ? (
            <span className="tf-status ok">Granted</span>
          ) : (
            <span className="flex items-center gap-2.5">
              <span className="tf-status off">Off</span>
              <SecondaryButton onClick={onFixAccessibility}>Fix</SecondaryButton>
            </span>
          )}
        </div>
        <div className="tf-kv">
          <span style={{ color: 'var(--text-secondary)' }}>
            Screen Recording
            <span className="mt-px block text-[11.5px]" style={{ color: 'var(--text-tertiary)' }}>
              Optional · on-screen context{screenContext ? '' : ' (turned off)'}
            </span>
          </span>
          {status.screenTrusted ? (
            <span className="tf-status ok">Granted</span>
          ) : (
            <span className="flex items-center gap-2.5">
              <span className="tf-status muted">Not granted</span>
              <SecondaryButton onClick={() => void window.typenflow.promptScreenRecording()}>
                Grant
              </SecondaryButton>
            </span>
          )}
        </div>
      </Card>

      <SectionLabel>Apple Intelligence</SectionLabel>
      <Card>
        <div className="tf-kv">
          <span style={{ color: 'var(--text-secondary)' }}>On-device model</span>
          <span className={`tf-status ${status.fm === 'available' ? 'ok' : 'off'}`}>
            {status.fm === 'available' ? 'Available' : (FM_LABEL[status.fm] ?? status.fm)}
          </span>
        </div>
        <div className="tf-kv">
          <span style={{ color: 'var(--text-secondary)' }}>Engine</span>
          <span>Apple Foundation Models</span>
        </div>
        <div className="tf-kv">
          <span style={{ color: 'var(--text-secondary)' }}>Helper process</span>
          <span className={`tf-status ${status.running ? 'ok' : 'off'}`}>
            {status.running ? 'Running' : 'Stopped'}
          </span>
        </div>
      </Card>

      <SectionLabel>Performance</SectionLabel>
      <Card>
        <div className="grid grid-cols-3">
          {[
            [
              'Typical response',
              latency?.sampleCount ? String(latency.p50Ms) : '—',
              latency?.sampleCount ? 'ms' : '',
              'p50',
            ],
            [
              'Slowest 5%',
              latency?.sampleCount ? String(latency.p95Ms) : '—',
              latency?.sampleCount ? 'ms' : '',
              'p95',
            ],
            ['Suggestions measured', (latency?.sampleCount ?? 0).toLocaleString(), '', 'samples'],
          ].map(([label, value, unit, note], i) => (
            <div
              key={label}
              className="px-5 py-4"
              style={i ? { borderLeft: '1px solid var(--border)' } : undefined}
            >
              <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                {label}
              </div>
              <div
                className="mt-1.5 text-[22px] font-semibold tabular-nums"
                style={{ letterSpacing: '-0.02em' }}
              >
                {value}
                {unit && (
                  <small
                    className="ml-[3px] text-xs font-medium"
                    style={{ color: 'var(--text-tertiary)', letterSpacing: 0 }}
                  >
                    {unit}
                  </small>
                )}
              </div>
              <div
                className="mt-0.5 text-[10.5px]"
                style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-tertiary)' }}
              >
                {note}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <SectionLabel>Suggestion quality</SectionLabel>
      <Card>
        <div className="tf-kv">
          <span style={{ color: 'var(--text-secondary)' }}>
            First word shown
            <span className="mt-px block text-[11.5px]" style={{ color: 'var(--text-tertiary)' }}>
              time to first painted word
            </span>
          </span>
          <span>
            {ttft?.sampleCount ? `${ttft.p50Ms} ms p50 · ${ttft.p95Ms} ms p95` : 'No data yet'}
          </span>
        </div>
        <div className="tf-kv">
          <span style={{ color: 'var(--text-secondary)' }}>
            Silent drops today
            <span className="mt-px block text-[11.5px]" style={{ color: 'var(--text-tertiary)' }}>
              {topDrop ? `mostly ${topDrop.reason}` : 'suggestions withheld on purpose'}
            </span>
          </span>
          <span className="tabular-nums">{totalDrops.toLocaleString()}</span>
        </div>
        <div className="tf-kv">
          <span style={{ color: 'var(--text-secondary)' }}>Prompt · guard</span>
          <span className="text-xs" style={{ fontFamily: 'var(--font-mono)' }}>
            {promptVersion} · {guardVersion}
          </span>
        </div>
      </Card>

      <SectionLabel>About</SectionLabel>
      <Card>
        {[
          ['Typenflow', status.appVersion ?? '—', true],
          ['macOS', status.macos || '—', true],
          ['Electron · Node', `${electron} · ${node}`, true],
          ['Power', onBattery ? 'On battery' : 'Plugged in', false],
        ].map(([label, value, mono]) => (
          <div key={String(label)} className="tf-kv">
            <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
            <span
              className={mono ? 'select-text text-xs' : ''}
              style={mono ? { fontFamily: 'var(--font-mono)' } : undefined}
            >
              {value}
            </span>
          </div>
        ))}
      </Card>

      {/* Raw report: for support only */}
      <details className="tf-raw tf-card mt-6">
        <summary className="flex items-center gap-2.5 px-5 py-[13px] text-[13px] font-medium">
          <svg
            className="tf-chev h-3 w-3"
            style={{ color: 'var(--text-tertiary)' }}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
          Raw report
          <span
            className="ml-auto text-[11.5px] font-normal"
            style={{ color: 'var(--text-tertiary)' }}
          >
            JSON for bug reports
          </span>
        </summary>
        <pre
          className="select-text overflow-x-auto px-5 pb-[18px] pt-1 text-[11.5px] leading-relaxed"
          style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}
        >
          {JSON.stringify(diagnostics ?? status, null, 2)}
        </pre>
      </details>
    </>
  );
}
