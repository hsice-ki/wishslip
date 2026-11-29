// The all-zero id is the placeholder in wrangler.jsonc until `wrangler d1 create` runs.
const PLACEHOLDER_DATABASE_ID = /"database_id"\s*:\s*"0{8}-0{4}-0{4}-0{4}-0{12}"/;

export function hasPlaceholderDatabaseId(wranglerText) {
  return PLACEHOLDER_DATABASE_ID.test(wranglerText);
}
