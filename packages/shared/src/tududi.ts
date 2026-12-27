import * as z from 'zod/mini';
import { assertNoDrift } from './schemas/drift';

/** How far past Tududi's own Today list the widget reaches. */
export type TududiTodayScope = 'today' | 'due' | 'overdue';

/** Always device-local: it holds the API key, so it never enters `Settings`, which can sync. */
export interface TududiConfig {
  baseUrl: string;
  apiKey: string;
  enabled: boolean;
  todayScope: TududiTodayScope;
}

export interface TududiTask {
  uid: string;
  text: string;
  done: boolean;
  /** Ticking one moves it to its next date, so the tick can't be taken back. */
  recurring: boolean;
  dueDate: string | null; // YYYY-MM-DD in the Tududi user's timezone
  /** The narrowest scope that shows the task. */
  scope: TududiTodayScope;
  /** Tududi's numeric status while open, sent back when a tick is undone. */
  openStatus: number;
}

export interface TududiCache {
  tasks: TududiTask[];
  fetchedAt: string;
  /** When a tick or an added task last landed; a read sent before it is out of date. */
  changedAt: string | null;
}

export const DEFAULT_TUDUDI_SCOPE: TududiTodayScope = 'overdue';

const SCOPE_REACH: Record<TududiTodayScope, number> = { today: 0, due: 1, overdue: 2 };

export function tasksInScope(tasks: TududiTask[], scope: TududiTodayScope): TududiTask[] {
  return tasks.filter((task) => SCOPE_REACH[task.scope] <= SCOPE_REACH[scope]);
}

const todayScopeSchema = z.enum(['today', 'due', 'overdue']);

export const tududiConfigSchema = z.object({
  baseUrl: z.string(),
  apiKey: z.string(),
  enabled: z.boolean(),
  todayScope: todayScopeSchema,
});
assertNoDrift<z.infer<typeof tududiConfigSchema>, TududiConfig>();

export const tududiCacheSchema = z.object({
  tasks: z.array(
    z.object({
      uid: z.string(),
      text: z.string(),
      done: z.boolean(),
      recurring: z.boolean(),
      dueDate: z.nullable(z.string()),
      scope: todayScopeSchema,
      openStatus: z.number(),
    })
  ),
  fetchedAt: z.string(),
  changedAt: z.nullable(z.string()),
});
assertNoDrift<z.infer<typeof tududiCacheSchema>, TududiCache>();

/** The server's root address, or null when the text isn't one. A bare host gets `https://`. */
export function normalizeTududiUrl(input: string): string | null {
  const text = input.trim();
  if (text === '') {
    return null;
  }
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const isWeb = url.protocol === 'https:' || url.protocol === 'http:';
  if (!isWeb || url.username !== '' || url.password !== '') {
    return null;
  }
  const path = url.pathname.replace(/\/+$/, '').replace(/\/api(\/v1)?$/, '');
  return `${url.origin}${path}`;
}

/** Whether the API key would cross a network in plain text. */
export function sendsKeyUnencrypted(baseUrl: string): boolean {
  const { protocol, hostname } = new URL(baseUrl);
  const isThisMachine = hostname === 'localhost' || hostname === '[::1]' || /^127\./.test(hostname);
  return protocol === 'http:' && !isThisMachine;
}
