const env = import.meta.env;

export const convexUrl: string | undefined = env.VITE_CONVEX_URL;

/**
 * Address that the bridge talks to. On a cloud deployment it comes from the
 * Convex address, because VITE_CONVEX_SITE_URL in .env.local names the dev one.
 */
export const siteUrl: string = convexUrl?.endsWith(".convex.cloud")
  ? convexUrl.replace(/\.convex\.cloud$/, ".convex.site")
  : (env.VITE_CONVEX_SITE_URL ?? "");

export const workosClientId: string | undefined = env.VITE_WORKOS_CLIENT_ID || undefined;
export const sentryDsn: string | undefined = env.VITE_SENTRY_DSN || undefined;
export const repoUrl: string | undefined = env.VITE_REPO_URL || undefined;

/** Browser tests only. A production build drops this value and the code that uses it. */
export const localTestToken: string | undefined = env.DEV ? env.VITE_LOCAL_TEST_TOKEN : undefined;
