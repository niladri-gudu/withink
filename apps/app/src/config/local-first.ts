import "server-only";

/**
 * Rollout switch for the Phase D local-first navigation paths.
 *
 * Unset (or any value other than "0") keeps the local-first reads enabled.
 * Setting `ZK_LOCAL_FIRST=0` makes every route fall back to the server-read
 * path without touching the encrypted data model — the rollback lever for the
 * rollout, verifiable on the owner account before enabling it broadly.
 */
export const LOCAL_FIRST_ENABLED = process.env.ZK_LOCAL_FIRST !== "0";
