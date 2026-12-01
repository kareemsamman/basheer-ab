# Receipt routing
- Receipt generators and automatic printing retain the behavior before the provider-routing change; AB numbering comes only from stored receipts, so reverting printing must not invent receipt records or numbers.
- Receipt actions open the stored Tranzila document for a card payment that has one (`cardReceiptUrl`); our generator would only produce an אישור תשלום for it.
- Success-dialog receipt actions share eligible-payment selection from `src/lib/receiptPayments`; automatic חובה entries must never become print or send targets.

# Client numbering
- Generate client file numbers with the database sequence and check all existing clients, including archived clients, before returning a number; imports can put stored numbers ahead of the sequence.

# Transfer accounting
- Keep transfer price differences separate from collection confirmation and preserve office commission on replacement policies; otherwise transfers can erase debt or invent cash payments.

# Client phone validation
- Share primary-phone validation across client forms and policy wizard, backed by database insert/phone-change and policy insert/client-change triggers; this covers all creation paths without blocking unrelated edits to legacy records.

# Policy date editing
- Use local calendar arithmetic from `src/lib/policyDates` for package periods, and write only changed dates on date-only edits; this avoids timezone shifts and preserves stored prices, costs, profits, commissions, and accounting dates.

# Package collection
- Use shared collection helpers to exclude compulsory premiums and automatic placeholders from new agency collection; choose the same non-compulsory Visa component during temporary creation and final save so each main/addon policy is saved exactly once.

# X-Service invoice identity
- Resolve lifecycle targets from original stored X-Service creation acknowledgements, never from changed dates or CRM policy numbers, and verify updated dates on the same remote invoice before reporting sync success; duplicate car/service records otherwise make updates ambiguous.