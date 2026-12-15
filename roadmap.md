# Production export issue date
- [x] Include stored issue_date in both detailed production CSV exports (company details and filtered company/broker report), formatted DD/MM/YYYY without replacing start/end dates. Authenticated downloads include the three date columns and two actual policy rows each; no stored records changed.
- [x] Read both report tables, policy query/mapping paths and summary export: tables and queries already contain issue_date; aggregate company summary has no per-policy dates. No separate background CSV export exists in these flows.

# Renewal start date
- [x] Preserve user-entered policy dates when asynchronous company and price updates finish; six date tests pass and authenticated renewal navigation retains 14/12/2026–13/12/2027 without saving a test policy.
- [x] Correct car 90468501 renewal to 14/12/2026–13/12/2027; authenticated page displays the corrected period and financial values are unchanged.

# Client files
- [x] Active workers can delete visible customer attachments regardless of uploader. Three tests passed; actual worker UI deleted an admin-owned test attachment and reload confirmed removal. Unrelated media and out-of-branch requests were rejected with stored rows unchanged. Temporary records cleaned up.
- [x] Added visible per-file deletion with confirmation using existing server authorization. Authenticated test confirmed cancellation preserves the file and confirmed deletion persists after reload; temporary client/file cleaned up. No customer files deleted.

# X-Service invoice 26001700 dates
- [x] Fixed exact original-invoice identity for lifecycle updates/retries/invoice lookup; shared identity tests pass and deployed functions now verify dates on the same invoice. Single-policy package-date changes now notify related service policies and both edit screens report sync failure.
- [x] Applied the saved dates to invoice 26001700 only; its end is now 30/11/2027, price remains 800, and the receiver's ignored start-date change is correctly logged as failed rather than success.
- [ ] Start date still 25/11/2026: blocked on changing X-Service's receiver to write start_date; that other project is read-only from this chat. The required date remains 01/12/2026 in CRM; no payment or other invoice changed.

# Vehicle 65934901 payment and receipt investigation
- [x] Corrected future Visa component reuse/compulsory targeting and collectible amounts in wizard, drawer, package/single/debt/cheque entry; 21 tests passed and actual 4300 collection input verified on desktop/mobile without recording a payment.
- [x] Added original Visa invoice access in client history; opened actual 2164 receipt 20258 as provider PDF with HTTP 200 and confirmed its amount. Cash 6261, Visa and automatic entries are unchanged; build OK.
- [ ] Locate the reported 2136 receipt: no Visa record exists for this client in CRM; blocked on the original external receipt/provider evidence, without inventing a payment or receipt.

# Service dates
- [x] Saved the pictured services as 01/12/2026–30/11/2027 through the authenticated client page; one date-only write, unchanged financials, successful X-Service update.
- [x] Fixed overlapping date inputs and local end-date calculation; authenticated save/reopen and desktop/mobile checks passed, 13 tests passed, build OK.

# Required client phone
- [x] Require a valid primary phone for new clients and policies, including existing clients; authenticated UI and database rejection verified, two tests passed.
- [x] Set Marai's supplied phone and retry his failed X-Service service sync; success confirmed and invoice 26001692 attached.

# Price and transfer balance corrections
- [x] Corrected Wael's automatic compulsory payment and Amir's uncollected transfer payment/previously consumed refund; authenticated pages show ₪500 and ₪150 remaining.
- [x] Require explicit cash collection during transfer, preserve commission, refresh wallet; 8 tests passed and build OK.

# Restore pre-Tranzila printing
- [x] Restored the three printing files byte-for-byte to before cae6822, deployed both generators; authenticated report and single/bulk printing verified on the real ₪3,500 payment.
- [x] Confirmed the four November payments have no AB receipt records; the exclusion predates cae6822. Exact rollback restores AB payment confirmations, not missing numbered receipts. No payment or database record changed.

# Visa receipts
- [x] Route single and bulk Visa printing to the original Tranzila receipt; preserve existing non-Visa receipts.
- [x] Verify successful and refused-payment behavior, deploy the two receipt functions, and check a real original receipt.

# Client file numbers
- [x] Make file-number generation skip existing numbers and verify consecutive allocations do not collide (authenticated allocations F1242 and F1243).

# Success-dialog payment invoices
- [x] Exclude automatic חובה entries from receipt actions, share eligible-payment selection across print/SMS/WhatsApp, and surface the actual error.
- [x] Six selection/error tests passed; authenticated dialog check excluded the real automatic חובה entry and opened cash receipt 4561 through the print button.