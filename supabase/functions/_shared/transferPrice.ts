type PriceField = "insurance_price" | "payed_for_company";

/**
 * Amount to report outside AB. A policy opened by a transfer is priced 0 in AB (the
 * money stays on the original), but X-Service keeps one full invoice per policy - so
 * it gets the original amount plus any difference added on the way.
 */
export async function externalPrice(
  supabase: any,
  policy: Partial<Record<PriceField, number | null>> & {
    transfer_fee_only?: boolean | null;
    transferred_from_policy_id?: string | null;
  },
  field: PriceField,
): Promise<number> {
  let price = Number(policy[field]) || 0;
  let current = policy;
  while (current.transfer_fee_only && current.transferred_from_policy_id) {
    const { data, error } = await supabase
      .from("policies")
      .select("insurance_price, payed_for_company, transfer_fee_only, transferred_from_policy_id")
      .eq("id", current.transferred_from_policy_id)
      .single();
    if (error || !data) throw new Error("Original policy of the transfer not found");
    current = data;
    price += Number(data[field]) || 0;
  }
  return price;
}
