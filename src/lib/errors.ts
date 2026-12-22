import * as Sentry from "@sentry/react";
import { ConvexError } from "convex/values";

/** Text for the person. An expected refusal has its own text; the rest is a bug and is reported. */
export function errorText(error: unknown): string {
  if (error instanceof ConvexError) {
    const data: unknown = error.data;
    if (typeof data === "object" && data !== null && "message" in data) return String(data.message);
  }
  Sentry.captureException(error);
  return "Something went wrong. Check your connection and try again.";
}
