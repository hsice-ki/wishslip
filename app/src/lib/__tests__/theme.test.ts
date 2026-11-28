import { statusBarStyle } from '../theme';

test('status bar text contrasts with the ground in each scheme', () => {
  expect(statusBarStyle('light')).toBe('dark');
  expect(statusBarStyle('dark')).toBe('light');
});
