import type { HelperBridge } from '../helper/HelperBridge';
import type { HelperMessage } from '../helper/types';
import {
  buildAppleInstructions,
  buildAppleUserPrompt,
  maxTokensForLength,
} from './prompts';
import type {
  CompletionEngine,
  CompletionRequest,
  CompletionResult,
  EngineStatus,
} from './types';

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
    this.helper.send({
      c: 'fm.prewarm',
      instructions: buildAppleInstructions('medium'),
    });
  }

  async complete(
    req: CompletionRequest,
    signal: AbortSignal,
    onPartial?: (partialText: string) => void
  ): Promise<CompletionResult> {
    const startedAt = Date.now();
    const id = `apple_${++this.reqCounter}`;

    return new Promise<CompletionResult>((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error('Aborted'));
        return;
      }

      let accumulated = '';
      let settled = false;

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
          accumulated += msg.text;
          if (onPartial) {
            onPartial(accumulated);
          }
          return;
        }
        if (msg.t === 'fm.done' && msg.id === id) {
          settled = true;
          cleanup();
          resolve({
            text: accumulated,
            latencyMs: Date.now() - startedAt,
            engine: 'apple',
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
        instructions: buildAppleInstructions(req.length),
        prompt: buildAppleUserPrompt(req),
        maxTokens: maxTokensForLength(req.length),
        temperature: 0.2,
      });
    });
  }

  async dispose(): Promise<void> {
    // Session lives in the helper process
  }
}
