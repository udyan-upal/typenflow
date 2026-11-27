export type EngineId = 'apple' | 'gemma-mlx';
export type SuggestionLength = 'short' | 'medium' | 'sentence';
export type CodeEditorMode = 'off' | 'chat_only' | 'everywhere';
export type AppRuleMode = 'auto' | 'on' | 'off' | 'chat_only' | 'agent_only';
export type GhostColorPreset = 'auto' | 'mist' | 'sky' | 'lavender' | 'bronze';
export type ThemeMode = 'system' | 'light' | 'dark';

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
  macos: string;
  fm: 'available' | 'notEnabled' | 'notEligible' | 'notReady' | 'unsupportedOS' | 'unknown';
  activeApp: { bundleId: string; name: string };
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

export interface StatsSummary {
  today: {
    shown: number;
    accepted: number;
    wordsSaved: number;
    charsSaved: number;
    avgLatencyMs: number;
  };
  allTime: {
    shown: number;
    accepted: number;
    wordsSaved: number;
    charsSaved: number;
  };
}

export interface TypenflowAPI {
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  getStatus: () => Promise<HelperStatus>;
  promptAccessibility: () => Promise<boolean>;
  openAppleIntelligence: () => Promise<boolean>;
  openAccessibility: () => Promise<boolean>;
  listApps: () => Promise<AppRule[]>;
  setAppMode: (bundleId: string, mode: AppRuleMode, name?: string) => Promise<AppRule[]>;
  getStats: () => Promise<StatsSummary>;
  getDiagnostics: () => Promise<Record<string, unknown>>;
  onStatusChanged: (cb: (status: HelperStatus) => void) => () => void;
  onNavigate: (cb: (view: string) => void) => () => void;
}

declare global {
  interface Window {
    typenflow: TypenflowAPI;
  }
}
