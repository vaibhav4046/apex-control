/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as bridge from "../bridge.js";
import type * as commands from "../commands.js";
import type * as devices from "../devices.js";
import type * as http from "../http.js";
import type * as lib from "../lib.js";
import type * as limits from "../limits.js";
import type * as model from "../model.js";
import type * as replay from "../replay.js";
import type * as runs from "../runs.js";
import type * as sentry from "../sentry.js";
import type * as snapshot from "../snapshot.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  bridge: typeof bridge;
  commands: typeof commands;
  devices: typeof devices;
  http: typeof http;
  lib: typeof lib;
  limits: typeof limits;
  model: typeof model;
  replay: typeof replay;
  runs: typeof runs;
  sentry: typeof sentry;
  snapshot: typeof snapshot;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
  staticHosting: import("@convex-dev/static-hosting/_generated/component.js").ComponentApi<"staticHosting">;
};
