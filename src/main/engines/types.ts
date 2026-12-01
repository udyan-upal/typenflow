import type { AppKind } from '../db/repos/appRules';
import type { EngineId, SuggestionLength } from '../db/repos/settings';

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
}

export interface CompletionResult {
  text: string;
  alternatives?: string[];
  latencyMs: number;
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
  dispose(): Promise<void>;
}
