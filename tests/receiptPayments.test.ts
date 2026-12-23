import { describe, expect, test } from 'bun:test';
import { combinablePaymentIds, receiptErrorMessage, selectReceiptPayments } from '../src/lib/receiptPayments';

const payment = (overrides = {}) => ({ id: 'cash', amount: 1370, refused: false,
  locked: false, source: null, policy: { policy_type_parent: 'THIRD_FULL' }, ...overrides });

describe('receipt payment selection', () => {
  test('automatic חובה ₪2288 is not a receipt payment', () => {
    expect(selectReceiptPayments([payment({ id: 'elzami', amount: 2288, locked: true,
      source: 'system', policy: { policy_type_parent: 'ELZAMI' } })])).toEqual([]);
  });
  test('חובה cannot be selected even when unlocked', () => {
    expect(selectReceiptPayments([payment({ policy: { policy_type_parent: 'ELZAMI' } })])).toEqual([]);
  });
  test('select real cash after automatic entry, preserving its amount', () => {
    const cash = payment();
    expect(selectReceiptPayments([payment({ locked: true, source: 'system' }), cash])).toEqual([cash]);
  });
  test('refused payments are excluded', () => {
    expect(selectReceiptPayments([payment({ refused: true })])).toEqual([]);
  });
  test('zero payments are excluded', () => {
    expect(selectReceiptPayments([payment({ amount: 0 })])).toEqual([]);
  });
  test('read actual function error before generic HTTP message', async () => {
    expect(await receiptErrorMessage({ error: { message: 'Edge Function returned a non-2xx status code',
      context: new Response(JSON.stringify({ error: 'specific failure' }), { status: 400 }) } })).toBe('specific failure');
  });
});

describe('several receipts printed as one', () => {
  const receipt = (n: number, o = {}) => ({ client_id: 'c', payment_id: `p${n}`, source: 'auto', receipt_type: 'payment', receipt_number: n, ...o });
  test('receipts of one client are combined, cancelled ones left out', () => {
    expect(combinablePaymentIds([receipt(1), receipt(2), receipt(3, { cancelled_at: 'x' })])).toEqual(['p1', 'p2']);
  });
  test('not for one receipt, two clients, a manual receipt or an accident fee', () => {
    expect(combinablePaymentIds([])).toBe(null);
    expect(combinablePaymentIds([receipt(1), receipt(1)])).toBe(null);
    expect(combinablePaymentIds([receipt(1), receipt(2, { client_id: 'd' })])).toBe(null);
    expect(combinablePaymentIds([receipt(1), receipt(2, { source: 'manual', payment_id: null })])).toBe(null);
    expect(combinablePaymentIds([receipt(1), receipt(2, { receipt_type: 'accident_fee' })])).toBe(null);
  });
});
