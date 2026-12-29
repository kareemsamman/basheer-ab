import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArabicDatePicker } from "@/components/ui/arabic-date-picker";
import { supabase } from "@/integrations/supabase/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { toast } from "sonner";
import { Loader2, FileImage, ExternalLink } from "lucide-react";
import { sanitizeChequeNumber, CHEQUE_NUMBER_MAX_LENGTH } from "@/lib/chequeUtils";
import { getInsuranceTypeLabel, type PolicyTypeParent, type PolicyTypeChild } from "@/lib/insuranceTypes";
import { todayDate } from "@/lib/policyDates";

interface PaymentRecord {
  id: string;
  amount: number;
  payment_date: string;
  payment_type: string;
  cheque_number: string | null;
  cheque_image_url: string | null;
  card_last_four: string | null;
  refused: boolean | null;
  notes: string | null;
  locked: boolean | null;
  policy_id: string;
  policy: {
    id: string;
    policy_type_parent: string;
    policy_type_child?: string | null;
    insurance_price: number;
  } | null;
}

// Keep newly migrated RPC types local until generated types catch up.
type PaymentDatabase = Omit<Database, 'public'> & {
  public: Omit<Database['public'], 'Functions'> & {
    Functions: Database['public']['Functions'] & {
      move_payment_to_policy: {
        Args: {
          p_payment_id: string;
          p_target_policy_id: string;
          p_reduce_source_commission?: boolean;
        };
        Returns: undefined;
      };
    };
  };
};

interface PaymentEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  payment: PaymentRecord | null;
  onSuccess: () => void;
  clientId?: string;
}

interface ClientPolicyOption {
  id: string;
  policy_type_parent: string;
  policy_type_child: string | null;
  insurance_price: number;
  office_commission: number | null;
  start_date: string | null;
  policy_number: string | null;
  cancelled: boolean | null;
  transferred: boolean | null;
  car: { car_number: string | null } | null;
}

function moveErrorMessage(message: string | undefined): string {
  if (message?.includes('Payment total exceeds')) {
    return 'الوثيقة المختارة مدفوعة بالكامل. خفّض الدفعة الزائدة عليها أولاً (مثلاً الكاش) ثم انقل الدفعة';
  }
  return message || 'فشل في نقل الدفعة';
}

const policyTypeLabels: Record<string, string> = {
  ELZAMI: 'إلزامي',
  THIRD_FULL: 'ثالث/شامل',
  ROAD_SERVICE: 'خدمات الطريق',
  ACCIDENT_FEE_EXEMPTION: 'إعفاء رسوم حادث',
  CIVIL_LIABILITY: 'مسؤولية مدنية',
  HEALTH: 'تأمين صحي',
  LIFE: 'تأمين حياة',
  PROPERTY: 'تأمين ممتلكات',
  TRAVEL: 'تأمين سفر',
  BUSINESS: 'تأمين أعمال',
  OTHER: 'أخرى',
};

const paymentTypeLabels: Record<string, string> = {
  cash: 'نقدي',
  cheque: 'شيك',
  visa: 'بطاقة',
  transfer: 'تحويل',
  bit: 'Bit',
};

export function PaymentEditDialog({
  open,
  onOpenChange,
  payment,
  onSuccess,
  clientId,
}: PaymentEditDialogProps) {
  const [saving, setSaving] = useState(false);
  const [clientPolicies, setClientPolicies] = useState<ClientPolicyOption[]>([]);
  const [targetPolicyId, setTargetPolicyId] = useState('');
  const [reduceCommission, setReduceCommission] = useState(false);
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    setTargetPolicyId('');
    setReduceCommission(false);
    if (!open || !clientId) return;
    let cancelled = false;
    supabase
      .from('policies')
      .select('id, policy_type_parent, policy_type_child, insurance_price, office_commission, start_date, policy_number, cancelled, transferred, car:cars(car_number)')
      .eq('client_id', clientId)
      .is('deleted_at', null)
      .order('start_date', { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          console.error('Error loading client policies:', error);
          return;
        }
        setClientPolicies(((data || []) as unknown as ClientPolicyOption[])
          .filter(p => !p.cancelled && !p.transferred));
      });
    return () => { cancelled = true; };
  }, [open, clientId, payment?.id]);

  const sourcePolicy = clientPolicies.find(p => p.id === payment?.policy_id);
  const sourceCommission = sourcePolicy?.office_commission || 0;
  const moveTargets = clientPolicies.filter(p => p.id !== payment?.policy_id);

  const handleMove = async () => {
    if (!payment || !targetPolicyId) return;
    setMoving(true);
    try {
      const { error } = await (supabase as SupabaseClient<PaymentDatabase>).rpc('move_payment_to_policy', {
        p_payment_id: payment.id,
        p_target_policy_id: targetPolicyId,
        p_reduce_source_commission: reduceCommission,
      });
      if (error) throw error;
      toast.success('تم نقل الدفعة');
      onSuccess();
      onOpenChange(false);
    } catch (error) {
      console.error('Error moving payment:', error);
      toast.error(moveErrorMessage((error as { message?: string } | null)?.message));
    } finally {
      setMoving(false);
    }
  };
  const [formData, setFormData] = useState({
    amount: 0,
    payment_type: 'cash',
    payment_date: '',
    cheque_number: '',
    refused: false,
  });

  // Reset form when payment changes
  useEffect(() => {
    if (payment) {
      setFormData({
        amount: payment.amount || 0,
        payment_type: payment.payment_type || 'cash',
        payment_date: payment.payment_date || todayDate(),
        cheque_number: payment.cheque_number || '',
        refused: payment.refused || false,
      });
    }
  }, [payment]);

  const handleSave = async () => {
    if (!payment) return;

    // Validate amount
    if (formData.amount <= 0) {
      toast.error('المبلغ يجب أن يكون أكبر من صفر');
      return;
    }

    // Validate cheque number if payment type is cheque
    if (formData.payment_type === 'cheque' && !formData.cheque_number.trim()) {
      toast.error('رقم الشيك مطلوب');
      return;
    }

    setSaving(true);
    try {
      const updateData: any = {
        amount: formData.amount,
        payment_type: formData.payment_type,
        payment_date: formData.payment_date,
        refused: formData.refused,
      };

      // Only include cheque_number if payment type is cheque
      if (formData.payment_type === 'cheque') {
        updateData.cheque_number = formData.cheque_number.trim();
      } else {
        updateData.cheque_number = null;
      }

      const { error } = await supabase
        .from('policy_payments')
        .update(updateData)
        .eq('id', payment.id);

      if (error) throw error;

      toast.success('تم تعديل الدفعة بنجاح');
      onSuccess();
      onOpenChange(false);
    } catch (error: any) {
      console.error('Error updating payment:', error);
      toast.error(error.message || 'فشل في تعديل الدفعة');
    } finally {
      setSaving(false);
    }
  };

  if (!payment) return null;

  const isLocked = payment.locked === true;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" dir="rtl">
        <DialogHeader>
          <DialogTitle>تعديل الدفعة</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Policy Info Badge */}
          {payment.policy && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <span>الوثيقة:</span>
              <Badge variant="outline">
                {getInsuranceTypeLabel(payment.policy.policy_type_parent as any, (payment.policy.policy_type_child || null) as any)}
              </Badge>
              <span className="text-xs">
                (سعر الوثيقة: ₪{payment.policy.insurance_price.toLocaleString()})
              </span>
            </div>
          )}

          {/* Locked Warning */}
          {isLocked && (
            <div className="bg-warning/10 border border-warning/30 text-warning-foreground px-3 py-2 rounded-lg text-sm">
              ⚠️ هذه دفعة مقفولة (إلزامي) - التعديل محدود
            </div>
          )}

          {/* Amount */}
          <div className="space-y-2">
            <Label htmlFor="amount">المبلغ (₪)</Label>
            <Input
              id="amount"
              type="number"
              min={0}
              step={0.01}
              value={formData.amount}
              onChange={(e) => setFormData({ ...formData, amount: parseFloat(e.target.value) || 0 })}
              disabled={isLocked}
              className="text-lg font-semibold"
            />
          </div>

          {/* Payment Type */}
          <div className="space-y-2">
            <Label>طريقة الدفع</Label>
            <Select
              value={formData.payment_type}
              onValueChange={(value) => setFormData({ ...formData, payment_type: value })}
              disabled={isLocked}
            >
              <SelectTrigger>
                <SelectValue placeholder="اختر طريقة الدفع" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">نقدي</SelectItem>
                <SelectItem value="cheque">شيك</SelectItem>
                <SelectItem value="visa">بطاقة</SelectItem>
                <SelectItem value="transfer">تحويل</SelectItem>
                <SelectItem value="bit">Bit</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Cheque Number - only show if payment type is cheque */}
          {formData.payment_type === 'cheque' && (
            <div className="space-y-2">
              <Label htmlFor="cheque_number">رقم الشيك</Label>
              <Input
                id="cheque_number"
                value={formData.cheque_number}
                onChange={(e) => setFormData({ 
                  ...formData, 
                  cheque_number: sanitizeChequeNumber(e.target.value) 
                })}
                maxLength={CHEQUE_NUMBER_MAX_LENGTH}
                className="font-mono"
                placeholder="أدخل رقم الشيك"
                disabled={isLocked}
              />
            </div>
          )}

          {/* Payment Date */}
          <div className="space-y-2">
            <Label>تاريخ الدفع</Label>
            <ArabicDatePicker
              value={formData.payment_date}
              onChange={(date) => setFormData({ 
                ...formData, 
                payment_date: date || '' 
              })}
              disabled={isLocked}
            />
          </div>

          {/* Cheque Image Link */}
          {payment.cheque_image_url && (
            <div className="space-y-2">
              <Label>صورة الإيصال</Label>
              <a
                href={payment.cheque_image_url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-primary hover:underline text-sm"
              >
                <FileImage className="h-4 w-4" />
                عرض الملف المرفق
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}

          {/* Refused Checkbox */}
          <div className="flex items-center gap-3 pt-2">
            <Checkbox
              id="refused"
              checked={formData.refused}
              onCheckedChange={(checked) => setFormData({ ...formData, refused: checked === true })}
              disabled={isLocked}
            />
            <Label htmlFor="refused" className="cursor-pointer">
              راجع (مرفوض)
            </Label>
            {formData.refused && (
              <Badge variant="destructive" className="mr-2">راجع</Badge>
            )}
          </div>

          {/* Move to another policy of the same client */}
          {clientId && !isLocked && !payment.refused && moveTargets.length > 0 && (
            <div className="space-y-2 border-t pt-4">
              <Label>نقل الدفعة لوثيقة أخرى</Label>
              <p className="text-xs text-muted-foreground">
                لدفعة مسبقة دفعها العميل على وثيقة سابقة. التاريخ وطريقة الدفع والوصل يبقون كما هم.
              </p>
              <Select value={targetPolicyId} onValueChange={setTargetPolicyId}>
                <SelectTrigger>
                  <SelectValue placeholder="اختر الوثيقة" />
                </SelectTrigger>
                <SelectContent>
                  {moveTargets.map(p => (
                    <SelectItem key={p.id} value={p.id}>
                      {getInsuranceTypeLabel(p.policy_type_parent as PolicyTypeParent, p.policy_type_child as PolicyTypeChild | null)}
                      {p.car?.car_number ? ` - ${p.car.car_number}` : ''}
                      {p.start_date ? ` - ${p.start_date}` : ''}
                      {` (₪${(p.insurance_price + (p.office_commission || 0)).toLocaleString()})`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {sourceCommission > 0 && (
                <div className="flex items-center gap-3">
                  <Checkbox
                    id="reduce-commission"
                    checked={reduceCommission}
                    onCheckedChange={(checked) => setReduceCommission(checked === true)}
                  />
                  <Label htmlFor="reduce-commission" className="cursor-pointer text-sm">
                    المبلغ كان مسجّل كعمولة مكتب على هذه الوثيقة - اخصمه من العمولة (₪{sourceCommission.toLocaleString()})
                  </Label>
                </div>
              )}
              <Button
                variant="secondary"
                className="w-full"
                onClick={handleMove}
                disabled={!targetPolicyId || moving || saving}
              >
                {moving ? <Loader2 className="h-4 w-4 ml-2 animate-spin" /> : null}
                نقل الدفعة
              </Button>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            إلغاء
          </Button>
          <Button onClick={handleSave} disabled={saving || isLocked}>
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 ml-2 animate-spin" />
                جاري الحفظ...
              </>
            ) : (
              'حفظ التعديلات'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
