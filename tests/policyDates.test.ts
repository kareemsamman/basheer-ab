import { describe, expect, test } from 'bun:test';
import { calculatePolicyEndDate, calculateRenewalPolicyDates, getPolicyDateChanges, installmentDate, policyPeriodError, toLocalDate } from '../src/lib/policyDates';

test('services starting on 01/12/2026 end on 30/11/2027 in the local calendar', () => {
  expect(calculatePolicyEndDate('2026-12-01')).toBe('2027-11-30');
});

test('correcting the pictured services from 25/11 to 01/12 changes only coverage dates', () => {
  expect(getPolicyDateChanges(
    { start_date: '2026-11-25', end_date: '2027-11-24', issue_date: '2026-11-25' },
    { startDate: '2026-12-01', endDate: '2027-11-30', issueDate: '2026-11-25' },
  )).toEqual({ start_date: '2026-12-01', end_date: '2027-11-30' });
});

test('unchanged third-party policy dates do not produce an update', () => {
  expect(getPolicyDateChanges(
    { start_date: '2026-12-01', end_date: '2027-11-30', issue_date: '2026-11-24' },
    { startDate: '2026-12-01', endDate: '2027-11-30', issueDate: '2026-11-24' },
  )).toEqual({});
});

test('renewal starts the day after the original end date using local calendar arithmetic', () => {
  expect(calculateRenewalPolicyDates('2026-11-13')).toEqual({
    startDate: '2026-11-14',
    endDate: '2027-11-13',
  });
});

test('changing the renewed start to 14/12/2026 sets the end to 13/12/2027', () => {
  expect(calculatePolicyEndDate('2026-12-14')).toBe('2027-12-13');
});

test('correcting the renewed period preserves its independent issue date', () => {
  expect(getPolicyDateChanges(
    { start_date: '2026-11-14', end_date: '2027-11-13', issue_date: '2026-12-14' },
    { startDate: '2026-12-14', endDate: '2027-12-13', issueDate: '2026-12-14' },
  )).toEqual({ start_date: '2026-12-14', end_date: '2027-12-13' });
});

describe('dates near midnight and month ends', () => {
  test('a local midnight stays on its own day', () => {
    expect(toLocalDate(new Date(2027, 0, 1))).toBe('2027-01-01');
    expect(toLocalDate(new Date(2027, 1, 0))).toBe('2027-01-31');
  });
  test('installments stay one per month at month ends', () => {
    const from = new Date(2026, 11, 29);
    expect([0, 1, 2, 3].map(i => installmentDate(i, from))).toEqual(['2026-12-29', '2027-01-29', '2027-02-28', '2027-03-29']);
  });
  test('refuses a period that ends before it starts', () => {
    expect(policyPeriodError('2027-01-04', '2026-12-31')).not.toBeNull();
    expect(policyPeriodError('2027-01-04', '')).not.toBeNull();
    expect(policyPeriodError('2027-01-04', '2028-01-03')).toBeNull();
  });
});
