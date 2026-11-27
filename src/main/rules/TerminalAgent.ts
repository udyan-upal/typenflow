export interface TerminalAgentContext {
  detected: boolean;
  agent?: 'claude-code' | 'codex' | 'opencode' | 'copilot' | 'generic-tui';
  /** The active prompt line text only (without huge terminal scrollback). */
  promptText: string;
}

const AGENT_MARKERS: Array<{ agent: TerminalAgentContext['agent']; re: RegExp }> = [
  { agent: 'claude-code', re: /Claude Code|claude-code|╭─|╰─/i },
  { agent: 'codex', re: /\bcodex\b|OpenAI Codex/i },
  { agent: 'opencode', re: /\bopencode\b/i },
  { agent: 'copilot', re: /GitHub Copilot|copilot cli/i },
  { agent: 'generic-tui', re: /│\s*[>❯]\s|^[>❯]\s/m },
];

const PROMPT_PREFIX_RE = /^(?:│\s*)?(?:[❯>›]\s*)/;

/**
 * Inspects the last ~40 lines of a terminal buffer to detect AI coding agent TUIs
 * (including inside tmux/zellij) and extracts only the active user prompt line.
 */
export function extractTerminalAgentPrompt(before: string): TerminalAgentContext {
  const lines = before.split('\n');
  const tailLines = lines.slice(-40);
  const tailText = tailLines.join('\n');

  let detectedAgent: TerminalAgentContext['agent'] | undefined;
  for (const m of AGENT_MARKERS) {
    if (m.re.test(tailText)) {
      detectedAgent = m.agent;
      break;
    }
  }

  if (!detectedAgent) {
    return { detected: false, promptText: '' };
  }

  // Take the current (last) line and strip any TUI box/prompt prefix
  const currentLine = tailLines[tailLines.length - 1] ?? '';
  const stripped = currentLine.replace(PROMPT_PREFIX_RE, '').replace(/│\s*$/, '');

  return {
    detected: true,
    agent: detectedAgent,
    promptText: stripped,
  };
}
