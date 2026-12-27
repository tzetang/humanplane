import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { copyDist, type ExtensionSession, launchExtension, openNewTab } from './extension-harness';

const KEY = 'tt_e2e';

interface ServerTask {
  uid: string;
  name: string;
  status: number;
}

let tasks: ServerTask[];
let overdue: ServerTask[];
let mode: 'up' | 'down' | 'hanging';
let server: Server;
let baseUrl: string;
let extensionDir: string;
let session: ExtensionSession;

test.describe.configure({ mode: 'serial' });

// No CORS headers, as on a real Tududi: only the host permission lets the page read replies.
test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    };
    if (mode === 'hanging') {
      return;
    }
    if (mode === 'down') {
      req.socket.destroy();
      return;
    }
    if (req.headers.authorization !== `Bearer ${KEY}` || req.headers.cookie !== undefined) {
      reply(401, { error: 'Invalid or expired API token' });
      return;
    }
    let text = '';
    for await (const chunk of req) {
      text += chunk;
    }
    const body = text === '' ? {} : JSON.parse(text);
    if (req.method === 'POST' && req.url === '/api/v1/task') {
      const added = { uid: `new${tasks.length}`, name: body.name, status: body.status };
      tasks.push(added);
      reply(201, added);
      return;
    }
    const uid = /^\/api\/v1\/task\/(\w+)$/.exec(req.url ?? '')?.[1];
    const found = [...tasks, ...overdue].find((task) => task.uid === uid);
    if (req.method === 'PATCH' && found !== undefined) {
      found.status = body.status;
      reply(200, found);
      return;
    }
    if (req.url?.startsWith('/api/v1/tasks?type=today')) {
      reply(200, {
        tasks: tasks.filter((task) => task.status !== 2),
        tasks_overdue: overdue,
        tasks_completed_today: tasks.filter((task) => task.status === 2),
      });
      return;
    }
    reply(404, { error: 'Not found' });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // Headless Chrome can't answer the permission prompt, so this copy holds the grant already.
  extensionDir = copyDist();
  const manifestPath = path.join(extensionDir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.host_permissions.push('http://127.0.0.1/*');
  writeFileSync(manifestPath, JSON.stringify(manifest));
});

test.afterAll(() => {
  server.closeAllConnections();
  server.close();
  rmSync(extensionDir, { recursive: true, force: true });
});

test.beforeEach(async () => {
  mode = 'up';
  tasks = [{ uid: 'a', name: 'Write the brief', status: 6 }];
  overdue = [{ uid: 'b', name: 'Pay the invoice', status: 0 }];
  session = await launchExtension({ extensionDir });
});

test.afterEach(async () => {
  await session.context.close();
});

async function connect(): Promise<Page> {
  const page = await openNewTab(session);
  await page.goto(`chrome-extension://${session.extensionId}/index.html#settings/tududi`);
  await page.getByLabel('Tududi Base URL').fill(baseUrl);
  await page.getByLabel('Personal API Key').fill(KEY);
  await page.getByRole('button', { name: 'Test Connection' }).click();
  await expect(page.getByText('Connected. 2 open tasks for today.')).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Write the brief')).toBeVisible();
  return page;
}

test('a tick and a new task reach Tududi', async () => {
  const page = await connect();

  await page.getByRole('button', { name: 'Mark as complete: Write the brief' }).click();
  await expect.poll(() => tasks[0].status).toBe(2);
  await page.getByRole('textbox', { name: 'Add a task to Tududi' }).fill('Buy milk');
  await page.keyboard.press('Enter');

  await expect(page.getByText('Buy milk')).toBeVisible();
  expect(tasks[1]).toMatchObject({ name: 'Buy milk', status: 6 });
});

test('a new tab shows cached tasks while the server is still silent', async () => {
  const page = await connect();
  mode = 'hanging';

  await page.reload();

  await expect(page.getByText('Write the brief')).toBeVisible();
  await expect(page.getByText('Checking Tududi…')).toBeVisible();
});

test('offline, cached tasks stay and unsent work is handed back', async () => {
  const page = await connect();
  mode = 'down';
  await page.reload();
  await expect(page.getByText(/^Can't reach Tududi · tasks from/)).toBeVisible();

  const input = page.getByRole('textbox', { name: 'Add a task to Tududi' });
  await input.fill('Buy milk');
  await page.keyboard.press('Enter');

  await expect(page.getByText(/^That task didn't reach Tududi/)).toBeVisible();
  await expect(input).toHaveValue('Buy milk');
});

test('the setting narrows today, and switching off brings own goals back', async () => {
  const page = await connect();
  await expect(page.getByText('Pay the invoice')).toBeVisible();
  await page.goto(`chrome-extension://${session.extensionId}/index.html#settings/tududi`);

  await page.getByLabel('Tasks to show').selectOption('today');
  await expect(page.getByText('Pay the invoice')).toHaveCount(0);
  await page.getByLabel('Show Tududi tasks').click({ force: true });

  await expect(page.getByText('Write the brief')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Add a task', exact: true })).toBeVisible();
});

test('the API key stays in local storage', async () => {
  await connect();

  const areas = await session.worker.evaluate(async () => ({
    local: JSON.stringify(await chrome.storage.local.get()),
    sync: JSON.stringify(await chrome.storage.sync.get()),
  }));

  expect(areas.local).toContain(KEY);
  expect(areas.sync).not.toContain(KEY);
});
