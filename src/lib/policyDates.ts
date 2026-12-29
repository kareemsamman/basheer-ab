import { addDays, addMonths, addYears, format, isValid, parseISO, subDays } from 'date-fns';

// Policy periods are local calendar dates, never UTC timestamps.
// (toISOString() moves a local midnight to the previous day.)
export function toLocalDate(date: Date): string {
  return format(date, 'yyyy-MM-dd');
}

export function todayDate(): string {
  return toLocalDate(new Date());
}

/** Monthly installments: 31/01 is followed by 28/02, never by a second payment in March. */
export function installmentDate(monthsAhead: number, from: Date = new Date()): string {
  return toLocalDate(addMonths(from, monthsAhead));
}

/** The reason a policy period can't be saved, or null when it is fine. */
export function policyPeriodError(startDate?: string | null, endDate?: string | null): string | null {
  if (!startDate) return 'تاريخ البداية مطلوب';
  if (!endDate) return 'تاريخ النهاية مطلوب';
  if (endDate < startDate) return 'تاريخ النهاية يجب أن يكون بعد تاريخ البداية';
  return null;
}

export function calculatePolicyEndDate(startDate: string): string {
  const start = parseISO(startDate);
  if (!isValid(start)) return '';
  return format(subDays(addYears(start, 1), 1), 'yyyy-MM-dd');
}

export function calculateRenewalPolicyDates(originalEndDate: string): { startDate: string; endDate: string } {
  const start = addDays(parseISO(originalEndDate), 1);
  if (!isValid(start)) return { startDate: '', endDate: '' };
  const startDate = format(start, 'yyyy-MM-dd');
  return { startDate, endDate: calculatePolicyEndDate(startDate) };
}

interface Period {
  start_date?: string;
  end_date?: string;
}

/**
 * Package add-ons follow the main policy's period until they are given their own: an add-on still
 * on the previous main period moves with it, one with different dates stays as entered.
 */
export function followMainPeriod<T extends Period>(addons: T[], previous: Period, next: Period): T[] {
  return addons.map(addon =>
    addon.start_date && addon.start_date === previous.start_date && addon.end_date === previous.end_date
      ? { ...addon, start_date: next.start_date, end_date: next.end_date }
      : addon,
  );
}

export function getPolicyDateChanges(
  original: { start_date: string; end_date: string; issue_date?: string | null },
  edited: { startDate: string; endDate: string; issueDate: string },
): { start_date?: string; end_date?: string; issue_date?: string } {
  const changes: { start_date?: string; end_date?: string; issue_date?: string } = {};
  if (edited.startDate !== original.start_date) changes.start_date = edited.startDate;
  if (edited.endDate !== original.end_date) changes.end_date = edited.endDate;
  const issueDate = edited.issueDate || edited.startDate;
  if (issueDate !== (original.issue_date || original.start_date)) changes.issue_date = issueDate;
  return changes;
}
