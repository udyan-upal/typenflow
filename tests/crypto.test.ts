import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/main/db', () => ({ getDataDir: () => os.tmpdir() }));

import { SampleCrypto } from '../src/main/personal/crypto';

const tmpKeyPath = () =>
  path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tnf-crypto-')), 'sample-key.bin');

describe('SampleCrypto', () => {
  it('creates a 32-byte key file and round-trips text', () => {
    const keyPath = tmpKeyPath();
    const c = new SampleCrypto(keyPath);
    expect(c.decrypt(c.encrypt('hello'))).toBe('hello');
    expect(fs.readFileSync(keyPath).length).toBe(32);
    expect(fs.statSync(keyPath).mode & 0o777).toBe(0o600);
  });

  it('reuses an existing key across instances', () => {
    const keyPath = tmpKeyPath();
    const blob = new SampleCrypto(keyPath).encrypt('persisted');
    expect(new SampleCrypto(keyPath).decrypt(blob)).toBe('persisted');
  });

  it('replaces a legacy safeStorage-wrapped key instead of throwing', () => {
    const keyPath = tmpKeyPath();
    fs.writeFileSync(keyPath, Buffer.from('v10-legacy-keychain-wrapped-key-material-not-32-bytes'));
    const c = new SampleCrypto(keyPath);
    expect(c.decrypt(c.encrypt('fresh'))).toBe('fresh');
    expect(fs.readFileSync(keyPath).length).toBe(32);
  });
});
