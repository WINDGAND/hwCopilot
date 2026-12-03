import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface CryptoLike {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export interface SecretStore {
  save(apiKey: string): void;
  load(): string | null;
  clear(): void;
}

export function createSecretStore(file: string, crypto: CryptoLike): SecretStore {
  return {
    save(apiKey: string): void {
      if (!crypto.isEncryptionAvailable()) throw new Error('encryption unavailable');
      mkdirSync(dirname(file), { recursive: true });
      const encrypted = crypto.encryptString(apiKey);
      writeFileSync(file, encrypted.toString('base64'), 'utf8');
    },
    load(): string | null {
      if (!existsSync(file)) return null;
      try {
        return crypto.decryptString(Buffer.from(readFileSync(file, 'utf8'), 'base64'));
      } catch {
        return null;
      }
    },
    clear(): void {
      if (existsSync(file)) rmSync(file);
    }
  };
}
