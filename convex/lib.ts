import { ConvexError } from "convex/values";
import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";

export const limiter = new RateLimiter(components.rateLimiter, {
  pairCode: { kind: "token bucket", rate: 5, period: MINUTE },
  // Shared by everyone. A code has 40 bits and lives 10 minutes.
  pairAttempt: { kind: "fixed window", rate: 120, period: MINUTE },
  bridge: { kind: "token bucket", rate: 240, period: MINUTE },
  command: { kind: "token bucket", rate: 12, period: MINUTE },
  // Shared by all visitors. The daily cap keeps an abuser from using up the plan.
  replay: { kind: "token bucket", rate: 30, period: MINUTE },
  replayDay: { kind: "fixed window", rate: 1500, period: 24 * HOUR },
});

/** Error with a message that is safe to show. Convex hides the text of other errors. */
export function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

export async function requireOwner(ctx: QueryCtx | MutationCtx | ActionCtx): Promise<string> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) fail("signed_out", "Sign in first.");
  return identity.tokenIdentifier;
}

/**
 * The one read check for runs. A live run is visible to its owner only.
 * A replay holds sample or published data, so anyone with the link can see it.
 * A foreign run and a missing run give the same answer.
 */
export async function visibleRun(
  ctx: QueryCtx | MutationCtx,
  rawId: string,
): Promise<Doc<"runs"> | null> {
  const id: Id<"runs"> | null = ctx.db.normalizeId("runs", rawId);
  const run = id && (await ctx.db.get("runs", id));
  if (!run) return null;
  if (run.source !== "live") return run;
  const identity = await ctx.auth.getUserIdentity();
  return identity?.tokenIdentifier === run.owner ? run : null;
}

export async function limitOrFail(
  ctx: MutationCtx,
  name: "pairCode" | "command" | "replay" | "replayDay",
  key?: string,
) {
  const { ok, retryAfter } = await limiter.limit(ctx, name, { key });
  if (!ok) {
    fail("rate_limited", `Too many requests. Try again in ${Math.ceil(retryAfter / 1000)} s.`);
  }
}

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const ACTIVE = new Set<Doc<"runs">["state"]>(["planning", "working", "reviewing"]);
export const isActive = (run: Doc<"runs">) => ACTIVE.has(run.state);
