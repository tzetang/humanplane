import type { TududiTask } from '@cuewise/shared';
import { vi } from 'vitest';
import type { TududiHost } from '../tududi-host';

export function wireTask(uid: string, over: Record<string, unknown> = {}) {
  return { uid, name: `Task ${uid}`, status: 6, due_date: null, recurrence_type: 'none', ...over };
}

export function wireFrom(task: TududiTask) {
  return wireTask(task.uid, { name: task.text, status: task.done ? 2 : task.openStatus });
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

/** Answers each request from `reply`, keeping what was sent for the test to read. */
export function fakeTududiHost(
  reply: (url: string, init: RequestInit) => Response | Promise<Response>
) {
  return {
    fetch: vi.fn(async (url, init) => reply(String(url), init ?? {})),
    requestAccess: vi.fn(async () => true),
    hasAccess: vi.fn(async () => true),
    releaseAccess: vi.fn(async () => undefined),
  } satisfies TududiHost;
}
