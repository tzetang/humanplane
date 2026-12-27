import { tududiTaskFactory } from '@cuewise/test-utils/factories';
import { describe, expect, it, vi } from 'vitest';
import { json, wireTask } from './__fixtures__/tududi-server.fixtures';
import { createTududiClient } from './tududi-client';

function clientReplying(reply: () => Response | Promise<Response>) {
  const httpFetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => reply());
  const client = createTududiClient({ baseUrl: 'https://t.example', apiKey: 'tt_k' }, httpFetch);
  const sent = () => {
    const [url, init] = httpFetch.mock.calls[0];
    return { url, init, body: JSON.parse(String(init?.body)) };
  };
  return { client, httpFetch, sent };
}

describe('the Tududi client', () => {
  it('sends the key and no cookies', async () => {
    const { client, httpFetch } = clientReplying(() => json({ tasks: [] }));

    await client.listToday();

    expect(httpFetch).toHaveBeenCalledWith(
      'https://t.example/api/v1/tasks?type=today&include_lists=true',
      expect.objectContaining({
        credentials: 'omit',
        headers: expect.objectContaining({ Authorization: 'Bearer tt_k' }),
      })
    );
  });

  it('gives a task on several lists its narrowest scope', async () => {
    const { client } = clientReplying(() =>
      json({
        tasks: [wireTask('a')],
        tasks_due_today: [wireTask('a'), wireTask('b')],
        tasks_overdue: [wireTask('b'), wireTask('c')],
        tasks_completed_today: [wireTask('d', { status: 2 })],
      })
    );

    const tasks = await client.listToday();

    expect(tasks.map(({ uid, scope, done }) => [uid, scope, done])).toEqual([
      ['a', 'today', false],
      ['b', 'due', false],
      ['c', 'overdue', false],
      ['d', 'today', true],
    ]);
  });

  it('leaves out habits and cancelled tasks', async () => {
    const { client } = clientReplying(() =>
      json({ tasks: [wireTask('h', { habit_mode: true }), wireTask('c', { status: 5 })] })
    );

    expect(await client.listToday()).toEqual([]);
  });

  it("uses a recurring task's own name", async () => {
    const { client } = clientReplying(() =>
      json({
        tasks: [
          wireTask('r', { name: 'Daily', original_name: 'Water plants', recurrence_type: 'daily' }),
        ],
      })
    );

    expect(await client.listToday()).toEqual([
      expect.objectContaining({ text: 'Water plants', recurring: true }),
    ]);
  });

  it('adds a task where the Today list will show it', async () => {
    const { client, sent } = clientReplying(() => json(wireTask('n'), 201));

    await client.addTask('Buy milk');

    expect(sent()).toMatchObject({
      url: 'https://t.example/api/v1/task',
      init: { method: 'POST' },
      body: { name: 'Buy milk', status: 6 },
    });
  });

  it('returns an unticked task to the status it had', async () => {
    const { client, sent } = clientReplying(() => json(wireTask('p')));

    await client.setDone(tududiTaskFactory.build({ uid: 'p', openStatus: 1 }), false);

    expect(sent()).toMatchObject({
      url: 'https://t.example/api/v1/task/p',
      init: { method: 'PATCH' },
      body: { status: 1 },
    });
  });

  it.each([
    [401, 'unauthorized'],
    [404, 'not_found'],
    [429, 'rate_limited'],
    [400, 'rejected'],
    [502, 'server'],
    [302, 'redirected'],
  ])('reads a %i as %s', async (status, code) => {
    const { client } = clientReplying(() => new Response(null, { status }));

    await expect(client.listToday()).rejects.toMatchObject({ code });
  });

  it('reads a web page as not Tududi', async () => {
    const { client } = clientReplying(() => new Response('<html></html>'));

    await expect(client.listToday()).rejects.toMatchObject({ code: 'not_tududi' });
  });

  it('reads a network failure as unreachable', async () => {
    const { client } = clientReplying(() => Promise.reject(new TypeError('Failed to fetch')));

    await expect(client.listToday()).rejects.toMatchObject({ code: 'unreachable' });
  });
});
