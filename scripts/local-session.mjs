// Makes a sign-in for the browser tests on a local Convex backend. The backend
// refuses this key when it does not run on 127.0.0.1 (see convex/auth.config.ts).
// Usage: node scripts/local-session.mjs   -> prints { jwks, token } as JSON
import { generateKeyPairSync, sign } from "node:crypto";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "local-test", alg: "RS256", use: "sig" };
const jwks = `data:text/plain;charset=utf-8;base64,${Buffer.from(JSON.stringify({ keys: [jwk] })).toString("base64")}`;

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const unsigned = [
  encode({ alg: "RS256", typ: "JWT", kid: "local-test" }),
  encode({
    iss: "https://local-test.invalid",
    aud: "apex-control-local-test",
    sub: "local-tester",
    iat: now,
    exp: now + 4 * 3600,
  }),
].join(".");
const token = `${unsigned}.${sign("RSA-SHA256", Buffer.from(unsigned), privateKey).toString("base64url")}`;

console.log(JSON.stringify({ jwks, token }));
