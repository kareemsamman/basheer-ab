// A payment with no receipt of ours must never be printed as an אישור תשלום:
// a card gets Tranzila's קבלה, anything else is refused.
export interface NoReceiptPayment {
  id: string;
  payment_type?: string | null;
  tranzila_receipt_url?: string | null;
}

export const NO_RECEIPT_ERROR = "لا توجد קבלה لهذه الدفعة";
export const SEVERAL_CARDS_ERROR = "لكل دفعة بطاقة קבלה خاصة بها من ترانزيلا؛ افتحها من سجل الدفعات";

/** The one card payment whose Tranzila קבלה stands in for the missing receipt. */
export function cardForProviderReceipt<T extends NoReceiptPayment>(payments: T[]): { card?: T; error?: string } {
  const cards = payments.filter((p) => p.payment_type === "visa");
  if (cards.length === 0) return { error: NO_RECEIPT_ERROR };
  if (cards.length > 1) return { error: SEVERAL_CARDS_ERROR };
  return { card: cards[0] };
}

/** Stored Tranzila קבלה, or one issued now through the existing invoice function. */
export async function tranzilaReceiptUrl(
  supabaseUrl: string,
  serviceKey: string,
  payment: NoReceiptPayment,
): Promise<{ url?: string; error?: string }> {
  if (payment.tranzila_receipt_url) return { url: payment.tranzila_receipt_url };
  const res = await fetch(`${supabaseUrl}/functions/v1/tranzila-create-invoice`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceKey}` },
    body: JSON.stringify({ payment_id: payment.id }),
  });
  const body = await res.json().catch(() => null);
  if (body?.success && body.receipt_url) return { url: body.receipt_url };
  console.error("[cardReceipt] Tranzila receipt failed", res.status, body?.error, body?.provider_raw);
  return { error: body?.error || "تعذّر إصدار קבלה من ترانزيلا" };
}
