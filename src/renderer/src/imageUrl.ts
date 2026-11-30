/** Screenshots live directly under <userData>/images; the protocol host is fixed. */
export function imageUrl(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? '';
  return `app-image://images/${encodeURIComponent(name)}`;
}
