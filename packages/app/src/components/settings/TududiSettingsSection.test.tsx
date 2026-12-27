import * as storage from '@cuewise/storage';
import { defaultSettings } from '@cuewise/test-utils';
import { tududiConfigFactory } from '@cuewise/test-utils/factories';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTududiStore } from '../../stores/tududi-store';
import { fakeTududiHost, json, wireTask } from '../../tududi/__fixtures__/tududi-server.fixtures';
import type { TududiHost } from '../../tududi/tududi-host';
import { createTududiSettingsSection } from './TududiSettingsSection';

vi.mock('@cuewise/storage', () => ({
  getTududiConfig: vi.fn(),
  setTududiConfig: vi.fn(async () => ({ success: true })),
  getTududiCache: vi.fn(async () => null),
  setTududiCache: vi.fn(async () => ({ success: true })),
}));

const connected = () => fakeTududiHost(() => json({ tasks: [wireTask('a')] }));

function open(
  host: TududiHost,
  config = null as ReturnType<typeof tududiConfigFactory.build> | null
) {
  vi.mocked(storage.getTududiConfig).mockResolvedValue(config);
  const set = vi.fn();
  const Section = createTududiSettingsSection(host).component;
  render(
    <Section
      s={defaultSettings}
      set={set}
      filter=""
      onReset={vi.fn()}
      onOpenSoundsPanel={vi.fn()}
      onOpenSection={vi.fn()}
      accountSections={[]}
    />
  );
  return { set };
}

async function fillIn(address: string, key: string) {
  await userEvent.type(screen.getByLabelText('Tududi Base URL'), address);
  await userEvent.type(screen.getByLabelText('Personal API Key'), key);
}
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  useTududiStore.setState(useTududiStore.getInitialState(), true);
});

describe('Tududi settings', () => {
  it('reports how many tasks a working connection finds', async () => {
    open(connected());
    await fillIn('https://tududi.example.com', 'tt_k');

    await press('Test Connection');

    expect(await screen.findByText('Connected. 1 open task for today.')).toBeInTheDocument();
  });

  it('explains a refused key', async () => {
    open(fakeTududiHost(() => json({}, 401)));
    await fillIn('https://tududi.example.com', 'tt_k');

    await press('Test Connection');

    expect(await screen.findByText("Tududi didn't accept your API key.")).toBeInTheDocument();
  });

  it("switches Today's Focus to Tududi on the first save", async () => {
    const { set } = open(connected());
    await fillIn('https://tududi.example.com', 'tt_k');

    await press('Save');

    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(set).toHaveBeenCalledWith({ goalsSource: 'tududi' });
  });

  it('never shows a saved key', async () => {
    open(connected(), tududiConfigFactory.build());

    await screen.findByDisplayValue('https://tududi.example.com');

    expect(screen.getByLabelText('Personal API Key')).toHaveValue('');
  });

  it('warns before a key would cross the network unencrypted', async () => {
    open(connected());

    await userEvent.type(screen.getByLabelText('Tududi Base URL'), 'http://tududi.example.com');

    expect(screen.getByText(/crosses the network unencrypted/)).toBeInTheDocument();
  });

  it('cannot be switched on before a server is saved', () => {
    open(connected());

    expect(screen.getByRole('checkbox', { name: 'Show Tududi tasks' })).toBeDisabled();
  });

  it('brings own goals back when switched off', async () => {
    const { set } = open(connected(), tududiConfigFactory.build());
    await screen.findByDisplayValue('https://tududi.example.com');

    await userEvent.click(screen.getByRole('checkbox', { name: 'Show Tududi tasks' }));

    await vi.waitFor(() => expect(set).toHaveBeenCalledWith({ goalsSource: 'cuewise' }));
  });

  it('asks twice before removing the connection', async () => {
    open(connected(), tududiConfigFactory.build());
    await screen.findByDisplayValue('https://tududi.example.com');

    await press('Remove');
    expect(storage.setTududiConfig).not.toHaveBeenCalled();
    await press('Tap again to remove');

    expect(await screen.findByText('Removed. Your tasks are still in Tududi.')).toBeInTheDocument();
  });
});
