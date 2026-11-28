import { ApiError, errorMessage } from './api';
import type { Unfurl } from './types';
import { toHttpUrl } from './wishes';

export type Field = keyof Unfurl;

const LIMITS: Record<Field, number> = {
  title: 200,
  price: 100,
  siteName: 200,
  imageUrl: 2048,
  siteIcon: 2048,
};
const FIELDS = Object.keys(LIMITS) as Field[];

export type Draft = {
  values: Record<Field, string>;
  /** Fields whose value came with the current link, not from the keyboard. */
  auto: Partial<Record<Field, boolean>>;
  link: string;
};

const normal = (url: string) => toHttpUrl(url) ?? url.trim();

export function startDraft(
  initial: Partial<Record<Field | 'url', string | null>> & { id?: string },
): Draft {
  const link = normal(initial.url ?? '');
  // A saved wish's shop details belong to its link. A shared title is machine made too.
  const auto: Field[] = !link
    ? []
    : initial.id
      ? ['imageUrl', 'price', 'siteName', 'siteIcon']
      : ['title'];
  return {
    values: Object.fromEntries(FIELDS.map((f) => [f, initial[f] ?? ''])) as Draft['values'],
    auto: Object.fromEntries(auto.map((f) => [f, true])),
    link,
  };
}

export function typed(draft: Draft, field: Field, value: string): Draft {
  return {
    ...draft,
    values: { ...draft.values, [field]: value },
    auto: { ...draft.auto, [field]: false },
  };
}

/** Details of the old link are dropped as soon as the link changes. */
export function relinked(draft: Draft, url: string): Draft {
  const link = normal(url);
  if (link === draft.link) return draft;
  const values = { ...draft.values };
  for (const field of FIELDS) if (draft.auto[field]) values[field] = '';
  return { values, auto: {}, link };
}

/** Fills empty and looked-up fields. Anything typed by hand stays. */
export function filledIn(draft: Draft, found: Unfurl): Draft {
  const values = { ...draft.values };
  const auto = { ...draft.auto };
  for (const field of FIELDS) {
    const value = found[field]?.slice(0, LIMITS[field]);
    if (value && (auto[field] || !values[field])) {
      values[field] = value;
      auto[field] = true;
    }
  }
  return { ...draft, values, auto };
}

const UNOPENED = 'Could not open that link. Check it and try again, or fill in the details below.';

/** What to say when the lookup itself failed. A bad request means the link was turned down. */
export function lookupFailure(error: unknown): string {
  if (error instanceof ApiError && error.code === 'bad_request') return UNOPENED;
  return `Could not read that page. ${errorMessage(error)} You can fill in the details below.`;
}

/** What to say about an answer without a title, or null when there is one. */
export function lookupProblem({ title, imageUrl, price, siteName }: Unfurl): string | null {
  if (title) return null;
  if (imageUrl || price || siteName) {
    return 'The shop did not share the details. Fill them in below.';
  }
  // shortcut: a bare page looks the same as a failed one; have the API report reach if that matters.
  return UNOPENED;
}

/** Resolves null for an answer that a newer lookup or a changed link has overtaken. */
export function createLookup(unfurl: (url: string) => Promise<Unfurl>) {
  let current = '';
  return {
    changed(url: string) {
      current = normal(url);
    },
    async run(link: string): Promise<{ found: Unfurl } | { error: unknown } | null> {
      current = link;
      try {
        const found = await unfurl(link);
        return current === link ? { found } : null;
      } catch (error) {
        return current === link ? { error } : null;
      }
    },
  };
}
