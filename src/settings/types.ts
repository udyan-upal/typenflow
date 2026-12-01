export type EngineId = 'apple' | 'gemma-mlx';
export type SuggestionLength = 'short' | 'medium' | 'sentence';
export type CodeEditorMode = 'off' | 'chat_only' | 'everywhere';
export type AppRuleMode = 'auto' | 'on' | 'off' | 'chat_only' | 'agent_only';
export type GhostColorPreset = 'auto' | 'mist' | 'sky' | 'lavender' | 'bronze';
export type ThemeMode = 'system' | 'light' | 'dark';
export type VocabKind = 'word' | 'name' | 'phrase';

export interface AppSettings {
  engine: EngineId;
  enabled: boolean;
  length: SuggestionLength;
  ghostColor: GhostColorPreset;
  theme: ThemeMode;
  tabAcceptsWholeLine: boolean;
  debounceMs: number;
  typoFix: boolean;
  alternatives: boolean;
  emoji: boolean;
  learn: boolean;
  screenContext: boolean;
  chatContext: boolean;
  verifySuggestions: boolean;
  adaptivePrecision: boolean;
  retentionDays: number;
  codeEditors: CodeEditorMode;
  terminalAgents: boolean;
  battery: { onRequestOnly: boolean; shorter: boolean };
  launchAtLogin: boolean;
  gemmaIdleShutdownMin: number;
  onboardingDone: boolean;
  aboutMe: string;
}

export interface HelperStatus {
  running: boolean;
  trusted: boolean;
  screenTrusted?: boolean;
  macos: string;
  fm: 'available' | 'notEnabled' | 'notEligible' | 'notReady' | 'unsupportedOS' | 'unknown';
  activeApp: { bundleId: string; name: string };
  onBattery?: boolean;
  appVersion?: string;
  electronVersion?: string;
}

export interface AppRule {
  bundleId: string;
  name: string;
  mode: AppRuleMode;
  kind: string;
  record: boolean;
  locked?: boolean;
  updatedAt: number;
}

export interface VocabEntry {
  term: string;
  kind: VocabKind;
  count: number;
  lastSeen: number;
  pinned: boolean;
  blocked: boolean;
}

export interface PersonalizationData {
  sampleCount: number;
  vocab: VocabEntry[];
}

export interface Snippet {
  trigger: string;
  body: string;
}

export interface DailyStatRow {
  day: string;
  shown: number;
  accepted: number;
  wordsSaved: number;
  charsSaved: number;
  avgLatencyMs: number;
}

export interface StatsSummary {
  today: {
    shown: number;
    accepted: number;
    wordsSaved: number;
    charsSaved: number;
    avgLatencyMs: number;
  };
  last7Days: {
    shown: number;
    accepted: number;
    wordsSaved: number;
    charsSaved: number;
    acceptanceRate: number;
    daily: DailyStatRow[];
  };
  allTime: {
    shown: number;
    accepted: number;
    wordsSaved: number;
    charsSaved: number;
    acceptanceRate: number;
  };
  latency: {
    p50Ms: number;
    p95Ms: number;
    sampleCount: number;
  };
}

export interface TypenflowAPI {
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  getStatus: () => Promise<HelperStatus>;
  promptAccessibility: () => Promise<boolean>;
  promptScreenRecording: () => Promise<boolean>;
  openAppleIntelligence: () => Promise<boolean>;
  openAccessibility: () => Promise<boolean>;
  openScreenRecording: () => Promise<boolean>;
  relaunch: () => Promise<boolean>;
  resetAccessibility: () => Promise<boolean>;
  listApps: () => Promise<AppRule[]>;
  setAppMode: (bundleId: string, mode: AppRuleMode, name?: string) => Promise<AppRule[]>;
  getStats: () => Promise<StatsSummary>;
  getDiagnostics: () => Promise<Record<string, unknown>>;
  getPersonalization: () => Promise<PersonalizationData>;
  addVocab: (term: string, kind?: VocabKind) => Promise<PersonalizationData>;
  pinVocab: (term: string, pinned: boolean) => Promise<VocabEntry[]>;
  blockVocab: (term: string, blocked: boolean) => Promise<VocabEntry[]>;
  removeVocab: (term: string) => Promise<VocabEntry[]>;
  exportLearnedData: () => Promise<{ saved: boolean; path?: string }>;
  wipeLearnedData: () => Promise<PersonalizationData>;
  listSnippets: () => Promise<Snippet[]>;
  upsertSnippet: (trigger: string, body: string) => Promise<Snippet[]>;
  removeSnippet: (trigger: string) => Promise<Snippet[]>;
  getBatteryStatus: () => Promise<{ onBattery: boolean }>;
  onBatteryChanged: (cb: (payload: { onBattery: boolean }) => void) => () => void;
  onStatusChanged: (cb: (status: HelperStatus) => void) => () => void;
  onNavigate: (cb: (view: string) => void) => () => void;
}

declare global {
  interface Window {
    typenflow: TypenflowAPI;
  }
}
