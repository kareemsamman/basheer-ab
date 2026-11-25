# X-Service invoice date review

## Rule
Saved service dates must update the same originally linked X-Service invoice, not another policy with the same customer, vehicle, and service. Success must mean the dates read back correctly from that invoice. No unrelated paid records, invoices, permissions, or settings should change.

## Confirmed diagnosis
- CRM service `a8bdac56-e1ec-466a-8fdc-847b8150b608` was created as X-Service invoice **26001700** (`08eb82e2-a098-4c7c-9201-c28b40125ed4`).
- The earlier date update instead returned invoice **26001699** because the receiver matched on the new start date and the sender omitted the original X-Service invoice number.
- The X-Service receiver's existing-policy update writes `end_date` but omits `start_date`. Sending the correct invoice number fixes identity, not that omitted field.

## Read coverage and changes
| Place read | Result |
|---|---|
| Package date edit (`PackagePolicyEditModal`) | Sends changed service IDs; now also warns when the receiver rejects or fails verification. |
| Single-policy edit and package-date synchronization (`PolicyEditDrawer`) | Previously notified only the main policy; now notifies the related service policies whose dates were saved and warns on sync failure. |
| Shared lifecycle sender (`notify-xservice-change`) | Previously matched with CRM numbers/new dates; now resolves original remote identity from creation logs, supplies the remote invoice number, checks returned ID, and reads dates back before success. Applies to update/cancel/transfer and batch delete. |
| Sync retry (`sync-to-xservice`, `XServiceSettings.handleRetry`) | Previously created a new policy on retry; now linked policies use the exact update path and failed results refresh the logs. |
| Invoice lookup (`get-xservice-invoice`, `PolicyInvoicesSection`) | Previously searched using the edited start date; now linked policies return their original invoice URL. |
| New-policy creation (`PolicyWizard`, `sync-to-xservice`) | Already records the remote identity on creation; retained. |
| Bulk creation (`bulk-sync-to-xservice`) | Reads successful sync IDs and excludes them from candidates, recording remote identity for new creations; retained, no bulk job run. |
| Cancel and transfer (`CancelPolicyModal`, `TransferPolicyModal`) | Read notification call sites; they use the corrected common lifecycle sender. No cancellation or transfer performed. |
| Delete (`delete-policy`) | Read batch notification preparation; shared sender now resolves exact identities for every batch policy. No deletion performed. |
| Media invoice links (`media_files`, `PolicyFilesSection`) | Exact invoice URL already points to 26001700; retained, no link reassignment. |
| X-Service `ab-sync-update` | Read-only other-project source: remote invoice number lookup exists, fallback uses start_date, and existing update omits start_date. Requires a change in that project. |
| X-Service `ab-get-invoice` | Read-only source: searches by date, causing wrong/ambiguous results after date edits; CRM now prefers original identity. |
| X-Service `get-public-invoice`, `InvoicePage`, `InvoicePublic` | Read endpoint and page invocation: display stored policy dates, not a stale PDF. Used to verify exact remote state. |
| Database/background paths | Searched current migrations and function call sites: no X-Service date-write database trigger or automatic date job was found. No database schema or permission changes. |

## Verification
- Reproduced the supplied URL before editing: start 25/11/2026, end 24/11/2027, total 800.
- Authenticated CRM lookup returned the original remote ID, not 26001699.
- Authenticated exact update returned the original ID; fresh public invoice showed end 30/11/2027, unchanged start 25/11/2026, and total 800.
- Sync now records failure with a clear start-date mismatch rather than claiming success.
- Five focused identity/date tests pass, including the specific two invoices and the required 01/12/2026–30/11/2027 period.
- The three updated functions deployed successfully. No payments, other invoices, settings, or permissions were changed.

## Remaining blocker
Open the X-Service project and update `handleUpdate` in `ab-sync-update` to save the provided `start_date` on the identified existing policy, then retry the CRM sync for invoice 26001700 and verify the original URL. This other project's snapshot cannot be edited or deployed from the current chat.