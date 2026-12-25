/**
 * Dev server and unit tests: the API is reached through the Angular dev proxy
 * (proxy.conf.json), so URLs stay relative ("/api/...") and same-origin.
 * Replaced by environment.production.ts in the production build (angular.json).
 */
export const environment = {
  /** Origin of the Quotes API, no trailing slash. Empty = same origin (dev proxy). */
  apiBaseUrl: '',
};
