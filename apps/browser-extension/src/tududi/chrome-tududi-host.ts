import type { TududiHost } from '@cuewise/app';
import { describeThrown, logger } from '@cuewise/shared';

/** The one server, on any port: nothing else the optional permission could cover is asked for. */
function accessTo(baseUrl: string): chrome.permissions.Permissions {
  const { protocol, hostname } = new URL(baseUrl);
  return { origins: [`${protocol}//${hostname}/*`] };
}

export function createChromeTududiHost(): TududiHost {
  return {
    fetch: (url, init) => fetch(url, init),
    async requestAccess(baseUrl) {
      try {
        return await chrome.permissions.request(accessTo(baseUrl));
      } catch (error) {
        logger.error('Could not ask for access to the Tududi server', error);
        return false;
      }
    },
    hasAccess: (baseUrl) => chrome.permissions.contains(accessTo(baseUrl)),
    async releaseAccess(baseUrl) {
      try {
        await chrome.permissions.remove(accessTo(baseUrl));
      } catch (error) {
        logger.warn(`Could not release access to the old server: ${describeThrown(error)}`);
      }
    },
  };
}
