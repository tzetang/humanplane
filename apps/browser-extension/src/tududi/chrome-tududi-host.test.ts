import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChromeTududiHost } from './chrome-tududi-host';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubRequest(request: () => Promise<boolean>) {
  const spy = vi.fn(request);
  vi.stubGlobal('chrome', { permissions: { request: spy } });
  return spy;
}

describe('the Chrome Tududi host', () => {
  it('asks for the one server only', async () => {
    const request = stubRequest(async () => true);

    await createChromeTududiHost().requestAccess('http://192.168.1.5:3002/tududi');

    expect(request).toHaveBeenCalledExactlyOnceWith({ origins: ['http://192.168.1.5/*'] });
  });

  it('counts a failed prompt as refused', async () => {
    stubRequest(async () => Promise.reject(new Error('user gesture required')));

    expect(await createChromeTududiHost().requestAccess('https://t.example')).toBe(false);
  });
});
