import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalMutation, mutation, query } from "./_generated/server";
import { fail, limitOrFail, requireOwner, sha256 } from "./lib";
import * as L from "./limits";

export const list = query({
  args: {},
  handler: async (ctx) => {
    const owner = await requireOwner(ctx);
    const devices = await ctx.db
      .query("devices")
      .withIndex("by_owner", (q) => q.eq("owner", owner))
      .order("desc")
      .take(50);
    return await Promise.all(
      devices
        .filter((device) => !device.revokedAt)
        .map(async (device) => {
          const status = await ctx.db
            .query("deviceStatus")
            .withIndex("by_deviceId", (q) => q.eq("deviceId", device._id))
            .unique();
          const projects = await ctx.db
            .query("projects")
            .withIndex("by_deviceId_and_name", (q) => q.eq("deviceId", device._id))
            .take(L.MAX_PROJECTS);
          return {
            _id: device._id,
            name: device.name,
            online: status?.online ?? false,
            lastSeen: status?.lastSeen ?? device._creationTime,
            projects: projects.map(({ _id, name }) => ({ _id, name })),
          };
        }),
    );
  },
});

// No 0, 1, I, L, O or U: the code is read from a phone and typed on a computer.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 8;

/** An action, because a pairing code needs real random numbers. */
export const createPairCode = action({
  args: {},
  handler: async (ctx): Promise<{ code: string; expiresAt: number }> => {
    const owner = await requireOwner(ctx);
    let code = "";
    while (code.length < CODE_LENGTH) {
      // 240 is the largest multiple of 30 in a byte, so each letter is equally likely.
      const [byte] = crypto.getRandomValues(new Uint8Array(1));
      if (byte < 240) code += ALPHABET[byte % ALPHABET.length];
    }
    const expiresAt: number = await ctx.runMutation(internal.devices.storePairCode, {
      owner,
      codeHash: await sha256(code),
    });
    return { code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt };
  },
});

export const storePairCode = internalMutation({
  args: { owner: v.string(), codeHash: v.string() },
  handler: async (ctx, args) => {
    await limitOrFail(ctx, "pairCode", args.owner);
    // A new code cancels the old one.
    const old = await ctx.db
      .query("pairCodes")
      .withIndex("by_owner", (q) => q.eq("owner", args.owner))
      .take(10);
    for (const row of old) await ctx.db.delete("pairCodes", row._id);
    const expiresAt = Date.now() + L.PAIR_CODE_TTL;
    await ctx.db.insert("pairCodes", { ...args, expiresAt });
    return expiresAt;
  },
});

/** Turn the token off. The computer gets "401" on its next request. */
export const revoke = mutation({
  args: { deviceId: v.id("devices") },
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const device = await ctx.db.get("devices", args.deviceId);
    if (!device || device.owner !== owner) fail("not_found", "This computer does not exist.");
    await ctx.db.patch("devices", device._id, { revokedAt: Date.now(), tokenHash: "" });
    const projects = await ctx.db
      .query("projects")
      .withIndex("by_deviceId_and_name", (q) => q.eq("deviceId", device._id))
      .take(L.MAX_PROJECTS);
    for (const project of projects) await ctx.db.delete("projects", project._id);
    const pending = ctx.db
      .query("commands")
      .withIndex("by_deviceId_and_status", (q) => q.eq("deviceId", device._id).eq("status", "pending"));
    for await (const command of pending) {
      await ctx.db.patch("commands", command._id, {
        status: "failed",
        message: "The computer was removed before it picked this up.",
      });
    }
  },
});

/**
 * Runs only while a computer is online. It marks the computer offline after a
 * silence, so every open page changes at once and no page needs a timer.
 */
export const watch = internalMutation({
  args: { deviceId: v.id("devices") },
  handler: async (ctx, args) => {
    const status = await ctx.db
      .query("deviceStatus")
      .withIndex("by_deviceId", (q) => q.eq("deviceId", args.deviceId))
      .unique();
    if (!status?.online) return;
    const silentAt = status.lastSeen + L.OFFLINE_AFTER;
    if (silentAt <= Date.now()) {
      await ctx.db.patch("deviceStatus", status._id, { online: false });
    } else {
      await ctx.scheduler.runAt(silentAt, internal.devices.watch, args);
    }
  },
});
