// Money rules of a policy transfer. The original policy keeps its price, payments
// and debt; the new file starts at 0 and only carries the transfer fee and the
// price difference. Mirrors public.transfer_policies in the database.

export type TransferDifferenceType = 'none' | 'customer_pays' | 'refund';

export interface TransferChargesInput {
  feeCompany: number;
  feeProfit: number;
  differenceType: TransferDifferenceType;
  differenceCustomer: number;
  differenceCompany: number;
}

export function transferTotals(input: TransferChargesInput) {
  const customerDifference = input.differenceType === 'none' ? 0 : input.differenceCustomer;
  const companyDifference = input.differenceType === 'none' ? 0 : input.differenceCompany;
  const sign = input.differenceType === 'refund' ? -1 : 1;
  const fee = input.feeCompany + input.feeProfit;
  return {
    fee,
    // Goes on the new file as the customer's debt (a refund goes to the wallet instead)
    customerOwes: fee + (input.differenceType === 'customer_pays' ? customerDifference : 0),
    // Negative when the company owes the office back
    companyDue: input.feeCompany + sign * companyDifference,
    profit: input.feeProfit + sign * (customerDifference - companyDifference),
  };
}

const SERVICE_TYPES = ['ROAD_SERVICE', 'ACCIDENT_FEE_EXEMPTION'];

// The fee goes on the insurance itself, not on whichever member the dialog was opened
// from: a service add-on's price is synced to X-Service, and ELZAMI gets no receipt number.
export function transferChargeTarget<T extends { id: string; policy_type_parent: string }>(policies: T[]): T | undefined {
  return policies.find(p => p.policy_type_parent === 'THIRD_FULL')
    ?? policies.find(p => p.policy_type_parent !== 'ELZAMI' && !SERVICE_TYPES.includes(p.policy_type_parent))
    ?? policies.find(p => p.policy_type_parent !== 'ELZAMI')
    ?? policies[0];
}

interface TransferFlags {
  transferred?: boolean | null;
  transfer_keeps_balance?: boolean | null;
}

// Transfers made before the new-file model moved the money to the new policy, so their
// originals count as 0. Later originals keep their money and count like any policy.
export function isEmptiedByTransfer(policy: TransferFlags): boolean {
  return policy.transferred === true && !policy.transfer_keeps_balance;
}

// What a policy adds to a customer's total: nothing once an old transfer moved its price,
// and the transfer fee on top for a policy opened by a transfer.
export function chargedPrice(policy: TransferFlags & {
  insurance_price: number;
  office_commission?: number | null;
  transfer_fee_only?: boolean | null;
}): number {
  if (isEmptiedByTransfer(policy)) return 0;
  return policy.insurance_price + (policy.transfer_fee_only ? policy.office_commission || 0 : 0);
}

// Profit after editing a transfer file. Pricing rules never apply to it, so only the
// edited amounts move the profit.
export function transferFileProfit(
  stored: { insurance_price: number; office_commission?: number | null; payed_for_company: number | null; profit: number | null },
  edited: { insurancePrice: number; officeCommission?: number; companyPayment: number },
): number {
  const commissionChange = edited.officeCommission === undefined
    ? 0 : edited.officeCommission - (stored.office_commission || 0);
  return (stored.profit || 0)
    + (edited.insurancePrice - stored.insurance_price)
    + commissionChange
    - (edited.companyPayment - (stored.payed_for_company || 0));
}
