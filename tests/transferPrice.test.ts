import { expect, test } from 'bun:test';
import { externalPrice } from '../supabase/functions/_shared/transferPrice';

const rows: Record<string, object> = {
  original: { insurance_price: 300, payed_for_company: 100, transfer_fee_only: false, transferred_from_policy_id: null },
  first: { insurance_price: 50, payed_for_company: 20, transfer_fee_only: true, transferred_from_policy_id: 'original' },
};
const client = {
  from: () => ({ select: () => ({ eq: (_: string, id: string) => ({
    single: async () => ({ data: rows[id] ?? null, error: rows[id] ? null : { message: 'missing' } }) }) }) }),
};

test('a normal policy reports its own price', async () => {
  expect(await externalPrice(client, { insurance_price: 300 }, 'insurance_price')).toBe(300);
});
test('a transferred service still reaches X-Service with its full price', async () => {
  const copy = { insurance_price: 0, payed_for_company: 0, transfer_fee_only: true, transferred_from_policy_id: 'original' };
  expect(await externalPrice(client, copy, 'insurance_price')).toBe(300);
  expect(await externalPrice(client, copy, 'payed_for_company')).toBe(100);
});
test('a second transfer adds the difference paid on the first', async () => {
  const copy = { insurance_price: 0, transfer_fee_only: true, transferred_from_policy_id: 'first' };
  expect(await externalPrice(client, copy, 'insurance_price')).toBe(350);
});
test('a missing original fails instead of reporting 0', async () => {
  const copy = { insurance_price: 0, transfer_fee_only: true, transferred_from_policy_id: 'gone' };
  expect(externalPrice(client, copy, 'insurance_price')).rejects.toThrow();
});
