import {
  AppKind,
  AppRule,
  AppRulesRepo,
  PASSWORD_MANAGER_BUNDLE_IDS,
} from '../db/repos/appRules';
import type { AppSettings } from '../db/repos/settings';
import type { HelperContext } from '../helper/types';

export interface AppDecision {
  allowed: boolean;
  kind: AppKind;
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

export class AppRulesService {
  constructor(private readonly repo: AppRulesRepo) {}

  recordSeen(bundleId: string, name: string): AppRule | null {
    if (!bundleId) return null;
    return this.repo.ensureSeen(bundleId, name, inferAppKind(bundleId));
  }

  evaluate(ctx: HelperContext, settings: AppSettings): AppDecision {
    const bundleId = ctx.bundleId;
    if (!bundleId) {
      return { allowed: true, kind: 'other' };
    }

    if (PASSWORD_MANAGER_BUNDLE_IDS.has(bundleId)) {
      return { allowed: false, kind: 'other', reason: 'password-manager' };
    }

    const rule = this.repo.get(bundleId);
    const kind = rule?.kind ?? inferAppKind(bundleId);
    const mode = rule?.mode ?? 'auto';

    if (mode === 'off') {
      return { allowed: false, kind, reason: 'app-disabled' };
    }
    if (mode === 'on') {
      return { allowed: true, kind };
    }

    // Code editors: respect global setting unless overridden per-app
    if (kind === 'code') {
      const effectiveMode = mode === 'chat_only' ? 'chat_only' : settings.codeEditors;
      if (effectiveMode === 'off') {
        return { allowed: false, kind, reason: 'code-editor-off' };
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
          ? { allowed: true, kind }
          : { allowed: false, kind, reason: 'code-editor-not-chat' };
      }
      return { allowed: true, kind };
    }

    // Terminals: agent_only by default (full agent-marker detection expanded in M4)
    if (kind === 'terminal') {
      if (!settings.terminalAgents && mode === 'agent_only') {
        return { allowed: false, kind, reason: 'terminal-off' };
      }
      if (mode === 'agent_only') {
        const tailLines = ctx.before.split('\n').slice(-40).join('\n');
        const hasAgentMarker =
          /Claude Code|╭─|│\s*>|codex|opencode|copilot/i.test(tailLines);
        return hasAgentMarker
          ? { allowed: true, kind }
          : { allowed: false, kind, reason: 'terminal-no-agent' };
      }
    }

    return { allowed: true, kind };
  }
}
