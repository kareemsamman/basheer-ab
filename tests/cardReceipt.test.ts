import { describe, expect, test } from 'bun:test';
import { cardForProviderReceipt, NO_RECEIPT_ERROR, SEVERAL_CARDS_ERROR } from '../supabase/functions/_shared/cardReceipt';

describe('payments without a receipt of ours never print אישור תשלום', () => {
  test('a single card payment uses its Tranzila קבלה', () => {
    const card = { id: 'a', payment_type: 'visa', tranzila_receipt_url: 'https://my.tranzila.com/doc' };
    expect(cardForProviderReceipt([card])).toEqual({ card });
  });
  test('cash without a receipt is refused, not confirmed', () => {
    expect(cardForProviderReceipt([{ id: 'c', payment_type: 'cash' }])).toEqual({ error: NO_RECEIPT_ERROR });
  });
  test('several card payments are not merged into one document', () => {
    expect(cardForProviderReceipt([{ id: 'a', payment_type: 'visa' }, { id: 'b', payment_type: 'visa' }]))
      .toEqual({ error: SEVERAL_CARDS_ERROR });
  });
});
