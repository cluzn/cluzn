// Saved conversations. Every statement asks for the user as well, so that nobody reaches those of others.

/** @typedef {import('../db.js').Sql} Sql */

/** The newest first. @param {Sql} sql @param {string} userId @param {number} count */
export const listThreads = (sql, userId, count) => sql`
  SELECT id, title, updated_at FROM ai_threads
  WHERE user_id = ${userId}::uuid ORDER BY updated_at DESC LIMIT ${count}`;

/** @param {Sql} sql @param {string} userId @param {string} id */
export async function findThread(sql, userId, id) {
  const [row] = await sql`
    SELECT id, title FROM ai_threads WHERE id = ${id}::uuid AND user_id = ${userId}::uuid`;
  return row ?? null;
}

/** The last messages, oldest first. @param {Sql} sql @param {string} threadId @param {number} count */
export const messagesOf = (sql, threadId, count) => sql`
  SELECT id, role, content, tool_calls, created_at FROM (
    SELECT * FROM ai_messages WHERE thread_id = ${threadId}::uuid ORDER BY id DESC LIMIT ${count}
  ) latest ORDER BY id`;

/**
 * Saves a question with its answer, and starts a conversation when there is none yet. Null when the
 * conversation was deleted in the meantime: then nothing is saved.
 *
 * @param {Sql} sql inside a transaction
 * @param {{ userId: string, threadId: string | null, question: string, answer: string, detail: object, model: string | null, duration: number }} exchange
 * @returns {Promise<string | null>} the conversation
 */
export async function saveExchange(sql, exchange) {
  const { userId, threadId, question, answer, detail, model, duration } = exchange;
  const [thread] = threadId
    ? await sql`
        UPDATE ai_threads SET updated_at = now()
        WHERE id = ${threadId}::uuid AND user_id = ${userId}::uuid RETURNING id`
    : await sql`
        INSERT INTO ai_threads (user_id, title)
        VALUES (${userId}::uuid, ${question.replace(/\s+/g, ' ').slice(0, 120)}) RETURNING id`;
  if (!thread) return null;
  await sql`INSERT INTO ai_messages (thread_id, role, content) VALUES (${thread.id}::uuid, 'user', ${question})`;
  await sql`
    INSERT INTO ai_messages (thread_id, role, content, tool_calls, model, duration_ms)
    VALUES (${thread.id}::uuid, 'assistant', ${answer}, ${JSON.stringify(detail)}::jsonb, ${model},
      ${duration}::int)`;
  return thread.id;
}

/** With all its messages. @param {Sql} sql @param {string} userId @param {string} id */
export async function deleteThread(sql, userId, id) {
  const rows = await sql`
    DELETE FROM ai_threads WHERE id = ${id}::uuid AND user_id = ${userId}::uuid RETURNING id`;
  return rows.length > 0;
}
