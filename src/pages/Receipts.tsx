import React, { useState, useCallback, useMemo, useEffect } from "react";
import { MainLayout } from "@/components/layout/MainLayout";
import { Header } from "@/components/layout/Header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Checkbox } from "@/components/ui/checkbox";
import { DeleteConfirmDialog } from "@/components/shared/DeleteConfirmDialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Plus, Printer, Pencil, Ban, Search, Receipt, CalendarIcon, X, Link2, Loader2, ChevronDown, ChevronUp, Download, FileText } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { buildReceiptPrintHtml, type ReceiptPrintData, type CompanySettings } from "@/lib/receiptPrintBuilder";
import { autoPrintPaymentReceipt } from "@/lib/autoPrintReceipt";
import { combinablePaymentIds } from "@/lib/receiptPayments";
import JSZip from "jszip";
import { saveAs } from "file-saver";
import { jsPDF } from "jspdf";

interface ReceiptRow {
  id: string;
  receipt_number: number;
  receipt_type: string;
  source: string;
  client_name: string;
  client_id: string | null;
  client_id_number: string | null;
  car_number: string | null;
  car_id: string | null;
  amount: number;
  receipt_date: string;
  issue_date: string | null;
  accident_date: string | null;
  accident_details: string | null;
  payment_id: string | null;
  policy_id: string | null;
  notes: string | null;
  receipt_url: string | null;
  payment_method: string | null;
  cheque_number: string | null;
  cheque_date: string | null;
  card_last_four: string | null;
  created_at: string;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  // Numbered by the old one-number-per-payment rule (before 17/10/2026)
  legacy_numbering?: boolean;
  clients: { id_number: string | null } | null;
  policy_payments: {
    cheque_date: string | null;
    payment_date: string | null;
    policy_id?: string | null;
    created_by_admin_id?: string | null;
    policy?: { policy_type_parent: string | null } | null;
  } | null;
  // Name of the employee who recorded the linked payment
  received_by?: string | null;
}


const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'מזומן',
  cheque: 'שיק',
  visa: 'כרטיס אשראי',
  credit_card: 'כרטיס אשראי',
  transfer: 'העברה בנקאית',
  bank_transfer: 'העברה בנקאית',
  bit: 'ביט',
  accident_fee: 'דמי תאונות',
};

function padReceiptNumber(num: number): string {
  return String(num).padStart(2, '0');
}

function useReceipts(tab: string, search: string, dateFrom: Date | undefined, dateTo: Date | undefined, paymentMethodFilter: string) {
  return useQuery({
    queryKey: ["receipts", tab, search, dateFrom?.toISOString(), dateTo?.toISOString(), paymentMethodFilter],
    queryFn: async () => {
      const pageSize = 1000;
      const searchTerm = search.trim();
      const data: any[] = [];

      for (let from = 0; ; from += pageSize) {
        let query = supabase
          .from("receipts")
          .select("*, clients!client_id(id_number), policy_payments!payment_id(policy_id, cheque_date, payment_date, created_by_admin_id, policy:policies!policy_id(policy_type_parent))")
          .order("receipt_number", { ascending: false })
          .range(from, from + pageSize - 1);

        if (tab === "payment") {
          query = query.eq("receipt_type", "payment");
        } else if (tab === "accident_fee") {
          query = query.eq("receipt_type", "accident_fee");
        }

        if (searchTerm) {
          query = query.or(`client_name.ilike.%${searchTerm}%,car_number.ilike.%${searchTerm}%`);
        }

        if (paymentMethodFilter && paymentMethodFilter !== "all") {
          query = query.eq("payment_method", paymentMethodFilter);
        }

        const { data: page, error } = await query;
        if (error) throw error;

        if (!page?.length) break;
        data.push(...page);

        if (page.length < pageSize) break;
      }

      // Which payments get a receipt is decided in the database (ELZAMI
      // placeholders, ₪0 and Tranzila card payments get none); receipts that
      // turned out not to be money received are kept as cancelled (מבוטלת).
      let rows = ((data || []) as any[]).map((r: any) => ({
        ...r,
        client_id_number: r.clients?.id_number || null,
      })) as ReceiptRow[];

      // Filter by the same date shown in the table.
      if (dateFrom || dateTo) {
        const fromStr = dateFrom ? format(dateFrom, "yyyy-MM-dd") : null;
        const toStr = dateTo ? format(dateTo, "yyyy-MM-dd") : null;
        rows = rows.filter((r) => {
          const d = getReceiptListDate(r);
          if (!d) return false;
          if (fromStr && d < fromStr) return false;
          if (toStr && d > toStr) return false;
          return true;
        });
      }

      // Who recorded each payment, printed as "התקבל ע״י". The directory falls
      // back to the email when a user has no name; only names are printed.
      const creatorIds = [...new Set(rows.map((r) => r.policy_payments?.created_by_admin_id).filter((id): id is string => !!id))];
      if (creatorIds.length > 0) {
        const { data: creators } = await supabase.rpc("user_directory_get_by_ids", { p_ids: creatorIds });
        const names = new Map<string, string>();
        for (const c of creators || []) {
          const name = c.display_name?.trim();
          if (name && name !== c.email) names.set(c.id, name);
        }
        rows = rows.map((r) => ({ ...r, received_by: names.get(r.policy_payments?.created_by_admin_id || "") || null }));
      }

      return rows;
    },
  });
}

interface GroupedReceipt {
  key: string;
  receipts: ReceiptRow[];
  // Sum of the lines that are not cancelled
  totalAmount: number;
  client_name: string;
  client_id_number: string | null;
  car_number: string | null;
  receipt_date: string;
  list_date: string;
  receipt_type: string;
  source: string;
  firstReceiptNumber: number;
  lastReceiptNumber: number;
  // Every line of the receipt is cancelled (מבוטלת)
  cancelled: boolean;
}

function isCancelled(r: ReceiptRow): boolean {
  return !!r.cancelled_at;
}

function liveTotal(receipts: ReceiptRow[]): number {
  return receipts.reduce((sum, r) => sum + (isCancelled(r) ? 0 : r.amount), 0);
}

/** "4519" for one receipt number, "4519-4520" for an old multi-number group */
function formatReceiptRange(group: Pick<GroupedReceipt, "firstReceiptNumber" | "lastReceiptNumber">): string {
  return group.firstReceiptNumber === group.lastReceiptNumber
    ? padReceiptNumber(group.firstReceiptNumber)
    : `${padReceiptNumber(group.firstReceiptNumber)}-${padReceiptNumber(group.lastReceiptNumber)}`;
}

function groupReceipts(receipts: ReceiptRow[]): GroupedReceipt[] {
  const map = new Map<string, ReceiptRow[]>();
  for (const r of receipts) {
    // One receipt = all the payment lines sharing its number. Receipts numbered
    // before 17/10/2026 took one number per payment, so those are still shown
    // grouped by client + car + the minute they were entered.
    const key = r.legacy_numbering
      ? `L|${r.client_name}|${r.car_number || ''}|${r.created_at ? r.created_at.slice(0, 16) : ''}|${r.receipt_type}`
      : `N|${r.receipt_number}`;
    const group = map.get(key) || [];
    group.push(r);
    map.set(key, group);
  }
  const groups: GroupedReceipt[] = [];
  for (const [key, items] of map) {
    const sorted = items.sort((a, b) => a.receipt_number - b.receipt_number || a.created_at.localeCompare(b.created_at));
    groups.push({
      key,
      receipts: sorted,
      totalAmount: liveTotal(sorted),
      client_name: sorted[0].client_name,
      client_id_number: sorted[0].client_id_number,
      car_number: sorted[0].car_number,
      receipt_date: sorted[0].receipt_date,
      list_date: getReceiptListDate(sorted[0]),
      receipt_type: sorted[0].receipt_type,
      source: sorted[0].source,
      firstReceiptNumber: sorted[0].receipt_number,
      lastReceiptNumber: sorted[sorted.length - 1].receipt_number,
      cancelled: sorted.every(isCancelled),
    });
  }
  // Ascending by receipt number (the table reverses it to show newest first)
  groups.sort((a, b) => a.firstReceiptNumber - b.firstReceiptNumber);
  return groups;
}

function useCompanySettings() {
  return useQuery({
    queryKey: ["company-settings-for-receipt"],
    queryFn: async () => {
      const [siteRes, smsRes] = await Promise.all([
        supabase.from("site_settings").select("logo_url").limit(1).single(),
        supabase.from("sms_settings").select("company_email, company_location, company_phone_links").limit(1).single(),
      ]);
      return {
        logoUrl: siteRes.data?.logo_url || "",
        company_email: (smsRes.data as any)?.company_email || "",
        company_location: (smsRes.data as any)?.company_location || "",
        company_phone_links: (smsRes.data as any)?.company_phone_links || [],
      } as CompanySettings;
    },
    staleTime: 1000 * 60 * 30,
  });
}

const RECEIPT_TYPE_LABELS: Record<string, string> = {
  payment: "קבלה",
  accident_fee: "קבלת דמי תאונות",
};

function formatPrintDate(dateStr: string): string {
  if (!dateStr) return "-";
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString("en-GB", { year: "numeric", month: "2-digit", day: "2-digit" });
}

function getEffectiveChequeDate(r: ReceiptRow): string | null {
  return r.cheque_date || r.policy_payments?.cheque_date || r.policy_payments?.payment_date || r.receipt_date || null;
}

function getDisplayDate(r: ReceiptRow): string {
  if (r.payment_method === 'cheque') {
    // For cheques: show the cheque date (when the cheque is due / dated)
    const ch = r.cheque_date || r.policy_payments?.cheque_date || r.receipt_date;
    if (ch) return ch;
  }
  // For all other payment types: show the actual payment date
  const pd = r.policy_payments?.payment_date || r.receipt_date;
  if (pd) return pd;
  return r.issue_date || format(new Date(r.created_at), "yyyy-MM-dd");
}

/** The receipt's own date: the day it was issued (תאריך הנפקה) */
function getReceiptListDate(r: ReceiptRow): string {
  return r.issue_date || format(new Date(r.created_at), "yyyy-MM-dd");
}

function getReceiptPaymentDetails(r: ReceiptRow): string {
  if (r.payment_method === "cheque") {
    if (!r.cheque_number) return "שיק";
    return `שיק מס׳ ${r.cheque_number}${r.cheque_date ? ` - ${formatPrintDate(r.cheque_date)}` : ""}`;
  }
  if ((r.payment_method === "visa" || r.payment_method === "credit_card") && r.card_last_four) {
    return `כרטיס ****${r.card_last_four}`;
  }
  return r.notes || "-";
}

function buildGroupedReceiptPrintHtml(group: GroupedReceipt, settings: CompanySettings): string {
  const phoneLinksHtml = (settings.company_phone_links || []).map((link) => `<span>${link.phone}</span>`).join(" | ");
  const logoImg = settings.logoUrl
    ? `<img src="${settings.logoUrl}" alt="Logo" class="logo" />`
    : `<div class="logo-placeholder">AB</div>`;
  // The receipt's own date, as on a single receipt
  const receiptDocDate = group.receipts[0]?.issue_date || group.receipts[0]?.receipt_date || group.receipt_date;
  const receivedBy = [...new Set(group.receipts.map((r) => r.received_by).filter(Boolean))].join(", ");
  const cancelledLabel = group.cancelled ? ` <span style="color:#c0392b">(מבוטלת)</span>` : "";

  // A cancelled line was never money received; it stays on the page struck through
  const paymentRows = group.receipts
    .map(
      (r, index) => `
      <tr${isCancelled(r) ? ' style="text-decoration:line-through;color:#999"' : ""}>
        <td>${index + 1}</td>
        <td>${PAYMENT_METHOD_LABELS[r.payment_method || ""] || "תשלום"}</td>
        <td>${getReceiptPaymentDetails(r)}${isCancelled(r) ? " (מבוטל)" : ""}</td>
        <td>${formatPrintDate(r.receipt_date)}</td>
        <td class="amount-cell">₪${r.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
      </tr>`
    )
    .join("");

  return `<!DOCTYPE html>
<html dir="rtl" lang="he">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${RECEIPT_TYPE_LABELS[group.receipt_type] || group.receipt_type} ${group.client_name}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page { size: A4; margin: 8mm; }
    @media print {
      body { padding: 0; background: white; }
      .no-print { display: none !important; }
      .container { box-shadow: none; border: none; }
    }
    body { font-family: Arial, Tahoma, 'Segoe UI', sans-serif; font-size: 21px; line-height: 1.6; color: #1a1a1a; background: #f0f2f5; padding: 20px; direction: rtl; }
    .container { max-width: 794px; margin: 0 auto; background: white; border: 2px solid #1a3a5c; min-height: 600px; }
    .header { display: flex; align-items: center; justify-content: space-between; padding: 24px 34px; border-bottom: 3px solid #1a3a5c; }
    .header-right { display: flex; align-items: center; gap: 16px; }
    .logo { height: 100px; width: auto; object-fit: contain; }
    .logo-placeholder { width: 100px; height: 100px; background: #1a3a5c; color: white; display: flex; align-items: center; justify-content: center; font-size: 32px; font-weight: bold; border-radius: 8px; }
    .company-info { text-align: right; }
    .company-name { font-size: 30px; font-weight: bold; color: #1a3a5c; }
    .company-name-en { font-size: 15px; color: #666; letter-spacing: 1px; }
    .company-detail { font-size: 16px; color: #444; margin-top: 3px; }
    .header-left { text-align: left; font-size: 16px; color: #444; }
    .header-left div { margin-bottom: 3px; }
    .receipt-meta { display: flex; justify-content: space-between; align-items: center; padding: 18px 34px; border-bottom: 1px solid #ddd; }
    .receipt-label { font-size: 30px; font-weight: bold; color: #1a3a5c; }
    .receipt-num { font-size: 22px; font-weight: bold; color: #c0392b; }
    .client-row { display: flex; justify-content: space-between; padding: 16px 34px; border-bottom: 1px solid #ddd; font-size: 20px; }
    .client-name { font-weight: bold; }
    .subject-bar { background: #d6e4f0; padding: 14px 34px; font-weight: bold; font-size: 21px; color: #1a3a5c; border-bottom: 1px solid #b0c4d8; }
    .table-section { padding: 24px 34px; }
    .table-header-label { background: #1a3a5c; color: white; padding: 10px 20px; font-size: 18px; font-weight: bold; display: inline-block; border-radius: 4px 4px 0 0; }
    table { width: 100%; border-collapse: collapse; border: 1px solid #ccc; }
    th { background: #e8eef4; color: #1a3a5c; font-weight: bold; padding: 14px 16px; font-size: 19px; border: 1px solid #ccc; text-align: center; }
    td { padding: 14px 16px; border: 1px solid #ccc; text-align: center; font-size: 19px; }
    .amount-cell { font-weight: bold; }
    .total-row { display: flex; justify-content: flex-end; align-items: center; padding: 20px 34px; gap: 18px; }
    .total-label { font-size: 22px; font-weight: bold; color: #1a3a5c; }
    .total-value { background: #1a3a5c; color: white; padding: 12px 32px; border-radius: 6px; font-size: 28px; font-weight: bold; }
    .received-by { padding: 0 34px 20px; font-size: 20px; }
    .footer { border-top: 2px solid #1a3a5c; padding: 12px 30px; display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: #888; background: #fafafa; }
    .action-buttons { display: flex; gap: 10px; justify-content: center; padding: 20px; }
    .btn { padding: 10px 24px; border: none; border-radius: 6px; font-size: 15px; font-weight: bold; cursor: pointer; font-family: Arial, Tahoma, sans-serif; background: #1a3a5c; color: white; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="header-right">
        ${logoImg}
        <div class="company-info">
          <div class="company-name">בשיר אבו סנינה לביטוח</div>
          <div class="company-name-en">BASHEER ABU SNEINEH INSURANCE</div>
          <div class="company-detail">עוסק מורשה: 212426498</div>
        </div>
      </div>
      <div class="header-left">
        ${settings.company_location ? `<div>📍 ${settings.company_location}</div>` : ""}
        ${phoneLinksHtml ? `<div>📞 ${phoneLinksHtml}</div>` : ""}
        ${settings.company_email ? `<div>📧 ${settings.company_email}</div>` : ""}
      </div>
    </div>

    <div class="receipt-meta">
      <span class="receipt-label">${RECEIPT_TYPE_LABELS[group.receipt_type] || group.receipt_type}</span>
      <span class="receipt-num">#${formatReceiptRange(group)}${cancelledLabel}</span>
    </div>

    <div class="client-row">
      <div>
        <div><span>לכבוד: </span><span class="client-name">${group.client_name}</span></div>
        ${group.client_id_number ? `<div style="font-size:12px;color:#666;margin-top:2px;">ת.ז: ${group.client_id_number}</div>` : ""}
      </div>
      <div>תאריך: ${formatPrintDate(receiptDocDate)}</div>
    </div>

    <div class="subject-bar">
      ביטוח רכב${group.car_number ? ` / רכב ${group.car_number}` : ""} / ${group.client_name}
    </div>

    <div class="table-section">
      <div class="table-header-label">פרטי תשלומים</div>
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>אמצעי תשלום</th>
            <th>פירוט</th>
            <th>תאריך תשלום/פירעון</th>
            <th>סכום</th>
          </tr>
        </thead>
        <tbody>
          ${paymentRows}
        </tbody>
      </table>
    </div>

    <div class="total-row">
      <span class="total-label">סה"כ</span>
      <span class="total-value">₪${group.totalAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
    </div>

    ${receivedBy ? `<div class="received-by">התקבל ע״י: ${receivedBy}</div>` : ""}

    <div class="footer">
      <div>הופק ב ${formatPrintDate(new Date().toISOString())} | ${group.receipts.length} תשלומים</div>
    </div>
  </div>

  <div class="action-buttons no-print">
    <button class="btn" onclick="window.print()">🖨️ הדפסה</button>
  </div>

  <script>
    setTimeout(function(){ window.print(); }, 500);
  </script>
</body>
</html>`;
}

function downloadTextPdf(lines: string[]): Blob {
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 12;
  const lineHeight = 6;
  let y = margin;

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(11);

  for (const rawLine of lines) {
    const safeLine = rawLine || " ";
    const wrapped = pdf.splitTextToSize(safeLine, pageWidth - margin * 2) as string[];
    for (const part of wrapped) {
      if (y > pageHeight - margin) {
        pdf.addPage();
        y = margin;
      }
      pdf.text(part, pageWidth - margin, y, { align: "right" });
      y += lineHeight;
    }
  }

  return pdf.output("blob");
}

function buildReceiptPdfLines(group: GroupedReceipt): string[] {
  const title = RECEIPT_TYPE_LABELS[group.receipt_type] || group.receipt_type;
  const receiptRange = formatReceiptRange(group);

  const headerLines = [
    "Basheer Abu Sneineh Insurance",
    title,
    `Receipt: ${receiptRange}`,
    `Client: ${group.client_name}`,
    `ID: ${group.client_id_number || "-"}`,
    `Car: ${group.car_number || "-"}`,
    `Date: ${formatPrintDate(group.receipt_date)}`,
    "",
    "Payments:",
  ];

  const paymentLines = group.receipts.flatMap((r, index) => {
    const method = PAYMENT_METHOD_LABELS[r.payment_method || ""] || "Payment";
    const details = getReceiptPaymentDetails(r);
    const amount = `₪${r.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    return [
      `${index + 1}. ${method} | ${amount}`,
      `   Date: ${formatPrintDate(getDisplayDate(r))}`,
      `   Details: ${details}`,
    ];
  });

  return [
    ...headerLines,
    ...paymentLines,
    "",
    `Total: ₪${group.totalAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    `Count: ${group.receipts.length}`,
  ];
}

function buildFullInvoiceHtml(receipts: ReceiptRow[], settings: CompanySettings): string {
  const phoneLinksHtml = (settings.company_phone_links || []).map((link) => `<span>${link.phone}</span>`).join(" | ");
  const logoImg = settings.logoUrl
    ? `<img src="${settings.logoUrl}" alt="Logo" class="logo" />`
    : `<div class="logo-placeholder">AB</div>`;

  const rows = receipts
    .map(
      (r, index) => `
      <tr${isCancelled(r) ? ' style="color:#999"' : ""}>
        <td>${index + 1}</td>
        <td>${padReceiptNumber(r.receipt_number)}</td>
        <td>${r.client_name}</td>
        <td>${r.client_id_number || "-"}</td>
        <td>${r.car_number || "-"}</td>
        <td>${isCancelled(r) ? "מבוטלת" : PAYMENT_METHOD_LABELS[r.payment_method || ""] || "תשלום"}</td>
        <td>${getReceiptPaymentDetails(r)}</td>
        <td>${formatPrintDate(getReceiptListDate(r))}</td>
        <td class="amount-cell"${isCancelled(r) ? ' style="text-decoration:line-through"' : ""}>₪${r.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
      </tr>`
    )
    .join("");

  // Cancelled receipts are listed (so the numbers run on) but not summed
  const totalAmount = liveTotal(receipts);
  const issueDates = receipts.map(getReceiptListDate).filter(Boolean).sort();
  const dateRange = issueDates.length > 0
    ? `${formatPrintDate(issueDates[0])} - ${formatPrintDate(issueDates[issueDates.length - 1])}`
    : "";

  return `<!DOCTYPE html>
<html dir="rtl" lang="he">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ריכוז קבלות ${dateRange}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page { size: A4 landscape; margin: 10mm; }
    @media print {
      body { padding: 0; background: white; }
      .no-print { display: none !important; }
      .container { box-shadow: none; border: none; }
    }
    body { font-family: Arial, Tahoma, 'Segoe UI', sans-serif; font-size: 13px; line-height: 1.4; color: #1a1a1a; background: #f0f2f5; padding: 20px; direction: rtl; }
    .container { max-width: 1100px; margin: 0 auto; background: white; border: 2px solid #1a3a5c; }
    .header { display: flex; align-items: center; justify-content: space-between; padding: 15px 25px; border-bottom: 3px solid #1a3a5c; }
    .header-right { display: flex; align-items: center; gap: 15px; }
    .logo { height: 60px; width: auto; object-fit: contain; }
    .logo-placeholder { width: 60px; height: 60px; background: #1a3a5c; color: white; display: flex; align-items: center; justify-content: center; font-size: 22px; font-weight: bold; border-radius: 8px; }
    .company-info { text-align: right; }
    .company-name { font-size: 28px; font-weight: bold; color: #1a3a5c; }
    .company-name-en { font-size: 14px; color: #666; letter-spacing: 1px; }
    .company-detail { font-size: 15px; color: #444; margin-top: 2px; }
    .header-left { text-align: left; font-size: 15px; color: #444; }
    .header-left div { margin-bottom: 2px; }
    .title-bar { background: #d6e4f0; padding: 14px 30px; font-weight: bold; font-size: 22px; color: #1a3a5c; border-bottom: 1px solid #b0c4d8; display: flex; justify-content: space-between; align-items: center; }
    .date-range { font-size: 17px; color: #444; font-weight: normal; }
    .table-section { padding: 18px 30px; }
    table { width: 100%; border-collapse: collapse; border: 1px solid #ccc; }
    th { background: #1a3a5c; color: white; font-weight: bold; padding: 12px 14px; font-size: 17px; border: 1px solid #1a3a5c; text-align: center; white-space: nowrap; }
    td { padding: 11px 14px; border: 1px solid #ccc; text-align: center; font-size: 17px; }
    tr:nth-child(even) { background: #f8f9fa; }
    .amount-cell { font-weight: bold; }
    .total-row { display: flex; justify-content: flex-end; align-items: center; padding: 16px 30px; gap: 18px; border-top: 2px solid #1a3a5c; }
    .total-label { font-size: 22px; font-weight: bold; color: #1a3a5c; }
    .total-value { background: #1a3a5c; color: white; padding: 10px 28px; border-radius: 6px; font-size: 26px; font-weight: bold; }
    .total-count { font-size: 17px; color: #666; }
    .footer { border-top: 1px solid #ddd; padding: 10px 25px; display: flex; justify-content: space-between; align-items: center; font-size: 10px; color: #888; background: #fafafa; }
    .action-buttons { display: flex; gap: 10px; justify-content: center; padding: 20px; }
    .btn { padding: 10px 24px; border: none; border-radius: 6px; font-size: 15px; font-weight: bold; cursor: pointer; font-family: Arial, Tahoma, sans-serif; background: #1a3a5c; color: white; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="header-right">
        ${logoImg}
        <div class="company-info">
          <div class="company-name">בשיר אבו סנינה לביטוח</div>
          <div class="company-name-en">BASHEER ABU SNEINEH INSURANCE</div>
          <div class="company-detail">עוסק מורשה: 212426498</div>
        </div>
      </div>
      <div class="header-left">
        ${settings.company_location ? `<div>📍 ${settings.company_location}</div>` : ""}
        ${phoneLinksHtml ? `<div>📞 ${phoneLinksHtml}</div>` : ""}
        ${settings.company_email ? `<div>📧 ${settings.company_email}</div>` : ""}
      </div>
    </div>

    <div class="title-bar">
      <span>ריכוז קבלות</span>
      ${dateRange ? `<span class="date-range">${dateRange}</span>` : ""}
    </div>

    <div class="table-section">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>מס׳ קבלה</th>
            <th>שם לקוח</th>
            <th>ת.ז</th>
            <th>מס׳ רכב</th>
            <th>אמצעי תשלום</th>
            <th>פירוט</th>
            <th>תאריך</th>
            <th>סכום</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
      </table>
    </div>

    <div class="total-row">
      <span class="total-count">${receipts.length} קבלות</span>
      <span class="total-label">סה"כ</span>
      <span class="total-value">₪${totalAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
    </div>

    <div class="footer">
      <div>הופק ב ${formatPrintDate(new Date().toISOString())} | ריכוז ${receipts.length} קבלות</div>
    </div>
  </div>

  <div class="action-buttons no-print">
    <button class="btn" onclick="window.print()">🖨️ הדפסה</button>
  </div>

  <script>
    setTimeout(function(){ window.print(); }, 500);
  </script>
</body>
</html>`;
}

// Cached html2pdf import
let _html2pdfPromise: Promise<any> | null = null;
function getHtml2Pdf() {
  if (!_html2pdfPromise) {
    _html2pdfPromise = import("html2pdf.js").then((m: any) => m.default || m);
  }
  return _html2pdfPromise;
}

// Render an HTML string to a styled PDF blob (matches the print view visually).
async function generateHtmlPdfBlob(html: string, filename: string): Promise<Blob> {
  const html2pdf = await getHtml2Pdf();
  // Off-screen container so layout reflects print CSS (A4 width ~ 794px)
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;width:820px;background:#fff;z-index:-1;";
  // Strip auto-print scripts to avoid triggering print dialog during render
  const cleanHtml = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<button[\s\S]*?<\/button>/gi, "");
  host.innerHTML = cleanHtml;
  document.body.appendChild(host);
  try {
    const target = (host.querySelector(".container") as HTMLElement) || host;
    const blob: Blob = await html2pdf()
      .set({
        margin: 2,
        filename,
        image: { type: "jpeg", quality: 0.95 },
        html2canvas: { scale: 2, useCORS: true, letterRendering: true, logging: false, backgroundColor: "#ffffff" },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait", compress: true },
      })
      .from(target)
      .outputPdf("blob");
    return blob;
  } finally {
    host.remove();
  }
}

function formatElapsedTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function getPdfWorkerCount(total: number): number {
  const cpuCount = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4;
  if (total <= 1) return 1;
  if (total <= 4) return 2;
  return Math.max(2, Math.min(3, Math.floor(cpuCount / 2)));
}

// Run promise-producing tasks with limited concurrency
async function runWithConcurrency<T>(
  items: number,
  concurrency: number,
  task: (index: number) => Promise<T>,
  onProgress?: (done: number) => void
): Promise<T[]> {
  const results: T[] = new Array(items);
  let next = 0;
  let done = 0;
  const workers = Array.from({ length: Math.min(concurrency, items) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items) return;
      results[i] = await task(i);
      done++;
      onProgress?.(done);
    }
  });
  await Promise.all(workers);
  return results;
}

function CancelledBadge({ reason }: { reason?: string | null }) {
  return (
    <Badge variant="outline" className="text-xs border-destructive text-destructive" title={reason || undefined}>
      מבוטלת
    </Badge>
  );
}

export default function Receipts() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState<Date | undefined>();
  const [dateTo, setDateTo] = useState<Date | undefined>();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingReceipt, setEditingReceipt] = useState<ReceiptRow | null>(null);
  const [cancelTarget, setCancelTarget] = useState<GroupedReceipt | null>(null);
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [paymentMethodFilter, setPaymentMethodFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | "manual" | "auto">("all");
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkLoading, setBulkLoading] = useState<string | null>(null); // 'zip' | 'invoice' | 'combined' | null

  // Form state
  const [formType, setFormType] = useState<"payment" | "accident_fee">("payment");
  const [formClientName, setFormClientName] = useState("");
  const [formCarNumber, setFormCarNumber] = useState("");
  const [formDate, setFormDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [formAmount, setFormAmount] = useState("");
  const [formAccidentDate, setFormAccidentDate] = useState("");
  const [formAccidentDetails, setFormAccidentDetails] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formPaymentMethod, setFormPaymentMethod] = useState("cash");
  const [formChequeNumber, setFormChequeNumber] = useState("");
  const [formChequeDate, setFormChequeDate] = useState("");
  const [formIssueDate, setFormIssueDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const { data: receipts, isLoading } = useReceipts(tab, search, dateFrom, dateTo, paymentMethodFilter);
  const { data: companySettings } = useCompanySettings();
  
  const filteredReceipts = useMemo(() => {
    if (!receipts) return [] as ReceiptRow[];
    if (sourceFilter === "all") return receipts;
    return receipts.filter((r) => (r.source || "manual") === sourceFilter);
  }, [receipts, sourceFilter]);

  const groupedReceipts = filteredReceipts ? groupReceipts(filteredReceipts) : [];

  // The table shows newest first; groupedReceipts stays ascending because the
  // ריכוז report and the bulk PDF export must keep their chronological order.
  const displayGroups = useMemo(() => [...groupedReceipts].reverse(), [groupedReceipts]);

  // All receipt IDs in current filtered view (flattened)
  const allFilteredIds = useMemo(() => {
    return new Set(groupedReceipts.flatMap(g => g.receipts.map(r => r.id)));
  }, [groupedReceipts]);

  const allFilteredReceipts = useMemo(() => {
    return groupedReceipts.flatMap(g => g.receipts);
  }, [groupedReceipts]);

  // Prune selectedIds: drop ids no longer in the filtered list so the badge
  // count matches what will actually be printed/exported.
  useEffect(() => {
    setSelectedIds(prev => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      prev.forEach(id => {
        if (allFilteredIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [allFilteredIds]);

  const isAllSelected = allFilteredIds.size > 0 && [...allFilteredIds].every(id => selectedIds.has(id));

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(allFilteredIds));
    }
  };

  const toggleSelectReceipt = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectGroup = (group: GroupedReceipt) => {
    const ids = group.receipts.map(r => r.id);
    setSelectedIds(prev => {
      const next = new Set(prev);
      const allSelected = ids.every(id => next.has(id));
      if (allSelected) {
        ids.forEach(id => next.delete(id));
      } else {
        ids.forEach(id => next.add(id));
      }
      return next;
    });
  };

  // Get the receipts to act on: selected ones, or all filtered if none selected
  const getTargetReceipts = (): ReceiptRow[] => {
    if (selectedIds.size > 0) {
      return allFilteredReceipts.filter(r => selectedIds.has(r.id));
    }
    return allFilteredReceipts;
  };

  const defaultSettings: CompanySettings = { logoUrl: "", company_email: "", company_location: "", company_phone_links: [] };

  const handleFullInvoice = () => {
    const targets = getTargetReceipts();
    if (targets.length === 0) { toast.error("אין קבלות להצגה"); return; }
    setBulkLoading("invoice");
    try {
      const html = buildFullInvoiceHtml(targets, companySettings || defaultSettings);
      const printWindow = window.open("", "_blank");
      if (!printWindow) { toast.error("חלון הודפס נחסם"); return; }
      printWindow.document.write(html);
      printWindow.document.close();
    } finally {
      setBulkLoading(null);
    }
  };

  // Several receipts of one client printed as one document; the receipts themselves do not change
  const combinedPaymentIds = combinablePaymentIds(allFilteredReceipts.filter(r => selectedIds.has(r.id)));
  const handleCombinedReceipt = async () => {
    if (!combinedPaymentIds) return;
    setBulkLoading("combined");
    try {
      await autoPrintPaymentReceipt(combinedPaymentIds);
    } finally {
      setBulkLoading(null);
    }
  };

  // Build PDF-ready groups from selected receipts (groups multiple payments for same client into one PDF)
  const getTargetGroups = (): GroupedReceipt[] => {
    const targets = getTargetReceipts();
    if (targets.length === 0) return [];
    const targetIds = new Set(targets.map(r => r.id));
    // Filter grouped receipts to only include selected items
    return groupedReceipts
      .map(g => ({
        ...g,
        receipts: g.receipts.filter(r => targetIds.has(r.id)),
      }))
      .filter(g => g.receipts.length > 0)
      .map(g => ({
        ...g,
        totalAmount: liveTotal(g.receipts),
        firstReceiptNumber: g.receipts[0].receipt_number,
        lastReceiptNumber: g.receipts[g.receipts.length - 1].receipt_number,
      }));
  };

  const buildGroupPdfHtml = (group: GroupedReceipt): string => {
    const settings = companySettings || defaultSettings;
    if (group.receipts.length === 1) {
      const r = group.receipts[0];
      const data: ReceiptPrintData = {
        receiptNumber: padReceiptNumber(r.receipt_number),
        receiptType: r.receipt_type,
        receiptTypeLabel: RECEIPT_TYPE_LABELS[r.receipt_type] || r.receipt_type,
        clientName: r.client_name,
        clientIdNumber: r.client_id_number,
        carNumber: r.car_number || "",
        receiptDate: r.receipt_date,
        issueDate: r.issue_date,
        amount: r.amount,
        accidentDate: r.accident_date || "",
        accidentDetails: r.accident_details || "",
        notes: r.notes || "",
        source: r.source,
        paymentMethod: r.payment_method || "",
        chequeNumber: r.cheque_number || "",
        chequeDate: r.cheque_date || "",
        cardLastFour: r.card_last_four || "",
        receivedBy: r.received_by,
      };
      return buildReceiptPrintHtml(data, settings);
    }
    return buildGroupedReceiptPrintHtml(group, settings);
  };

  const handleDownloadPdf = async () => {
    const groups = getTargetGroups();
    if (groups.length === 0) { toast.error("אין קבלות להורדה"); return; }

    setBulkLoading("zip");
    const receiptCount = groups.reduce((sum, group) => sum + group.receipts.length, 0);
    const startedAt = performance.now();
    const workerCount = getPdfWorkerCount(groups.length);
    const toastId = toast.loading(
      receiptCount === groups.length
        ? `מייצר ${groups.length} קבצי PDF... זמן 00:00`
        : `מייצר ${receiptCount} קבלות בתוך ${groups.length} קבצי PDF... זמן 00:00`
    );
    try {
      const pdfEntries: { name: string; blob: Blob }[] = new Array(groups.length);
      await runWithConcurrency(
        groups.length,
        workerCount,
        async (i) => {
          const group = groups[i];
          const html = buildGroupPdfHtml(group);
          const clientSlug = group.client_name.replace(/[^a-zA-Z0-9\u0590-\u05FF\u0600-\u06FF]/g, "_");
          const receiptLabel = formatReceiptRange(group);
          const filename = `receipt_${receiptLabel}_${clientSlug}.pdf`;
          const blob = await generateHtmlPdfBlob(html, filename);
          pdfEntries[i] = { name: filename, blob };
        },
        (done) => {
          const elapsedMs = performance.now() - startedAt;
          const avgPerFileMs = done > 0 ? elapsedMs / done : 0;
          const remainingMs = avgPerFileMs * Math.max(groups.length - done, 0);
          toast.loading(
            receiptCount === groups.length
              ? `מייצר PDF ${done}/${groups.length}... זמן ${formatElapsedTime(elapsedMs)} · נשאר ~${formatElapsedTime(remainingMs)}`
              : `מייצר ${receiptCount} קבלות בתוך ${done}/${groups.length} קבצי PDF... זמן ${formatElapsedTime(elapsedMs)} · נשאר ~${formatElapsedTime(remainingMs)}`,
            { id: toastId }
          );
        }
      );

      const totalElapsedMs = performance.now() - startedAt;

      if (pdfEntries.length === 1) {
        // Single PDF — download directly, no ZIP
        saveAs(pdfEntries[0].blob, pdfEntries[0].name);
        toast.success(
          receiptCount === 1
            ? `הקובץ הורד בהצלחה תוך ${formatElapsedTime(totalElapsedMs)}`
            : `${receiptCount} קבלות הורדו בתוך קובץ PDF אחד תוך ${formatElapsedTime(totalElapsedMs)}`,
          { id: toastId }
        );
      } else {
        // Multiple PDFs — bundle into ZIP
        toast.loading(`מכווץ קבצים... זמן ${formatElapsedTime(totalElapsedMs)}`, { id: toastId });
        const zip = new JSZip();
        for (const entry of pdfEntries) {
          zip.file(entry.name, entry.blob);
        }
        const zipBlob = await zip.generateAsync({ type: "blob" });
        const dateStr = format(new Date(), "yyyy-MM-dd");
        saveAs(zipBlob, `receipts_${dateStr}.zip`);
        const finalElapsedMs = performance.now() - startedAt;
        toast.success(
          receiptCount === pdfEntries.length
            ? `${pdfEntries.length} קבצי PDF הורדו בהצלחה תוך ${formatElapsedTime(finalElapsedMs)}`
            : `${receiptCount} קבלות הורדו בתוך ${pdfEntries.length} קבצי PDF תוך ${formatElapsedTime(finalElapsedMs)}`,
          { id: toastId }
        );
      }
    } catch (err: any) {
      toast.error("שגיאה בהורדה: " + err.message, { id: toastId });
    } finally {
      setBulkLoading(null);
    }
  };

  const toggleGroup = (key: string) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const resetForm = useCallback(() => {
    setFormType("payment");
    setFormClientName("");
    setFormCarNumber("");
    setFormDate(format(new Date(), "yyyy-MM-dd"));
    setFormAmount("");
    setFormAccidentDate("");
    setFormAccidentDetails("");
    setFormNotes("");
    setFormPaymentMethod("cash");
    setFormChequeNumber("");
    setFormChequeDate("");
    setFormIssueDate(format(new Date(), "yyyy-MM-dd"));
    setEditingReceipt(null);
  }, []);

  const openNew = () => {
    resetForm();
    setDrawerOpen(true);
  };

  const openEdit = (r: ReceiptRow) => {
    setEditingReceipt(r);
    setFormType(r.receipt_type as "payment" | "accident_fee");
    setFormClientName(r.client_name);
    setFormCarNumber(r.car_number || "");
    setFormDate(r.receipt_date);
    setFormAmount(String(r.amount));
    setFormAccidentDate(r.accident_date || "");
    setFormAccidentDetails(r.accident_details || "");
    setFormNotes(r.notes || "");
    setFormPaymentMethod(r.payment_method || "cash");
    setFormChequeNumber(r.cheque_number || "");
    setFormChequeDate(r.cheque_date || "");
    setFormIssueDate(r.issue_date || format(new Date(r.created_at), "yyyy-MM-dd"));
    setDrawerOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const isAutoEdit = editingReceipt?.source === "auto";

      // Auto-generated receipts: only issue_date is user-editable, and it is
      // the date of the whole receipt (every line sharing its number)
      if (isAutoEdit) {
        const update = supabase
          .from("receipts")
          .update({ issue_date: formIssueDate || null, updated_at: new Date().toISOString() });
        const { error } = editingReceipt!.legacy_numbering
          ? await update.eq("id", editingReceipt!.id)
          : await update.eq("receipt_number", editingReceipt!.receipt_number);
        if (error) throw error;
        return;
      }

      const payload = {
        receipt_type: formType,
        client_name: formClientName,
        car_number: formCarNumber || null,
        amount: parseFloat(formAmount) || 0,
        receipt_date: formDate,
        // The DB trigger always assigns the real number; this only satisfies
        // the generated insert type (receipt_number is NOT NULL, no default).
        receipt_number: 0,
        issue_date: formIssueDate || null,
        accident_date: formType === "accident_fee" ? formAccidentDate || null : null,
        accident_details: formType === "accident_fee" ? formAccidentDetails || null : null,
        notes: formNotes || null,
        source: "manual" as const,
        payment_method: formPaymentMethod || null,
        cheque_number: formPaymentMethod === "cheque" ? formChequeNumber || null : null,
        cheque_date: formPaymentMethod === "cheque" && formChequeDate ? formChequeDate : null,
      };

      if (editingReceipt) {
        const { error } = await supabase
          .from("receipts")
          .update({ ...payload, updated_at: new Date().toISOString() })
          .eq("id", editingReceipt.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("receipts").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: async () => {
      toast.success(editingReceipt ? "הקבלה עודכנה בהצלחה" : "הקבלה נוצרה בהצלחה");
      setDrawerOpen(false);
      resetForm();
      await queryClient.refetchQueries({ queryKey: ["receipts"], type: "active" });
    },
    onError: (err: any) => {
      toast.error("שגיאה: " + err.message);
    },
  });

  // A receipt is never deleted — its number would leave a gap. It is
  // cancelled (מבוטלת) and stays in the list.
  const cancelMutation = useMutation({
    mutationFn: async (group: GroupedReceipt) => {
      const ids = group.receipts.filter((r) => !isCancelled(r)).map((r) => r.id);
      if (ids.length === 0) return;
      const { error } = await supabase
        .from("receipts")
        .update({ cancelled_at: new Date().toISOString(), cancel_reason: "בוטלה ידנית", updated_at: new Date().toISOString() })
        .in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("הקבלה בוטלה");
      queryClient.invalidateQueries({ queryKey: ["receipts"] });
      setCancelTarget(null);
    },
    onError: (err: any) => {
      toast.error("שגיאה: " + err.message);
    },
  });

  const handlePrint = async (r: ReceiptRow) => {
    let paymentMethod = r.payment_method || '';
    let chequeNumber = r.cheque_number || '';
    let chequeDate = r.cheque_date || '';
    let cardLastFour = r.card_last_four || '';

    // For auto receipts, fetch payment details if not stored on receipt
    if (r.source === 'auto' && r.payment_id && !r.payment_method) {
      const { data: paymentData } = await supabase
        .from('policy_payments')
        .select('payment_type, cheque_number, card_last_four, cheque_date')
        .eq('id', r.payment_id)
        .single();
      if (paymentData) {
        paymentMethod = paymentData.payment_type || '';
        chequeNumber = paymentData.cheque_number || '';
        cardLastFour = paymentData.card_last_four || '';
        chequeDate = paymentData.cheque_date || '';
      }
    }

    const data: ReceiptPrintData = {
      receiptNumber: padReceiptNumber(r.receipt_number),
      receiptType: r.receipt_type,
      receiptTypeLabel: RECEIPT_TYPE_LABELS[r.receipt_type] || r.receipt_type,
      clientName: r.client_name,
      clientIdNumber: r.client_id_number,
      carNumber: r.car_number || "",
      receiptDate: r.receipt_date,
      issueDate: r.issue_date,
      amount: r.amount,
      accidentDate: r.accident_date || "",
      accidentDetails: r.accident_details || "",
      notes: r.notes || "",
      source: r.source,
      paymentMethod,
      chequeNumber,
      chequeDate,
      cardLastFour,
      receivedBy: r.received_by,
    };
    const html = buildReceiptPrintHtml(data, companySettings || { logoUrl: "", company_email: "", company_location: "", company_phone_links: [] });
    const printWindow = window.open("", "_blank");
    if (!printWindow) return;
    printWindow.document.write(html);
    printWindow.document.close();
  };

  const handlePrintGroup = async (group: GroupedReceipt) => {
    const paymentIds = group.receipts.map((r) => r.payment_id).filter((id): id is string => !!id);

    // For auto groups, use backend bulk receipt generator to ensure all payments are included.
    if (group.source === "auto" && paymentIds.length === group.receipts.length && paymentIds.length > 1) {
      try {
        const { data, error } = await supabase.functions.invoke("generate-bulk-payment-receipt", {
          body: { payment_ids: paymentIds, total_amount: group.totalAmount },
        });
        if (!error) {
          const url = data?.receipt_url || data?.url;
          if (url) {
            window.open(url, "_blank", "noopener,noreferrer");
            return;
          }
        }
      } catch (err) {
        console.error("bulk print failed, using local fallback", err);
      }
    }

    // Fallback for manual/mixed groups
    const html = buildGroupedReceiptPrintHtml(
      group,
      companySettings || { logoUrl: "", company_email: "", company_location: "", company_phone_links: [] }
    );
    const printWindow = window.open("", "_blank");
    if (!printWindow) return;
    printWindow.document.write(html);
    printWindow.document.close();
  };

  const handleCopyLink = async (r: ReceiptRow) => {
    // If receipt already has a URL, just copy it
    if (r.receipt_url) {
      await navigator.clipboard.writeText(r.receipt_url);
      toast.success("הקישור הועתק");
      return;
    }

    // For auto receipts with payment_id, generate via edge function
    if (r.source === "auto" && r.payment_id) {
      setCopyingId(r.id);
      try {
        const { data, error } = await supabase.functions.invoke("generate-payment-receipt", {
          body: { payment_id: r.payment_id },
        });
        if (error) throw error;
        const url = data?.receipt_url || data?.url;
        if (url) {
          // Update the receipt row with the URL
          await supabase.from("receipts").update({ receipt_url: url }).eq("id", r.id);
          queryClient.invalidateQueries({ queryKey: ["receipts"] });
          await navigator.clipboard.writeText(url);
          toast.success("הקישור הועתק");
        } else {
          toast.error("לא נוצר קישור");
        }
      } catch (err: any) {
        toast.error("שגיאה: " + err.message);
      } finally {
        setCopyingId(null);
      }
      return;
    }

    // For manual receipts, open the print view and let them copy from there
    toast.info("לקבלות ידניות, השתמש בהדפסה");
  };

  const clearDateFilters = () => {
    setDateFrom(undefined);
    setDateTo(undefined);
  };

  return (
    <MainLayout>
      <Header
        title="קבלות"
        subtitle="ניהול קבלות תשלום"
        action={{ label: "קבלה חדשה", onClick: openNew }}
      />

      <div className="p-4 md:p-6 space-y-4">
        {/* Search + Tabs + Date Filters */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
            <Tabs value={tab} onValueChange={setTab} className="w-full sm:w-auto">
              <TabsList>
                <TabsTrigger value="all">הכל</TabsTrigger>
                <TabsTrigger value="payment">קבלה</TabsTrigger>
                <TabsTrigger value="accident_fee">דמי תאונות</TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="relative w-full sm:w-72">
              <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="חיפוש לפי שם / מס׳ רכב..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pr-9"
              />
            </div>
          </div>

          {/* Date range filter (same date shown in the table) */}
          <div className="flex flex-wrap gap-2 items-center">
            <span className="text-sm text-muted-foreground">סינון לפי תאריך:</span>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className={cn("gap-2 text-sm", !dateFrom && "text-muted-foreground")}>
                  <CalendarIcon className="h-3.5 w-3.5" />
                  {dateFrom ? format(dateFrom, "dd/MM/yyyy") : "מתאריך"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar mode="single" selected={dateFrom} onSelect={setDateFrom} initialFocus className="p-3 pointer-events-auto" />
              </PopoverContent>
            </Popover>

            <span className="text-sm text-muted-foreground">עד</span>

            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className={cn("gap-2 text-sm", !dateTo && "text-muted-foreground")}>
                  <CalendarIcon className="h-3.5 w-3.5" />
                  {dateTo ? format(dateTo, "dd/MM/yyyy") : "עד תאריך"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar mode="single" selected={dateTo} onSelect={setDateTo} initialFocus className="p-3 pointer-events-auto" />
              </PopoverContent>
            </Popover>

            {(dateFrom || dateTo) && (
              <Button variant="ghost" size="sm" onClick={clearDateFilters} className="gap-1 text-xs">
                <X className="h-3 w-3" />
                נקה
              </Button>
            )}
          </div>

          {/* Payment method filter */}
          <div className="flex flex-wrap gap-2 items-center">
            <span className="text-sm text-muted-foreground">אמצעי תשלום:</span>
            <Select value={paymentMethodFilter} onValueChange={setPaymentMethodFilter}>
              <SelectTrigger className="w-40 h-8 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">הכל</SelectItem>
                <SelectItem value="cash">מזומן</SelectItem>
                <SelectItem value="cheque">שיק</SelectItem>
                <SelectItem value="visa">כרטיס אשראי</SelectItem>
                <SelectItem value="transfer">העברה בנקאית</SelectItem>
                <SelectItem value="bit">ביט</SelectItem>
              </SelectContent>
            </Select>

            <span className="text-sm text-muted-foreground mr-2">מקור:</span>
            <Select value={sourceFilter} onValueChange={(v) => setSourceFilter(v as any)}>
              <SelectTrigger className="w-32 h-8 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">הכל</SelectItem>
                <SelectItem value="manual">ידני</SelectItem>
                <SelectItem value="auto">אוטומטי</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Bulk actions bar */}
          <div className="flex flex-wrap gap-2 items-center">
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={handleFullInvoice}
              disabled={!!bulkLoading}
            >
              {bulkLoading === "invoice" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
              {selectedIds.size > 0 ? `ריכוז קבלות (${selectedIds.size})` : "ריכוז קבלות"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={handleDownloadPdf}
              disabled={!!bulkLoading}
            >
              {bulkLoading === "zip" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              הורד PDF
            </Button>
            {selectedIds.size > 1 && (
              <Button
                size="sm"
                className="gap-2"
                onClick={handleCombinedReceipt}
                disabled={!!bulkLoading || !combinedPaymentIds}
                title={combinedPaymentIds ? undefined : "יש לבחור לפחות שתי קבלות אוטומטיות של אותו לקוח"}
              >
                {bulkLoading === "combined" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />}
                קבלה אחת לכולן
              </Button>
            )}
            {selectedIds.size > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())} className="gap-1 text-xs">
                <X className="h-3 w-3" />
                בטל בחירה
              </Button>
            )}
          </div>
        </div>

        {/* Table */}
        <div className="rounded-lg border border-border overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 text-center">
                  <Checkbox checked={isAllSelected} onCheckedChange={toggleSelectAll} />
                </TableHead>
                <TableHead className="text-right w-16">#</TableHead>
                <TableHead className="text-right">סוג</TableHead>
                <TableHead className="text-right">שם לקוח</TableHead>
                <TableHead className="text-right">ת.ז</TableHead>
                <TableHead className="text-right">מס׳ רכב</TableHead>
                <TableHead className="text-right">תאריך הנפקה</TableHead>
                <TableHead className="text-right">סכום</TableHead>
                <TableHead className="text-right">אמצעי תשלום</TableHead>
                <TableHead className="text-right">מקור</TableHead>
                <TableHead className="text-right w-32">פעולות</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 10 }).map((_, i) => (
                  <TableRow key={i}>
                    {Array.from({ length: 12 }).map((_, j) => (
                      <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                    ))}
                  </TableRow>
                ))
              ) : displayGroups.length > 0 ? (
                displayGroups.map((group) => {
                  const isMulti = group.receipts.length > 1;
                  const isExpanded = expandedGroups.has(group.key);
                  const primary = group.receipts[0];
                  
                  // For single receipts, show normally
                  if (!isMulti) {
                    const r = primary;
                    return (
                      <TableRow key={r.id} className={cn(group.cancelled && "text-muted-foreground")}>
                        <TableCell className="text-center" onClick={(e) => e.stopPropagation()}>
                          <Checkbox checked={selectedIds.has(r.id)} onCheckedChange={() => toggleSelectReceipt(r.id)} />
                        </TableCell>
                        <TableCell className="font-mono text-xs">{padReceiptNumber(r.receipt_number)}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1 flex-wrap">
                            <Badge variant={r.receipt_type === "accident_fee" ? "destructive" : "default"} className="text-xs">
                              {RECEIPT_TYPE_LABELS[r.receipt_type] || r.receipt_type}
                            </Badge>
                            {group.cancelled && <CancelledBadge reason={r.cancel_reason} />}
                          </div>
                        </TableCell>
                        <TableCell className="font-medium">{r.client_name}</TableCell>
                        <TableCell className="font-mono text-sm">{r.client_id_number || "-"}</TableCell>
                        <TableCell className="font-mono text-sm">{r.car_number || "-"}</TableCell>
                        <TableCell>{getReceiptListDate(r)}</TableCell>
                        <TableCell className={cn("font-bold", group.cancelled && "line-through")}>₪{r.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <span className="text-sm">{PAYMENT_METHOD_LABELS[r.payment_method || ''] || '-'}</span>
                            {r.payment_method === 'visa' && r.card_last_four && (
                              <Badge variant="secondary" className="text-xs font-mono">****{r.card_last_four}</Badge>
                            )}
                            {r.payment_method === 'cheque' && r.cheque_number && (
                              <Badge variant="outline" className="text-xs font-mono">{r.cheque_number}</Badge>
                            )}
                            {r.payment_method === 'cheque' && getEffectiveChequeDate(r) && (
                              <Badge variant="outline" className="text-xs">{formatPrintDate(getEffectiveChequeDate(r)!)}</Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={r.source === "auto" ? "secondary" : "outline"} className="text-xs">
                            {r.source === "auto" ? "אוטומטי" : "ידני"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {!group.cancelled && (
                            <div className="flex gap-1">
                              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handlePrint(r)} title="הדפסה">
                                <Printer className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleCopyLink(r)} disabled={copyingId === r.id} title="העתק קישור">
                                {copyingId === r.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
                              </Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(r)} title={r.source === "auto" ? "עריכת תאריך הנפקה" : "עריכה"}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setCancelTarget(group)} title="ביטול קבלה">
                                <Ban className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  }

                  // For multi-receipt groups
                  const receiptRange = formatReceiptRange(group);
                  // Collect unique payment methods
                  // The header describes the lines still in force (all of them once the receipt is cancelled)
                  const shownLines = group.cancelled ? group.receipts : group.receipts.filter(r => !isCancelled(r));
                  const methods = [...new Set(shownLines.map(r => r.payment_method).filter(Boolean))];
                  
                  return (
                    <React.Fragment key={group.key}>
                      <TableRow
                        className={cn("cursor-pointer hover:bg-muted/50", group.cancelled && "text-muted-foreground")}
                        onClick={() => toggleGroup(group.key)}
                      >
                        <TableCell className="text-center" onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={group.receipts.every(r => selectedIds.has(r.id))}
                            onCheckedChange={() => toggleSelectGroup(group)}
                          />
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          <div className="flex items-center gap-1">
                            {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                            {receiptRange}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1 flex-wrap">
                            <Badge variant={group.receipt_type === "accident_fee" ? "destructive" : "default"} className="text-xs">
                              {RECEIPT_TYPE_LABELS[group.receipt_type] || group.receipt_type}
                            </Badge>
                            {group.cancelled && <CancelledBadge reason={group.receipts[0].cancel_reason} />}
                          </div>
                        </TableCell>
                        <TableCell className="font-medium">{group.client_name}</TableCell>
                        <TableCell className="font-mono text-sm">{group.client_id_number || "-"}</TableCell>
                        <TableCell className="font-mono text-sm">{group.car_number || "-"}</TableCell>
                        <TableCell>{group.list_date}</TableCell>
                        <TableCell className="font-bold">
                          {group.cancelled
                            ? <span className="line-through">₪{group.receipts.reduce((sum, r) => sum + r.amount, 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}</span>
                            : <>₪{group.totalAmount.toLocaleString("en-US", { minimumFractionDigits: 2 })}</>}
                          {shownLines.length > 1 && <Badge variant="secondary" className="text-xs mr-1">{shownLines.length} תשלומים</Badge>}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1 flex-wrap">
                            {methods.map(m => (
                              <span key={m} className="text-sm">{PAYMENT_METHOD_LABELS[m || ''] || m}</span>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={group.source === "auto" ? "secondary" : "outline"} className="text-xs">
                            {group.source === "auto" ? "אוטומטי" : "ידני"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {!group.cancelled && (
                            <div className="flex gap-1">
                              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={(e) => { e.stopPropagation(); handlePrintGroup(group); }} title="הדפסה">
                                <Printer className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={(e) => { e.stopPropagation(); setCancelTarget(group); }} title="ביטול קבלה">
                                <Ban className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                      {isExpanded && group.receipts.map((r) => (
                        <TableRow key={r.id} className={cn("bg-muted/30", isCancelled(r) && "text-muted-foreground")}>
                          <TableCell className="text-center">
                            <Checkbox checked={selectedIds.has(r.id)} onCheckedChange={() => toggleSelectReceipt(r.id)} />
                          </TableCell>
                          <TableCell className="font-mono text-xs pr-8">{padReceiptNumber(r.receipt_number)}</TableCell>
                          <TableCell>{isCancelled(r) && <CancelledBadge reason={r.cancel_reason} />}</TableCell>
                          <TableCell></TableCell>
                          <TableCell></TableCell>
                          <TableCell></TableCell>
                          <TableCell>{getReceiptListDate(r)}</TableCell>
                          <TableCell className={cn("font-bold text-sm", isCancelled(r) && "line-through")}>₪{r.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}</TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1">
                              <span className="text-sm">{PAYMENT_METHOD_LABELS[r.payment_method || ''] || '-'}</span>
                              {r.payment_method === 'visa' && r.card_last_four && (
                                <Badge variant="secondary" className="text-xs font-mono">****{r.card_last_four}</Badge>
                              )}
                              {r.payment_method === 'cheque' && r.cheque_number && (
                                <Badge variant="outline" className="text-xs font-mono">{r.cheque_number}</Badge>
                              )}
                              {r.payment_method === 'cheque' && getEffectiveChequeDate(r) && (
                                <Badge variant="outline" className="text-xs">{formatPrintDate(getEffectiveChequeDate(r)!)}</Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell></TableCell>
                          <TableCell>
                            {!isCancelled(r) && (
                              <div className="flex gap-1">
                                {/* A line of a one-number receipt is not a receipt on its own: print the whole receipt from its row */}
                                {r.legacy_numbering && (
                                  <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handlePrint(r)} title="הדפסה">
                                      <Printer className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleCopyLink(r)} disabled={copyingId === r.id} title="העתק קישור">
                                      {copyingId === r.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
                                    </Button>
                                  </>
                                )}
                                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(r)} title={r.source === "auto" ? "עריכת תאריך הנפקה" : "עריכה"}>
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </React.Fragment>
                  );
                })
              ) : (
                <TableRow>
                  <TableCell colSpan={12} className="text-center py-12 text-muted-foreground">
                    <Receipt className="h-10 w-10 mx-auto mb-2 opacity-30" />
                    <p>אין קבלות</p>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Create / Edit Drawer */}
      <Sheet open={drawerOpen} onOpenChange={(open) => { if (!open) { setDrawerOpen(false); resetForm(); } else setDrawerOpen(true); }}>
        <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{editingReceipt ? "עריכת קבלה" : "קבלה חדשה"}</SheetTitle>
          </SheetHeader>

          <div className="space-y-4 mt-6">
            {editingReceipt?.source === "auto" && (
              <div className="rounded-md bg-muted/50 border border-border p-3 text-xs text-muted-foreground">
                קבלה אוטומטית — ניתן לערוך רק את תאריך ההנפקה.
              </div>
            )}

            {editingReceipt?.source !== "auto" && (
              <>
                <div className="space-y-2">
                  <Label>סוג קבלה</Label>
                  <Select value={formType} onValueChange={(v) => setFormType(v as "payment" | "accident_fee")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="payment">קבלה</SelectItem>
                      <SelectItem value="accident_fee">קבלת דמי תאונות</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>שם לקוח *</Label>
                  <Input value={formClientName} onChange={(e) => setFormClientName(e.target.value)} placeholder="שם הלקוח" />
                </div>

                <div className="space-y-2">
                  <Label>מס׳ רכב</Label>
                  <Input value={formCarNumber} onChange={(e) => setFormCarNumber(e.target.value)} placeholder="מספר רכב" />
                </div>

                <div className="space-y-2">
                  <Label>תאריך פירעון</Label>
                  <Input type="date" value={formDate} onChange={(e) => setFormDate(e.target.value)} />
                </div>
              </>
            )}

            <div className="space-y-2">
              <Label>תאריך הנפקה</Label>
              <Input type="date" value={formIssueDate} onChange={(e) => setFormIssueDate(e.target.value)} />
            </div>

            {editingReceipt?.source !== "auto" && (
              <>
                <div className="space-y-2">
                  <Label>סכום (₪) *</Label>
                  <Input type="number" value={formAmount} onChange={(e) => setFormAmount(e.target.value)} placeholder="0.00" min="0" step="0.01" />
                </div>

                {formType === "accident_fee" && (
                  <>
                    <div className="space-y-2">
                      <Label>תאריך תאונה</Label>
                      <Input type="date" value={formAccidentDate} onChange={(e) => setFormAccidentDate(e.target.value)} />
                    </div>
                    <div className="space-y-2">
                      <Label>פרטי תאונה</Label>
                      <Textarea value={formAccidentDetails} onChange={(e) => setFormAccidentDetails(e.target.value)} placeholder="תיאור התאונה..." rows={3} />
                    </div>
                  </>
                )}

                <div className="space-y-2">
                  <Label>אמצעי תשלום</Label>
                  <Select value={formPaymentMethod} onValueChange={setFormPaymentMethod}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cash">מזומן</SelectItem>
                      <SelectItem value="cheque">שיק</SelectItem>
                      <SelectItem value="visa">כרטיס אשראי</SelectItem>
                      <SelectItem value="transfer">העברה בנקאית</SelectItem>
                      <SelectItem value="bit">ביט</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {formPaymentMethod === "cheque" && (
                  <>
                    <div className="space-y-2">
                      <Label>מספר שיק</Label>
                      <Input value={formChequeNumber} onChange={(e) => setFormChequeNumber(e.target.value)} placeholder="מספר השיק" />
                    </div>
                    <div className="space-y-2">
                      <Label>תאריך שיק</Label>
                      <Input type="date" value={formChequeDate} onChange={(e) => setFormChequeDate(e.target.value)} />
                    </div>
                  </>
                )}

                <div className="space-y-2">
                  <Label>הערות</Label>
                  <Textarea value={formNotes} onChange={(e) => setFormNotes(e.target.value)} placeholder="הערות נוספות..." rows={2} />
                </div>
              </>
            )}

            <Button
              className="w-full"
              onClick={() => saveMutation.mutate()}
              disabled={
                saveMutation.isPending ||
                (editingReceipt?.source !== "auto" && (!formClientName || !formAmount)) ||
                (editingReceipt?.source === "auto" && !formIssueDate)
              }
            >
              {saveMutation.isPending ? "שומר..." : editingReceipt ? "עדכון" : "שמור קבלה"}
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Delete confirmation */}
      <DeleteConfirmDialog
        open={!!cancelTarget}
        onOpenChange={(open) => !open && setCancelTarget(null)}
        onConfirm={() => cancelTarget && cancelMutation.mutate(cancelTarget)}
        title="ביטול קבלה"
        confirmLabel="ביטול קבלה"
        loading={cancelMutation.isPending}
        description={`לבטל את קבלה #${cancelTarget ? formatReceiptRange(cancelTarget) : ''}? הקבלה תישאר ברשימה כ״מבוטלת״ ומספרה לא יימחק.`}
      />
    </MainLayout>
  );
}
