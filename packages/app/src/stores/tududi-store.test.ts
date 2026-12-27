import type { TududiCache, TududiConfig, TududiTask } from '@cuewise/shared';
import * as storage from '@cuewise/storage';
import { tududiConfigFactory, tududiTaskFactory } from '@cuewise/test-utils/factories';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fakeTududiHost,
  json,
  wireFrom,
  wireTask,
} from '../tududi/__fixtures__/tududi-server.fixtures';
import { useTududiStore } from './tududi-store';

vi.mock('@cuewise/storage', () => ({
  getTududiConfig: vi.fn(),
  setTududiConfig: vi.fn(),
  getTududiCache: vi.fn(),
  setTududiCache: vi.fn(),
}));

const stored: { config: TududiConfig | null; cache: TududiCache | null } = {
  config: null,
  cache: null,
};
const task = tududiTaskFactory.build({ text: 'Write the brief' });
const store = () => useTududiStore.getState();

function seed(tasks: TududiTask[] = [task], fetchedAt = new Date().toISOString()) {
  stored.config = tududiConfigFactory.build();
  stored.cache = { tasks, fetchedAt, changedAt: null };
}

/** Serves `tasks`; a write answers from `onWrite`. */
function serving(tasks: TududiTask[], onWrite: () => Response | Promise<Response>) {
  return fakeTududiHost((_url, init) =>
    init.method === 'GET' ? json({ tasks: tasks.map(wireFrom) }) : onWrite()
  );
}
const offline = () => fakeTududiHost(() => Promise.reject(new TypeError('Failed to fetch')));

beforeEach(() => {
  stored.config = null;
  stored.cache = null;
  vi.mocked(storage.getTududiConfig).mockImplementation(async () => stored.config);
  vi.mocked(storage.getTududiCache).mockImplementation(async () => stored.cache);
  vi.mocked(storage.setTududiConfig).mockImplementation(async (config) => {
    stored.config = config;
    return { success: true };
  });
  vi.mocked(storage.setTududiCache).mockImplementation(async (cache) => {
    stored.cache = cache;
    return { success: true };
  });
  useTududiStore.setState(useTududiStore.getInitialState(), true);
});

describe('opening a tab', () => {
  it('shows cached tasks before the server answers', async () => {
    seed();
    let answer = (_: Response) => {};
    const host = fakeTududiHost(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    );

    const opened = store().initialize(host);

    await vi.waitFor(() => expect(host.fetch).toHaveBeenCalled());
    expect(store()).toMatchObject({ ready: true, tasks: [task], sync: { status: 'checking' } });
    answer(json({ tasks: [] }));
    await opened;
  });

  it('reads once when the last change is dated in the future', async () => {
    seed();
    stored.cache = {
      tasks: [task],
      fetchedAt: new Date().toISOString(),
      changedAt: '2999-01-01T00:00:00.000Z',
    };
    const host = serving([task], () => json({}));

    await store().initialize(host);

    expect(host.fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps the fresh list for the next tab', async () => {
    seed();
    const fresh = tududiTaskFactory.build();

    await store().initialize(serving([fresh], () => json({})));

    expect(stored.cache?.tasks.map(({ uid }) => uid)).toEqual([fresh.uid]);
  });

  it('keeps cached tasks when the server is unreachable', async () => {
    seed();

    await store().initialize(offline());

    expect(store()).toMatchObject({
      tasks: [task],
      sync: { status: 'failed', problem: 'unreachable' },
    });
  });

  it("drops yesterday's finished tasks from the cache", async () => {
    seed([task, tududiTaskFactory.build({ done: true })], '2026-01-01T09:00:00.000Z');

    await store().initialize(offline());

    expect(store().tasks).toEqual([task]);
  });

  it('asks the server nothing while switched off', async () => {
    seed();
    stored.config = tududiConfigFactory.build({ enabled: false });
    const host = offline();

    await store().initialize(host);

    expect(host.fetch).not.toHaveBeenCalled();
  });

  it('says so when the browser permission is gone', async () => {
    seed();
    const host = offline();
    host.hasAccess.mockResolvedValue(false);

    await store().initialize(host);

    expect(store().sync).toEqual({ status: 'failed', problem: 'no_access' });
    expect(host.fetch).not.toHaveBeenCalled();
  });
});

describe('changing tasks', () => {
  it('shows a tick at once and keeps it once saved', async () => {
    seed();
    const host = serving([task], () => json(wireTask(task.uid, { status: 2 })));
    await store().initialize(host);

    const saved = store().setDone(host, task.uid, true);

    expect(store().tasks[0].done).toBe(true);
    await saved;
    expect(stored.cache?.tasks[0].done).toBe(true);
    expect(store().saving.size).toBe(0);
  });

  it('undoes a tick that never arrived', async () => {
    seed();
    const host = offline();
    await store().initialize(host);

    await store().setDone(host, task.uid, true);

    expect(store()).toMatchObject({ tasks: [{ done: false }], unsaved: 'tick' });
  });

  it('never unticks a recurring task', async () => {
    const recurring = tududiTaskFactory.build({ recurring: true, done: true });
    seed([recurring]);
    const host = offline();
    await store().initialize(host);
    host.fetch.mockClear();

    await store().setDone(host, recurring.uid, false);

    expect(host.fetch).not.toHaveBeenCalled();
  });

  it('adds the task Tududi made', async () => {
    seed();
    const host = serving([task], () => json(wireTask('new', { name: 'Buy milk' }), 201));
    await store().initialize(host);

    expect(await store().addTask(host, ' Buy milk ')).toBe(true);

    expect(store().tasks.map(({ text }) => text)).toEqual(['Write the brief', 'Buy milk']);
  });

  it('reports a task that never arrived and adds nothing', async () => {
    seed();
    const host = offline();
    await store().initialize(host);

    expect(await store().addTask(host, 'Buy milk')).toBe(false);

    expect(store()).toMatchObject({ tasks: [task], unsaved: 'add' });
  });

  it('does not let a read sent before a tick undo it', async () => {
    seed();
    let isDone = false;
    let releaseRead = (_: Response) => {};
    const list = () => json({ tasks: [wireFrom({ ...task, done: isDone })] });
    const host = fakeTududiHost((_url, init) => {
      if (init.method === 'PATCH') {
        isDone = true;
        return json(wireTask(task.uid, { status: 2 }));
      }
      return list();
    });
    await store().initialize(host);
    const early = list();
    host.fetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseRead = resolve;
        })
    );
    const read = store().refresh(host);
    await vi.waitFor(() => expect(host.fetch).toHaveBeenCalledTimes(2));

    await store().setDone(host, task.uid, true);
    releaseRead(early);
    await read;

    expect(store().tasks[0].done).toBe(true);
  });
});

describe('the connection', () => {
  const ok = () => serving([task], () => json({}));

  it('saves only after the browser grants the address', async () => {
    const host = ok();
    host.requestAccess.mockResolvedValue(false);

    expect(await store().saveConnection(host, 'tududi.example.com', 'tt_k')).toBe('no_access');

    expect(stored.config).toBeNull();
  });

  it('starts switched on, reaching overdue tasks', async () => {
    expect(await store().saveConnection(ok(), 'tududi.example.com', 'tt_k')).toBe('saved');

    expect(stored.config).toEqual({
      baseUrl: 'https://tududi.example.com',
      apiKey: 'tt_k',
      enabled: true,
      todayScope: 'overdue',
    });
  });

  it('keeps the saved key when only the address path changes', async () => {
    seed();
    const host = ok();
    await store().initialize(host);

    await store().saveConnection(host, 'https://tududi.example.com/app', '');

    expect(stored.config?.apiKey).toBe('tt_test');
  });

  it('never sends the saved key to another server', async () => {
    seed();
    const host = ok();
    await store().initialize(host);
    host.fetch.mockClear();

    const result = await store().testConnection(host, 'https://other.example', '');

    expect(result).toEqual({ ok: false, problem: 'key_needed' });
    expect(host.fetch).not.toHaveBeenCalled();
  });

  it('tests without saving', async () => {
    expect(await store().testConnection(ok(), 'tududi.example.com', 'tt_k')).toEqual({
      ok: true,
      count: 1,
    });

    expect(stored.config).toBeNull();
  });

  it('switches on without waiting for the server', async () => {
    seed();
    stored.config = tududiConfigFactory.build({ enabled: false });
    const host = fakeTududiHost(() => new Promise(() => {}));
    await store().initialize(host);

    expect(await store().setEnabled(host, true)).toBe(true);
  });

  it('forgets the key, the tasks and the permission on removal', async () => {
    seed();
    const host = ok();
    await store().initialize(host);

    await store().removeConnection(host);

    expect(stored).toEqual({ config: null, cache: null });
    expect(host.releaseAccess).toHaveBeenCalledWith('https://tududi.example.com');
  });
});
