import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/main/db', () => ({ getDataDir: () => os.tmpdir() }));

import { SampleCrypto, type SafeStorageLike } from '../src/main/personal/crypto';

describe('SampleCrypto', () => {
  it('regenerates the key when the stored key cannot be decrypted', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tnf-crypto-'));
    const keyPath = path.join(dir, 'sample-key.bin');
    fs.writeFileSync(keyPath, Buffer.from('sealed-by-another-keychain-identity'));

    const safeStorage: SafeStorageLike = {
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async (s) => Buffer.from(`enc:${s}`),
      decryptStringAsync: async () => {
        throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptStringAsync.');
      },
    };

    const c = new SampleCrypto(keyPath, safeStorage);
    await expect(c.init()).resolves.toBeUndefined();
    expect(c.decrypt(c.encrypt('hello'))).toBe('hello');
    expect(fs.readFileSync(keyPath, 'utf8').startsWith('enc:')).toBe(true);
  });
});
