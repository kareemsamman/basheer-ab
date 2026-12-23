// "إيصال" always prints an AB קבלה. A payment recorded while card payments got
// no receipt is issued one on demand, by the same database rules as new payments.
export interface IssuablePayment {
  id: string;
  amount: number | string;
  refused?: boolean | null;
  locked?: boolean | null;
  source?: string | null;
  policy?: { policy_type_parent?: string | null } | null;
}

export const NO_RECEIPT_ERROR = "لا توجد קבלה لهذه الدفعة";

/** Received office payments with no receipt row at all; a cancelled receipt is never replaced. */
export function paymentsNeedingReceipt<T extends IssuablePayment>(
  payments: T[],
  receipts: { payment_id: string | null }[],
): T[] {
  const withReceipt = new Set(receipts.map((r) => r.payment_id));
  return payments.filter((p) => !withReceipt.has(p.id) && !p.refused && !p.locked &&
    p.source !== "system" && Number(p.amount) > 0 && p.policy?.policy_type_parent !== "ELZAMI");
}

/** "12" for one receipt number, "12–15" for a run, "12–15, 20" when others lie between them; null when none is stored */
export function formatReceiptNumbers(numbers: (number | null)[]): string | null {
  const stored = [...new Set(numbers.filter((n): n is number => n != null))].sort((a, b) => a - b);
  const pad = (n: number) => String(n).padStart(2, "0");
  const runs: number[][] = [];
  for (const n of stored) {
    const run = runs[runs.length - 1];
    if (run && n === run[1] + 1) run[1] = n;
    else runs.push([n, n]);
  }
  return runs.map(([from, to]) => from === to ? pad(from) : `${pad(from)}–${pad(to)}`).join(", ") || null;
}

// deno-lint-ignore no-explicit-any
export async function issueMissingReceipts(supabase: any, payments: IssuablePayment[], receipts: { payment_id: string | null }[]): Promise<boolean> {
  const missing = paymentsNeedingReceipt(payments, receipts);
  for (const payment of missing) {
    const { error } = await supabase.rpc("issue_receipt_for_payment", { p_payment_id: payment.id });
    if (error) throw error;
  }
  return missing.length > 0;
}
