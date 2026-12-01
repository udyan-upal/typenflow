import type { HelperBridge } from '../helper/HelperBridge';
import type { HelperMessage } from '../helper/types';
import {
  buildAppleInstructions,
  buildAppleUserPrompt,
  buildVerifyPrompt,
  effectiveWordBudget,
  maxTokensForWords,
  temperatureForKind,
} from './prompts';
import type { CompletionEngine, CompletionRequest, CompletionResult, EngineStatus } from './types';

const VERIFY_INSTRUCTIONS =
  'You are a strict reviewer for an autocomplete engine. You answer only YES or NO.';

export class AppleEngine implements CompletionEngine {
  readonly id = 'apple' as const;
  private reqCounter = 0;

  constructor(private readonly helper: HelperBridge) {}

  async status(): Promise<EngineStatus> {
    const fm = this.helper.status.fm;
    if (fm === 'available') return { state: 'ready' };
    return { state: 'unavailable', reason: fm };
  }

  async warmup(): Promise<void> {
    if (this.helper.status.fm !== 'available') return;
    this.helper.send({ c: 'fm.prewarm', instructions: buildAppleInstructions() });
  }

  async complete(
    req: CompletionRequest,
    signal: AbortSignal,
    onPartial?: (partialText: string) => void,
  ): Promise<CompletionResult> {
    const words = effectiveWordBudget(req.length, req.app.kind);
    const result = await this.generate(
      {
        instructions: buildAppleInstructions(),
        prompt: buildAppleUserPrompt(req),
        maxTokens: maxTokensForWords(words),
        temperature: temperatureForKind(req.app.kind),
      },
      signal,
      onPartial,
    );
    return { ...result, engine: 'apple' };
  }

  /** Risk-gated second opinion. Returns false on anything other than a clear YES. */
  async verify(req: CompletionRequest, candidate: string, signal: AbortSignal): Promise<boolean> {
    const result = await this.generate(
      {
        instructions: VERIFY_INSTRUCTIONS,
        prompt: buildVerifyPrompt(req, candidate),
        maxTokens: 4,
        temperature: 0,
      },
      signal,
    );
    return /^\s*(yes|y)\b/i.test(result.text);
  }

  private generate(
    args: { instructions: string; prompt: string; maxTokens: number; temperature: number },
    signal: AbortSignal,
    onPartial?: (partialText: string) => void,
  ): Promise<{ text: string; latencyMs: number; ttftMs?: number }> {
    const startedAt = Date.now();
    const id = `apple_${++this.reqCounter}`;

    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error('Aborted'));
        return;
      }

      let accumulated = '';
      let settled = false;
      let firstDeltaAt: number | null = null;

      const cleanup = () => {
        this.helper.off('message', onMsg);
        signal.removeEventListener('abort', onAbort);
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        this.helper.send({ c: 'fm.cancel', id });
        reject(new Error('Aborted'));
      };

      const onMsg = (msg: HelperMessage) => {
        if (settled) return;
        if (msg.t === 'fm.delta' && msg.id === id) {
          if (firstDeltaAt === null) firstDeltaAt = Date.now();
          accumulated += msg.text;
          if (onPartial) onPartial(accumulated);
          return;
        }
        if (msg.t === 'fm.done' && msg.id === id) {
          settled = true;
          cleanup();
          resolve({
            text: accumulated,
            latencyMs: Date.now() - startedAt,
            ttftMs: firstDeltaAt === null ? undefined : firstDeltaAt - startedAt,
          });
          return;
        }
        if (msg.t === 'fm.error' && msg.id === id) {
          settled = true;
          cleanup();
          reject(new Error(msg.msg));
        }
      };

      signal.addEventListener('abort', onAbort, { once: true });
      this.helper.on('message', onMsg);

      this.helper.send({
        c: 'fm.generate',
        id,
        instructions: args.instructions,
        prompt: args.prompt,
        maxTokens: args.maxTokens,
        temperature: args.temperature,
      });
    });
  }

  async dispose(): Promise<void> {
    // Session lives in the helper process
  }
}
