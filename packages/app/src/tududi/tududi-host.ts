import type { HttpFetch } from '@cuewise/shared';

/** What a platform supplies so the app can reach a server address only the user knows. */
export interface TududiHost {
  fetch: HttpFetch;
  /** Call straight from a click: browsers drop the prompt once the click's activation is spent. */
  requestAccess: (baseUrl: string) => Promise<boolean>;
  hasAccess: (baseUrl: string) => Promise<boolean>;
  releaseAccess: (baseUrl: string) => Promise<void>;
}
