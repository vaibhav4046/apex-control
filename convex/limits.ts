const SECOND = 1000;
const MINUTE = 60 * SECOND;

export const PAIR_CODE_TTL = 10 * MINUTE;
export const COMMAND_TTL = { start: 2 * MINUTE, stop: MINUTE, apply: 2 * MINUTE };
/** Time a computer has to report a result after it claims a command. */
export const RESULT_TTL = 5 * MINUTE;
/** The bridge polls every 2 to 5 s. After this much silence the computer is offline. */
export const OFFLINE_AFTER = 45 * SECOND;
/** Write "last seen" at most this often. */
export const HEARTBEAT_EVERY = 15 * SECOND;
export const REPLAY_TTL = 30 * MINUTE;
export const RUN_TTL = 14 * 24 * 60 * MINUTE;

export const MAX_DEVICES = 5;
export const MAX_PROJECTS = 20;
export const MAX_RUNS = 50;
export const MAX_TASKS = 40;
export const MAX_FILES = 40;
export const MAX_LOG_LINES = 500;
export const MAX_LOG_BATCH = 100;
export const MAX_CLAIM = 5;

export const MAX_NAME = 60;
export const MAX_GOAL = 2000;
export const MAX_TITLE = 200;
export const MAX_SUMMARY = 1000;
export const MAX_LINE = 400;
export const MAX_REPORT = 8000;
export const MAX_DIFF_BYTES = 400_000;
export const MAX_BODY_BYTES = 900_000;
