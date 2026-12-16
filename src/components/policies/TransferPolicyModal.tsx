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
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { 
  Loader2, 
  ArrowLeftRight, 
  Plus, 
  Car, 
  Send,
  AlertTriangle,
  Package,
  CheckCircle2,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { ArabicDatePicker } from "@/components/ui/arabic-date-picker";
import { useAuth } from "@/hooks/useAuth";
import { Card } from "@/components/ui/card";
import { transferDb } from "@/lib/transferDb";
import { transferChargeTarget, transferTotals, type TransferDifferenceType } from "@/lib/transferAdjustment";

interface TransferPolicyModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  policyId: string;
  policyNumber: string | null;
  policyType: string;
  groupId: string | null;
  clientId: string;
  clientName: string;
  clientPhone: string | null;
  branchId: string | null;
  currentCar: {
    id: string;
    car_number: string;
    model: string | null;
    year: number | null;
    manufacturer_name: string | null;
  } | null;
  onTransferred: () => void;
}

interface CarOption {
  id: string;
  car_number: string;
  model: string | null;
  year: number | null;
  manufacturer_name: string | null;
}

interface RelatedPolicy {
  id: string;
  policy_type_parent: string;
  policy_number: string | null;
  insurance_price: number;
}

const POLICY_TYPE_LABELS: Record<string, string> = {
  ELZAMI: "إلزامي",
  THIRD_FULL: "ثالث/شامل",
  ROAD_SERVICE: "خدمات الطريق",
  ACCIDENT_FEE_EXEMPTION: "إعفاء رسوم حادث",
  CIVIL_LIABILITY: "مسؤولية مدنية",
};

const toAmount = (value: string) => Math.max(0, parseFloat(value) || 0);
const money = (value: number) => `₪${value.toLocaleString()}`;

export function TransferPolicyModal({
  open,
  onOpenChange,
  policyId,
  policyNumber,
  policyType,
  groupId,
  clientId,
  clientName,
  clientPhone,
  branchId,
  currentCar,
  onTransferred,
}: TransferPolicyModalProps) {
  const { toast } = useToast();
  const { user } = useAuth();
  
  const [saving, setSaving] = useState(false);
  const [cars, setCars] = useState<CarOption[]>([]);
  const [loadingCars, setLoadingCars] = useState(false);
  const [selectedCarId, setSelectedCarId] = useState<string>("");
  const [showNewCarForm, setShowNewCarForm] = useState(false);
  
  // Package / related policies
  const [relatedPolicies, setRelatedPolicies] = useState<RelatedPolicy[]>([]);
  const [loadingRelated, setLoadingRelated] = useState(false);
  const [transferPackage, setTransferPackage] = useState(true);
  
  // Transfer details
  const [transferDate, setTransferDate] = useState(new Date().toISOString().split("T")[0]);
  const [note, setNote] = useState("");
  
  // Transfer fee: what the company takes and what the office earns
  const [feeCompany, setFeeCompany] = useState("");
  const [feeProfit, setFeeProfit] = useState("");

  // Price difference between the cars (e.g. comprehensive)
  const [differenceType, setDifferenceType] = useState<TransferDifferenceType>("none");
  const [differenceCustomer, setDifferenceCustomer] = useState("");
  const [differenceCompany, setDifferenceCompany] = useState("");
  const [differenceNote, setDifferenceNote] = useState("");
  const [collected, setCollected] = useState(false);

  const totals = transferTotals({
    feeCompany: toAmount(feeCompany),
    feeProfit: toAmount(feeProfit),
    differenceType,
    differenceCustomer: toAmount(differenceCustomer),
    differenceCompany: toAmount(differenceCompany),
  });
  
  // SMS
  const [sendSms, setSendSms] = useState(true);
  const [smsMessage, setSmsMessage] = useState("");
  const [loadingTemplate, setLoadingTemplate] = useState(false);
  
  // New car form
  const [newCarNumber, setNewCarNumber] = useState("");
  const [newCarModel, setNewCarModel] = useState("");
  const [newCarYear, setNewCarYear] = useState("");
  const [newCarManufacturer, setNewCarManufacturer] = useState("");
  const [savingNewCar, setSavingNewCar] = useState(false);

  // Fetch client's cars and related policies
  useEffect(() => {
    if (open && clientId) {
      fetchCars();
      loadSmsTemplate();
      if (groupId) {
        fetchRelatedPolicies();
      } else {
        setRelatedPolicies([]);
      }
    }
  }, [open, clientId, groupId]);

  // Fetch related policies in the same group (add-ons)
  const fetchRelatedPolicies = async () => {
    if (!groupId) return;
    
    setLoadingRelated(true);
    try {
      const { data, error } = await supabase
        .from("policies")
        .select("id, policy_type_parent, policy_number, insurance_price")
        .eq("group_id", groupId)
        .neq("id", policyId)
        .is("deleted_at", null)
        .is("cancelled", false)
        .is("transferred", false);

      if (error) throw error;
      setRelatedPolicies(data || []);
    } catch (error) {
      console.error("Error fetching related policies:", error);
      setRelatedPolicies([]);
    } finally {
      setLoadingRelated(false);
    }
  };

  const fetchCars = async () => {
    setLoadingCars(true);
    try {
      const { data, error } = await supabase
        .from("cars")
        .select("id, car_number, model, year, manufacturer_name")
        .eq("client_id", clientId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });

      if (error) throw error;
      
      // Filter out current car
      const filtered = (data || []).filter(c => c.id !== currentCar?.id);
      setCars(filtered);
    } catch (error) {
      console.error("Error fetching cars:", error);
    } finally {
      setLoadingCars(false);
    }
  };

  const loadSmsTemplate = async () => {
    setLoadingTemplate(true);
    try {
      const { data: settings } = await supabase
        .from("sms_settings")
        .select("*")
        .single();

      // Use a generic transfer template
      let template = `مرحباً ${clientName}، تم تحويل وثيقة التأمين رقم ${policyNumber || "غير محدد"} إلى مركبة جديدة. للاستفسار يرجى التواصل معنا.`;
      setSmsMessage(template);
    } catch (error) {
      console.error("Error loading SMS template:", error);
    } finally {
      setLoadingTemplate(false);
    }
  };

  const handleAddNewCar = async () => {
    if (!newCarNumber || !newCarModel || !newCarYear) {
      toast({ title: "خطأ", description: "رقم السيارة والموديل والسنة مطلوبة", variant: "destructive" });
      return;
    }

    if (newCarNumber.length > 8) {
      toast({ title: "خطأ", description: "رقم السيارة يجب أن لا يتجاوز 8 أرقام", variant: "destructive" });
      return;
    }

    setSavingNewCar(true);
    try {
      const { data, error } = await supabase
        .from("cars")
        .insert({
          client_id: clientId,
          car_number: newCarNumber,
          model: newCarModel,
          year: parseInt(newCarYear),
          manufacturer_name: newCarManufacturer || null,
          branch_id: branchId,
          created_by_admin_id: user?.id,
        })
        .select("id, car_number, model, year, manufacturer_name")
        .single();

      if (error) throw error;

      // Add to cars list and select it
      setCars(prev => [data, ...prev]);
      setSelectedCarId(data.id);
      setShowNewCarForm(false);
      
      // Reset form
      setNewCarNumber("");
      setNewCarModel("");
      setNewCarYear("");
      setNewCarManufacturer("");

      toast({ title: "تم", description: "تم إضافة السيارة بنجاح" });
    } catch (error: any) {
      console.error("Error adding car:", error);
      toast({ title: "خطأ", description: error.message || "فشل في إضافة السيارة", variant: "destructive" });
    } finally {
      setSavingNewCar(false);
    }
  };

  const handleTransfer = async () => {
    if (!selectedCarId) {
      toast({ title: "خطأ", description: "يرجى اختيار السيارة المراد التحويل إليها", variant: "destructive" });
      return;
    }

    if (!transferDate) {
      toast({ title: "خطأ", description: "تاريخ التحويل مطلوب", variant: "destructive" });
      return;
    }

    if (differenceType !== "none" && toAmount(differenceCustomer) + toAmount(differenceCompany) <= 0) {
      toast({ title: "خطأ", description: "مبلغ فرق السعر مطلوب", variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      // Determine which policies to transfer
      const policiesToTransfer = [policyId];
      if (transferPackage && relatedPolicies.length > 0) {
        policiesToTransfer.push(...relatedPolicies.map(p => p.id));
      }
      
      const { data: originalPolicies, error: fetchError } = await supabase
        .from("policies")
        .select("id, policy_type_parent")
        .in("id", policiesToTransfer);

      if (fetchError) throw fetchError;
      const chargedPolicy = transferChargeTarget(originalPolicies || []);
      if (!originalPolicies || !chargedPolicy) {
        throw new Error("لم يتم العثور على الوثائق");
      }

      // One database transaction: the originals keep their price, payments and debt, and
      // the new files open at 0 with only the fee and the price difference
      const { data: transferred, error: transferError } = await transferDb.rpc("transfer_policies", {
        p_policy_ids: policiesToTransfer,
        p_charged_policy_id: chargedPolicy.id,
        p_to_car_id: selectedCarId,
        p_transfer_date: transferDate,
        p_fee_company: toAmount(feeCompany),
        p_fee_profit: toAmount(feeProfit),
        p_difference_type: differenceType,
        p_difference_customer: toAmount(differenceCustomer),
        p_difference_company: toAmount(differenceCompany),
        p_collected: collected && totals.customerOwes > 0,
        p_note: note || null,
        p_difference_note: differenceNote || null,
      });

      if (transferError) throw transferError;

      const policyIdMap = new Map((transferred || []).map(t => [t.old_policy_id, t.new_policy_id]));
      const servicePolicyTypes = ["ROAD_SERVICE", "ACCIDENT_FEE_EXEMPTION"];

      // Send SMS if enabled
      if (sendSms && clientPhone && smsMessage) {
        try {
          const { error: smsError } = await supabase.functions.invoke("send-sms", {
            body: {
              phone: clientPhone,
              message: smsMessage,
              client_id: clientId,
              policy_id: policyIdMap.get(chargedPolicy.id) || policyId,
              sms_type: "manual",
              branch_id: branchId,
            },
          });

          if (smsError) {
            console.error("SMS send error:", smsError);
            toast({ 
              title: "تحذير", 
              description: "تم تحويل الوثيقة لكن فشل إرسال الرسالة"
            });
          } else {
            toast({ title: "تم", description: "تم إرسال رسالة التحويل للعميل" });
          }
        } catch (smsErr) {
          console.error("SMS error:", smsErr);
        }
      }

      // Notify X-Service about transfer for service-type policies
      const selectedCar2 = cars.find(c => c.id === selectedCarId);
      const xServiceSyncFailures: string[] = [];
      const servicePoliciesToSync = originalPolicies.filter((origPolicy) =>
        servicePolicyTypes.includes(origPolicy.policy_type_parent)
      );

      await new Promise(resolve => setTimeout(resolve, 800));

      for (const origPolicy of servicePoliciesToSync) {
          try {
            const { data: notifyData, error: notifyError } = await supabase.functions.invoke("notify-xservice-change", {
              body: {
                action: "transfer",
                policy_id: origPolicy.id,
                transfer_to_car: {
                  car_number: selectedCar2?.car_number || "",
                  manufacturer: selectedCar2?.manufacturer_name || "",
                  model: selectedCar2?.model || "",
                  year: selectedCar2?.year || null,
                },
              },
            });
            if (notifyError || notifyData?.success === false) {
              console.error("X-Service transfer notification failed:", notifyError || notifyData);
            }
          } catch (e) {
            console.error("X-Service transfer notification error:", e);
          }

          // Also create the NEW transferred policy on X-Service CRM
          const newPolicyIdForSync = policyIdMap.get(origPolicy.id);
          if (newPolicyIdForSync) {
            try {
              const { data: syncData, error: syncError } = await supabase.functions.invoke("sync-to-xservice", {
                body: { policy_id: newPolicyIdForSync },
              });
              if (syncError || syncData?.error || syncData?.success === false) {
                const label = POLICY_TYPE_LABELS[origPolicy.policy_type_parent] || origPolicy.policy_type_parent;
                const message = syncError?.message || syncData?.error || "فشل غير معروف";
                xServiceSyncFailures.push(`${label}: ${message}`);
                console.error("X-Service sync (new policy) failed:", syncError || syncData);
              }
            } catch (e) {
              const label = POLICY_TYPE_LABELS[origPolicy.policy_type_parent] || origPolicy.policy_type_parent;
              xServiceSyncFailures.push(`${label}: ${String(e)}`);
              console.error("X-Service sync (new policy) error:", e);
            }
          }
      }

      if (xServiceSyncFailures.length > 0) {
        toast({
          title: "تم التحويل لكن مزامنة X فشلت",
          description: xServiceSyncFailures.join(" | "),
          variant: "destructive",
        });
      }

      const transferCount = policiesToTransfer.length;
      if (xServiceSyncFailures.length === 0) {
        toast({ 
          title: "تم التحويل بنجاح", 
          description: transferCount > 1 
            ? `تم فتح ${transferCount} وثائق جديدة للسيارة الجديدة بسعر 0 - السعر والدفعات باقيين على الوثائق القديمة`
            : "تم فتح وثيقة جديدة للسيارة الجديدة بسعر 0 - السعر والدفعات باقيين على الوثيقة القديمة"
        });
      }
      onTransferred();
      onOpenChange(false);
      
      // Reset form
      resetForm();
    } catch (error: any) {
      console.error("Error transferring policy:", error);
      toast({ 
        title: "خطأ", 
        description: error.message || "فشل في تحويل الوثيقة", 
        variant: "destructive" 
      });
    } finally {
      setSaving(false);
    }
  };

  const resetForm = () => {
    setSelectedCarId("");
    setTransferDate(new Date().toISOString().split("T")[0]);
    setNote("");
    setFeeCompany("");
    setFeeProfit("");
    setDifferenceType("none");
    setDifferenceCustomer("");
    setDifferenceCompany("");
    setDifferenceNote("");
    setCollected(false);
    setSendSms(true);
    setSmsMessage("");
    setShowNewCarForm(false);
    setTransferPackage(true);
    setRelatedPolicies([]);
  };

  const formatCarLabel = (car: CarOption) => {
    const parts = [car.car_number];
    if (car.manufacturer_name) parts.push(car.manufacturer_name);
    if (car.model) parts.push(car.model);
    if (car.year) parts.push(car.year.toString());
    return parts.join(" - ");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" dir="rtl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-primary">
            <ArrowLeftRight className="h-5 w-5" />
            تحويل الوثيقة
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Current Car - Read Only */}
          <Card className="p-3 bg-muted/30">
            <Label className="text-xs text-muted-foreground">السيارة الحالية</Label>
            <p className="font-medium flex items-center gap-2 mt-1">
              <Car className="h-4 w-4 text-muted-foreground" />
              {currentCar ? formatCarLabel(currentCar) : "غير محدد"}
            </p>
          </Card>

          {/* Package Transfer Option - Show if there are related policies */}
          {relatedPolicies.length > 0 && (
            <Card className="p-4 border-primary/30 bg-primary/5 space-y-3">
              <div className="flex items-center gap-2">
                <Package className="h-5 w-5 text-primary" />
                <Label className="font-semibold text-primary">
                  هذه الوثيقة جزء من حزمة
                </Label>
              </div>
              
              <div className="text-sm text-muted-foreground">
                تم العثور على {relatedPolicies.length} وثائق إضافية مرتبطة:
              </div>
              
              <div className="space-y-2">
                {relatedPolicies.map((policy) => (
                  <div 
                    key={policy.id} 
                    className="flex items-center justify-between bg-background/50 rounded-md px-3 py-2 text-sm"
                  >
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-green-500" />
                      <span className="font-medium">
                        {POLICY_TYPE_LABELS[policy.policy_type_parent] || policy.policy_type_parent}
                      </span>
                      {policy.policy_number && (
                        <span className="text-muted-foreground">
                          ({policy.policy_number})
                        </span>
                      )}
                    </div>
                    <span className="font-bold text-primary">
                      ₪{policy.insurance_price.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-3 pt-2 border-t">
                <Checkbox
                  id="transfer-package"
                  checked={transferPackage}
                  onCheckedChange={(checked) => setTransferPackage(checked === true)}
                />
                <Label 
                  htmlFor="transfer-package" 
                  className="cursor-pointer text-sm font-medium"
                >
                  تحويل الحزمة كاملة (الخدمات وإعفاء الرسوم)
                </Label>
              </div>
            </Card>
          )}

          {loadingRelated && (
            <div className="flex items-center justify-center gap-2 py-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              جاري البحث عن وثائق مرتبطة...
            </div>
          )}

          {/* Target Car Selection */}
          <div className="space-y-2">
            <Label>تحويل إلى *</Label>
            {loadingCars ? (
              <div className="flex items-center justify-center py-4">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <>
                <Select value={selectedCarId} onValueChange={setSelectedCarId}>
                  <SelectTrigger>
                    <SelectValue placeholder="اختر السيارة" />
                  </SelectTrigger>
                  <SelectContent>
                    {cars.map((car) => (
                      <SelectItem key={car.id} value={car.id}>
                        {formatCarLabel(car)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {/* Add New Car Button */}
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="w-full mt-2"
                  onClick={() => setShowNewCarForm(!showNewCarForm)}
                >
                  <Plus className="h-4 w-4 ml-1" />
                  {showNewCarForm ? "إلغاء الإضافة" : "إضافة سيارة جديدة"}
                </Button>

                {/* New Car Form */}
                {showNewCarForm && (
                  <Card className="p-3 space-y-3 mt-2 border-primary/30 bg-primary/5">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs">رقم السيارة *</Label>
                        <Input
                          value={newCarNumber}
                          onChange={(e) => setNewCarNumber(e.target.value.replace(/\D/g, '').slice(0, 8))}
                          placeholder="12345678"
                          maxLength={8}
                          inputMode="numeric"
                          dir="ltr"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">سنة الصنع *</Label>
                        <Input
                          type="number"
                          value={newCarYear}
                          onChange={(e) => setNewCarYear(e.target.value)}
                          placeholder="2024"
                          dir="ltr"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs">الشركة المصنعة</Label>
                        <Input
                          value={newCarManufacturer}
                          onChange={(e) => setNewCarManufacturer(e.target.value)}
                          placeholder="تويوتا"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">الموديل *</Label>
                        <Input
                          value={newCarModel}
                          onChange={(e) => setNewCarModel(e.target.value)}
                          placeholder="كورولا"
                        />
                      </div>
                    </div>
                    <Button 
                      size="sm" 
                      onClick={handleAddNewCar}
                      disabled={savingNewCar}
                      className="w-full"
                    >
                      {savingNewCar ? (
                        <Loader2 className="h-4 w-4 animate-spin ml-1" />
                      ) : (
                        <Plus className="h-4 w-4 ml-1" />
                      )}
                      حفظ وتحديد
                    </Button>
                  </Card>
                )}
              </>
            )}
          </div>

          {/* Transfer Date */}
          <div className="space-y-2">
            <Label>تاريخ التحويل *</Label>
            <ArabicDatePicker
              value={transferDate}
              onChange={(date) => setTransferDate(date)}
            />
          </div>

          {/* Note */}
          <div className="space-y-2">
            <Label>ملاحظات / سبب التحويل</Label>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="اكتب ملاحظات التحويل هنا..."
              rows={2}
            />
          </div>

          {/* Transfer fee */}
          <div className="space-y-3 p-3 border rounded-lg bg-muted/30">
            <div className="flex items-center justify-between">
              <Label className="font-medium">عمولة النقل</Label>
              <span className="text-sm font-bold text-primary ltr-nums">{money(totals.fee)}</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="transfer-fee-company" className="text-xs">مستحق للشركة (₪)</Label>
                <Input
                  id="transfer-fee-company"
                  type="number"
                  min="0"
                  value={feeCompany}
                  onChange={(e) => setFeeCompany(e.target.value)}
                  placeholder="0"
                  dir="ltr"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="transfer-fee-profit" className="text-xs">ربح المكتب (₪)</Label>
                <Input
                  id="transfer-fee-profit"
                  type="number"
                  min="0"
                  value={feeProfit}
                  onChange={(e) => setFeeProfit(e.target.value)}
                  placeholder="0"
                  dir="ltr"
                />
              </div>
            </div>
          </div>

          {/* Price difference */}
          <div className="space-y-3 p-3 border rounded-lg bg-muted/30">
            <Label className="font-medium">فرق سعر بين السيارتين (مثلاً شامل)</Label>
            <RadioGroup
              value={differenceType}
              onValueChange={(v) => setDifferenceType(v as TransferDifferenceType)}
              className="space-y-2"
            >
              <div className="flex items-center gap-2">
                <RadioGroupItem value="none" id="adj-none" />
                <Label htmlFor="adj-none" className="cursor-pointer">لا يوجد فرق</Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="customer_pays" id="adj-customer-pays" />
                <Label htmlFor="adj-customer-pays" className="cursor-pointer">فرق مطلوب من الزبون</Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="refund" id="adj-refund" />
                <Label htmlFor="adj-refund" className="cursor-pointer">مرتجع للزبون</Label>
              </div>
            </RadioGroup>

            {differenceType !== "none" && (
              <div className="space-y-3 pt-2 border-t">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="transfer-diff-company" className="text-xs">
                      {differenceType === "refund" ? "مرتجع من الشركة (₪)" : "مستحق للشركة (₪)"}
                    </Label>
                    <Input
                      id="transfer-diff-company"
                      type="number"
                      min="0"
                      value={differenceCompany}
                      onChange={(e) => setDifferenceCompany(e.target.value)}
                      placeholder="0"
                      dir="ltr"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="transfer-diff-customer" className="text-xs">
                      {differenceType === "refund" ? "مرتجع للزبون (₪)" : "مستحق على الزبون (₪)"}
                    </Label>
                    <Input
                      id="transfer-diff-customer"
                      type="number"
                      min="0"
                      value={differenceCustomer}
                      onChange={(e) => setDifferenceCustomer(e.target.value)}
                      placeholder="0"
                      dir="ltr"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">ملاحظة للفرق</Label>
                  <Input
                    value={differenceNote}
                    onChange={(e) => setDifferenceNote(e.target.value)}
                    placeholder="سبب الفرق..."
                  />
                </div>
              </div>
            )}
          </div>

          {/* What gets recorded */}
          <div className="p-3 border rounded-lg space-y-2 text-sm">
            <div className="flex justify-between">
              <span>مستحق على الزبون</span>
              <span className="font-bold ltr-nums">{money(totals.customerOwes)}</span>
            </div>
            {differenceType === "refund" && (
              <div className="flex justify-between">
                <span>مرتجع للزبون (محفظة)</span>
                <span className="font-bold ltr-nums">{money(toAmount(differenceCustomer))}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>{totals.companyDue < 0 ? "مستحق من الشركة" : "مستحق للشركة"}</span>
              <span className="font-bold ltr-nums">{money(Math.abs(totals.companyDue))}</span>
            </div>
            <div className="flex justify-between">
              <span>ربح المكتب</span>
              <span className={totals.profit < 0 ? "font-bold ltr-nums text-destructive" : "font-bold ltr-nums"}>{money(totals.profit)}</span>
            </div>
            {totals.customerOwes > 0 && (
              <div className="flex items-center gap-2 pt-2 border-t">
                <Checkbox
                  id="transfer-cash-collected"
                  checked={collected}
                  onCheckedChange={(checked) => setCollected(checked === true)}
                />
                <Label htmlFor="transfer-cash-collected" className="cursor-pointer">
                  الزبون دفع {money(totals.customerOwes)} نقداً
                </Label>
              </div>
            )}
          </div>

          {/* SMS Section */}
          {clientPhone && (
            <div className="space-y-3 p-3 border rounded-lg bg-muted/30">
              <div className="flex items-center justify-between">
                <Label htmlFor="sendSms" className="font-medium flex items-center gap-2">
                  <Send className="h-4 w-4" />
                  إرسال رسالة SMS للعميل
                </Label>
                <Switch
                  id="sendSms"
                  checked={sendSms}
                  onCheckedChange={setSendSms}
                />
              </div>

              {sendSms && (
                <div className="space-y-2">
                  <Label>نص الرسالة</Label>
                  {loadingTemplate ? (
                    <div className="flex items-center justify-center py-4">
                      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                    </div>
                  ) : (
                    <Textarea
                      value={smsMessage}
                      onChange={(e) => setSmsMessage(e.target.value)}
                      rows={3}
                      dir="rtl"
                    />
                  )}
                  <p className="text-xs text-muted-foreground">
                    سيتم الإرسال إلى: {clientPhone}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Warning */}
          <div className="flex items-center gap-2 p-3 bg-amber-500/10 text-amber-700 rounded-lg text-sm">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>الوثيقة القديمة بتنتهي بتاريخ التحويل وبتضل بسعرها ودفعاتها، والجديدة بتنفتح بسعر 0</span>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            إلغاء
          </Button>
          <Button 
            onClick={handleTransfer} 
            disabled={saving || !selectedCarId}
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin ml-2" />
                جاري التحويل...
              </>
            ) : (
              <>
                <ArrowLeftRight className="h-4 w-4 ml-2" />
                تأكيد التحويل
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
