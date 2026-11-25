export interface CollectionPolicy {
  id: string;
  policy_type_parent: string;
  insurance_price: number;
  office_commission?: number | null;
}

export interface CollectionPayment {
  amount: number;
  refused?: boolean | null;
  cheque_status?: string | null;
  locked?: boolean | null;
  source?: string | null;
}

export function isCollectedPayment(payment: CollectionPayment): boolean {
  return !payment.refused && payment.cheque_status !== 'returned' &&
    !payment.locked && payment.source !== 'system';
}

export function collectionPrice(policies: CollectionPolicy[]): number {
  return policies.reduce((sum, policy) => sum +
    (policy.policy_type_parent === 'ELZAMI' ? 0 : policy.insurance_price) +
    (policy.office_commission || 0), 0);
}

export function collectedTotal(payments: CollectionPayment[]): number {
  return payments.filter(isCollectedPayment).reduce((sum, payment) => sum + payment.amount, 0);
}

export function collectionTarget(policies: CollectionPolicy[]): string | undefined {
  return policies.find(policy => policy.policy_type_parent !== 'ELZAMI')?.id ?? policies[0]?.id;
}

export function allocateCollectedTotal(policies: CollectionPolicy[], paid: number) {
  let pool = Math.max(0, paid);
  return [...policies].sort((a, b) => collectionPrice([a]) - collectionPrice([b])).map(policy => {
    const price = collectionPrice([policy]);
    const covered = Math.min(pool, price);
    pool -= covered;
    return { id: policy.id, price, paid: covered, remaining: price - covered };
  });
}

// A non-compulsory main policy is itself the Visa target. Only use an addon
// when the main policy is compulsory; the same selection is used when saving.
export function visaTargetAddon<T extends { type: string; enabled: boolean }>(
  mainType: string, addons: T[],
): T | undefined {
  if (mainType !== 'ELZAMI') return undefined;
  return addons.find(addon => addon.enabled && addon.type !== 'elzami');
}