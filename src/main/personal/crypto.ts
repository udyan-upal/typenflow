import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDataDir } from '../db';

const ALGO = 'aes-256-gcm';
const IV_LEN = 12;
const TAG_LEN = 16;

/**
 * AES-256-GCM for writing samples. The key is a 32-byte file in the user's data dir
 * (mode 0600). It is deliberately not wrapped with Electron safeStorage: the Keychain
 * item that requires is bound to the code signature, so every re-signed build would
 * prompt for the login password.
 */
export class SampleCrypto {
  private key: Buffer | null = null;

  constructor(private readonly keyPath: string = path.join(getDataDir(), 'sample-key.bin')) {}

  private ensureKey(): Buffer {
    if (this.key) return this.key;

    if (fs.existsSync(this.keyPath)) {
      const raw = fs.readFileSync(this.keyPath);
      if (raw.length === 32) {
        this.key = raw;
        return this.key;
      }
      // Anything else is a legacy safeStorage-wrapped key we can no longer unwrap;
      // replace it. Samples encrypted with it become unreadable.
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
