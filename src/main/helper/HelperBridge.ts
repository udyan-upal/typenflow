import { type ChildProcess, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import readline from 'node:readline';
import type { FoundationModelsAvailability, HelperCommand, HelperMessage } from './types';

export interface HelperStatus {
  running: boolean;
  trusted: boolean;
  screenTrusted: boolean;
  macos: string;
  fm: FoundationModelsAvailability;
  activeApp: { bundleId: string; name: string };
}

export class HelperBridge extends EventEmitter {
  private proc: ChildProcess | null = null;
  private restarts = 0;
  private stopping = false;

  public status: HelperStatus = {
    running: false,
    trusted: false,
    screenTrusted: false,
    macos: '',
    fm: 'unknown',
    activeApp: { bundleId: '', name: '' },
  };

  constructor(private readonly binaryPath: string) {
    super();
  }

  start(): void {
    if (this.proc) return;
    if (!fs.existsSync(this.binaryPath)) {
      console.error(`[HelperBridge] Binary not found at ${this.binaryPath}`);
      this.emit('error', new Error(`Helper binary missing: ${this.binaryPath}`));
      return;
    }

    this.stopping = false;
    const child = spawn(this.binaryPath, [], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc = child;
    this.status.running = true;

    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      if (!line.trim()) return;
      try {
        const msg = JSON.parse(line) as HelperMessage;
        this.handleMessage(msg);
      } catch {
        console.error('[HelperBridge] Invalid JSON line from helper');
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString().trim();
      if (text) console.error('[helper stderr]', text);
    });

    child.on('exit', (code, signal) => {
      this.proc = null;
      this.status.running = false;
      this.emit('status', this.status);

      if (!this.stopping && this.restarts < 3) {
        this.restarts += 1;
        console.warn(
          `[HelperBridge] Helper exited (code=${code}, signal=${signal}); restarting (${this.restarts}/3)...`,
        );
        setTimeout(() => this.start(), 500 * this.restarts);
      }
    });
  }

  send(cmd: HelperCommand): void {
    if (!this.proc?.stdin || this.proc.stdin.destroyed) return;
    this.proc.stdin.write(`${JSON.stringify(cmd)}\n`);
  }

  disarm(): void {
    this.send({
      c: 'state',
      tab: false,
      shiftTab: false,
      digits: 0,
      arrows: false,
      enter: false,
      esc: false,
    });
  }

  arm(opts: {
    tab?: boolean;
    shiftTab?: boolean;
    digits?: number;
    arrows?: boolean;
    enter?: boolean;
    esc?: boolean;
    trigger?: boolean;
  }): void {
    this.send({
      c: 'state',
      tab: opts.tab ?? false,
      shiftTab: opts.shiftTab ?? false,
      digits: opts.digits ?? 0,
      arrows: opts.arrows ?? false,
      enter: opts.enter ?? false,
      esc: opts.esc ?? false,
      trigger: opts.trigger,
    });
  }

  armSuggestion(digits: number = 0): void {
    this.arm({
      tab: true,
      shiftTab: true,
      digits,
      esc: true,
    });
  }

  stop(): void {
    this.stopping = true;
    this.send({ c: 'quit' });
    if (this.proc) {
      this.proc.kill();
      this.proc = null;
    }
    this.status.running = false;
  }

  private handleMessage(msg: HelperMessage): void {
    switch (msg.t) {
      case 'ready':
        this.restarts = 0;
        this.status.trusted = msg.trusted;
        this.status.screenTrusted = Boolean(msg.screenTrusted);
        this.status.macos = msg.macos;
        this.status.fm = msg.fm;
        this.emit('status', this.status);
        break;
      case 'perm':
        this.status.trusted = msg.trusted;
        if (typeof msg.screenTrusted === 'boolean') {
          this.status.screenTrusted = msg.screenTrusted;
        }
        this.emit('status', this.status);
        break;
      case 'app':
        this.status.activeApp = { bundleId: msg.bundleId, name: msg.name };
        this.emit('status', this.status);
        break;
      default:
        break;
    }
    this.emit('message', msg);
    this.emit(msg.t, msg);
  }
}
