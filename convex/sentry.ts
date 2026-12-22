import { v } from "convex/values";
import { env, internalAction } from "./_generated/server";

/**
 * Send one error to Sentry from the Convex runtime.
 *
 * Convex can report every function error to Sentry by itself, but only on a paid
 * plan. This small sender works on every plan. It uses the documented envelope
 * endpoint. Without SENTRY_DSN it does nothing.
 * Never pass a goal, a diff, a log line or a token to it.
 */
export const report = internalAction({
  args: { where: v.string(), type: v.string(), message: v.string() },
  handler: async (_ctx, args) => {
    if (!env.SENTRY_DSN) return "off";
    const dsn = new URL(env.SENTRY_DSN);
    const project = dsn.pathname.slice(1);
    const eventId = crypto.randomUUID().replaceAll("-", "");
    const event = {
      event_id: eventId,
      timestamp: Date.now() / 1000,
      platform: "javascript",
      level: "error",
      transaction: args.where,
      server_name: "convex",
      tags: { runtime: "convex", where: args.where },
      exception: { values: [{ type: args.type, value: args.message }] },
    };
    const envelope = [
      { event_id: eventId, sent_at: new Date().toISOString() },
      { type: "event" },
      event,
    ].map((part) => JSON.stringify(part));
    const response = await fetch(
      `${dsn.protocol}//${dsn.host}/api/${project}/envelope/?sentry_version=7&sentry_key=${dsn.username}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-sentry-envelope" },
        body: `${envelope.join("\n")}\n`,
      },
    );
    if (!response.ok) console.error(`Sentry refused the report: ${response.status}`);
    return response.ok ? "sent" : "refused";
  },
});
