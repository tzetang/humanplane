import type { HttpFetch, TududiConfig, TududiTask, TududiTodayScope } from '@cuewise/shared';
import * as z from 'zod/mini';

const TIMEOUT_MS = 15_000;

/** Tududi's `Task.STATUS`. */
const STATUS = { DONE: 2, ARCHIVED: 3, CANCELLED: 5, PLANNED: 6 } as const;

export type TududiProblem =
  | 'unauthorized'
  | 'not_found'
  | 'rate_limited'
  | 'unreachable'
  | 'redirected'
  | 'not_tududi'
  | 'rejected'
  | 'server';

export class TududiError extends Error {
  constructor(readonly code: TududiProblem) {
    super(`Tududi request failed: ${code}`);
    this.name = 'TududiError';
  }
}

const wireTaskSchema = z.object({
  uid: z.string(),
  name: z.string(),
  original_name: z.nullish(z.string()),
  status: z.number(),
  due_date: z.nullish(z.string()),
  recurrence_type: z.nullish(z.string()),
  recurring_parent_id: z.nullish(z.number()),
  habit_mode: z.nullish(z.boolean()),
});
type WireTask = z.infer<typeof wireTaskSchema>;

const wireListSchema = z.array(wireTaskSchema);
const wireTodaySchema = z.object({
  tasks: wireListSchema,
  tasks_due_today: z.nullish(wireListSchema),
  tasks_overdue: z.nullish(wireListSchema),
  tasks_completed_today: z.nullish(wireListSchema),
});

function isRecurring(task: WireTask): boolean {
  const type = task.recurrence_type ?? 'none';
  const isInstance = typeof task.recurring_parent_id === 'number';
  return type !== 'none' && type !== '' && !isInstance;
}

function toTask(task: WireTask, scope: TududiTodayScope): TududiTask {
  const done = task.status === STATUS.DONE || task.status === STATUS.ARCHIVED;
  return {
    uid: task.uid,
    // Tududi may send a recurring task's name as "Daily", with the real one beside it.
    text: task.original_name ?? task.name,
    done,
    recurring: isRecurring(task),
    dueDate: task.due_date?.slice(0, 10) ?? null,
    scope,
    openStatus: done ? STATUS.PLANNED : task.status,
  };
}

function problemFor(response: Response): TududiProblem | null {
  if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
    return 'redirected';
  }
  if (response.ok) {
    return null;
  }
  switch (response.status) {
    case 401:
    case 403:
      return 'unauthorized';
    case 404:
      return 'not_found';
    case 429:
      return 'rate_limited';
    default:
      return response.status >= 500 ? 'server' : 'rejected';
  }
}

export interface TududiClient {
  /** Every task any scope shows, so changing the scope needs no request. */
  listToday: () => Promise<TududiTask[]>;
  setDone: (task: TududiTask, done: boolean) => Promise<void>;
  addTask: (text: string) => Promise<TududiTask>;
}

export function createTududiClient(
  { baseUrl, apiKey }: Pick<TududiConfig, 'baseUrl' | 'apiKey'>,
  httpFetch: HttpFetch
): TududiClient {
  async function request<T>(
    path: string,
    schema: z.ZodMiniType<T>,
    write?: { method: 'POST' | 'PATCH'; body: Record<string, unknown> }
  ): Promise<T> {
    let response: Response;
    try {
      response = await httpFetch(`${baseUrl}/api/v1${path}`, {
        method: write?.method ?? 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
          ...(write ? { 'Content-Type': 'application/json' } : {}),
        },
        body: write ? JSON.stringify(write.body) : undefined,
        // Tududi prefers a session cookie over the key, and then demands a CSRF token.
        credentials: 'omit',
        cache: 'no-store',
        // Followed, a redirected POST turns into a GET.
        redirect: 'manual',
        keepalive: write !== undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new TududiError('unreachable');
    }
    const problem = problemFor(response);
    if (problem !== null) {
      throw new TududiError(problem);
    }
    const body: unknown = await response.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      throw new TududiError('not_tududi');
    }
    return parsed.data;
  }

  return {
    async listToday() {
      const found = await request('/tasks?type=today&include_lists=true', wireTodaySchema);
      const lists: [WireTask[], TududiTodayScope][] = [
        [found.tasks, 'today'],
        [found.tasks_due_today ?? [], 'due'],
        [found.tasks_overdue ?? [], 'overdue'],
        [found.tasks_completed_today ?? [], 'today'],
      ];
      const byUid = new Map<string, TududiTask>();
      for (const [tasks, scope] of lists) {
        for (const task of tasks) {
          const hidden = task.habit_mode === true || task.status === STATUS.CANCELLED;
          if (!hidden && !byUid.has(task.uid)) {
            byUid.set(task.uid, toTask(task, scope));
          }
        }
      }
      return [...byUid.values()];
    },

    async setDone(task, done) {
      await request(`/task/${encodeURIComponent(task.uid)}`, wireTaskSchema, {
        method: 'PATCH',
        body: { status: done ? STATUS.DONE : task.openStatus },
      });
    },

    async addTask(text) {
      const added = await request('/task', wireTaskSchema, {
        method: 'POST',
        // Tududi's Today list leaves out tasks that are not started.
        body: { name: text, status: STATUS.PLANNED },
      });
      return toTask(added, 'today');
    },
  };
}
