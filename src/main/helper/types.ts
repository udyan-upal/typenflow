export interface RectPayload {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FontPayload {
  size: number;
  family: string;
  color?: [number, number, number];
}

export interface TypoPayload {
  word: string;
  back: number;
  len: number;
  fix: string;
  trail: string;
  partial: boolean;
}

export type FoundationModelsAvailability =
  | 'available'
  | 'notEnabled'
  | 'notEligible'
  | 'notReady'
  | 'unsupportedOS'
  | 'unknown';

export interface HelperContext {
  t: 'ctx';
  seq: number;
  bundleId: string;
  windowTitle?: string;
  role: string;
  subrole: string;
  desc: string;
  elementId: number;
  before: string;
  after: string;
  selLen: number;
  caret: RectPayload;
  caretExact?: boolean;
  field?: RectPayload;
  font?: FontPayload;
  wordCompletions: string[];
  typo?: TypoPayload;
}

export type HelperMessage =
  | {
      t: 'ready';
      trusted: boolean;
      screenTrusted?: boolean;
      macos: string;
      fm: FoundationModelsAvailability;
    }
  | { t: 'perm'; trusted: boolean; screenTrusted?: boolean }
  | { t: 'screen'; bundleId: string; windowTitle: string; text: string }
  | {
      t: 'transcript';
      bundleId: string;
      windowTitle: string;
      elementId: number;
      text: string;
    }
  | { t: 'app'; bundleId: string; name: string; pid: number }
  | HelperContext
  | { t: 'noctx'; reason: string }
  | { t: 'typing'; code: number; cmd: boolean }
  | {
      t: 'key';
      k: 'tab' | 'shifttab' | 'grave' | 'digit' | 'up' | 'down' | 'enter' | 'esc' | 'trigger';
      n?: number;
    }
  | { t: 'mouse' }
  | { t: 'scroll' }
  | { t: 'focus' }
  | { t: 'inserted'; len: number }
  | { t: 'fm.delta'; id: string; text: string }
  | { t: 'fm.done'; id: string }
  | { t: 'fm.error'; id: string; msg: string }
  | { t: 'log'; m: string };

export type HelperCommand =
  | {
      c: 'state';
      tab?: boolean;
      shiftTab?: boolean;
      digits?: number;
      arrows?: boolean;
      enter?: boolean;
      esc?: boolean;
      trigger?: boolean;
    }
  | { c: 'insert'; text: string; back?: number }
  | { c: 'refresh' }
  | { c: 'prompt' }
  | { c: 'screen.prompt' }
  | { c: 'ignoreWords'; words: string[] }
  | { c: 'config'; spell?: boolean; screen?: boolean; transcript?: boolean }
  | {
      c: 'fm.generate';
      id: string;
      instructions: string;
      prompt: string;
      maxTokens: number;
      temperature: number;
    }
  | { c: 'fm.cancel'; id: string }
  | { c: 'fm.prewarm'; instructions?: string }
  | { c: 'quit' };
