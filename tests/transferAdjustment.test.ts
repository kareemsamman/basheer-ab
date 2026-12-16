import { describe, expect, test } from 'bun:test';
import { chargedPrice, isEmptiedByTransfer, transferChargeTarget, transferFileProfit, transferTotals } from '../src/lib/transferAdjustment';

const fee = { feeCompany: 25, feeProfit: 125 };

describe('transfer charges', () => {
  test('a 150 fee is owed by the customer: 25 to the company, 125 profit', () => {
    expect(transferTotals({ ...fee, differenceType: 'none', differenceCustomer: 0, differenceCompany: 0 }))
      .toEqual({ fee: 150, customerOwes: 150, companyDue: 25, profit: 125 });
  });
  test('a comprehensive difference adds to both sides', () => {
    expect(transferTotals({ ...fee, differenceType: 'customer_pays', differenceCustomer: 400, differenceCompany: 300 }))
      .toEqual({ fee: 150, customerOwes: 550, companyDue: 325, profit: 225 });
  });
  test('a refund never lowers the fee; the company owes back', () => {
    expect(transferTotals({ ...fee, differenceType: 'refund', differenceCustomer: 400, differenceCompany: 500 }))
      .toEqual({ fee: 150, customerOwes: 150, companyDue: -475, profit: 225 });
  });
  test('amounts left in hidden difference fields are ignored', () => {
    expect(transferTotals({ ...fee, differenceType: 'none', differenceCustomer: 400, differenceCompany: 300 }).customerOwes).toBe(150);
  });
});

describe('which policy carries the fee', () => {
  const p = (id: string, policy_type_parent: string) => ({ id, policy_type_parent });
  test('third/full wins over the member the dialog was opened from', () => {
    expect(transferChargeTarget([p('e', 'ELZAMI'), p('r', 'ROAD_SERVICE'), p('t', 'THIRD_FULL')])?.id).toBe('t');
  });
  test('another insurance wins over a service, a service over compulsory', () => {
    expect(transferChargeTarget([p('r', 'ROAD_SERVICE'), p('c', 'CIVIL_LIABILITY')])?.id).toBe('c');
    expect(transferChargeTarget([p('e', 'ELZAMI'), p('r', 'ROAD_SERVICE')])?.id).toBe('r');
    expect(transferChargeTarget([p('e', 'ELZAMI')])?.id).toBe('e');
  });
});

describe('counting transferred policies', () => {
  test('only old-model originals count as 0', () => {
    expect(isEmptiedByTransfer({ transferred: true, transfer_keeps_balance: false })).toBe(true);
    expect(isEmptiedByTransfer({ transferred: true, transfer_keeps_balance: true })).toBe(false);
    expect(isEmptiedByTransfer({ transferred: false, transfer_keeps_balance: false })).toBe(false);
  });
  test('a transferred price is charged once, in both models', () => {
    const oldPair = [
      { insurance_price: 3000, transferred: true, transfer_keeps_balance: false },
      { insurance_price: 3000, transferred: false },
    ];
    const newPair = [
      { insurance_price: 3000, transferred: true, transfer_keeps_balance: true },
      { insurance_price: 0, office_commission: 150, transferred: false, transfer_fee_only: true },
    ];
    expect(oldPair.reduce((sum, p) => sum + chargedPrice(p), 0)).toBe(3000);
    expect(newPair.reduce((sum, p) => sum + chargedPrice(p), 0)).toBe(3150);
  });
  test('editing a transfer file moves profit only by what changed', () => {
    const stored = { insurance_price: 0, office_commission: 150, payed_for_company: 25, profit: 125 };
    expect(transferFileProfit(stored, { insurancePrice: 0, officeCommission: 150, companyPayment: 25 })).toBe(125);
    expect(transferFileProfit(stored, { insurancePrice: 0, officeCommission: 200, companyPayment: 25 })).toBe(175);
    expect(transferFileProfit(stored, { insurancePrice: 100, companyPayment: 85 })).toBe(165);
  });
});
