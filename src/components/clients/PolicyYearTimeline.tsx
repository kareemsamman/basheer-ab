import { useState, useMemo, useEffect } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { 
  ChevronDown, 
  ChevronLeft, 
  Eye, 
  Calendar,
  Building2,
  Car,
  Banknote,
  FileText,
  CheckCircle,
  AlertCircle,
  XCircle,
  ArrowRightLeft,
  MoreVertical,
  Send,
  RefreshCw,
  Loader2,
  Zap,
  AlertTriangle,
  Trash2,
  Users,
  MessageSquare,
  Save,
  X,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PackagePaymentModal } from './PackagePaymentModal';
import { InvoiceSendPrintDialog } from '@/components/policies/InvoiceSendPrintDialog';
import { supabase } from '@/integrations/supabase/client';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';

interface PolicyRecord {
  id: string;
  policy_number: string | null;
  policy_type_parent: string;
  policy_type_child: string | null;
  start_date: string;
  end_date: string;
  insurance_price: number;
  office_commission: number | null;
  profit: number | null;
  cancelled: boolean | null;
  transferred: boolean | null;
  transferred_car_number: string | null;
  transferred_to_car_number: string | null;
  transferred_from_policy_id: string | null;
  transfer_keeps_balance?: boolean;
  transfer_fee_only?: boolean;
  group_id: string | null;
  notes: string | null;
  broker_id?: string | null;
  broker_direction?: string | null;
  company: { name: string; name_ar: string | null } | null;
  car: { id: string; car_number: string } | null;
  creator: { full_name: string | null; email: string } | null;
  broker?: { name: string } | null;
  branch_id?: string | null;
  created_at?: string;
}

interface PolicyYearTimelineProps {
  policies: PolicyRecord[];
  paymentInfo?: Record<string, { paid: number; remaining: number }>;
  accidentInfo?: Record<string, number>;
  childrenInfo?: Record<string, number>;
  onPolicyClick: (policyId: string) => void;
  onPaymentAdded?: () => void | Promise<void>;
  onTransferPolicy?: (policyId: string) => void;
  onCancelPolicy?: (policyId: string) => void;
  onTransferPackage?: (policyIds: string[]) => void;
  onCancelPackage?: (policyIds: string[]) => void;
  onDeletePolicy?: (policyIds: string[]) => void;
  onPoliciesUpdate?: () => void;
  // Renewal handlers
  onRenewPolicy?: (policyId: string) => void;
  onRenewPackage?: (policyIds: string[]) => void;
}

const policyTypeLabels: Record<string, string> = {
  ELZAMI: 'إلزامي',
  THIRD_FULL: 'ثالث/شامل',
  ROAD_SERVICE: 'خدمات طريق',
  ACCIDENT_FEE_EXEMPTION: 'إعفاء رسوم',
  CIVIL_LIABILITY: 'مسؤولية مدنية',
  HEALTH: 'صحي',
  LIFE: 'حياة',
  PROPERTY: 'ممتلكات',
  TRAVEL: 'سفر',
  BUSINESS: 'أعمال',
  OTHER: 'أخرى',
};

const policyTypeColors: Record<string, string> = {
  ELZAMI: 'bg-blue-500/10 text-blue-700 border-blue-500/30',
  THIRD_FULL: 'bg-purple-500/10 text-purple-700 border-purple-500/30',
  ROAD_SERVICE: 'bg-orange-500/10 text-orange-700 border-orange-500/30',
  ACCIDENT_FEE_EXEMPTION: 'bg-green-500/10 text-green-700 border-green-500/30',
  CIVIL_LIABILITY: 'bg-lime-500/10 text-lime-700 border-lime-500/30',
  HEALTH: 'bg-pink-500/10 text-pink-700 border-pink-500/30',
  LIFE: 'bg-indigo-500/10 text-indigo-700 border-indigo-500/30',
  PROPERTY: 'bg-amber-500/10 text-amber-700 border-amber-500/30',
  TRAVEL: 'bg-cyan-500/10 text-cyan-700 border-cyan-500/30',
  BUSINESS: 'bg-slate-500/10 text-slate-700 border-slate-500/30',
  OTHER: 'bg-gray-500/10 text-gray-700 border-gray-500/30',
};

// Main policy types vs add-ons
const MAIN_POLICY_TYPES = ['ELZAMI', 'THIRD_FULL', 'CIVIL_LIABILITY', 'HEALTH', 'LIFE', 'PROPERTY', 'TRAVEL', 'BUSINESS', 'OTHER'];

// Child type labels (for THIRD_FULL)
const policyChildLabels: Record<string, string> = {
  THIRD: 'ثالث',
  FULL: 'شامل',
};

// Helper: get display label (child type if exists for THIRD_FULL, otherwise parent)
const getDisplayLabel = (policy: PolicyRecord) => {
  if (policy.policy_type_parent === 'THIRD_FULL' && policy.policy_type_child) {
    return policyChildLabels[policy.policy_type_child] || policy.policy_type_child;
  }
  return policyTypeLabels[policy.policy_type_parent] || policy.policy_type_parent;
};
const ADDON_POLICY_TYPES = ['ROAD_SERVICE', 'ACCIDENT_FEE_EXEMPTION'];

const formatDate = (dateStr: string | null) => {
  if (!dateStr) return '-';
  return new Date(dateStr).toLocaleDateString('en-GB');
};

type PolicyStatus = 'active' | 'ended' | 'transferred' | 'cancelled';

const getPolicyStatus = (policy: PolicyRecord): PolicyStatus => {
  if (policy.cancelled) return 'cancelled';
  if (policy.transferred) return 'transferred';
  const endDate = new Date(policy.end_date);
  const today = new Date();
  if (endDate < today) return 'ended';
  return 'active';
};

const getStatusPriority = (status: PolicyStatus): number => {
  switch (status) {
    case 'active': return 1;
    case 'ended': return 2;
    case 'transferred': return 3;
    case 'cancelled': return 4;
  }
};

// Get insurance year label (e.g., "2025 – 2026")
const getInsuranceYear = (startDate: string): string => {
  const date = new Date(startDate);
  const year = date.getFullYear();
  return `${year} – ${year + 1}`;
};

// Get sort key for insurance year (higher = newer)
const getYearSortKey = (startDate: string): number => {
  return new Date(startDate).getFullYear();
};

// Check if this is the current insurance year
const isCurrentYear = (startDate: string): boolean => {
  const policyYear = new Date(startDate).getFullYear();
  const currentYear = new Date().getFullYear();
  return policyYear === currentYear || policyYear === currentYear - 1;
};

// Check if policy was created within the last 24 hours
const isNewPolicy = (createdAt: string): boolean => {
  const created = new Date(createdAt);
  const now = new Date();
  const hoursDiff = (now.getTime() - created.getTime()) / (1000 * 60 * 60);
  return hoursDiff < 24;
};

interface PaymentInfo {
  [policyId: string]: { paid: number; remaining: number };
}

interface PolicyPackage {
  mainPolicy: PolicyRecord | null;
  addons: PolicyRecord[];
  allPolicyIds: string[];
  allPolicies: PolicyRecord[]; // Fallback when no policy is a known main/add-on type
  status: PolicyStatus;
  totalPrice: number;
  debtPrice: number; // Excludes ELZAMI for debt calculations
}

interface YearGroup {
  yearLabel: string;
  yearSortKey: number;
  isCurrent: boolean;
  packages: PolicyPackage[];
}

export function PolicyYearTimeline({ 
  policies, 
  paymentInfo: externalPaymentInfo,
  accidentInfo: externalAccidentInfo,
  childrenInfo: externalChildrenInfo,
  onPolicyClick, 
  onPaymentAdded,
  onTransferPolicy,
  onCancelPolicy,
  onTransferPackage,
  onCancelPackage,
  onDeletePolicy,
  onPoliciesUpdate,
  onRenewPolicy,
  onRenewPackage,
}: PolicyYearTimelineProps) {
  const { isAdmin } = useAuth();
  
  // Use external data if provided (from ClientDetails), otherwise use internal state
  const hasExternalData = externalPaymentInfo !== undefined;
  const [internalPaymentInfo, setInternalPaymentInfo] = useState<PaymentInfo>({});
  const [internalAccidentInfo, setInternalAccidentInfo] = useState<Record<string, number>>({});
  const [internalChildrenInfo, setInternalChildrenInfo] = useState<Record<string, number>>({});
  const [loadingPayments, setLoadingPayments] = useState(!hasExternalData);
  
  // Use external or internal data
  const paymentInfo = externalPaymentInfo ?? internalPaymentInfo;
  const accidentInfo = externalAccidentInfo ?? internalAccidentInfo;
  const childrenInfo = externalChildrenInfo ?? internalChildrenInfo;
  const [packagePaymentOpen, setPackagePaymentOpen] = useState(false);
  const [selectedPackagePolicyIds, setSelectedPackagePolicyIds] = useState<string[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const [sendingPolicy, setSendingPolicy] = useState<string | null>(null);
  
  // Invoice Send/Print Dialog state
  const [invoiceDialogOpen, setInvoiceDialogOpen] = useState(false);
  const [invoiceDialogPolicyIds, setInvoiceDialogPolicyIds] = useState<string[]>([]);
  const [invoiceDialogClientPhone, setInvoiceDialogClientPhone] = useState<string | null>(null);
  // Notes editing state
  const [editingNotesId, setEditingNotesId] = useState<string | null>(null);
  const [editedNotesValue, setEditedNotesValue] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);

  // Handle notes update
  const handleNotesUpdate = async (policyId: string, notes: string) => {
    setSavingNotes(true);
    try {
      const { error } = await supabase
        .from('policies')
        .update({ notes: notes.trim() || null })
        .eq('id', policyId);
      
      if (error) throw error;
      
      toast.success('تم حفظ الملاحظات');
      setEditingNotesId(null);
      if (onPoliciesUpdate) onPoliciesUpdate();
    } catch (err) {
      console.error('Error updating notes:', err);
      toast.error('فشل حفظ الملاحظات');
    } finally {
      setSavingNotes(false);
    }
  };

  // Fetch payment info only if not provided externally
  useEffect(() => {
    if (hasExternalData) {
      setLoadingPayments(false);
      return;
    }

    const fetchPaymentInfo = async () => {
      if (policies.length === 0) {
        setInternalPaymentInfo({});
        setLoadingPayments(false);
        return;
      }

      setLoadingPayments(true);
      const policyIds = policies.map(p => p.id);
      
      try {
        const { data: paymentsData } = await supabase
          .from('policy_payments')
          .select('policy_id, amount, refused')
          .in('policy_id', policyIds);

        const info: PaymentInfo = {};
        policies.forEach(p => {
          const policyPayments = (paymentsData || [])
            .filter(pay => pay.policy_id === p.id && !pay.refused);
          const paid = policyPayments.reduce((sum, pay) => sum + pay.amount, 0);
          info[p.id] = {
            paid,
            remaining: (p.insurance_price + (p.office_commission || 0)) - paid,
          };
        });

        setInternalPaymentInfo(info);
      } catch (error) {
        console.error('Error fetching payment info:', error);
      } finally {
        setLoadingPayments(false);
      }
    };

    fetchPaymentInfo();
  }, [policies, hasExternalData]);

  // Fetch accident reports count per policy only if not provided externally
  useEffect(() => {
    if (hasExternalData) return;

    const fetchAccidentInfo = async () => {
      if (policies.length === 0) {
        setInternalAccidentInfo({});
        return;
      }

      const policyIds = policies.map(p => p.id);
      
      try {
        const { data } = await supabase
          .from('accident_reports')
          .select('policy_id')
          .in('policy_id', policyIds);

        const counts: Record<string, number> = {};
        (data || []).forEach(row => {
          counts[row.policy_id] = (counts[row.policy_id] || 0) + 1;
        });

        setInternalAccidentInfo(counts);
      } catch (error) {
        console.error('Error fetching accident info:', error);
      }
    };

    fetchAccidentInfo();
  }, [policies, hasExternalData]);

  // Fetch children/additional drivers count per policy only if not provided externally
  useEffect(() => {
    if (hasExternalData) return;

    const fetchChildrenInfo = async () => {
      if (policies.length === 0) {
        setInternalChildrenInfo({});
        return;
      }

      const policyIds = policies.map(p => p.id);
      
      try {
        const { data } = await supabase
          .from('policy_children')
          .select('policy_id')
          .in('policy_id', policyIds);

        const counts: Record<string, number> = {};
        (data || []).forEach(row => {
          counts[row.policy_id] = (counts[row.policy_id] || 0) + 1;
        });

        setInternalChildrenInfo(counts);
      } catch (error) {
        console.error('Error fetching children info:', error);
      }
    };

    fetchChildrenInfo();
  }, [policies, hasExternalData]);

  // Group policies by year, then by package
  const yearGroups = useMemo((): YearGroup[] => {
    const yearMap = new Map<string, PolicyRecord[]>();
    
    // Group by insurance year
    policies.forEach(policy => {
      const yearLabel = getInsuranceYear(policy.start_date);
      if (!yearMap.has(yearLabel)) {
        yearMap.set(yearLabel, []);
      }
      yearMap.get(yearLabel)!.push(policy);
    });

    // Convert to year groups with packages
    const groups: YearGroup[] = [];
    
    yearMap.forEach((yearPolicies, yearLabel) => {
      const packages: PolicyPackage[] = [];
      const groupedByGroupId = new Map<string, PolicyRecord[]>();
      const standalone: PolicyRecord[] = [];

      // Separate by group_id
      yearPolicies.forEach(policy => {
        if (policy.group_id) {
          if (!groupedByGroupId.has(policy.group_id)) {
            groupedByGroupId.set(policy.group_id, []);
          }
          groupedByGroupId.get(policy.group_id)!.push(policy);
        } else {
          standalone.push(policy);
        }
      });

      // Create packages from grouped policies
      groupedByGroupId.forEach((groupPolicies) => {
        // Find main policies - prioritize THIRD_FULL over ELZAMI
        const mainPolicies = groupPolicies.filter(p => MAIN_POLICY_TYPES.includes(p.policy_type_parent));
        let mainPolicy: PolicyRecord | null = null;
        const members: PolicyRecord[] = [];
        
        if (mainPolicies.length > 0) {
          // Prioritize THIRD_FULL as main, then ELZAMI, then CIVIL_LIABILITY, then others
          mainPolicy = mainPolicies.find(p => p.policy_type_parent === 'THIRD_FULL') 
            || mainPolicies.find(p => p.policy_type_parent === 'ELZAMI')
            || mainPolicies.find(p => p.policy_type_parent === 'CIVIL_LIABILITY')
            || mainPolicies[0];
          
          // Other main policies become "members" (like addons but they're main types)
          mainPolicies.forEach(p => {
            if (p.id !== mainPolicy!.id) {
              members.push(p);
            }
          });
          // Show members in type order (ELZAMI before CIVIL_LIABILITY), not insert order
          members.sort((a, b) => MAIN_POLICY_TYPES.indexOf(a.policy_type_parent) - MAIN_POLICY_TYPES.indexOf(b.policy_type_parent));
        }
        
        // Real addons (ROAD_SERVICE, ACCIDENT_FEE_EXEMPTION)
        const realAddons = groupPolicies.filter(p => ADDON_POLICY_TYPES.includes(p.policy_type_parent));
        
        // Combine members + real addons
        const addons = [...members, ...realAddons];
        const allIds = groupPolicies.map(p => p.id);
        
        // Package status is determined by main policy, or first addon
        const statusPolicy = mainPolicy || groupPolicies[0];
        const status = getPolicyStatus(statusPolicy);
        const totalPrice = groupPolicies.reduce((sum, p) => sum + p.insurance_price + (p.office_commission || 0), 0);
        // For debt calculation, include all policies (office_commission is always client debt)
        const debtPrice = groupPolicies.reduce((sum, p) => sum + p.insurance_price + (p.office_commission || 0), 0);

        packages.push({
          mainPolicy,
          addons,
          allPolicyIds: allIds,
          allPolicies: groupPolicies,
          status,
          totalPrice,
          debtPrice
        });
      });

      // Create standalone entries
      standalone.forEach(policy => {
        const isElzami = policy.policy_type_parent === 'ELZAMI';
        packages.push({
          mainPolicy: MAIN_POLICY_TYPES.includes(policy.policy_type_parent) ? policy : null,
          addons: ADDON_POLICY_TYPES.includes(policy.policy_type_parent) ? [policy] : [],
          allPolicyIds: [policy.id],
          allPolicies: [policy],
          status: getPolicyStatus(policy),
          totalPrice: policy.insurance_price + (policy.office_commission || 0),
          debtPrice: policy.insurance_price + (policy.office_commission || 0)
        });
      });

      // Sort packages within year: 
      // 1. Newly created (last 24h) first
      // 2. Then by status: active → ended → transferred → cancelled
      // 3. Then by newest start date
      packages.sort((a, b) => {
        const policyA = a.mainPolicy || a.addons[0];
        const policyB = b.mainPolicy || b.addons[0];
        
        // New policies first (created within last 24 hours)
        const aIsNew = policyA?.created_at && isNewPolicy(policyA.created_at);
        const bIsNew = policyB?.created_at && isNewPolicy(policyB.created_at);
        if (aIsNew && !bIsNew) return -1;
        if (!aIsNew && bIsNew) return 1;
        
        // Then by status priority
        const priorityA = getStatusPriority(a.status);
        const priorityB = getStatusPriority(b.status);
        if (priorityA !== priorityB) return priorityA - priorityB;
        
        // Then by newest start date
        const dateA = policyA?.start_date || '';
        const dateB = policyB?.start_date || '';
        return new Date(dateB).getTime() - new Date(dateA).getTime();
      });

      const sampleStartDate = yearPolicies[0]?.start_date || '';
      groups.push({
        yearLabel,
        yearSortKey: getYearSortKey(sampleStartDate),
        isCurrent: isCurrentYear(sampleStartDate),
        packages
      });
    });

    // Sort years newest → oldest
    groups.sort((a, b) => b.yearSortKey - a.yearSortKey);

    return groups;
  }, [policies]);

  // Track expanded years - current year is expanded by default
  const [expandedYears, setExpandedYears] = useState<Set<string>>(() => {
    const expanded = new Set<string>();
    yearGroups.forEach(group => {
      if (group.isCurrent) {
        expanded.add(group.yearLabel);
      }
    });
    // If no current year, expand the first (newest)
    if (expanded.size === 0 && yearGroups.length > 0) {
      expanded.add(yearGroups[0].yearLabel);
    }
    return expanded;
  });

  // Update expanded when yearGroups changes
  useEffect(() => {
    setExpandedYears(prev => {
      const newSet = new Set(prev);
      let hasExpanded = false;
      yearGroups.forEach(group => {
        if (group.isCurrent) {
          newSet.add(group.yearLabel);
          hasExpanded = true;
        }
      });
      if (!hasExpanded && yearGroups.length > 0 && newSet.size === 0) {
        newSet.add(yearGroups[0].yearLabel);
      }
      return newSet;
    });
  }, [yearGroups]);

  const toggleYear = (yearLabel: string) => {
    setExpandedYears(prev => {
      const next = new Set(prev);
      if (next.has(yearLabel)) {
        next.delete(yearLabel);
      } else {
        next.add(yearLabel);
      }
      return next;
    });
  };

  const handlePackagePayment = (e: React.MouseEvent, policyIds: string[], branchId: string | null) => {
    e.stopPropagation();
    setSelectedPackagePolicyIds(policyIds);
    setSelectedBranchId(branchId);
    setPackagePaymentOpen(true);
  };

  const handleOpenWhatsApp = async (e: React.MouseEvent, pkg: PolicyPackage) => {
    e.stopPropagation();
    // Pre-open a tab inside the click gesture so the popup blocker allows it
    // (the edge-function call below is async). api.whatsapp.com opens the
    // installed WhatsApp app when present, and falls back to WhatsApp Web.
    const waWindow = window.open('', '_blank');
    try {
      const isPackage = pkg.allPolicyIds.length > 1;
      const policyId = pkg.allPolicyIds[0];
      const { data: policyData } = await supabase
        .from('policies')
        .select('clients(full_name, phone_number)')
        .eq('id', policyId)
        .single();

      const client = (policyData?.clients as any) || null;
      const rawPhone: string | null = client?.phone_number || null;
      if (!rawPhone) {
        toast.error('لا يوجد رقم هاتف لهذا العميل');
        waWindow?.close();
        return;
      }

      // Normalize to international (+972) format
      let digits = rawPhone.replace(/[^0-9]/g, '');
      if (digits.startsWith('00')) digits = digits.slice(2);
      if (digits.startsWith('0')) digits = '972' + digits.slice(1);
      else if (!digits.startsWith('972')) digits = '972' + digits;

      // Generate the policy document link (same source the success dialog uses)
      // so the WhatsApp message actually carries the document, not just text.
      const result = isPackage
        ? await supabase.functions.invoke('send-package-invoice-sms', {
            body: { policy_ids: pkg.allPolicyIds, skip_sms: true },
          })
        : await supabase.functions.invoke('send-invoice-sms', {
            body: { policy_id: policyId, skip_sms: true },
          });

      const docUrl: string | null =
        result.data?.package_invoice_url ||
        result.data?.ab_invoice_url ||
        result.data?.invoice_url ||
        null;

      const main = pkg.mainPolicy || pkg.addons[0];
      const typeLabel = main ? getDisplayLabel(main) : 'وثيقة التأمين';
      const company = main?.company?.name_ar || main?.company?.name || '';
      const carNumber = main?.car?.car_number || '';
      const greeting = client?.full_name ? `أهلاً ${client.full_name},` : 'أهلاً،';
      const lines = [
        greeting,
        `بخصوص وثيقة التأمين (${typeLabel})${company ? ' لدى ' + company : ''}${carNumber ? ' للسيارة ' + carNumber : ''}.`,
      ];
      if (docUrl) lines.push(docUrl);
      const message = encodeURIComponent(lines.join('\n'));
      const waUrl = `https://api.whatsapp.com/send?phone=${digits}&text=${message}`;
      if (waWindow) waWindow.location.href = waUrl;
      else window.open(waUrl, '_blank');

      if (!docUrl) {
        // The chat still opens, but warn that the document link couldn't be built.
        toast.warning('تم فتح واتساب، لكن تعذّر تجهيز رابط الوثيقة');
      }
    } catch (err) {
      console.error('WhatsApp open error:', err);
      toast.error('فشل فتح واتساب');
      waWindow?.close();
    }
  };

  const handleOpenInvoiceDialog = async (e: React.MouseEvent, policyIds: string[]) => {
    e.stopPropagation();
    
    // Try to get client phone number from policy
    try {
      const { data: policyData } = await supabase
        .from('policies')
        .select('clients(phone_number)')
        .eq('id', policyIds[0])
        .single();
      
      const clientPhone = (policyData?.clients as any)?.phone_number || null;
      setInvoiceDialogClientPhone(clientPhone);
    } catch {
      setInvoiceDialogClientPhone(null);
    }
    
    setInvoiceDialogPolicyIds(policyIds);
    setInvoiceDialogOpen(true);
  };

  const refreshPaymentInfo = async () => {
    // If using external data, call onPaymentAdded to refresh parent
    if (hasExternalData) {
      if (onPaymentAdded) onPaymentAdded();
      return;
    }
    
    if (policies.length === 0) return;
    const policyIds = policies.map(p => p.id);
    const { data: paymentsData } = await supabase
      .from('policy_payments')
      .select('policy_id, amount, refused')
      .in('policy_id', policyIds);

    const info: PaymentInfo = {};
    policies.forEach(p => {
      const policyPayments = (paymentsData || [])
        .filter(pay => pay.policy_id === p.id && !pay.refused);
      const paid = policyPayments.reduce((sum, pay) => sum + pay.amount, 0);
      info[p.id] = {
        paid,
        remaining: p.insurance_price - paid,
      };
    });
    setInternalPaymentInfo(info);
  };

  const getPackagePaymentStatus = (pkg: PolicyPackage) => {
    // Same rule as the backend debt: ELZAMI is never agency debt.
    // Money on the ELZAMI line up to its price covers ELZAMI only; any excess counts toward the package.
    let totalPaid = 0;
    let elzamiPaid = 0;
    let elzamiPrice = 0;
    let nonElzamiPrice = 0;

    pkg.allPolicies.forEach(p => {
      const paid = paymentInfo[p.id]?.paid || 0;
      const price = p.insurance_price + (p.office_commission || 0);
      totalPaid += paid;
      // A transfer file has no compulsory premium - its fee is agency debt even on ELZAMI
      if (p.policy_type_parent === 'ELZAMI' && !p.transfer_fee_only) {
        elzamiPaid += paid;
        elzamiPrice += price;
      } else {
        nonElzamiPrice += price;
      }
    });

    const nonElzamiPaid = totalPaid - Math.min(elzamiPaid, elzamiPrice);
    const remaining = Math.max(0, nonElzamiPrice - nonElzamiPaid);
    const isPaid = remaining <= 0 && (pkg.totalPrice > 0 || pkg.allPolicies.every(p => p.transfer_fee_only));

    return { totalPaid, remaining, isPaid };
  };

  if (policies.length === 0) {
    return (
      <Card className="text-center py-12">
        <FileText className="h-12 w-12 mx-auto mb-3 text-muted-foreground/50" />
        <p className="text-muted-foreground">لا توجد وثائق تأمين</p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {yearGroups.map(yearGroup => {
        const isExpanded = expandedYears.has(yearGroup.yearLabel);
        const activeCount = yearGroup.packages.filter(p => p.status === 'active').length;
        const totalCount = yearGroup.packages.length;

        return (
          <Collapsible
            key={yearGroup.yearLabel}
            open={isExpanded}
            onOpenChange={() => toggleYear(yearGroup.yearLabel)}
          >
            {/* Year Header */}
            <CollapsibleTrigger asChild>
              <div 
                className={cn(
                  "flex items-center gap-3 px-4 py-3 rounded-lg cursor-pointer transition-all",
                  yearGroup.isCurrent 
                    ? "bg-primary/10 border-2 border-primary/30 hover:bg-primary/15" 
                    : "bg-muted/50 border border-border hover:bg-muted"
                )}
              >
                {isExpanded ? (
                  <ChevronDown className="h-5 w-5 text-muted-foreground" />
                ) : (
                  <ChevronLeft className="h-5 w-5 text-muted-foreground" />
                )}
                
                <Calendar className={cn("h-5 w-5", yearGroup.isCurrent ? "text-primary" : "text-muted-foreground")} />
                
                <span className={cn(
                  "text-lg font-bold ltr-nums",
                  yearGroup.isCurrent ? "text-primary" : "text-foreground"
                )}>
                  {yearGroup.yearLabel}
                </span>

                {yearGroup.isCurrent && (
                  <Badge variant="default" className="bg-primary/20 text-primary border-0">
                    السنة الحالية
                  </Badge>
                )}

                <div className="flex-1" />

                {activeCount > 0 && (
                  <Badge variant="success" className="gap-1">
                    <CheckCircle className="h-3 w-3" />
                    {activeCount} سارية
                  </Badge>
                )}
                
                <Badge variant="outline" className="ltr-nums">
                  {totalCount} وثيقة
                </Badge>
              </div>
            </CollapsibleTrigger>

            {/* Year Content */}
            <CollapsibleContent>
              <div className="mt-2 space-y-2 pr-4">
                {yearGroup.packages.map((pkg, pkgIndex) => {
                  const accidentCount = pkg.allPolicyIds.reduce((sum, id) => sum + (accidentInfo[id] || 0), 0);
                  const childrenCount = pkg.allPolicyIds.reduce((sum, id) => sum + (childrenInfo[id] || 0), 0);
                    const mainPolicy = pkg.mainPolicy || pkg.addons[0] || pkg.allPolicies[0];
                    return (
                      <PolicyPackageCard
                        key={pkgIndex}
                        pkg={pkg}
                        paymentStatus={getPackagePaymentStatus(pkg)}
                        accidentCount={accidentCount}
                        childrenCount={childrenCount}
                        onPolicyClick={onPolicyClick}
                        onPaymentClick={(e) => handlePackagePayment(e, pkg.allPolicyIds, pkg.mainPolicy?.branch_id || pkg.addons[0]?.branch_id || null)}
                        onOpenInvoiceDialog={(e) => handleOpenInvoiceDialog(e, pkg.allPolicyIds)}
                        onOpenWhatsApp={(e) => handleOpenWhatsApp(e, pkg)}
                        isPackage={pkg.allPolicyIds.length > 1}
                        onTransfer={onTransferPolicy}
                        onCancel={onCancelPolicy}
                        onTransferPackage={onTransferPackage}
                        onCancelPackage={onCancelPackage}
                        onDeletePolicy={onDeletePolicy}
                        onRenewPolicy={onRenewPolicy}
                        onRenewPackage={onRenewPackage}
                        isSuperAdmin={isAdmin}
                        isEditingNotes={editingNotesId === mainPolicy?.id}
                        editedNotesValue={editedNotesValue}
                        savingNotes={savingNotes}
                        onStartEditNotes={(policyId, currentNotes) => {
                          setEditingNotesId(policyId);
                          setEditedNotesValue(currentNotes || '');
                        }}
                        onCancelEditNotes={() => setEditingNotesId(null)}
                        onNotesValueChange={setEditedNotesValue}
                        onSaveNotes={(policyId) => handleNotesUpdate(policyId, editedNotesValue)}
                      />
                  );
                })}
              </div>
            </CollapsibleContent>
          </Collapsible>
        );
      })}

      <PackagePaymentModal
        open={packagePaymentOpen}
        onOpenChange={setPackagePaymentOpen}
        policyIds={selectedPackagePolicyIds}
        branchId={selectedBranchId}
        onSuccess={async () => {
          if (onPaymentAdded) await onPaymentAdded();
        }}
      />

      <InvoiceSendPrintDialog
        open={invoiceDialogOpen}
        onOpenChange={setInvoiceDialogOpen}
        policyIds={invoiceDialogPolicyIds}
        isPackage={invoiceDialogPolicyIds.length > 1}
        clientPhone={invoiceDialogClientPhone}
      />
    </div>
  );
}

// Simplified Policy Card Component
function PolicyPackageCard({
  pkg,
  paymentStatus,
  accidentCount = 0,
  childrenCount = 0,
  onPolicyClick,
  onPaymentClick,
  onOpenInvoiceDialog,
  onOpenWhatsApp,
  isPackage: isPackageProp,
  onTransfer,
  onCancel,
  onTransferPackage,
  onCancelPackage,
  onDeletePolicy,
  onRenewPolicy,
  onRenewPackage,
  isSuperAdmin,
  isEditingNotes,
  editedNotesValue,
  savingNotes,
  onStartEditNotes,
  onCancelEditNotes,
  onNotesValueChange,
  onSaveNotes,
}: {
  pkg: PolicyPackage;
  paymentStatus: { totalPaid: number; remaining: number; isPaid: boolean };
  accidentCount?: number;
  childrenCount?: number;
  onPolicyClick: (id: string) => void;
  onPaymentClick: (e: React.MouseEvent) => void;
  onOpenInvoiceDialog: (e: React.MouseEvent) => void;
  onOpenWhatsApp: (e: React.MouseEvent) => void;
  isPackage: boolean;
  onTransfer?: (id: string) => void;
  onCancel?: (id: string) => void;
  onTransferPackage?: (ids: string[]) => void;
  onCancelPackage?: (ids: string[]) => void;
  onDeletePolicy?: (ids: string[]) => void;
  onRenewPolicy?: (id: string) => void;
  onRenewPackage?: (ids: string[]) => void;
  isSuperAdmin?: boolean;
  isEditingNotes?: boolean;
  editedNotesValue?: string;
  savingNotes?: boolean;
  onStartEditNotes?: (policyId: string, currentNotes: string | null) => void;
  onCancelEditNotes?: () => void;
  onNotesValueChange?: (value: string) => void;
  onSaveNotes?: (policyId: string) => void;
}) {
  // Fall back to the first policy so a type that is neither main nor add-on never vanishes
  const policy = pkg.mainPolicy || pkg.addons[0] || pkg.allPolicies[0];
  if (!policy) return null;

  const isActive = pkg.status === 'active';
  const isTransferred = pkg.status === 'transferred';
  const isCancelled = pkg.status === 'cancelled';
  const isPkg = isPackageProp || (pkg.addons.length > 0 && pkg.mainPolicy !== null);
  const hasUnpaid = !paymentStatus.isPaid;
  // A transferred original keeps its own debt, so it stays payable
  const showUnpaid = hasUnpaid && (isActive || (!isCancelled && !!policy.transfer_keeps_balance && paymentStatus.remaining > 0));
  // Opened by a transfer: the price is 0 (or the difference) and the fee is listed under it
  const isTransferFile = !!policy.transfer_fee_only;
  const insuranceTotal = pkg.allPolicies.reduce((sum, p) => sum + p.insurance_price, 0);
  const transferFee = pkg.totalPrice - insuranceTotal;

  // Broker indicator: a policy/package issued through a broker. The amount is a
  // debt on the broker (not the client), so we surface it clearly on the card.
  const brokerName =
    (pkg.mainPolicy?.broker_id ? pkg.mainPolicy?.broker?.name : null) ||
    pkg.addons.find(a => a.broker_id)?.broker?.name ||
    null;

  // Check if this policy was created from a transfer (has transferred_car_number = FROM which car)
  const wasTransferredFrom = policy.transferred_car_number;
  // Check if this policy was transferred TO another car (has transferred_to_car_number)
  const wasTransferredTo = policy.transferred_to_car_number;

  // Build combined type label for packages
  const getTypeLabel = () => {
    if (isPkg && pkg.mainPolicy) {
      const mainLabel = getDisplayLabel(pkg.mainPolicy);
      const addonLabels = pkg.addons.map(a => getDisplayLabel(a));
      return `${mainLabel} + ${addonLabels.join(' + ')}`;
    }
    return getDisplayLabel(policy);
  };

  return (
    <Card 
      className={cn(
        "overflow-hidden transition-all duration-200",
        // Active: Highlight and strong border
        isActive && "bg-card border-2 border-primary/40 shadow-md shadow-primary/5",
        // Ended: Neutral
        pkg.status === 'ended' && "bg-muted/20 border-border",
        // Transferred/Cancelled: Muted
        (isTransferred || isCancelled) && "bg-muted/10 border-dashed border-muted-foreground/30 opacity-70",
        // Unpaid indicator
        hasUnpaid && isActive && "border-r-4 border-r-destructive"
      )}
    >
      <div className="p-4">
        {/* Top Row: Status + Type + Actions */}
        <div className="flex items-center gap-2 flex-wrap mb-3">
          {/* Status Badge */}
          {isActive && (
            <Badge variant="success" className="gap-1 font-bold">
              <CheckCircle className="h-3.5 w-3.5" />
              سارية
            </Badge>
          )}
          {pkg.status === 'ended' && (
            <Badge variant="secondary" className="gap-1">
              منتهية
            </Badge>
          )}
          {isTransferred && (
            <Badge variant="warning" className="gap-1">
              <ArrowRightLeft className="h-3 w-3" />
              محولة {wasTransferredTo && <span className="font-mono ltr-nums">← {wasTransferredTo}</span>}
            </Badge>
          )}
          {isCancelled && (
            <Badge variant="destructive" className="gap-1">
              <XCircle className="h-3 w-3" />
              ملغاة
            </Badge>
          )}
          {!isCancelled && pkg.allPolicies.some(p => p.cancelled) && (
            <Badge variant="destructive" className="gap-1">
              <XCircle className="h-3 w-3" />
              إلغاء جزئي
            </Badge>
          )}

          {/* Transfer FROM indicator - for policies created via transfer */}
          {wasTransferredFrom && !isTransferred && (
            <Badge variant="outline" className="gap-1 text-xs bg-blue-500/10 border-blue-500/30 text-blue-600">
              <ArrowRightLeft className="h-3 w-3" />
              {isTransferFile ? 'منقولة' : 'محول'} من <span className="font-mono ltr-nums">{wasTransferredFrom}</span>
            </Badge>
          )}

          {/* Policy Type - show as separate badges for packages */}
          {isPkg && pkg.mainPolicy ? (
            <div className="flex flex-wrap items-center gap-1">
              <Badge className={cn("border text-xs font-semibold", policyTypeColors[pkg.mainPolicy.policy_type_parent])}>
                {getDisplayLabel(pkg.mainPolicy)}
              </Badge>
              {pkg.addons.map((addon, idx) => (
                <span key={addon.id} className="flex items-center gap-1">
                  <span className="text-muted-foreground text-xs">+</span>
                  <Badge className={cn("border text-xs", policyTypeColors[addon.policy_type_parent])}>
                    {getDisplayLabel(addon)}
                  </Badge>
                </span>
              ))}
              <Badge variant="outline" className="gap-1 text-xs bg-primary/5 border-primary/20 text-primary mr-1">
                <Zap className="h-3 w-3" />
                باقة
              </Badge>
            </div>
          ) : (
            <Badge className={cn("border text-xs font-semibold", policyTypeColors[policy.policy_type_parent])}>
              {getTypeLabel()}
            </Badge>
          )}

          {/* Broker indicator - issued through a broker (debt tracked on the broker) */}
          {brokerName && (
            <Badge variant="outline" className="gap-1 text-xs bg-violet-500/10 border-violet-500/30 text-violet-700 dark:text-violet-300">
              <ArrowRightLeft className="h-3 w-3" />
              عن طريق وسيط: {brokerName}
            </Badge>
          )}

          {/* Accident indicator */}
          {accidentCount > 0 && (
            <Badge variant="outline" className="gap-1 text-xs bg-orange-500/10 border-orange-500/30 text-orange-600">
              <AlertTriangle className="h-3 w-3" />
              {accidentCount} حادث
            </Badge>
          )}

          {/* New Policy Badge - shows for policies created within last 24 hours */}
          {policy.created_at && isNewPolicy(policy.created_at) && (
            <Badge variant="outline" className="gap-1 text-xs bg-emerald-500/10 border-emerald-500/30 text-emerald-600">
              <Zap className="h-3 w-3" />
              جديدة
            </Badge>
          )}

          {/* Additional Drivers indicator */}
          {childrenCount > 0 && (
            <Badge variant="outline" className="gap-1 text-xs bg-indigo-500/10 border-indigo-500/30 text-indigo-600">
              <Users className="h-3 w-3" />
              {childrenCount} سائق إضافي
            </Badge>
          )}

          {/* Payment Status */}
          {showUnpaid && (
            <Badge variant="destructive" className="gap-1">
              <AlertCircle className="h-3 w-3" />
              متبقي ₪{paymentStatus.remaining.toLocaleString()}
            </Badge>
          )}
          {paymentStatus.isPaid && (
            <Badge variant="outline" className="gap-1 text-success border-success/30 bg-success/5">
              <CheckCircle className="h-3 w-3" />
              مدفوع
            </Badge>
          )}

          <div className="flex-1" />

          {/* Quick Actions */}
          <div className="flex items-center gap-1">
            {showUnpaid && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1 h-8 border-primary text-primary hover:bg-primary hover:text-white"
                onClick={onPaymentClick}
              >
                <Banknote className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">دفع</span>
              </Button>
            )}

            <Button
              variant="ghost"
              size="sm"
              className="gap-1 h-8"
              onClick={onOpenInvoiceDialog}
            >
              <Send className="h-3.5 w-3.5" />
            </Button>

            <Button
              variant="ghost"
              size="sm"
              className="gap-1 h-8 text-[#25D366] hover:text-[#25D366] hover:bg-[#25D366]/10"
              onClick={onOpenWhatsApp}
              title="إرسال واتساب"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                <path d="M.057 24l1.687-6.163a11.867 11.867 0 0 1-1.587-5.946C.16 5.335 5.495 0 12.05 0a11.82 11.82 0 0 1 8.413 3.488 11.82 11.82 0 0 1 3.48 8.414c-.003 6.557-5.338 11.892-11.893 11.892a11.9 11.9 0 0 1-5.688-1.448L.057 24zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884a9.86 9.86 0 0 0 1.51 5.26l-.999 3.648 3.978-1.607zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.149-.173.198-.297.298-.495.099-.198.05-.372-.025-.521-.074-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51l-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413z"/>
              </svg>
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={(e) => e.stopPropagation()}>
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onClick={() => onPolicyClick(policy.id)}>
                  <Eye className="h-4 w-4 ml-2" />
                  عرض التفاصيل
                </DropdownMenuItem>
                
                {isActive && (
                  <>
                    <DropdownMenuSeparator />
                    {isPkg && onTransferPackage && (
                      <DropdownMenuItem onClick={() => onTransferPackage(pkg.allPolicyIds)}>
                        <ArrowRightLeft className="h-4 w-4 ml-2" />
                        تحويل الباقة
                      </DropdownMenuItem>
                    )}
                    {!isPkg && onTransfer && (
                      <DropdownMenuItem onClick={() => onTransfer(policy.id)}>
                        <ArrowRightLeft className="h-4 w-4 ml-2" />
                        تحويل الوثيقة
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    {isPkg && onCancelPackage && (
                      <DropdownMenuItem 
                        className="text-destructive focus:text-destructive"
                        onClick={() => onCancelPackage(pkg.allPolicyIds)}
                      >
                        <XCircle className="h-4 w-4 ml-2" />
                        إلغاء الباقة
                      </DropdownMenuItem>
                    )}
                    {!isPkg && onCancel && (
                      <DropdownMenuItem 
                        className="text-destructive focus:text-destructive"
                        onClick={() => onCancel(policy.id)}
                      >
                        <XCircle className="h-4 w-4 ml-2" />
                        إلغاء الوثيقة
                      </DropdownMenuItem>
                    )}
                  </>
                )}

                {/* Renewal Actions - for active and ended policies (not cancelled/transferred) */}
                {(isActive || pkg.status === 'ended') && !isTransferred && !isCancelled && (onRenewPolicy || onRenewPackage) && (
                  <>
                    <DropdownMenuSeparator />
                    {isPkg && onRenewPackage && (
                      <DropdownMenuItem onClick={() => onRenewPackage(pkg.allPolicyIds)}>
                        <RefreshCw className="h-4 w-4 ml-2" />
                        تجديد الباقة
                      </DropdownMenuItem>
                    )}
                    {!isPkg && onRenewPolicy && (
                      <DropdownMenuItem onClick={() => onRenewPolicy(policy.id)}>
                        <RefreshCw className="h-4 w-4 ml-2" />
                        تجديد الوثيقة
                      </DropdownMenuItem>
                    )}
                  </>
                )}

                {/* Super Admin Only: Delete Policy */}
                {isSuperAdmin && onDeletePolicy && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem 
                      className="text-destructive focus:text-destructive focus:bg-destructive/10"
                      onClick={() => {
                        if (isPkg) {
                          onDeletePolicy(pkg.allPolicyIds);
                        } else {
                          onDeletePolicy([policy.id]);
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4 ml-2" />
                      {isPkg ? 'حذف الباقة نهائياً' : 'حذف الوثيقة نهائياً'}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Main Content: Key Info Grid */}
        <div 
          className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm cursor-pointer"
          onClick={() => onPolicyClick(policy.id)}
        >
          {/* Company */}
          <div className="flex items-start gap-2">
            <Building2 className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">الشركة</p>
              <p className={cn("font-medium truncate", !isActive && "text-muted-foreground")}>
                {policy.company?.name_ar || policy.company?.name || '-'}
              </p>
            </div>
          </div>

          {/* Car */}
          <div className="flex items-start gap-2">
            <Car className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">السيارة</p>
              <p className={cn("font-mono font-medium ltr-nums", !isActive && "text-muted-foreground")}>
                {policy.car?.car_number || '-'}
              </p>
            </div>
          </div>

          {/* Coverage Period */}
          <div className="flex items-start gap-2">
            <Calendar className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
            <div>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">الفترة</p>
              <p className={cn("font-medium text-xs", !isActive && "text-muted-foreground")}>
                <span className="ltr-nums">{formatDate(policy.start_date)}</span>
                <span className="mx-1 text-muted-foreground">←</span>
                <span className="ltr-nums">{formatDate(policy.end_date)}</span>
              </p>
            </div>
          </div>

          {/* Amount */}
          <div className="flex items-start gap-2 justify-end">
            <div className="text-left">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">المبلغ</p>
              <p className={cn(
                "text-lg font-bold ltr-nums",
                isActive ? "text-primary" : "text-muted-foreground"
              )}>
                ₪{(isTransferFile ? insuranceTotal : pkg.totalPrice).toLocaleString()}
              </p>
              {isTransferFile && insuranceTotal > 0 && (
                <p className="text-[11px] text-muted-foreground">فرق سعر النقل</p>
              )}
              {isTransferFile && transferFee > 0 && (
                <p className="text-xs font-medium text-amber-600">
                  + <span className="ltr-nums">₪{transferFee.toLocaleString()}</span> عمولة نقل
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Package Components Section - Shows details for each policy in the package */}
        {isPkg && pkg.mainPolicy && (
          <div className="mt-3 pt-3 border-t border-border/50">
            <div className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5" />
              مكونات الباقة
            </div>
            <div className="space-y-1">
              {/* Main policy */}
              <PackageComponentRow 
                policy={pkg.mainPolicy} 
                isActive={isActive}
              />
              {/* Addons */}
              {pkg.addons.map(addon => (
                <PackageComponentRow 
                  key={addon.id} 
                  policy={addon} 
                  isActive={isActive}
                />
              ))}
            </div>
          </div>
        )}

        {/* Notes Section - Inline Edit */}
        <div 
          className="mt-3 pt-3 border-t border-border/50"
          onClick={(e) => e.stopPropagation()}
        >
          {isEditingNotes ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-muted-foreground" />
                <span className="text-xs text-muted-foreground">ملاحظات الوثيقة</span>
              </div>
              <Textarea
                value={editedNotesValue || ''}
                onChange={(e) => onNotesValueChange?.(e.target.value)}
                placeholder="أدخل ملاحظات الوثيقة..."
                className="min-h-[60px] text-sm resize-none"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    onCancelEditNotes?.();
                  } else if (e.key === 'Enter' && e.ctrlKey) {
                    onSaveNotes?.(policy.id);
                  }
                }}
              />
              <div className="flex items-center gap-2 justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onCancelEditNotes}
                  disabled={savingNotes}
                >
                  <X className="h-4 w-4 ml-1" />
                  إلغاء
                </Button>
                <Button
                  size="sm"
                  onClick={() => onSaveNotes?.(policy.id)}
                  disabled={savingNotes}
                >
                  {savingNotes ? (
                    <Loader2 className="h-4 w-4 ml-1 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4 ml-1" />
                  )}
                  حفظ
                </Button>
              </div>
            </div>
          ) : (
            <div 
              className="flex items-start gap-2 cursor-pointer hover:bg-muted/50 rounded-md p-2 -m-2 transition-colors"
              onClick={() => onStartEditNotes?.(policy.id, policy.notes)}
            >
              <MessageSquare className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide">ملاحظات</p>
                {policy.notes ? (
                  <p className="text-sm text-foreground whitespace-pre-wrap break-words">
                    {policy.notes}
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground italic">
                    لا توجد ملاحظات - اضغط للإضافة
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

// Compact row component for package component details
function PackageComponentRow({ 
  policy, 
  isActive 
}: { 
  policy: PolicyRecord; 
  isActive: boolean;
}) {
  const typeLabel = getDisplayLabel(policy);
  const typeColor = policyTypeColors[policy.policy_type_parent];
  
  // Get company/service name based on policy type
  const getProviderName = () => {
    // For road service or accident fee policies, the company field should contain the service provider
    // If not, we show the insurance company
    return policy.company?.name_ar || policy.company?.name || '-';
  };

  return (
    <div className={cn(
      "flex items-center justify-between text-xs rounded-md px-2.5 py-1.5",
      isActive ? "bg-muted/40" : "bg-muted/20",
      policy.cancelled && "bg-destructive/5 opacity-70"
    )}>
      <div className="flex items-center gap-2 min-w-0">
        <Badge className={cn("text-[10px] px-1.5 py-0 h-5 font-medium border", typeColor)}>
          {typeLabel}
        </Badge>
        {policy.cancelled && (
          <Badge variant="destructive" className="text-[10px] px-1.5 py-0 h-5">ملغاة</Badge>
        )}
        <span className={cn(
          "truncate max-w-[120px]",
          isActive ? "text-muted-foreground" : "text-muted-foreground/70"
        )}>
          {getProviderName()}
        </span>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <span className={cn(
          "ltr-nums text-[11px]",
          isActive ? "text-muted-foreground" : "text-muted-foreground/70"
        )}>
          {formatDate(policy.end_date)} ← {formatDate(policy.start_date)}
        </span>
        <span className={cn(
          "font-semibold ltr-nums min-w-[60px] text-left",
          isActive ? "text-foreground" : "text-muted-foreground"
          , policy.cancelled && "line-through"
        )}>
          ₪{policy.insurance_price.toLocaleString()}
        </span>
      </div>
    </div>
  );
}
