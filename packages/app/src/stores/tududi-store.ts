import {
  assertPersisted,
  DEFAULT_TUDUDI_SCOPE,
  isToday,
  logger,
  normalizeTududiUrl,
  STORAGE_KEYS,
  type TududiCache,
  type TududiConfig,
  type TududiTask,
  type TududiTodayScope,
} from '@cuewise/shared';
import { getTududiCache, getTududiConfig, setTududiCache, setTududiConfig } from '@cuewise/storage';
import { create } from 'zustand';
import {
  createTududiClient,
  type TududiClient,
  TududiError,
  type TududiProblem,
} from '../tududi/tududi-client';
import type { TududiHost } from '../tududi/tududi-host';
import { createStorageObserver, sameEntities } from './storage-changes';

/** `no_access`: the browser's permission for the server was refused or taken back. */
export type TududiFault = TududiProblem | 'no_access';
export type TududiSync =
  | { status: 'checking' }
  | { status: 'synced' }
  | { status: 'failed'; problem: TududiFault };

/** What is wrong with the settings form itself, before anything is sent. */
export type FormProblem = 'bad_address' | 'bad_key' | 'key_needed';
export type SaveResult = 'saved' | FormProblem | 'no_access' | 'failed';
export type TestResult =
  | { ok: true; count: number }
  | { ok: false; problem: TududiFault | FormProblem };

interface TududiStore {
  /** False until the stored connection and tasks have been read. */
  ready: boolean;
  config: TududiConfig | null;
  tasks: TududiTask[];
  fetchedAt: string | null;
  sync: TududiSync;
  /** Rows whose tick is still saving. */
  saving: ReadonlySet<string>;
  /** The last tick or added task that didn't reach Tududi, until something does. */
  unsaved: 'tick' | 'add' | null;
  initialize: (host: TududiHost) => Promise<void>;
  refresh: (host: TududiHost) => Promise<void>;
  setDone: (host: TududiHost, uid: string, done: boolean) => Promise<void>;
  addTask: (host: TududiHost, text: string) => Promise<boolean>;
  saveConnection: (host: TududiHost, address: string, key: string) => Promise<SaveResult>;
  testConnection: (host: TududiHost, address: string, key: string) => Promise<TestResult>;
  setEnabled: (host: TududiHost, enabled: boolean) => Promise<boolean>;
  setTodayScope: (scope: TududiTodayScope) => Promise<boolean>;
  removeConnection: (host: TududiHost) => Promise<boolean>;
}

const EMPTY: Pick<TududiStore, 'tasks' | 'fetchedAt' | 'unsaved'> = {
  tasks: [],
  fetchedAt: null,
  unsaved: null,
};
const NOTHING_SAVING: ReadonlySet<string> = new Set();

function faultOf(error: unknown): TududiProblem {
  return error instanceof TududiError ? error.code : 'server';
}

function sameServer(a: TududiConfig | null, b: TududiConfig | null): boolean {
  return a?.baseUrl === b?.baseUrl && a?.apiKey === b?.apiKey;
}

/** What the settings form means: a blank key keeps the saved one, but only for the same server. */
function readForm(
  address: string,
  typedKey: string,
  saved: TududiConfig | null
): { baseUrl: string; apiKey: string } | FormProblem {
  const baseUrl = normalizeTududiUrl(address);
  if (baseUrl === null) {
    return 'bad_address';
  }
  const key = typedKey.trim();
  if (key === '') {
    const isSavedServer =
      saved !== null && new URL(saved.baseUrl).hostname === new URL(baseUrl).hostname;
    return isSavedServer ? { baseUrl, apiKey: saved.apiKey } : 'key_needed';
  }
  return /^[\x21-\x7e]+$/.test(key) ? { baseUrl, apiKey: key } : 'bad_key';
}

/** Yesterday's finished tasks have no place in a list for today. */
function shownFrom(cache: TududiCache | null): { tasks: TududiTask[]; fetchedAt: string | null } {
  if (cache === null) {
    return { tasks: [], fetchedAt: null };
  }
  const tasks = isToday(cache.fetchedAt) ? cache.tasks : cache.tasks.filter((task) => !task.done);
  return { tasks, fetchedAt: cache.fetchedAt };
}

export const useTududiStore = create<TududiStore>((set, get) => {
  let initializing: Promise<void> | null = null;
  let latestRead = 0;
  let writesInFlight = 0;
  let readAgain = false;

  const clientFor = (host: TududiHost, config: TududiConfig): TududiClient =>
    createTududiClient(config, host.fetch);

  /** The tasks are only a cache, so failing to keep them costs the next tab's first paint. */
  async function persist(changedAt: string | null): Promise<void> {
    const { tasks, fetchedAt } = get();
    if (fetchedAt === null) {
      return;
    }
    try {
      assertPersisted(await setTududiCache({ tasks, fetchedAt, changedAt }));
    } catch (error) {
      logger.warn('Could not keep the Tududi tasks for the next tab', { error });
    }
  }

  async function adoptStored(): Promise<void> {
    const [config, cache] = await Promise.all([getTududiConfig(), getTududiCache()]);
    const state = get();
    if (JSON.stringify(state.config) !== JSON.stringify(config)) {
      const moved = !sameServer(state.config, config);
      set({ config, ...(moved ? EMPTY : {}) });
    }
    // A write in flight holds values storage doesn't have yet; it persists them when it lands.
    if (writesInFlight > 0) {
      return;
    }
    const shown = shownFrom(cache);
    if (shown.fetchedAt !== get().fetchedAt || !sameEntities(shown.tasks, get().tasks)) {
      set(shown);
    }
  }

  const observer = createStorageObserver(
    'tududi',
    [STORAGE_KEYS.TUDUDI_CONFIG, STORAGE_KEYS.TUDUDI_CACHE],
    adoptStored
  );

  async function storeConfig(config: TududiConfig | null): Promise<boolean> {
    try {
      assertPersisted(await setTududiConfig(config));
    } catch (error) {
      logger.error('Could not save the Tududi connection', error);
      return false;
    }
    if (!sameServer(get().config, config)) {
      latestRead++;
      set(EMPTY);
      await setTududiCache(null);
    }
    set({ config });
    return true;
  }

  /** When any tab last changed a task. */
  async function lastChange(): Promise<string | null> {
    return (await getTududiCache())?.changedAt ?? null;
  }

  async function readOnce(host: TududiHost, config: TududiConfig): Promise<void> {
    const read = ++latestRead;
    set({ sync: { status: 'checking' } });
    const isCurrent = () => read === latestRead && sameServer(get().config, config);
    try {
      if (!(await host.hasAccess(config.baseUrl))) {
        if (isCurrent()) {
          set({ sync: { status: 'failed', problem: 'no_access' } });
        }
        return;
      }
      const changedBefore = await lastChange();
      const tasks = await clientFor(host, config).listToday();
      const changedAt = await lastChange();
      if (!isCurrent()) {
        return;
      }
      // Compared for change, not by time: a clock set back would otherwise re-read forever.
      if (writesInFlight > 0 || changedAt !== changedBefore) {
        readAgain = true;
        return;
      }
      set({
        tasks,
        fetchedAt: new Date().toISOString(),
        sync: { status: 'synced' },
        unsaved: null,
      });
      await persist(changedAt);
    } catch (error) {
      if (isCurrent()) {
        logger.warn('Could not refresh the Tududi tasks', { problem: faultOf(error) });
        set({ sync: { status: 'failed', problem: faultOf(error) } });
      }
    }
  }

  async function settleReads(host: TududiHost): Promise<void> {
    if (readAgain && writesInFlight === 0) {
      readAgain = false;
      await get().refresh(host);
    }
  }

  /** Runs one write; on failure undoes it and reads the truth back, as a lost reply may have landed. */
  async function write(
    host: TududiHost,
    kind: 'tick' | 'add',
    send: (client: TududiClient) => Promise<void>,
    undo: () => void
  ): Promise<boolean> {
    const { config } = get();
    if (config === null) {
      undo();
      return false;
    }
    writesInFlight++;
    try {
      await send(clientFor(host, config));
      writesInFlight--;
    } catch (error) {
      writesInFlight--;
      logger.warn('A change did not reach Tududi', { problem: faultOf(error) });
      undo();
      await get().refresh(host);
      set({ unsaved: kind });
      return false;
    }
    set({ sync: { status: 'synced' }, unsaved: null });
    await persist(new Date().toISOString());
    await settleReads(host);
    return true;
  }

  const patchTask = (uid: string, change: Partial<TududiTask>) =>
    set({ tasks: get().tasks.map((task) => (task.uid === uid ? { ...task, ...change } : task)) });

  return {
    ready: false,
    config: null,
    ...EMPTY,
    sync: { status: 'checking' },
    saving: NOTHING_SAVING,

    initialize: (host) => {
      initializing ??= (async () => {
        observer.subscribe();
        try {
          await adoptStored();
        } catch (error) {
          logger.error('Could not read the Tududi connection', error);
        }
        set({ ready: true });
        await get().refresh(host);
      })().finally(() => {
        initializing = null;
      });
      return initializing;
    },

    refresh: async (host) => {
      const { config } = get();
      if (config?.enabled !== true) {
        return;
      }
      await readOnce(host, config);
      await settleReads(host);
    },

    setDone: async (host, uid, done) => {
      const task = get().tasks.find((candidate) => candidate.uid === uid);
      const isLocked = task?.recurring === true && !done;
      if (task === undefined || isLocked || get().saving.has(uid)) {
        return;
      }
      patchTask(uid, { done });
      set({ saving: new Set(get().saving).add(uid) });
      await write(
        host,
        'tick',
        async (client) => {
          try {
            await client.setDone(task, done);
          } finally {
            const saving = new Set(get().saving);
            saving.delete(uid);
            set({ saving });
          }
        },
        () => patchTask(uid, { done: task.done })
      );
    },

    addTask: (host, text) =>
      write(
        host,
        'add',
        async (client) => {
          const added = await client.addTask(text.trim());
          set({ tasks: [...get().tasks, added] });
        },
        () => undefined
      ),

    saveConnection: async (host, address, key) => {
      const saved = get().config;
      const form = readForm(address, key, saved);
      if (typeof form === 'string') {
        return form;
      }
      if (!(await host.requestAccess(form.baseUrl))) {
        return 'no_access';
      }
      const config: TududiConfig = {
        ...form,
        enabled: saved?.enabled ?? true,
        todayScope: saved?.todayScope ?? DEFAULT_TUDUDI_SCOPE,
      };
      if (!(await storeConfig(config))) {
        return 'failed';
      }
      if (saved !== null && new URL(saved.baseUrl).hostname !== new URL(form.baseUrl).hostname) {
        await host.releaseAccess(saved.baseUrl);
      }
      await get().refresh(host);
      return 'saved';
    },

    testConnection: async (host, address, key) => {
      const form = readForm(address, key, get().config);
      if (typeof form === 'string') {
        return { ok: false, problem: form };
      }
      if (!(await host.requestAccess(form.baseUrl))) {
        return { ok: false, problem: 'no_access' };
      }
      try {
        const tasks = await createTududiClient(form, host.fetch).listToday();
        return { ok: true, count: tasks.filter((task) => !task.done).length };
      } catch (error) {
        return { ok: false, problem: faultOf(error) };
      }
    },

    setEnabled: async (host, enabled) => {
      const { config } = get();
      if (config === null || !(await storeConfig({ ...config, enabled }))) {
        return false;
      }
      // Not awaited: the list switches over at once, however slow the server is.
      get()
        .refresh(host)
        .catch((error: unknown) => logger.error('Could not refresh the Tududi tasks', error));
      return true;
    },

    setTodayScope: async (todayScope) => {
      const { config } = get();
      return config !== null && storeConfig({ ...config, todayScope });
    },

    removeConnection: async (host) => {
      const { config } = get();
      if (config === null || !(await storeConfig(null))) {
        return false;
      }
      await host.releaseAccess(config.baseUrl);
      return true;
    },
  };
});
