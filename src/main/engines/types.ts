import type { AppKind } from '../db/repos/appRules';
import type { EngineId, SuggestionLength } from '../db/repos/settings';
import type { SuggestionContext } from '../context/build';

export type EngineStatus =
  | { state: 'ready' }
  | { state: 'needs-download' }
  | { state: 'starting' }
  | { state: 'unavailable'; reason: string };

export interface CompletionRequest {
  before: string;
  after: string;
  app: {
    bundleId: string;
    name: string;
    kind: AppKind;
    windowTitle?: string;
  };
  partialWord: string;
  length: SuggestionLength;
  personal: {
    vocab: string[];
    samples: string[];
    aboutMe?: string;
  };
  screenContext?: string;
  /** Budgeted, block-structured context assembled by `context/build.ts`. */
  context?: SuggestionContext;
}

export interface CompletionResult {
  text: string;
  alternatives?: string[];
  latencyMs: number;
  /** Time to the first streamed delta, when the engine can report it. */
  ttftMs?: number;
  engine: EngineId;
}

export interface CompletionEngine {
  readonly id: EngineId;
  status(): Promise<EngineStatus>;
  warmup(): Promise<void>;
  complete(
    req: CompletionRequest,
    signal: AbortSignal,
    onPartial?: (partialText: string) => void,
  ): Promise<CompletionResult>;
  /** Optional risk-gated second opinion (opt-in; may be absent). */
  verify?(req: CompletionRequest, candidate: string, signal: AbortSignal): Promise<boolean>;
  dispose(): Promise<void>;
}
