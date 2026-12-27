import type { Settings, TududiCache, TududiConfig } from '@cuewise/shared';
import * as storage from '@cuewise/storage';
import { createSelectorMock, createSettingsStoreMock } from '@cuewise/test-utils';
import { goalFactory, tududiConfigFactory, tududiTaskFactory } from '@cuewise/test-utils/factories';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCalendarStore } from '../stores/calendar-store';
import { useGoalStore } from '../stores/goal-store';
import { useSettingsStore } from '../stores/settings-store';
import { useTududiStore } from '../stores/tududi-store';
import {
  fakeTududiHost,
  json,
  wireFrom,
  wireTask,
} from '../tududi/__fixtures__/tududi-server.fixtures';
import type { TududiHost } from '../tududi/tududi-host';
import { GoalsSection } from './GoalsSection';

vi.mock('../stores/goal-store', () => ({ useGoalStore: vi.fn() }));
vi.mock('../stores/settings-store', () => ({ useSettingsStore: vi.fn() }));
vi.mock('../stores/calendar-store', () => ({ useCalendarStore: vi.fn() }));
vi.mock('../utils/google-calendar', () => ({ isCalendarFeatureEnabled: vi.fn(() => false) }));
vi.mock('@cuewise/storage', () => ({
  getStorageUsage: vi.fn(async () => ({ available: true, isWarning: false, isCritical: false })),
  getTududiConfig: vi.fn(),
  setTududiConfig: vi.fn(async () => ({ success: true })),
  getTududiCache: vi.fn(),
  setTududiCache: vi.fn(async () => ({ success: true })),
}));
vi.mock('./GoalsList', () => ({ GoalsList: () => <p>My goals list</p> }));
vi.mock('./GoalFocusView', () => ({ GoalFocusView: () => <p>My focused goal</p> }));

const brief = tududiTaskFactory.build({ text: 'Write the brief' });
const ADD = { name: 'Add a task to Tududi' };

function open(
  host: TududiHost,
  settings: Partial<Settings> = {},
  config: TududiConfig | null = tududiConfigFactory.build(),
  cache: TududiCache | null = {
    tasks: [brief],
    fetchedAt: new Date().toISOString(),
    changedAt: null,
  }
) {
  vi.mocked(storage.getTududiConfig).mockResolvedValue(config);
  vi.mocked(storage.getTududiCache).mockResolvedValue(cache);
  const goal = goalFactory.build();
  vi.mocked(useGoalStore).mockImplementation(
    createSelectorMock({
      isLoading: false,
      error: null,
      todayTasks: [goal],
      goals: [goal],
      initialize: vi.fn(),
    })
  );
  vi.mocked(useCalendarStore).mockImplementation(createSelectorMock({ initialize: vi.fn() }));
  vi.mocked(useSettingsStore).mockImplementation(
    createSettingsStoreMock({
      goalViewMode: 'full',
      goalsSource: 'tududi',
      ...settings,
      updateSettings: vi.fn(),
    })
  );
  const onOpenTududiSettings = vi.fn();
  render(<GoalsSection tududiHost={host} onOpenTududiSettings={onOpenTududiSettings} />);
  return { onOpenTududiSettings };
}

const offline = () => fakeTududiHost(() => Promise.reject(new TypeError('Failed to fetch')));
const serving = (onWrite = () => json({})) =>
  fakeTududiHost((_url, init) =>
    init.method === 'GET' ? json({ tasks: [wireFrom(brief)] }) : onWrite()
  );

beforeEach(() => {
  useTududiStore.setState(useTududiStore.getInitialState(), true);
});

describe('GoalsSection - Tududi source', () => {
  it('shows own goals until Tududi is set up', async () => {
    open(offline(), {}, null, null);

    expect(await screen.findByText('My goals list')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Tasks from / })).toBeNull();
  });

  it('says the list is synced', async () => {
    open(serving());

    expect(await screen.findByText('Synced with Tududi')).toBeInTheDocument();
    expect(screen.getByText('Write the brief')).toBeInTheDocument();
  });

  it('keeps cached tasks and dates them while offline', async () => {
    open(offline());

    expect(await screen.findByText(/^Can't reach Tududi · tasks from /)).toBeInTheDocument();
    expect(screen.getByText('Write the brief')).toBeInTheDocument();
  });

  it('shows own goals, and says why, when offline with nothing cached', async () => {
    open(offline(), {}, undefined, null);

    expect(
      await screen.findByText("Can't reach Tududi · showing your own goals")
    ).toBeInTheDocument();
    expect(screen.getByText('My goals list')).toBeInTheDocument();
  });

  it('leads to Settings when the key is refused', async () => {
    const { onOpenTududiSettings } = open(fakeTududiHost(() => json({}, 401)));

    await userEvent.click(await screen.findByRole('button', { name: 'Settings' }));

    expect(onOpenTududiSettings).toHaveBeenCalled();
  });

  it('clears the box once Tududi has the task', async () => {
    open(serving(() => json(wireTask('new', { name: 'Buy milk' }), 201)));
    await screen.findByText('Synced with Tududi');

    await userEvent.type(screen.getByRole('textbox', ADD), 'Buy milk{Enter}');

    expect(await screen.findByText('Buy milk')).toBeInTheDocument();
    expect(screen.getByRole('textbox', ADD)).toHaveValue('');
  });

  it('keeps the typed task when it never arrived', async () => {
    open(offline());

    await userEvent.type(await screen.findByRole('textbox', ADD), 'Buy milk{Enter}');

    expect(await screen.findByText(/^That task didn't reach Tududi/)).toBeInTheDocument();
    expect(screen.getByRole('textbox', ADD)).toHaveValue('Buy milk');
  });

  it('hides overdue tasks when set to the Today list only', async () => {
    const late = tududiTaskFactory.build({ text: 'Pay the invoice', scope: 'overdue' });
    open(offline(), {}, tududiConfigFactory.build({ todayScope: 'today' }), {
      tasks: [brief, late],
      fetchedAt: new Date().toISOString(),
      changedAt: null,
    });

    expect(await screen.findByText('Write the brief')).toBeInTheDocument();
    expect(screen.queryByText('Pay the invoice')).toBeNull();
  });

  it('shows the next task over the photo in focus view', async () => {
    open(serving(), { goalViewMode: 'focus' });

    expect(await screen.findByText('Next in Tududi')).toBeInTheDocument();
    expect(screen.getByText('Write the brief')).toBeInTheDocument();
  });
});
