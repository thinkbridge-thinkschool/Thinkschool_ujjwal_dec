/**
 * Production build (Azure Static Web Apps): the API is the Container App, on another
 * origin. Not a secret: it is a public URL, and the API allows this site through CORS.
 */
export const environment = {
  apiBaseUrl: 'https://quotes-api.lemonhill-89eb54ab.eastasia.azurecontainerapps.io',
};
