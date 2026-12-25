/** The last answer of the assistant. Null when it never gave one. @param {import('../db.js').Sql} sql */
export async function lastAnswer(sql) {
  const [row] = await sql`
    SELECT model, created_at FROM ai_messages WHERE role = 'assistant' ORDER BY id DESC LIMIT 1`;
  return row ?? null;
}
