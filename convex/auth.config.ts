import type { AuthConfig } from "convex/server";
import { env } from "./_generated/server";

/**
 * Reading an unset variable throws in this file, and "in" is always false here,
 * so a caught error is the only way to make a variable optional.
 */
function optional(read: () => string | undefined): string | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

const clientId = optional(() => env.WORKOS_CLIENT_ID);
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
const testJwks = isLocalBackend ? optional(() => env.LOCAL_TEST_JWKS) : undefined;
const localTest: AuthConfig["providers"] =
  testJwks
    ? [
        {
          type: "customJwt",
          issuer: "https://local-test.invalid",
          algorithm: "RS256",
          jwks: testJwks,
          applicationID: "apex-control-local-test",
        },
      ]
    : [];

export default { providers: [...workos, ...localTest] } satisfies AuthConfig;
