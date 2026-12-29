import { expect, test } from 'bun:test';
import { formatTypedDate, parseTypedDate } from '../src/lib/dateInput';
import { calculateRenewalPolicyDates, followMainPeriod } from '../src/lib/policyDates';

const type = (keys: string, start = '') =>
  [...keys].reduce((text, key) => formatTypedDate(text + key, text, true), start);

test('typing digits adds the slashes', () => {
  expect(type('15012027')).toBe('15/01/2027');
});

test('typing the slashes by hand, with one-digit day and month, keeps the date', () => {
  expect(type('15/01/2027')).toBe('15/01/2027');
  expect(type('1/2/2027')).toBe('1/2/2027');
  expect(parseTypedDate('1/2/2027')).toBe('2027-02-01');
});

test('replacing only the day never moves digits into the month or year', () => {
  expect(formatTypedDate('1/12/2026', '29/12/2026', false)).toBe('1/12/2026');
  expect(formatTypedDate('15/12/2026', '1/12/2026', false)).toBe('15/12/2026');
});

test('deleting backwards does not add slashes again', () => {
  expect(formatTypedDate('29/12', '29/12/', true)).toBe('29/12');
  expect(formatTypedDate('29/1', '29/12', true)).toBe('29/1');
});

test('pasted dates and Arabic digits are understood', () => {
  expect(formatTypedDate('2027-01-15', '', true)).toBe('15/01/2027');
  expect(formatTypedDate('15.01.2027', '', true)).toBe('15/01/2027');
  expect(formatTypedDate('١٥٠١٢٠٢٧', '', true)).toBe('15/01/2027');
});

test('a whole date entered over the old one replaces it', () => {
  expect(formatTypedDate('15012027', '29/12/2026', true)).toBe('15/01/2027');
});

test('a two-digit year counts only once typing is finished', () => {
  expect(parseTypedDate('15/01/27')).toBeNull();
  expect(parseTypedDate('15/01/27', { finished: true })).toBe('2027-01-15');
  expect(parseTypedDate('15/01/85', { finished: true, birthDate: true })).toBe('1985-01-15');
});

test('dates that do not exist are refused instead of changed', () => {
  expect(parseTypedDate('31/02/2027')).toBeNull();
  expect(parseTypedDate('15/13/2027')).toBeNull();
});

test('add-ons on the main period follow it, an add-on with its own period does not', () => {
  const elzami = { type: 'elzami', start_date: '2027-01-01', end_date: '2027-12-31' };
  const road = { type: 'road_service', start_date: '2026-12-29', end_date: '2027-12-28' };
  expect(followMainPeriod(
    [elzami, road],
    { start_date: '2026-12-29', end_date: '2027-12-28' },
    { start_date: '2027-01-15', end_date: '2028-01-14' },
  )).toEqual([elzami, { type: 'road_service', start_date: '2027-01-15', end_date: '2028-01-14' }]);
});

test('the pictured package renews each component from its own end date', () => {
  expect(calculateRenewalPolicyDates('2027-01-14').startDate).toBe('2027-01-15');
  expect(calculateRenewalPolicyDates('2026-12-31')).toEqual({ startDate: '2027-01-01', endDate: '2027-12-31' });
});
