# Receipt routing
- Every received office payment, cards charged through Tranzila included, gets a stored AB receipt from the database; receipt actions print only that receipt and never an אישור תשלום. A payment left without one is issued its receipt on demand through `issue_receipt_for_payment`; the Tranzila document is a separate action.
- Success-dialog receipt actions share eligible-payment selection from `src/lib/receiptPayments`; automatic חובה entries must never become print or send targets.

# Client numbering
- Generate client file numbers with the database sequence and check all existing clients, including archived clients, before returning a number; imports can put stored numbers ahead of the sequence.

# Transfer accounting
- A transfer opens a new file through the `transfer_policies` RPC (one transaction): the original keeps its price, payments, company cost and debt (`transfer_keeps_balance`), and the new policy starts at 0 (`transfer_fee_only`) with only the transfer fee in `office_commission` and the price difference in `insurance_price`. Never copy the original price or move its payments.
- Originals transferred before this model have neither flag and count as 0; test with `isEmptiedByTransfer`, not `transferred` alone. Pricing rules never apply to a transfer file.
- Cash is recorded at transfer only when collection is explicitly confirmed.

# Client phone validation
- Share primary-phone validation across client forms and policy wizard, backed by database insert/phone-change and policy insert/client-change triggers; this covers all creation paths without blocking unrelated edits to legacy records.

# Policy date editing
- Use local calendar arithmetic from `src/lib/policyDates` for package and renewal periods, and write only changed dates on date-only edits; this avoids timezone shifts and preserves stored prices, costs, profits, commissions, and accounting dates.
- Wizard field updates must merge into the latest policy state; async company/price responses and automatic end-date updates must not restore a stale start date.
- Every package component has its own period: save, renew and display it from its own dates. Add-ons follow the main dates only while they still equal them (`followMainPeriod`).
- Recalculate an end date only in the start date's change handler, never in an effect: a remount would wipe an end date entered by hand. `ArabicDatePicker` reports real changes only.
- Never build a calendar date with `toISOString()`: it moves local midnight to the previous day. Use `todayDate`, `toLocalDate` and `installmentDate` from `src/lib/policyDates.ts`, and `policyPeriodError` before saving a policy period.

# Package collection
- Use shared collection helpers to exclude compulsory premiums and automatic placeholders from new agency collection; choose the same non-compulsory Visa component during temporary creation and final save so each main/addon policy is saved exactly once.

# X-Service invoice identity
- Resolve lifecycle targets from original stored X-Service creation acknowledgements, never from changed dates or CRM policy numbers, and verify updated dates on the same remote invoice before reporting sync success; duplicate car/service records otherwise make updates ambiguous.

# Client media deletion
- Client file deletion uses authenticated `delete-media`, reads candidates through caller RLS before privileged deletion, and checks confirmed results before removing tiles; enforce existing branch visibility and keep uploader/admin restrictions for unrelated media. Never delete client, policy, or payment records.

# Generated RPC types
- Extend database types locally for migrated RPCs missing from generated definitions; never edit managed generated files or erase argument types.

# Production exports
- Detailed production CSV exports include the stored policy issue_date separately from start_date, end_date and created_at, formatted DD/MM/YYYY; issuance and coverage dates are not interchangeable.