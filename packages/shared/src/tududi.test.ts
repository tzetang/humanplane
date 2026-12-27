import { describe, expect, it } from 'vitest';
import { normalizeTududiUrl, sendsKeyUnencrypted } from './tududi';

describe('normalizeTududiUrl', () => {
  it.each([
    ['tududi.example.com', 'https://tududi.example.com'],
    [' https://tududi.example.com/ ', 'https://tududi.example.com'],
    ['http://192.168.1.5:3002', 'http://192.168.1.5:3002'],
    ['https://example.com/tududi/', 'https://example.com/tududi'],
    ['https://tududi.example.com/api/v1/', 'https://tududi.example.com'],
    ['https://tududi.example.com/?a=1#today', 'https://tududi.example.com'],
  ])('reads %s as %s', (typed, expected) => {
    expect(normalizeTududiUrl(typed)).toBe(expected);
  });

  it.each([
    '',
    '   ',
    'ftp://example.com',
    'javascript://x',
    'https://me:pw@example.com',
    'https://',
  ])('refuses "%s"', (typed) => {
    expect(normalizeTududiUrl(typed)).toBeNull();
  });
});

describe('sendsKeyUnencrypted', () => {
  it.each([
    ['http://192.168.1.5:3002', true],
    ['https://tududi.example.com', false],
    ['http://localhost:3002', false],
    ['http://127.0.0.1:3002', false],
  ])('%s: %s', (baseUrl, expected) => {
    expect(sendsKeyUnencrypted(baseUrl)).toBe(expected);
  });
});
