import type { FormProblem, TududiFault } from '../stores/tududi-store';

/** One line per way Tududi can fail, shared by the widget's status line and Settings. */
export const TUDUDI_PROBLEMS: Record<TududiFault, string> = {
  no_access: 'Your browser needs permission to reach Tududi',
  unauthorized: "Tududi didn't accept your API key",
  not_found: "That address doesn't look like Tududi",
  not_tududi: "That address doesn't look like Tududi",
  redirected: 'That address redirects; use the final one',
  rate_limited: 'Tududi is busy, trying again soon',
  unreachable: "Can't reach Tududi",
  rejected: "Tududi didn't accept the request",
  server: 'Tududi had a problem',
};

export const FORM_PROBLEMS: Record<FormProblem, string> = {
  bad_address: 'Enter a web address, such as https://tududi.example.com.',
  bad_key: "That API key has characters a key can't have. Copy it again from Tududi.",
  key_needed: 'Enter the API key for this server.',
};

const FIXED_IN_SETTINGS: ReadonlySet<TududiFault> = new Set([
  'no_access',
  'unauthorized',
  'not_found',
  'not_tududi',
  'redirected',
]);

export function isFixedInSettings(problem: TududiFault): boolean {
  return FIXED_IN_SETTINGS.has(problem);
}
