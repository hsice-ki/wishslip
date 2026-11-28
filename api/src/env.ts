export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  GENERAL_LIMIT: RateLimit;
  IP_HASH_SECRET: string;
}
