import {
  logger,
  normalizeTududiUrl,
  sendsKeyUnencrypted,
  type TududiTodayScope,
} from '@cuewise/shared';
import { ListChecks } from 'lucide-react';
import type React from 'react';
import { useEffect, useId, useState } from 'react';
import { useTapToConfirm } from '../../hooks/useTapToConfirm';
import { type SaveResult, type TestResult, useTududiStore } from '../../stores/tududi-store';
import { FORM_PROBLEMS, TUDUDI_PROBLEMS } from '../../tududi/tududi-copy';
import type { TududiHost } from '../../tududi/tududi-host';
import { SelectControl, SettingRow, Switch } from './SettingControls';
import type { SettingsSection } from './SettingsSections';
import type { SettingsSectionProps } from './settings-types';

export const TUDUDI_SECTION_ID = 'tududi';
const KEYWORDS = 'tududi sync self-hosted server url api key token tasks today overdue';
const BUTTON =
  'rounded-lg border border-border bg-surface px-3 py-2 text-xs font-semibold text-primary transition-colors hover:bg-surface-variant disabled:cursor-not-allowed disabled:opacity-50';
const INPUT =
  'w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-primary placeholder:text-tertiary focus:outline-none focus:ring-2 focus:ring-primary-500';

const CONNECTION = {
  label: 'Connection',
  help: "Create a key under API Keys in Tududi's settings. It is kept unencrypted in this browser profile and is never synced.",
};
const ENABLED = {
  label: 'Show Tududi tasks',
  help: "Off, Today's Focus shows your own goals.",
};
const SCOPE = { label: 'Tasks to show', help: "What counts as today, beyond Tududi's Today list." };

const SCOPES: { value: TududiTodayScope; label: string }[] = [
  { value: 'overdue', label: 'Today, due and overdue' },
  { value: 'due', label: 'Today and due today' },
  { value: 'today', label: 'Today list only' },
];

const SAVE_FAILED = "Couldn't save. Your browser storage may be full.";
const UNENCRYPTED = 'This address uses http://, so your API key crosses the network unencrypted.';

type Notice = { tone: 'good' | 'bad'; text: string };

function problemText(problem: Extract<TestResult, { ok: false }>['problem']): string {
  switch (problem) {
    case 'bad_address':
    case 'bad_key':
    case 'key_needed':
      return FORM_PROBLEMS[problem];
    default:
      return `${TUDUDI_PROBLEMS[problem]}.`;
  }
}

function testNotice(result: TestResult): Notice {
  if (!result.ok) {
    return { tone: 'bad', text: problemText(result.problem) };
  }
  const noun = result.count === 1 ? 'task' : 'tasks';
  return { tone: 'good', text: `Connected. ${result.count} open ${noun} for today.` };
}

function saveNotice(result: SaveResult): Notice {
  if (result === 'saved') {
    const { sync } = useTududiStore.getState();
    return sync.status === 'failed'
      ? { tone: 'bad', text: `Saved, but: ${problemText(sync.problem)}` }
      : { tone: 'good', text: 'Saved.' };
  }
  return { tone: 'bad', text: result === 'failed' ? SAVE_FAILED : problemText(result) };
}

const TududiSettings: React.FC<
  { host: TududiHost } & Pick<SettingsSectionProps, 'filter' | 'set'>
> = ({ host, filter, set }) => {
  const config = useTududiStore((state) => state.config);
  const [address, setAddress] = useState<string | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'saving' | 'testing' | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const addressId = useId();
  const keyId = useId();

  useEffect(() => {
    if (!useTududiStore.getState().ready) {
      useTududiStore
        .getState()
        .initialize(host)
        .catch((error: unknown) => logger.error('Could not load the Tududi connection', error));
    }
  }, [host]);

  const store = useTududiStore.getState();
  const shownAddress = address ?? config?.baseUrl ?? '';
  const normalized = normalizeTududiUrl(shownAddress);

  const act = async (doing: 'saving' | 'testing', action: () => Promise<Notice>) => {
    setBusy(doing);
    setNotice(null);
    try {
      setNotice(await action());
    } catch (error) {
      logger.error('A Tududi settings action failed', error);
      setNotice({ tone: 'bad', text: `${TUDUDI_PROBLEMS.server}.` });
    } finally {
      setBusy(null);
    }
  };

  const save = () =>
    act('saving', async () => {
      const isFirst = config === null;
      const result = await store.saveConnection(host, shownAddress, key);
      if (result === 'saved') {
        setAddress(null);
        setKey('');
        if (isFirst) {
          set({ goalsSource: 'tududi' });
        }
      }
      return saveNotice(result);
    });

  const test = () =>
    act('testing', async () => testNotice(await store.testConnection(host, shownAddress, key)));

  const toggle = async (enabled: boolean) => {
    if (await store.setEnabled(host, enabled)) {
      set({ goalsSource: enabled ? 'tududi' : 'cuewise' });
    } else {
      setNotice({ tone: 'bad', text: SAVE_FAILED });
    }
  };

  const run = (task: Promise<unknown>) => {
    task.catch((error: unknown) => logger.error('A Tududi setting did not save', error));
  };

  const remove = useTapToConfirm(() =>
    run(
      act('saving', async () => {
        if (!(await store.removeConnection(host))) {
          return { tone: 'bad', text: SAVE_FAILED };
        }
        setAddress(null);
        setKey('');
        set({ goalsSource: 'cuewise' });
        return { tone: 'good', text: 'Removed. Your tasks are still in Tududi.' };
      })
    )
  );

  return (
    <>
      <SettingRow {...CONNECTION} keywords={KEYWORDS} filter={filter} stack>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            run(save());
          }}
        >
          <div className="flex flex-col gap-1">
            <label htmlFor={addressId} className="text-xs font-medium text-secondary">
              Tududi Base URL
            </label>
            <input
              id={addressId}
              type="text"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://tududi.example.com"
              value={shownAddress}
              onChange={(event) => setAddress(event.target.value)}
              className={INPUT}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={keyId} className="text-xs font-medium text-secondary">
              Personal API Key
            </label>
            <input
              id={keyId}
              type="password"
              autoComplete="off"
              placeholder={config === null ? 'tt_…' : 'Saved. Paste a new key to replace it.'}
              value={key}
              onChange={(event) => setKey(event.target.value)}
              className={INPUT}
            />
          </div>
          {normalized !== null && sendsKeyUnencrypted(normalized) && (
            <p className="text-xs text-secondary">{UNENCRYPTED}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={BUTTON} disabled={busy !== null}>
              {busy === 'saving' ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              className={BUTTON}
              disabled={busy !== null}
              onClick={() => run(test())}
            >
              {busy === 'testing' ? 'Testing…' : 'Test Connection'}
            </button>
            {config !== null && (
              <button
                type="button"
                className={BUTTON}
                disabled={busy !== null}
                onClick={remove.tap}
              >
                {remove.confirming ? 'Tap again to remove' : 'Remove'}
              </button>
            )}
          </div>
          <p
            role="status"
            className={notice?.tone === 'bad' ? 'text-xs text-error' : 'text-xs text-secondary'}
          >
            {notice?.text}
          </p>
        </form>
      </SettingRow>
      <SettingRow {...ENABLED} keywords={KEYWORDS} filter={filter}>
        <Switch
          label={ENABLED.label}
          checked={config?.enabled === true}
          disabled={config === null}
          onChange={(enabled) => run(toggle(enabled))}
        />
      </SettingRow>
      {config !== null && (
        <SettingRow {...SCOPE} keywords={KEYWORDS} filter={filter}>
          <SelectControl
            label={SCOPE.label}
            value={config.todayScope}
            options={SCOPES}
            onChange={(scope) => run(store.setTodayScope(scope))}
          />
        </SettingRow>
      )}
    </>
  );
};

/** Built once per host, at startup: a section made per render would remount and lose typed text. */
export function createTududiSettingsSection(host: TududiHost): SettingsSection {
  return {
    id: TUDUDI_SECTION_ID,
    label: 'Tududi Sync',
    icon: ListChecks,
    component: ({ filter, set }) => <TududiSettings host={host} filter={filter} set={set} />,
    rows: [CONNECTION, ENABLED, SCOPE].map((row) => ({ ...row, keywords: KEYWORDS })),
    terms: KEYWORDS,
    manualSave: true,
  };
}
