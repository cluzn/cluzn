// Ask Cluzn: questions with an answer that arrives in pieces, and the saved conversations of a user.
import { z } from 'zod';
import { think } from '../ai/agent.js';
import { eventStream } from '../ai/events.js';
import { GatewayError } from '../ai/gateway.js';
import { HttpError } from '../errors.js';
import {
  deleteThread,
  findThread,
  listThreads,
  messagesOf,
  saveExchange,
} from '../repo/threads.js';
import { createContext } from '../tools/shared.js';

/** Vercel ends a function after 300 seconds. The visitor should hear about it before. */
const LONGEST = 270_000;
/** Questions and answers from before that the model gets to read again. */
const REMEMBERED = 2;
const MOST_THREADS = 50;
const MOST_MESSAGES = 200;

const OFFLINE = new HttpError(503, 'ai_offline', 'Ask Cluzn is offline right now.');
const STARTING = new HttpError(
  503,
  'ai_starting',
  'Ask Cluzn is starting up. Try again in two minutes.',
  { 'retry-after': '60' },
);

/** @type {Record<GatewayError['code'], string>} */
const TROUBLE = {
  offline: 'Ask Cluzn went offline while it was answering.',
  yours: 'Your last questions are still being answered. Wait for one of them, then ask again.',
  busy: 'Too many questions are waiting right now. Try again in a few minutes.',
  timeout: 'This answer took too long. Ask something smaller.',
  broken: 'The answer broke off. Please ask again.',
};

const askBody = z.strictObject({
  question: z.string().trim().min(1).max(2_000),
  threadId: z.uuid().optional(),
  // Visitors have nothing saved, so their page sends along what was said just now.
  before: z
    .array(z.strictObject({ question: z.string().max(2_000), answer: z.string().max(4_000) }))
    .max(REMEMBERED)
    .default([]),
});
const threadParams = z.strictObject({ id: z.uuid() });
const noThread = () => new HttpError(404, 'thread_not_found', 'This conversation does not exist.');

/** @param {any[]} rows @returns {import('../ai/agent.js').Exchange[]} */
const toExchanges = (rows) =>
  rows.flatMap((row, i) =>
    row.role === 'assistant' && rows[i - 1]?.role === 'user'
      ? [{ question: rows[i - 1].content, answer: row.content }]
      : [],
  );

/**
 * @param {ReturnType<typeof import('../guard.js').createGuard>} route
 * @param {import('../create-app.js').Services} services
 */
export function addAiRoutes(route, services) {
  const { db, gateway } = services;

  route(
    'POST',
    '/api/ai/ask',
    { limit: 'ai', session: 'optional', body: askBody },
    async ({ request, session, visitor, body, requestId, limitMore }) => {
      const { question, threadId = null } = body;
      const health = gateway ? await gateway.health() : null;
      if (!gateway || !health || health.state === 'offline') throw OFFLINE;
      if (health.state === 'starting') throw STARTING;
      if (threadId && !(session && (await findThread(db.sql, session.userId, threadId)))) {
        throw noThread();
      }
      // Counted last, so that a day is not used up while nobody is there to answer.
      await limitMore('aiDay');
      const before = threadId
        ? toExchanges(await messagesOf(db.sql, threadId, REMEMBERED * 2))
        : body.before;

      return eventStream(async function* (gone) {
        const start = performance.now();
        const limit = AbortSignal.timeout(LONGEST);
        const signal = AbortSignal.any([gone, limit]);
        /** @type {Pick<typeof gateway, 'chat'>} */
        const named = { chat: (round, until) => gateway.chat({ ...round, visitor }, until) };
        const context = createContext(
          services,
          /** @type {`0x${string}` | null} */ (session?.wallet ?? null),
        );
        /** @type {import('../ai/agent.js').Step[]} */
        const steps = [];
        try {
          for await (const event of think({
            question,
            before,
            context,
            gateway: named,
            signal,
          })) {
            if (event.type === 'step') steps.push(event.step);
            if (event.type !== 'done') {
              yield event;
              continue;
            }
            const { answer } = event;
            let saved = null;
            if (session) {
              saved = await db
                .tx((sql) =>
                  saveExchange(sql, {
                    userId: session.userId,
                    threadId,
                    question,
                    answer: answer.text,
                    detail: { kind: answer.kind, links: answer.links, steps },
                    model: health.model,
                    duration: Math.round(performance.now() - start),
                  }),
                )
                .catch(() => {
                  // The answer is there and can be read. Only the copy is missing.
                  console.warn(`An answer could not be saved (${requestId}).`);
                  return null;
                });
            }
            yield { type: 'done', answer, threadId: saved, saved: saved !== null };
          }
        } catch (error) {
          if (gone.aborted) return;
          const code = limit.aborted
            ? 'timeout'
            : error instanceof GatewayError
              ? error.code
              : 'broken';
          if (!(error instanceof GatewayError) && !limit.aborted) {
            console.error({ requestId, error });
          }
          yield { type: 'error', code: `ai_${code}`, message: TROUBLE[code], requestId };
        }
      }, request.signal);
    },
  );

  route('GET', '/api/ai/threads', { limit: 'read', session: 'required' }, async ({ session }) => ({
    threads: (await listThreads(db.sql, session?.userId ?? '', MOST_THREADS)).map((row) => ({
      id: row.id,
      title: row.title,
      updatedAt: row.updated_at,
    })),
  }));

  route(
    'GET',
    '/api/ai/threads/:id',
    { limit: 'read', session: 'required', params: threadParams },
    async ({ session, params }) => {
      const thread = await findThread(db.sql, session?.userId ?? '', params.id);
      if (!thread) throw noThread();
      const rows = await messagesOf(db.sql, thread.id, MOST_MESSAGES);
      return {
        id: thread.id,
        title: thread.title,
        messages: rows.map((row) => ({
          role: row.role,
          text: row.content,
          detail: row.tool_calls,
          time: row.created_at,
        })),
      };
    },
  );

  route(
    'DELETE',
    '/api/ai/threads/:id',
    { limit: 'write', session: 'required', params: threadParams },
    async ({ session, params }) => {
      if (!(await deleteThread(db.sql, session?.userId ?? '', params.id))) throw noThread();
      return { deleted: true };
    },
  );
}
