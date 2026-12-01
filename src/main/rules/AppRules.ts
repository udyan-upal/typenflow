import {
  type AppKind,
  type AppRule,
  type AppRuleMode,
  type AppRulesRepo,
  PASSWORD_MANAGER_BUNDLE_IDS,
} from '../db/repos/appRules';
import type { AppSettings } from '../db/repos/settings';
import type { HelperContext } from '../helper/types';
import { scanInstalledApps } from './InstalledApps';
import { extractTerminalAgentPrompt } from './TerminalAgent';

export interface AppDecision {
  allowed: boolean;
  kind: AppKind;
  recordAllowed: boolean;
  /** When inside a terminal AI agent, pass only the active prompt line instead of full scrollback. */
  promptOverride?: string;
  reason?: string;
}

const MAIL_BUNDLES = new Set([
  'com.apple.mail',
  'com.microsoft.Outlook',
  'com.readdle.smartemail-Mac',
  'com.superhuman.Superhuman',
  'com.mimestream.Mimestream',
]);

const CHAT_BUNDLES = new Set([
  'com.apple.MobileSMS',
  'com.tinyspeck.slackmacgap',
  'com.hnc.Discord',
  'net.whatsapp.WhatsApp',
  'ru.keepcoder.Telegram',
  'com.facebook.archon',
]);

const BROWSER_BUNDLES = new Set([
  'com.apple.Safari',
  'com.google.Chrome',
  'com.google.Chrome.canary',
  'company.thebrowser.Browser',
  'company.thebrowser.dia',
  'com.brave.Browser',
  'com.microsoft.edgemac',
  'org.mozilla.firefox',
]);

const NOTES_BUNDLES = new Set([
  'com.apple.Notes',
  'md.obsidian',
  'notion.id',
  'com.apple.TextEdit',
  'com.apple.iWork.Pages',
  'net.shinyfrog.bear',
]);

const TERMINAL_BUNDLES = new Set([
  'com.apple.Terminal',
  'com.googlecode.iterm2',
  'com.mitchellh.ghostty',
  'dev.warp.Warp-Stable',
  'com.github.wez.wezterm',
  'net.kovidgoyal.kitty',
]);

const CODE_BUNDLES = new Set([
  'com.microsoft.VSCode',
  'com.todesktop.230313mzl4w4u92',
  'dev.zed.Zed',
  'com.jetbrains.intellij',
  'com.jetbrains.WebStorm',
  'com.jetbrains.pycharm',
  'com.apple.dt.Xcode',
]);

export function inferAppKind(bundleId: string): AppKind {
  if (MAIL_BUNDLES.has(bundleId)) return 'mail';
  if (CHAT_BUNDLES.has(bundleId)) return 'chat';
  if (BROWSER_BUNDLES.has(bundleId)) return 'browser';
  if (NOTES_BUNDLES.has(bundleId)) return 'notes';
  if (TERMINAL_BUNDLES.has(bundleId)) return 'terminal';
  if (CODE_BUNDLES.has(bundleId) || bundleId.startsWith('com.jetbrains.')) return 'code';
  return 'other';
}

export function defaultModeForBundle(bundleId: string, kind: AppKind): AppRuleMode {
  if (PASSWORD_MANAGER_BUNDLE_IDS.has(bundleId)) return 'off';
  if (kind === 'code') return 'off';
  if (kind === 'terminal') return 'agent_only';
  return 'auto';
}

export class AppRulesService {
  constructor(private readonly repo: AppRulesRepo) {}

  recordSeen(_bundleId: string, _name: string): void {
    // Only persist explicit user overrides in app_rules; Apps list reflects real installed apps.
  }

  listInstalledWithRules(forceRefresh = false): AppRule[] {
    const installed = scanInstalledApps(forceRefresh);
    const savedMap = new Map(this.repo.list().map((r) => [r.bundleId, r]));

    return installed.map((app) => {
      const saved = savedMap.get(app.bundleId);
      const kind = saved?.kind ?? inferAppKind(app.bundleId);
      const locked = PASSWORD_MANAGER_BUNDLE_IDS.has(app.bundleId);
      const mode: AppRuleMode = locked
        ? 'off'
        : (saved?.mode ?? defaultModeForBundle(app.bundleId, kind));

      return {
        bundleId: app.bundleId,
        name: app.name,
        mode,
        kind,
        record: locked ? false : (saved?.record ?? (kind !== 'code' && kind !== 'terminal')),
        locked,
        updatedAt: saved?.updatedAt ?? 0,
      };
    });
  }

  evaluate(ctx: HelperContext, settings: AppSettings): AppDecision {
    const bundleId = ctx.bundleId;
    if (!bundleId) {
      return { allowed: true, kind: 'other', recordAllowed: true };
    }

    if (PASSWORD_MANAGER_BUNDLE_IDS.has(bundleId)) {
      return { allowed: false, kind: 'other', recordAllowed: false, reason: 'password-manager' };
    }

    const saved = this.repo.get(bundleId);
    const kind = saved?.kind ?? inferAppKind(bundleId);
    const mode = saved?.mode ?? defaultModeForBundle(bundleId, kind);
    const recordAllowed = saved?.record ?? (kind !== 'code' && kind !== 'terminal');

    if (mode === 'off') {
      return { allowed: false, kind, recordAllowed: false, reason: 'app-disabled' };
    }
    if (mode === 'on') {
      return { allowed: true, kind, recordAllowed };
    }

    if (kind === 'code') {
      const effectiveMode = mode === 'chat_only' ? 'chat_only' : settings.codeEditors;
      if (effectiveMode === 'off') {
        return { allowed: false, kind, recordAllowed: false, reason: 'code-editor-off' };
      }
      if (effectiveMode === 'chat_only') {
        const descLower = (ctx.desc || '').toLowerCase();
        const looksLikeChat =
          descLower.includes('chat') ||
          descLower.includes('ask') ||
          descLower.includes('prompt') ||
          descLower.includes('composer') ||
          descLower.includes('copilot');
        return looksLikeChat
          ? { allowed: true, kind, recordAllowed: false }
          : { allowed: false, kind, recordAllowed: false, reason: 'code-editor-not-chat' };
      }
      return { allowed: true, kind, recordAllowed: false };
    }

    if (kind === 'terminal') {
      if (!settings.terminalAgents && mode === 'agent_only') {
        return { allowed: false, kind, recordAllowed: false, reason: 'terminal-off' };
      }
      if (mode === 'agent_only') {
        const agentCtx = extractTerminalAgentPrompt(ctx.before);
        return agentCtx.detected
          ? { allowed: true, kind, recordAllowed: false, promptOverride: agentCtx.promptText }
          : { allowed: false, kind, recordAllowed: false, reason: 'terminal-no-agent' };
      }
    }

    return { allowed: true, kind, recordAllowed };
  }
}
