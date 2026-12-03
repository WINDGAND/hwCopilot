import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSecretStore, type CryptoLike } from '../../src/main/secrets';

let dir: string;
let file: string;

const crypto: CryptoLike = {
  isEncryptionAvailable: () => true,
  encryptString: (plain) => Buffer.from(`enc:${plain}`),
  decryptString: (encrypted) => encrypted.toString().replace(/^enc:/, '')
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-sec-'));
  file = join(dir, 'secret.bin');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('secret store', () => {
  it('returns null when nothing is stored', () => {
    expect(createSecretStore(file, crypto).load()).toBeNull();
  });

  it('encrypts, saves and loads the key', () => {
    const store = createSecretStore(file, crypto);
    store.save('sk-123');
    expect(store.load()).toBe('sk-123');
  });

  it('throws when encryption is unavailable', () => {
    const store = createSecretStore(file, { ...crypto, isEncryptionAvailable: () => false });
    expect(() => store.save('sk-123')).toThrow('encryption unavailable');
  });

  it('clears the stored key', () => {
    const store = createSecretStore(file, crypto);
    store.save('sk-123');
    store.clear();
    expect(existsSync(file)).toBe(false);
    expect(store.load()).toBeNull();
  });
});
