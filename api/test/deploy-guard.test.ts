import { expect, it } from 'vitest';
import { hasPlaceholderDatabaseId } from '../scripts/deploy-guard.mjs';

it('refuses the all-zero placeholder database_id', () => {
  expect(hasPlaceholderDatabaseId('"database_id": "00000000-0000-0000-0000-000000000000"')).toBe(true);
});

it('accepts a real database_id', () => {
  expect(hasPlaceholderDatabaseId('"database_id": "3f2a8c1e-9b7d-4e2a-8f1c-2b6d9e0a7c41"')).toBe(false);
});
