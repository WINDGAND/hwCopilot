import { clipboard } from 'electron';

export function writeClipboard(text: string): void {
  clipboard.writeText(text);
}
