import { describe, expect, test } from 'bun:test';
import { formatReceiptNumbers, paymentsNeedingReceipt } from '../supabase/functions/_shared/receiptIssue';

const pay = (o = {}) => ({ id: 'p', amount: 1300, refused: false, locked: false, source: 'user',
  payment_type: 'visa', policy: { policy_type_parent: 'THIRD_FULL' }, ...o });

describe('إيصال prints an AB קבלה for every received office payment', () => {
  test('card payment ₪1300 without a receipt is issued one', () => {
    const card = pay();
    expect(paymentsNeedingReceipt([card], [])).toEqual([card]);
  });
  test('a payment that has a receipt, even a cancelled one, never gets a second', () => {
    expect(paymentsNeedingReceipt([pay()], [{ payment_id: 'p' }])).toEqual([]);
  });
  test('חובה, automatic, refused and ₪0 payments get none', () => {
    expect(paymentsNeedingReceipt([
      pay({ policy: { policy_type_parent: 'ELZAMI' } }), pay({ locked: true }), pay({ source: 'system' }),
      pay({ refused: true }), pay({ amount: 0 }),
    ], [])).toEqual([]);
  });
});

describe('the numbers printed on one document', () => {
  test('one, a run, and receipts with others between them', () => {
    expect(formatReceiptNumbers([7])).toBe('07');
    expect(formatReceiptNumbers([4647, 4645, 4646, 4645])).toBe('4645–4647');
    expect(formatReceiptNumbers([4650, 4645, 4646])).toBe('4645–4646, 4650');
    expect(formatReceiptNumbers([null])).toBe(null);
  });
});
