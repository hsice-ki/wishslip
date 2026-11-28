export type Theme =
  | 'plain'
  | 'birthday'
  | 'christmas'
  | 'valentines'
  | 'hanukkah'
  | 'eid'
  | 'diwali';
export type Occasion = 'birthday' | 'christmas' | 'valentines' | 'other';
export type ListKind = 'main' | 'occasion';
export type Role = 'owner' | 'viewer';

export interface List {
  id: string;
  kind: ListKind;
  title: string;
  ownerName: string | null;
  occasion: Occasion | null;
  theme: Theme;
  eventDate: string | null;
  ended: boolean;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Item {
  id: string;
  url: string | null;
  title: string;
  imageUrl: string | null;
  siteName: string | null;
  siteIcon: string | null;
  price: string | null;
  note: string | null;
  starred: boolean;
  position: number;
  claim: { taken: true; name: string | null } | null;
}

export type ItemInput = {
  url?: string | null;
  title: string;
  imageUrl?: string | null;
  siteName?: string | null;
  siteIcon?: string | null;
  price?: string | null;
  note?: string | null;
  starred?: boolean;
};

export type ListData = { list: List; items: Item[]; role: Role };

export type Unfurl = {
  title: string | null;
  imageUrl: string | null;
  siteName: string | null;
  siteIcon: string | null;
  price: string | null;
};
