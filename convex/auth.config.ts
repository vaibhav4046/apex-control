import type { AuthConfig } from "convex/server";
import { env } from "./_generated/server";

declare const process: { env: Record<string, string | undefined> };

// Reading an unset variable here stops the deploy, so ask if it exists first.
const clientId = "WORKOS_CLIENT_ID" in process.env ? env.WORKOS_CLIENT_ID : undefined;
const jwks = `https://api.workos.com/sso/jwks/${clientId}`;

const workos: AuthConfig["providers"] = clientId
  ? [
      {
        type: "customJwt",
        issuer: "https://api.workos.com/",
        algorithm: "RS256",
        jwks,
        applicationID: clientId,
      },
      {
        type: "customJwt",
        issuer: `https://api.workos.com/user_management/${clientId}`,
        algorithm: "RS256",
        jwks,
      },
    ]
  : [];

// A test key is accepted only by a backend that runs on this computer.
const isLocalBackend = /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(env.CONVEX_CLOUD_URL);
const localTest: AuthConfig["providers"] =
  isLocalBackend && "LOCAL_TEST_JWKS" in process.env && env.LOCAL_TEST_JWKS
    ? [
        {
          type: "customJwt",
          issuer: "https://local-test.invalid",
          algorithm: "RS256",
          jwks: env.LOCAL_TEST_JWKS,
          applicationID: "apex-control-local-test",
        },
      ]
    : [];

export default { providers: [...workos, ...localTest] } satisfies AuthConfig;
