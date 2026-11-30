import { randomUUID } from 'node:crypto';
import type { Db } from './database';
import type { ChatRecord, LibraryRecord } from '../../shared/types';

interface ChatRow { id: string; title: string | null; created_at: number; updated_at: number }

const toChat = (row: ChatRow): ChatRecord => ({
  id: row.id,
  title: row.title,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

export function createChat(db: Db, libraryIds: string[]): ChatRecord {
  const now = Date.now();
  const row: ChatRow = { id: randomUUID(), title: null, created_at: now, updated_at: now };
  const tx = db.raw.transaction(() => {
    db.raw
      .prepare('INSERT INTO chats(id, title, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(row.id, row.title, row.created_at, row.updated_at);
    const link = db.raw.prepare('INSERT INTO chat_libraries(chat_id, library_id) VALUES (?, ?)');
    for (const libraryId of libraryIds) link.run(row.id, libraryId);
  });
  tx();
  return toChat(row);
}

export function getChat(db: Db, id: string): ChatRecord | null {
  const row = db.raw.prepare('SELECT * FROM chats WHERE id = ?').get(id) as ChatRow | undefined;
  return row ? toChat(row) : null;
}

export function listChats(db: Db): ChatRecord[] {
  const rows = db.raw.prepare('SELECT * FROM chats ORDER BY updated_at DESC').all() as ChatRow[];
  return rows.map(toChat);
}

export function getChatLibraries(db: Db, chatId: string): LibraryRecord[] {
  const rows = db.raw
    .prepare(
      `SELECT l.id, l.name, l.created_at FROM libraries l
       JOIN chat_libraries cl ON cl.library_id = l.id
       WHERE cl.chat_id = ? ORDER BY l.created_at ASC`
    )
    .all(chatId) as Array<{ id: string; name: string; created_at: number }>;
  return rows.map((row) => ({ id: row.id, name: row.name, createdAt: row.created_at }));
}

export function setChatLibraries(db: Db, chatId: string, libraryIds: string[]): void {
  const tx = db.raw.transaction(() => {
    db.raw.prepare('DELETE FROM chat_libraries WHERE chat_id = ?').run(chatId);
    const link = db.raw.prepare('INSERT INTO chat_libraries(chat_id, library_id) VALUES (?, ?)');
    for (const libraryId of libraryIds) link.run(chatId, libraryId);
    touchChat(db, chatId);
  });
  tx();
}

export function renameChat(db: Db, id: string, title: string): void {
  db.raw.prepare('UPDATE chats SET title = ?, updated_at = ? WHERE id = ?').run(title, Date.now(), id);
}

export function touchChat(db: Db, id: string): void {
  db.raw.prepare('UPDATE chats SET updated_at = ? WHERE id = ?').run(Date.now(), id);
}

export function deleteChat(db: Db, id: string): void {
  db.raw.prepare('DELETE FROM chats WHERE id = ?').run(id);
}
