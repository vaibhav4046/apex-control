import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction, type ActionCtx } from "./_generated/server";
import { sha256 } from "./lib";
import * as L from "./limits";
import { BadRequest, list, parseSnapshot, projectName, record, text } from "./snapshot";

type Json = Record<string, unknown>;
type Reply = { ok: boolean; status?: number; retryAfterS?: number } & Json;

const http = httpRouter();

const reply = (status: number, body: Json, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });

/**
 * Shared frame for every endpoint: size limit, JSON, error answers, error report.
 * There are no CORS headers on purpose. A web page has no reason to call these.
 */
function endpoint(path: string, run: (ctx: ActionCtx, body: Json, tokenHash: string) => Promise<Reply>) {
  http.route({
    path: `/bridge/v1${path}`,
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      try {
        if (Number(request.headers.get("Content-Length") ?? 0) > L.MAX_BODY_BYTES) {
          return reply(413, { ok: false, error: "body is too large" });
        }
        const raw = await request.text();
        if (raw.length > L.MAX_BODY_BYTES) return reply(413, { ok: false, error: "body is too large" });
        const body = record(parseJson(raw), "body");
        const token = /^Bearer (\S{20,100})$/.exec(request.headers.get("Authorization") ?? "")?.[1];
        const { status, retryAfterS, ...answer } = await run(ctx, body, token ? await sha256(token) : "");
        return reply(status ?? 200, answer, retryAfterS ? { "Retry-After": String(retryAfterS) } : {});
      } catch (error) {
        if (error instanceof BadRequest) return reply(400, { ok: false, error: error.message });
        // The body can hold a goal or a diff, so the report has the error only.
        await ctx.scheduler.runAfter(0, internal.sentry.report, {
          where: `POST ${path}`,
          type: error instanceof Error ? error.name : "Error",
          message: error instanceof Error ? error.message.slice(0, 300) : "unknown error",
        });
        return reply(500, { ok: false, error: "server error" });
      }
    }),
  });
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new BadRequest("body is not valid JSON");
  }
}

endpoint("/pair", async (ctx, body) => {
  const code = text(body.code, "code", 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const name = projectName(body.device_name);
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = `apx_${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  const result = await ctx.runMutation(internal.bridge.pair, {
    codeHash: await sha256(code),
    tokenHash: await sha256(token),
    name,
  });
  // The only time the token leaves the server. Only its hash is stored.
  return result.ok ? { ok: true, token } : result;
});

endpoint("/hello", (ctx, body, tokenHash) =>
  ctx.runMutation(internal.bridge.hello, {
    tokenHash,
    projects: list(body.projects, "projects", L.MAX_PROJECTS).map(projectName),
    runId: text(body.run_id, "run_id", 80) || null,
  }),
);

endpoint("/commands/claim", (ctx, _body, tokenHash) => ctx.runMutation(internal.bridge.claim, { tokenHash }));

endpoint("/run", (ctx, body, tokenHash) =>
  ctx.runMutation(internal.bridge.saveRun, { tokenHash, snapshot: parseSnapshot(body) }),
);

endpoint("/commands/result", (ctx, body, tokenHash) => {
  if (typeof body.ok !== "boolean") throw new BadRequest("ok must be true or false");
  return ctx.runMutation(internal.bridge.result, {
    tokenHash,
    commandId: text(body.id, "id", 80),
    ok: body.ok,
    message: text(body.message, "message", L.MAX_LINE),
    runId: text(body.run_id, "run_id", 80) || null,
  });
});

export default http;
