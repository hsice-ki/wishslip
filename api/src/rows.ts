export interface ListRow {
  id: string;
  owner_key_hash: string;
  edit_token_hash: string | null;
  kind: 'main' | 'occasion';
  title: string;
  owner_name: string | null;
  occasion: string | null;
  theme: string;
  event_date: string | null;
  created_at: string;
  updated_at: string;
  last_active_at: string;
}

export interface ItemRow {
  id: string;
  list_id: string;
  url: string | null;
  title: string;
  image_url: string | null;
  site_name: string | null;
  site_icon: string | null;
  price: string | null;
  note: string | null;
  starred: number;
  position: number;
  claim_token_hash: string | null;
  claim_name: string | null;
}

export type Role = 'owner' | 'viewer';
export type NewList = Pick<ListRow, 'kind' | 'title' | 'owner_name' | 'occasion' | 'theme' | 'event_date'>;
export type ListChanges = Partial<Omit<NewList, 'kind'>>;
export type ItemChanges = Partial<
  Pick<ItemRow, 'url' | 'title' | 'image_url' | 'site_name' | 'site_icon' | 'price' | 'note' | 'starred'>
>;

export const MAX_WISHES = 500;

// Column names come only from the validators' fixed keys, never from the request.
export function assignments(changes: object) {
  const entries = Object.entries(changes);
  return { sql: entries.map(([column]) => `${column} = ?`), values: entries.map(([, value]) => value) };
}
