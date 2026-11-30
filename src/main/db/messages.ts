import { randomUUID } from 'node:crypto';
import type { Db } from './database';
import type { Citation, MessageRecord, MessageStatus, QuestionType } from '../../shared/types';

interface MessageRow {
  id: string;
  chat_id: string;
  role: 'user' | 'assistant';
  text: string | null;
  image_path: string | null;
  question_type: QuestionType | null;
  answer: string | null;
  analysis: string | null;
  citations_json: string | null;
  model: string | null;
  status: MessageStatus;
  created_at: number;
}

const toMessage = (row: MessageRow): MessageRecord => ({
  id: row.id,
  chatId: row.chat_id,
  role: row.role,
  text: row.text,
  imagePath: row.image_path,
  questionType: row.question_type,
  answer: row.answer,
  analysis: row.analysis,
  citations: row.citations_json ? (JSON.parse(row.citations_json) as Citation[]) : null,
  model: row.model,
  status: row.status,
  createdAt: row.created_at
});

export interface NewMessage {
  id?: string;
  chatId: string;
  role: 'user' | 'assistant';
  text?: string | null;
  imagePath?: string | null;
  questionType?: QuestionType | null;
  answer?: string | null;
  analysis?: string | null;
  citations?: Citation[] | null;
  model?: string | null;
  status?: MessageStatus;
  createdAt?: number;
}

export function insertMessage(db: Db, input: NewMessage): MessageRecord {
  const row: MessageRow = {
    id: input.id ?? randomUUID(),
    chat_id: input.chatId,
    role: input.role,
    text: input.text ?? null,
    image_path: input.imagePath ?? null,
    question_type: input.questionType ?? null,
    answer: input.answer ?? null,
    analysis: input.analysis ?? null,
    citations_json: input.citations ? JSON.stringify(input.citations) : null,
    model: input.model ?? null,
    status: input.status ?? 'ok',
    created_at: input.createdAt ?? Date.now()
  };
  db.raw
    .prepare(
      `INSERT INTO messages(id, chat_id, role, text, image_path, question_type, answer, analysis, citations_json, model, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      row.id,
      row.chat_id,
      row.role,
      row.text,
      row.image_path,
      row.question_type,
      row.answer,
      row.analysis,
      row.citations_json,
      row.model,
      row.status,
      row.created_at
    );
  return toMessage(row);
}

export function updateAssistantMessage(
  db: Db,
  id: string,
  patch: { answer: string | null; analysis: string; citations: Citation[]; status: MessageStatus; model: string }
): void {
  db.raw
    .prepare('UPDATE messages SET answer = ?, analysis = ?, citations_json = ?, status = ?, model = ? WHERE id = ?')
    .run(patch.answer, patch.analysis, JSON.stringify(patch.citations), patch.status, patch.model, id);
}

export function listMessages(db: Db, chatId: string): MessageRecord[] {
  const rows = db.raw
    .prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY created_at ASC')
    .all(chatId) as MessageRow[];
  return rows.map(toMessage);
}

export function searchMessages(db: Db, query: string, limit = 50): MessageRecord[] {
  const phrase = `"${query.replace(/"/g, '""')}"`;
  const rows = db.raw
    .prepare(
      `SELECT m.* FROM messages m
       JOIN messages_fts f ON f.rowid = m.rowid
       WHERE messages_fts MATCH ?
       ORDER BY rank
       LIMIT ?`
    )
    .all(phrase, limit) as MessageRow[];
  return rows.map(toMessage);
}
