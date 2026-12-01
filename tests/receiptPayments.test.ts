import { describe, expect, test } from 'bun:test';
import { cardReceiptUrl, receiptErrorMessage, selectReceiptPayments } from '../src/lib/receiptPayments';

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

describe('card receipt routing', () => {
  const url = 'https://my.tranzila.com/api/get_financial_document/key';
  test('card payment with a Tranzila קבלה opens it instead of אישור תשלום', () => {
    expect(cardReceiptUrl({ payment_type: 'visa', refused: false, tranzila_receipt_url: url })).toBe(url);
  });
  test('card payment without a Tranzila קבלה keeps our printing', () => {
    expect(cardReceiptUrl({ payment_type: 'visa', refused: false, tranzila_receipt_url: null })).toBeNull();
  });
  test('cash and refused card payments keep our printing', () => {
    expect(cardReceiptUrl({ payment_type: 'cash', refused: false, tranzila_receipt_url: url })).toBeNull();
    expect(cardReceiptUrl({ payment_type: 'visa', refused: true, tranzila_receipt_url: url })).toBeNull();
  });
});
