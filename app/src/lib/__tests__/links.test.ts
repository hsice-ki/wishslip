import { linkRoute } from '../share';
import { monthCells, shiftMonth } from '../wishes';

jest.mock('../links', () => ({ webOrigin: () => 'https://wish.example' }));

const ID = 'abcdefghijklmnopqrstuv';
const TOKEN = 'a'.repeat(43);

test('a pasted link goes to the list or to the edit confirm screen, never with the token', () => {
  expect(linkRoute(`see https://wish.example/l/${ID} please`)).toEqual({
    pathname: '/l/[id]',
    params: { id: ID },
  });
  expect(linkRoute(`mine: https://wish.example/e/${ID}#${TOKEN}`)).toEqual({
    pathname: '/e/[id]',
    params: { id: ID },
  });
  expect(linkRoute('https://wish.example/l/short')).toBeNull();
  expect(linkRoute(`https://shop.example/l/${ID}`)).toBeNull();
});

test('month grids start on the right weekday and cross years', () => {
  // March 1, 2027 is a Monday.
  expect(monthCells('2027-03').slice(0, 2)).toEqual([null, '2027-03-01']);
  expect(monthCells('2028-02').filter(Boolean)).toHaveLength(29);
  expect(shiftMonth('2027-12', 1)).toBe('2028-01');
});
