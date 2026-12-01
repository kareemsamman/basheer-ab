export interface ReceiptCandidate {
  id: string;
  amount: number | string;
  refused: boolean | null;
  locked: boolean | null;
  source: string | null;
  policy: { policy_type_parent: string } | null;
}

export function selectReceiptPayments<T extends ReceiptCandidate>(payments: T[]): T[] {
  return payments.filter(payment => !payment.refused && !payment.locked &&
    payment.source !== 'system' && Number(payment.amount) > 0 &&
    payment.policy?.policy_type_parent !== 'ELZAMI');
}

/** A card charged through Tranzila already has its official קבלה there; ours would only be an אישור תשלום. */
export function cardReceiptUrl(payment: {
  payment_type?: string | null;
  refused?: boolean | null;
  tranzila_receipt_url?: string | null;
} | null | undefined): string | null {
  if (!payment || payment.payment_type !== 'visa' || payment.refused) return null;
  return payment.tranzila_receipt_url || null;
}

export async function receiptErrorMessage(result: {
  data?: { error?: string } | null;
  error?: { message?: string; context?: Response } | string | null;
}): Promise<string> {
  if (result.data?.error) return result.data.error;
  if (typeof result.error === 'string') return result.error;
  const response = result.error?.context;
  if (response instanceof Response) {
    try {
      const body = await response.clone().json();
      if (typeof body.error === 'string') return body.error;
      if (typeof body.message === 'string') return body.message;
    } catch { /* Keep a readable fallback for non-JSON responses. */ }
  }
  const message = result.error?.message;
  return message && !message.includes('non-2xx') ? message : 'تعذّر فتح فاتورة الدفع؛ حاول مرة أخرى';
}