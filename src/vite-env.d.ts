/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_CONVEX_URL?: string;
  readonly VITE_CONVEX_SITE_URL?: string;
  readonly VITE_WORKOS_CLIENT_ID?: string;
  readonly VITE_WORKOS_DEV_MODE?: string;
  readonly VITE_SENTRY_DSN?: string;
  readonly VITE_REPO_URL?: string;
  readonly VITE_LOCAL_TEST_TOKEN?: string;
}
