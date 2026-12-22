import { defineApp } from "convex/server";
import { v } from "convex/values";
import rateLimiter from "@convex-dev/rate-limiter/convex.config";
import staticHosting from "@convex-dev/static-hosting/convex.config";

// The website owns "/" and the bridge endpoints in http.ts are served under /api.
const app = defineApp({
  httpPrefix: "/api",
  env: {
    // Sign-in is off until this is set. The recorded run works without it.
    WORKOS_CLIENT_ID: v.optional(v.string()),
    // Error reports from functions are off until this is set.
    SENTRY_DSN: v.optional(v.string()),
    // Local browser tests only. auth.config.ts ignores it on a cloud deployment.
    LOCAL_TEST_JWKS: v.optional(v.string()),
  },
});
app.use(rateLimiter);
app.use(staticHosting, { httpPrefix: "/" });

export default app;
