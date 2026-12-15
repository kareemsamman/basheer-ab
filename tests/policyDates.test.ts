import { expect, test } from 'bun:test';
import { calculatePolicyEndDate, calculateRenewalPolicyDates, getPolicyDateChanges } from '../src/lib/policyDates';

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
