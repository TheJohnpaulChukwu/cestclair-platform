/** Public settings bundled with the browser. Requests must stay on this origin. */
export const appConfig = Object.freeze({
  apiBasePath: "/api/v1/",
  sessionPollMs: 60_000,
  requestTimeoutMs: 9_000,
});
