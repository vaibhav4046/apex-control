const env = import.meta.env;

export const convexUrl: string | undefined = env.VITE_CONVEX_URL;

/** Address that the bridge talks to. A cloud deployment has the same name on .site. */
export const siteUrl: string =
  env.VITE_CONVEX_SITE_URL ?? convexUrl?.replace(/\.convex\.cloud$/, ".convex.site") ?? "";

export const workosClientId: string | undefined = env.VITE_WORKOS_CLIENT_ID || undefined;
export const sentryDsn: string | undefined = env.VITE_SENTRY_DSN || undefined;
export const repoUrl: string | undefined = env.VITE_REPO_URL || undefined;

/** Browser tests only. A production build drops this value and the code that uses it. */
export const localTestToken: string | undefined = env.DEV ? env.VITE_LOCAL_TEST_TOKEN : undefined;
