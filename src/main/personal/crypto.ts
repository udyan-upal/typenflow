import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDataDir } from '../db';

const ALGO = 'aes-256-gcm';
const IV_LEN = 12;
const TAG_LEN = 16;

export interface SafeStorageLike {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(plainText: string): Promise<Buffer>;
  decryptStringAsync(encrypted: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>;
}

export class SampleCrypto {
  private key: Buffer | null = null;

  constructor(
    private readonly keyPath: string = path.join(getDataDir(), 'sample-key.bin'),
    private readonly safeStorage?: SafeStorageLike
  ) {}

  async init(): Promise<void> {
    if (this.key) return;

    const canEncrypt = this.safeStorage
      ? await this.safeStorage.isAsyncEncryptionAvailable()
      : false;

    if (fs.existsSync(this.keyPath)) {
      const raw = fs.readFileSync(this.keyPath);
      if (canEncrypt && this.safeStorage) {
        try {
          const { result, shouldReEncrypt } = await this.safeStorage.decryptStringAsync(raw);
          this.key = Buffer.from(result, 'hex');
          if (shouldReEncrypt) {
            const reEncrypted = await this.safeStorage.encryptStringAsync(result);
            fs.writeFileSync(this.keyPath, reEncrypted, { mode: 0o600 });
          }
          return;
        } catch {
          // Key was sealed by a different Keychain identity (e.g. dev Electron vs packaged app).
          // Fall through and generate a fresh key; old samples become unreadable.
        }
      } else if (raw.length === 32) {
        this.key = raw;
        return;
      }
    }

    const generated = crypto.randomBytes(32);
    fs.mkdirSync(path.dirname(this.keyPath), { recursive: true });
    if (canEncrypt && this.safeStorage) {
      const encrypted = await this.safeStorage.encryptStringAsync(generated.toString('hex'));
      fs.writeFileSync(this.keyPath, encrypted, { mode: 0o600 });
    } else {
      fs.writeFileSync(this.keyPath, generated, { mode: 0o600 });
    }

    this.key = generated;
  }

  private ensureKey(): Buffer {
    if (this.key) return this.key;

    if (fs.existsSync(this.keyPath)) {
      const raw = fs.readFileSync(this.keyPath);
      if (raw.length === 32) {
        this.key = raw;
        return this.key;
      }
      throw new Error('SampleCrypto key is encrypted; call init() before encrypt/decrypt.');
    }

    const generated = crypto.randomBytes(32);
    fs.mkdirSync(path.dirname(this.keyPath), { recursive: true });
    fs.writeFileSync(this.keyPath, generated, { mode: 0o600 });
    this.key = generated;
    return this.key;
  }

  encrypt(plaintext: string): Buffer {
    const key = this.ensureKey();
    const iv = crypto.randomBytes(IV_LEN);
    const cipher = crypto.createCipheriv(ALGO, key, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, ciphertext]);
  }

  decrypt(blob: Buffer | Uint8Array): string {
    const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
    if (buf.length < IV_LEN + TAG_LEN) {
      throw new Error('Invalid encrypted sample blob');
    }
    const key = this.ensureKey();
    const iv = buf.subarray(0, IV_LEN);
    const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN);
    const ciphertext = buf.subarray(IV_LEN + TAG_LEN);
    const decipher = crypto.createDecipheriv(ALGO, key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }
}
