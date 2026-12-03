export function normalize(vec: number[]): Float32Array {
  let sum = 0;
  for (const v of vec) sum += v * v;
  const len = Math.sqrt(sum) || 1;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i += 1) out[i] = vec[i] / len;
  return out;
}

export function toBlob(vec: Float32Array): Buffer {
  return Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength);
}

export function cosineFromL2(distance: number): number {
  const value = 1 - (distance * distance) / 2;
  return Math.max(-1, Math.min(1, value));
}
