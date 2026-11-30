import type { Db } from '../db/database';
import { countChunks, getChunksWithSource, searchVectors } from '../db/catalog';
import type { RetrievedChunk } from '../../shared/types';
import { LIMITS } from '../../shared/constants';
import { cosineFromL2 } from './vector';

export async function retrieveChunks(input: {
  db: Db;
  libraryIds: string[];
  query: string;
  embed: (text: string) => Promise<number[]>;
  topK?: number;
  threshold?: number;
  candidateK?: number;
}): Promise<RetrievedChunk[]> {
  if (input.libraryIds.length === 0 || !input.query.trim()) return [];

  const vector = await input.embed(input.query);
  if (!vector || vector.length === 0) return [];

  const math = LIMITS;
  const topK = input.topK ?? math.TOP_K;
  const threshold = input.threshold ?? math.MIN_SIMILARITY;
  // Pull at least every chunk before library filtering; otherwise chunks from
  // unmounted libraries can crowd mounted ones out of a fixed global pool.
  const candidateK = input.candidateK ?? Math.max(math.CANDIDATE_K, countChunks(input.db));

  const candidates = searchVectors(input.db, vector, candidateK);
  if (candidates.length === 0) return [];

  const sources = getChunksWithSource(
    input.db,
    candidates.map((candidate) => candidate.chunkId)
  );
  const byId = new Map(sources.map((source) => [source.chunkId, source]));
  const allowed = new Set(input.libraryIds);

  const scored: RetrievedChunk[] = [];
  for (const candidate of candidates) {
    const source = byId.get(candidate.chunkId);
    if (!source || !allowed.has(source.libraryId)) continue;
    const similarity = cosineFromL2(candidate.distance);
    if (similarity < threshold) continue;
    scored.push({ ...source, similarity });
  }

  scored.sort((a, b) => b.similarity - a.similarity);

  const seen = new Set<string>();
  const deduped: RetrievedChunk[] = [];
  for (const chunk of scored) {
    const key = `${chunk.documentId}:${chunk.pageFrom}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(chunk);
    if (deduped.length >= topK) break;
  }

  return deduped;
}
