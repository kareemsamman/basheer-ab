import React, { useState, useEffect, useMemo } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from 'react-router-dom';
import { MainLayout } from '@/components/layout/MainLayout';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { PolicyWizard } from '@/components/policies/PolicyWizard';
import { RenewalAssistant } from '@/components/reports/RenewalAssistant';
import { RenewalData } from '@/components/policies/wizard/types';
import {
  Search,
  FileText,
  Calendar,
  Phone,
  Download,
  Send,
  MoreVertical,
  CheckCircle,
  AlertCircle,
  Clock,
  XCircle,
  MessageSquare,
  Loader2,
  RefreshCw,
  Filter,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  CreditCard,
  Banknote,
  Package,
  Users,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { ArabicDatePicker } from '@/components/ui/arabic-date-picker';
import { ArabicMonthPicker } from '@/components/ui/arabic-month-picker';
import { useAuth } from '@/hooks/useAuth';
import { ClickablePhone } from '@/components/shared/ClickablePhone';
import { getInsuranceTypeLabel, PACKAGE_ADDON_TYPES_BY_MAIN, type PolicyTypeParent } from '@/lib/insuranceTypes';
import { ExpiryBadge } from '@/components/shared/ExpiryBadge';

const policyTypeLabels: Record<string, string> = {
  ELZAMI: 'إلزامي',
  THIRD_FULL: 'ثالث/شامل',
  FULL: 'شامل',
  THIRD: 'ثالث',
  ROAD_SERVICE: 'خدمات الطريق',
  ACCIDENT_FEE_EXEMPTION: 'إعفاء رسوم حادث',
  CIVIL_LIABILITY: 'مسؤولية مدنية',
  HEALTH: 'تأمين صحي',
  LIFE: 'تأمين حياة',
  PROPERTY: 'تأمين ممتلكات',
  TRAVEL: 'تأمين سفر',
  BUSINESS: 'تأمين أعمال',
  OTHER: 'أخرى',
  PACKAGE: 'باقة',
};

// Labels for filter dropdowns only - excludes child types
const policyTypeFilterLabels: Record<string, string> = {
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

const renewalStatusLabels: Record<string, string> = {
  not_contacted: 'لم يجدد بعد',
  sms_sent: 'تم إرسال SMS',
  called: 'تم الاتصال',
  renewed: 'تم التجديد',
  not_interested: 'لا يريد التجديد',
};

const renewalStatusColors: Record<string, string> = {
  not_contacted: 'bg-gray-100 text-gray-700 border-gray-200',
  sms_sent: 'bg-blue-100 text-blue-700 border-blue-200',
  called: 'bg-amber-100 text-amber-700 border-amber-200',
  renewed: 'bg-green-100 text-green-700 border-green-200',
  not_interested: 'bg-red-100 text-red-700 border-red-200',
};

interface PolicyPaymentActivity {
  id: string;
  amount: number;
  payment_date: string;
  payment_type: string;
  created_at: string;
}

// Matches new report_created_policies return type
interface CreatedPolicy {
  id: string;
  group_key: string;
  is_package: boolean;
  package_types: string[] | null;
  package_policy_ids: string[] | null;
  package_count: number;
  client_id: string;
  client_name: string;
  client_file_number: string | null;
  client_phone: string | null;
  car_id: string | null;
  car_number: string | null;
  company_id: string | null;
  company_name: string | null;
  company_name_ar: string | null;
  policy_type_parent: string;
  policy_type_child: string | null;
  policy_number: string | null;
  start_date: string;
  end_date: string;
  insurance_price: number;
  profit: number;
  total_paid: number;
  remaining: number;
  payment_status: string;
  created_at: string;
  created_by_admin_id: string | null;
  created_by_name: string | null;
  branch_name: string | null;
  total_count: number;
  package_companies: string[] | null;
  package_service_names: string[] | null;
}

// Matches new report_renewals return type - grouped by client
interface RenewalClient {
  client_id: string;
  client_name: string;
  client_file_number: string | null;
  client_phone: string | null;
  policies_count: number;
  earliest_end_date: string;
  days_remaining: number;
  total_insurance_price: number;
  policy_types: string[] | null;
  policy_ids: string[] | null;
  car_numbers: string[] | null;
  worst_renewal_status: string;
  renewal_notes: string | null;
  total_count: number;
}

// Client's individual policy details
interface RenewalPolicy {
  id: string;
  car_id: string | null;
  car_number: string | null;
  policy_type_parent: string;
  policy_type_child: string | null;
  company_id: string | null;
  company_name: string | null;
  company_name_ar: string | null;
  start_date: string;
  end_date: string;
  days_remaining: number;
  insurance_price: number;
  renewal_status: string;
  renewal_notes: string | null;
  reminder_sent_at: string | null;
}

interface RenewalSummary {
  total_expiring: number;
  not_contacted: number;
  sms_sent: number;
  called: number;
  renewed: number;
  not_interested: number;
  // New fields for enhanced stats
  total_packages: number;
  total_single: number;
  total_value: number;
}

// Renewed client for the new tab
interface RenewedClient {
  client_id: string;
  client_name: string;
  client_file_number: string | null;
  client_phone: string | null;
  policies_count: number;
  earliest_end_date: string;
  total_insurance_price: number;
  policy_types: string[] | null;
  policy_ids: string[] | null;
  new_policies_count: number;
  new_policy_ids: string[] | null;
  new_policy_types: string[] | null;
  new_total_price: number;
  new_start_date: string | null;
  has_package: boolean;
  renewed_by_admin_id: string | null;
  renewed_by_name: string | null;
  total_count: number;
}

interface Company {
  id: string;
  name: string;
  name_ar: string | null;
}

interface User {
  id: string;
  display_name: string;
}

const PAGE_SIZE = 25;

export default function PolicyReports() {
  const navigate = useNavigate();
  const { isAdmin, user } = useAuth();
  const [activeTab, setActiveTab] = useState('created');
  
  // Created Policies State
  const [createdPolicies, setCreatedPolicies] = useState<CreatedPolicy[]>([]);
  const [createdLoading, setCreatedLoading] = useState(true);
  const [createdPage, setCreatedPage] = useState(0);
  const [createdTotalRows, setCreatedTotalRows] = useState(0);
  const [createdDatePreset, setCreatedDatePreset] = useState('today');
  const [createdFromDate, setCreatedFromDate] = useState<string>('');
  const [createdToDate, setCreatedToDate] = useState<string>('');
  const [createdByFilter, setCreatedByFilter] = useState<string>('all');
  const [createdPolicyTypeFilter, setCreatedPolicyTypeFilter] = useState<string>('all');
  const [createdCompanyFilter, setCreatedCompanyFilter] = useState<string>('all');
  const [createdSearch, setCreatedSearch] = useState('');
  
  // Renewals State - now grouped by client
  const [renewalClients, setRenewalClients] = useState<RenewalClient[]>([]);
  const [renewalsLoading, setRenewalsLoading] = useState(true);
  const [renewalsPage, setRenewalsPage] = useState(0);
  const [renewalsTotalRows, setRenewalsTotalRows] = useState(0);
  const [renewalsSummary, setRenewalsSummary] = useState<RenewalSummary | null>(null);
  const [renewalsMonth, setRenewalsMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [renewalsDaysFilter, setRenewalsDaysFilter] = useState<string>('month');
  const [renewalsPolicyTypeFilter, setRenewalsPolicyTypeFilter] = useState<string>('all');
  const [renewalsCreatedByFilter, setRenewalsCreatedByFilter] = useState<string>('all');
  const [renewalsSearch, setRenewalsSearch] = useState('');
  
  // Renewed Clients State (new tab)
  const [renewedClients, setRenewedClients] = useState<RenewedClient[]>([]);
  const [renewedLoading, setRenewedLoading] = useState(true);
  const [renewedPage, setRenewedPage] = useState(0);
  const [renewedTotalRows, setRenewedTotalRows] = useState(0);
  const [renewedMonth, setRenewedMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [renewedPolicyTypeFilter, setRenewedPolicyTypeFilter] = useState<string>('all');
  const [renewedCreatedByFilter, setRenewedCreatedByFilter] = useState<string>('all');
  const [renewedSearch, setRenewedSearch] = useState('');
  const [expandedRenewedClientId, setExpandedRenewedClientId] = useState<string | null>(null);
  
  // Reference Data
  const [companies, setCompanies] = useState<Company[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  
  // Modals
  const [updateStatusOpen, setUpdateStatusOpen] = useState(false);
  const [selectedRenewalClient, setSelectedRenewalClient] = useState<RenewalClient | null>(null);
  const [newStatus, setNewStatus] = useState('');
  const [statusNotes, setStatusNotes] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [sendingReminders, setSendingReminders] = useState(false);
  const [sendingSingleSms, setSendingSingleSms] = useState<string | null>(null);
  
  // Renewal Wizard State
  const [wizardOpen, setWizardOpen] = useState(false);
  const [renewalData, setRenewalData] = useState<RenewalData | null>(null);
  const [renewingClientId, setRenewingClientId] = useState<string | null>(null);
  
  // Renewal Assistant
  const [assistantOpen, setAssistantOpen] = useState(false);
  
  // Renewal sub-tab (pending / declined)
  const [renewalSubTab, setRenewalSubTab] = useState<'pending' | 'declined' | 'renewed'>('pending');
  
  // Declined clients state
  const [declinedClients, setDeclinedClients] = useState<any[]>([]);
  const [declinedLoading, setDeclinedLoading] = useState(false);
  const [declinedPage, setDeclinedPage] = useState(0);
  const [declinedTotalRows, setDeclinedTotalRows] = useState(0);
  
  // Expandable row for payment activity (created policies)
  const [expandedPolicyId, setExpandedPolicyId] = useState<string | null>(null);
  const [policyPayments, setPolicyPayments] = useState<Record<string, PolicyPaymentActivity[]>>({});
  const [loadingPayments, setLoadingPayments] = useState<string | null>(null);
  
  // Expandable row for client policies (renewals)
  const [expandedClientId, setExpandedClientId] = useState<string | null>(null);
  const [clientPolicies, setClientPolicies] = useState<Record<string, RenewalPolicy[]>>({});
  const [loadingClientPolicies, setLoadingClientPolicies] = useState<string | null>(null);

  // Fetch reference data
  useEffect(() => {
    const fetchReferenceData = async () => {
      const [companiesRes, usersRes] = await Promise.all([
        supabase.from('insurance_companies').select('id, name, name_ar').eq('active', true).order('name_ar'),
        supabase.rpc('user_directory_list_active')
      ]);
      
      if (companiesRes.data) setCompanies(companiesRes.data);
      if (usersRes.data) setUsers(usersRes.data);
    };
    fetchReferenceData();
  }, []);

  // Calculate date range based on preset
  const getDateRange = () => {
    const today = new Date();
    let fromDate: string | null = null;
    let toDate: string | null = null;
    
    switch (createdDatePreset) {
      case 'today':
        fromDate = today.toISOString().split('T')[0];
        toDate = fromDate;
        break;
      case 'yesterday': {
        const yesterday = new Date(today);
        yesterday.setDate(today.getDate() - 1);
        fromDate = toDate = yesterday.toISOString().split('T')[0];
        break;
      }
      case 'last_7_days': {
        const d7 = new Date(today);
        d7.setDate(today.getDate() - 6);
        fromDate = d7.toISOString().split('T')[0];
        toDate = today.toISOString().split('T')[0];
        break;
      }
      case 'last_30_days': {
        const d30 = new Date(today);
        d30.setDate(today.getDate() - 29);
        fromDate = d30.toISOString().split('T')[0];
        toDate = today.toISOString().split('T')[0];
        break;
      }
      case 'this_week': {
        const weekStart = new Date(today);
        weekStart.setDate(today.getDate() - today.getDay());
        fromDate = weekStart.toISOString().split('T')[0];
        toDate = today.toISOString().split('T')[0];
        break;
      }
      case 'last_week': {
        const lastWeekEnd = new Date(today);
        lastWeekEnd.setDate(today.getDate() - today.getDay() - 1);
        const lastWeekStart = new Date(lastWeekEnd);
        lastWeekStart.setDate(lastWeekEnd.getDate() - 6);
        fromDate = lastWeekStart.toISOString().split('T')[0];
        toDate = lastWeekEnd.toISOString().split('T')[0];
        break;
      }
      case 'this_month':
        fromDate = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().split('T')[0];
        toDate = today.toISOString().split('T')[0];
        break;
      case 'last_month': {
        const lastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
        fromDate = lastMonth.toISOString().split('T')[0];
        toDate = new Date(today.getFullYear(), today.getMonth(), 0).toISOString().split('T')[0];
        break;
      }
      case 'specific_date':
        fromDate = toDate = createdFromDate || null;
        break;
      case 'custom':
        fromDate = createdFromDate || null;
        toDate = createdToDate || null;
        break;
    }
    
    return { fromDate, toDate };
  };

  // Format date range for display badge
  const formatDateRangeDisplay = () => {
    const { fromDate, toDate } = getDateRange();
    if (!fromDate) return '';
    if (fromDate === toDate) {
      return new Date(fromDate).toLocaleDateString('en-GB');
    }
    return `${new Date(fromDate).toLocaleDateString('en-GB')} - ${new Date(toDate!).toLocaleDateString('en-GB')}`;
  };

  // Fetch created policies
  const fetchCreatedPolicies = async () => {
    setCreatedLoading(true);
    try {
      const { fromDate, toDate } = getDateRange();
      if (!fromDate || !toDate) {
        setCreatedPolicies([]);
        setCreatedTotalRows(0);
        setCreatedLoading(false);
        return;
      }
      
      // Workers can filter by created_by but see all policies in their branch (RLS handles access)
      // Admins can filter by specific user or see all
      const effectiveCreatedBy = createdByFilter !== 'all' ? createdByFilter : null;
      
      const { data, error } = await supabase.rpc('report_created_policies', {
        p_start_date: fromDate,
        p_end_date: toDate,
        p_page_size: PAGE_SIZE,
        p_page: createdPage + 1, // 1-indexed
        ...(effectiveCreatedBy ? { p_created_by: effectiveCreatedBy } : {}),
        ...(createdPolicyTypeFilter !== 'all' ? { p_policy_type: createdPolicyTypeFilter } : {}),
        ...(createdCompanyFilter !== 'all' ? { p_company_id: createdCompanyFilter } : {}),
        ...(createdSearch ? { p_search: createdSearch } : {})
      });

      if (error) throw error;
      setCreatedPolicies((data as CreatedPolicy[]) || []);
      setCreatedTotalRows((data as CreatedPolicy[])?.[0]?.total_count || 0);
    } catch (error) {
      console.error('Error fetching created policies:', error);
      toast.error('فشل في تحميل البيانات');
    } finally {
      setCreatedLoading(false);
    }
  };

  const formatLocalDate = (date: Date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  // Fetch renewals - compute date range from month/days filter
  const getRenewalDateRange = () => {
    if (renewalsDaysFilter === 'month' && renewalsMonth) {
      // Full month (timezone-safe)
      const [year, monthNumber] = renewalsMonth.split('-').map(Number);
      const month = String(monthNumber).padStart(2, '0');
      const lastDay = String(new Date(year, monthNumber, 0).getDate()).padStart(2, '0');
      return {
        startDate: `${year}-${month}-01`,
        endDate: `${year}-${month}-${lastDay}`
      };
    } else {
      // Next N days from today
      const today = new Date();
      const daysAhead = parseInt(renewalsDaysFilter) || 30;
      const endDate = new Date(today);
      endDate.setDate(today.getDate() + daysAhead);
      return {
        startDate: formatLocalDate(today),
        endDate: formatLocalDate(endDate)
      };
    }
  };

  const fetchRenewals = async () => {
    setRenewalsLoading(true);
    setRenewalsSummary(null); // Reset summary to prevent stale data
    try {
      const { startDate, endDate } = getRenewalDateRange();
      
      const renewalsRes = await supabase.rpc('report_renewals', {
          p_start_date: startDate,
          p_end_date: endDate,
          p_page_size: PAGE_SIZE,
          p_page: renewalsPage + 1,
          ...(renewalsPolicyTypeFilter !== 'all' ? { p_policy_type: renewalsPolicyTypeFilter } : {}),
          ...(renewalsCreatedByFilter !== 'all' ? { p_created_by: renewalsCreatedByFilter } : {}),
          ...(renewalsSearch ? { p_search: renewalsSearch } : {})
        });

      if (renewalsRes.error) throw renewalsRes.error;
      // Cast to unknown first to handle type mismatch during types.ts regeneration
      const clientData = (renewalsRes.data as unknown as RenewalClient[]) || [];
      setRenewalClients(clientData);
      setRenewalsTotalRows(clientData[0]?.total_count || 0);
      
      // Compute summary from client data
      const totalCount = clientData[0]?.total_count || 0;
      const totalValue = clientData.reduce((s, c) => s + (c.total_insurance_price || 0), 0);
      setRenewalsSummary({
        total_expiring: totalCount,
        not_contacted: clientData.filter(c => c.worst_renewal_status === 'not_contacted').length,
        sms_sent: clientData.filter(c => c.worst_renewal_status === 'sms_sent').length,
        called: clientData.filter(c => c.worst_renewal_status === 'called').length,
        renewed: 0,
        not_interested: clientData.filter(c => c.worst_renewal_status === 'not_interested').length,
        total_packages: 0,
        total_single: 0,
        total_value: totalValue,
      });
    } catch (error) {
      console.error('Error fetching renewals:', error);
      toast.error('فشل في تحميل البيانات');
    } finally {
      setRenewalsLoading(false);
    }
  };

  // Fetch client's detailed policies for expansion
  const fetchClientPolicies = async (clientId: string) => {
    if (clientPolicies[clientId]) {
      // Already loaded, toggle
      setExpandedClientId(expandedClientId === clientId ? null : clientId);
      return;
    }
    
    setLoadingClientPolicies(clientId);
    try {
      const { startDate, endDate } = getRenewalDateRange();
      
      const { data, error } = await supabase.rpc('get_client_renewal_policies', {
        p_client_id: clientId,
        p_start_date: startDate,
        p_end_date: endDate
      });
      
      if (error) throw error;
      
      setClientPolicies(prev => ({ ...prev, [clientId]: (data as RenewalPolicy[]) || [] }));
      setExpandedClientId(clientId);
    } catch (error) {
      console.error('Error fetching client policies:', error);
      toast.error('فشل في تحميل الوثائق');
    } finally {
      setLoadingClientPolicies(null);
    }
  };

  // Fetch payment activity for a policy or package
  const fetchPolicyPayments = async (policyId: string, policyIds?: string[] | null) => {
    const cacheKey = policyId;
    if (policyPayments[cacheKey]) {
      // Already loaded
      setExpandedPolicyId(expandedPolicyId === cacheKey ? null : cacheKey);
      return;
    }
    
    setLoadingPayments(policyId);
    try {
      // For packages, fetch payments for all policies in the package
      const idsToQuery = policyIds && policyIds.length > 0 ? policyIds : [policyId];
      
      const { data, error } = await supabase
        .from('policy_payments')
        .select('id, amount, payment_date, payment_type, created_at')
        .in('policy_id', idsToQuery)
        .order('payment_date', { ascending: false });
      
      if (error) throw error;
      
      setPolicyPayments(prev => ({ ...prev, [cacheKey]: data || [] }));
      setExpandedPolicyId(cacheKey);
    } catch (error) {
      console.error('Error fetching payments:', error);
      toast.error('فشل في تحميل الدفعات');
    } finally {
      setLoadingPayments(null);
    }
  };

  const paymentTypeLabels: Record<string, string> = {
    cash: 'نقداً',
    cheque: 'شيك',
    credit: 'بطاقة',
    visa: 'فيزا',
    transfer: 'تحويل',
    bank_transfer: 'تحويل بنكي',
    bit: 'Bit',
    tranzila: 'ترانزيلا',
    customer_cheque: 'شيك عميل',
  };

  // Refresh data based on active tab
  useEffect(() => {
    if (activeTab === 'created') {
      fetchCreatedPolicies();
    }
  }, [activeTab, createdPage, createdDatePreset, createdFromDate, createdToDate, createdByFilter, createdPolicyTypeFilter, createdCompanyFilter, createdSearch]);

  useEffect(() => {
    if (activeTab === 'renewals') {
      fetchRenewals();
    }
  }, [activeTab, renewalsPage, renewalsMonth, renewalsDaysFilter, renewalsPolicyTypeFilter, renewalsCreatedByFilter, renewalsSearch]);

  // Fetch declined clients
  const fetchDeclinedClients = async () => {
    setDeclinedLoading(true);
    try {
      const followUpMonth = `${renewalsMonth}-01`;
      const { data, error } = await supabase
        .from('renewal_followups')
        .select(`
          id,
          client_id,
          status,
          decline_reason,
          updated_by,
          updated_at,
          clients(full_name, phone_number, file_number)
        `)
        .eq('follow_up_month', followUpMonth)
        .eq('status', 'declined_renewal')
        .order('updated_at', { ascending: false })
        .range(declinedPage * PAGE_SIZE, (declinedPage + 1) * PAGE_SIZE - 1);

      if (error) throw error;
      setDeclinedClients(data || []);
      // Estimate total (if full page, there may be more)
      setDeclinedTotalRows(data?.length === PAGE_SIZE ? (declinedPage + 1) * PAGE_SIZE + 1 : declinedPage * PAGE_SIZE + (data?.length || 0));
    } catch (error) {
      console.error('Error fetching declined clients:', error);
    } finally {
      setDeclinedLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'renewals' && renewalSubTab === 'declined') {
      fetchDeclinedClients();
    }
  }, [activeTab, renewalSubTab, renewalsMonth, declinedPage]);

  // Fetch renewed clients
  const fetchRenewedClients = async () => {
    setRenewedLoading(true);
    try {
      const { data, error } = await supabase.rpc('report_renewed_clients', {
        p_limit: PAGE_SIZE,
        p_offset: renewedPage * PAGE_SIZE,
        ...(renewedMonth ? { p_end_month: `${renewedMonth}-01` } : {}),
        ...(renewedPolicyTypeFilter !== 'all' ? { p_policy_type: renewedPolicyTypeFilter } : {}),
        ...(renewedCreatedByFilter !== 'all' ? { p_created_by: renewedCreatedByFilter } : {}),
        ...(renewedSearch ? { p_search: renewedSearch } : {})
      });

      if (error) throw error;
      const clientData = (data as unknown as RenewedClient[]) || [];
      setRenewedClients(clientData);
      setRenewedTotalRows(clientData[0]?.total_count || 0);
    } catch (error) {
      console.error('Error fetching renewed clients:', error);
      toast.error('فشل في تحميل البيانات');
    } finally {
      setRenewedLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'renewed' || (activeTab === 'renewals' && renewalSubTab === 'renewed')) {
      fetchRenewedClients();
    }
  }, [activeTab, renewalSubTab, renewedPage, renewedMonth, renewedPolicyTypeFilter, renewedCreatedByFilter, renewedSearch]);

  // Update renewal status for all policies of a client
  const handleUpdateStatus = async () => {
    if (!selectedRenewalClient || !newStatus) return;
    
    setUpdatingStatus(true);
    try {
      const userId = (await supabase.auth.getUser()).data.user?.id;
      
      // Update tracking for ALL policies of this client
      const policyIds = selectedRenewalClient.policy_ids || [];
      
      for (const policyId of policyIds) {
        const { error } = await supabase
          .from('policy_renewal_tracking')
          .upsert({
            policy_id: policyId,
            renewal_status: newStatus,
            notes: statusNotes || null,
            last_contacted_at: ['called', 'renewed', 'not_interested'].includes(newStatus) ? new Date().toISOString() : null,
            contacted_by: userId
          }, { onConflict: 'policy_id' });

        if (error) throw error;
      }
      
      toast.success(`تم تحديث الحالة لـ ${policyIds.length} وثيقة`);
      setUpdateStatusOpen(false);
      setSelectedRenewalClient(null);
      const wasRenewed = newStatus === 'renewed';
      setNewStatus('');
      setStatusNotes('');
      // Clear cached policies
      setClientPolicies({});
      setExpandedClientId(null);
      fetchRenewals();
      // Switch to renewed tab when marking as renewed
      if (wasRenewed) {
        setRenewalSubTab('renewed');
        fetchRenewedClients();
      }
    } catch (error) {
      console.error('Error updating status:', error);
      toast.error('فشل في تحديث الحالة');
    } finally {
      setUpdatingStatus(false);
    }
  };

  // Generate PDF
  const handleGeneratePdf = async () => {
    setGeneratingPdf(true);
    try {
      const { data, error } = await supabase.functions.invoke('generate-renewals-report', {
        body: { 
          month: renewalsMonth,
          days_filter: renewalsDaysFilter !== 'month' ? parseInt(renewalsDaysFilter) : null,
          policy_type: renewalsPolicyTypeFilter !== 'all' ? renewalsPolicyTypeFilter : null
        }
      });

      if (error) throw error;
      
      if (data?.url) {
        window.open(data.url, '_blank');
        toast.success('تم إنشاء التقرير');
      }
    } catch (error) {
      console.error('Error generating PDF:', error);
      toast.error('فشل في إنشاء التقرير');
    } finally {
      setGeneratingPdf(false);
    }
  };

  // Send bulk SMS reminders
  const handleSendReminders = async () => {
    setSendingReminders(true);
    try {
      // Same filters as the list on screen, so only the listed clients get an SMS
      const { startDate, endDate } = getRenewalDateRange();
      const { data, error } = await supabase.functions.invoke('send-renewal-reminders', {
        body: { 
          start_date: startDate,
          end_date: endDate,
          policy_type: renewalsPolicyTypeFilter !== 'all' ? renewalsPolicyTypeFilter : null,
          created_by: renewalsCreatedByFilter !== 'all' ? renewalsCreatedByFilter : null,
          search: renewalsSearch || null
        }
      });

      if (error) {
        // Show the function's own reason instead of "non-2xx status code"
        const reason = await error.context?.json?.().catch(() => null);
        throw new Error(reason?.error || 'فشل في إرسال التذكيرات');
      }
      
      const remaining = data?.remaining || 0;
      const sentSoFar = data?.sent_count || 0;
      const failedSoFar = data?.error_count || 0;
      const skippedSoFar = data?.skipped_count || 0;

      if (remaining > 0) {
        toast.success(`تم إرسال ${sentSoFar}، فشل ${failedSoFar}، متبقي ${remaining} رسالة...`);
      } else if (failedSoFar > 0 && sentSoFar === 0) {
        toast.error(`لم يتم إرسال أي رسالة (فشل ${failedSoFar})`);
      } else if (failedSoFar > 0 || skippedSoFar > 0) {
        toast.success(`تم إرسال ${sentSoFar}، فشل ${failedSoFar}، تم تخطي ${skippedSoFar}`);
      } else {
        toast.success(`تم إرسال ${sentSoFar} رسالة تذكير`);
      }
      fetchRenewals();
    } catch (error: any) {
      console.error('Error sending reminders:', error);
      toast.error(error.message || 'فشل في إرسال التذكيرات');
    } finally {
      setSendingReminders(false);
    }
  };

  // One reminder text for all the client's policies, shared by SMS and WhatsApp
  const buildRenewalMessage = (client: RenewalClient) => {
    const typesText = (client.policy_types || []).map(t => policyTypeLabels[t] || t).join(' و ');
    const endDate = formatDate(client.earliest_end_date);
    return `مرحباً ${client.client_name}، نذكرك بأن تأمين (${typesText}) سينتهي بتاريخ ${endDate}. يرجى التواصل معنا أو زيارة المكتب للتجديد.`;
  };

  // Opens the client's WhatsApp chat with the reminder typed in; the employee
  // presses send. Nothing is recorded, since opening the chat isn't sending.
  const getRenewalWhatsAppUrl = (client: RenewalClient) => {
    let digits = (client.client_phone || '').replace(/[^0-9]/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.startsWith('0')) digits = '972' + digits.slice(1);
    else if (!digits.startsWith('972')) digits = '972' + digits;
    return `https://api.whatsapp.com/send?phone=${digits}&text=${encodeURIComponent(buildRenewalMessage(client))}`;
  };

  // Send single renewal reminder SMS for ALL client's policies
  const handleSendSingleSms = async (client: RenewalClient) => {
    if (!client.client_phone) {
      toast.error('رقم هاتف العميل مطلوب');
      return;
    }

    setSendingSingleSms(client.client_id);
    try {
      const message = buildRenewalMessage(client);

      const { error } = await supabase.functions.invoke('send-sms', {
        body: { phone: client.client_phone, message }
      });

      if (error) throw error;

      // Update renewal tracking for ALL policies
      const policyIds = client.policy_ids || [];
      for (const policyId of policyIds) {
        await supabase.from('policy_renewal_tracking').upsert({
          policy_id: policyId,
          renewal_status: 'sms_sent',
          reminder_sent_at: new Date().toISOString()
        }, { onConflict: 'policy_id' });
      }

      toast.success(`تم إرسال التذكير لـ ${policyIds.length} وثيقة`);
      // Clear cached policies
      setClientPolicies({});
      setExpandedClientId(null);
      fetchRenewals();
    } catch (error: any) {
      console.error('Error sending SMS:', error);
      toast.error(error.message || 'فشل في إرسال الرسالة');
    } finally {
      setSendingSingleSms(null);
    }
  };

  // Handle renew from report - opens PolicyWizard with pre-filled data
  const handleRenewFromReport = async (client: RenewalClient) => {
    setRenewingClientId(client.client_id);
    
    try {
      // Fetch client's policies for renewal
      const { startDate, endDate } = getRenewalDateRange();
      const { data: policies, error } = await supabase.rpc('get_client_renewal_policies', {
        p_client_id: client.client_id,
        p_start_date: startDate,
        p_end_date: endDate
      });
      
      if (error) throw error;
      
      if (!policies?.length) {
        toast.error('لم يتم العثور على الوثائق');
        return;
      }
      
      // Determine main policy (THIRD_FULL first, then ELZAMI, then CIVIL_LIABILITY, then others)
      const mainPolicy = policies.find((p: RenewalPolicy) => p.policy_type_parent === 'THIRD_FULL')
        || policies.find((p: RenewalPolicy) => p.policy_type_parent === 'ELZAMI')
        || policies.find((p: RenewalPolicy) => p.policy_type_parent === 'CIVIL_LIABILITY')
        || policies[0];

      // CIVIL_LIABILITY: carry over the company share that was entered by hand on the old policy
      // (a broker-linked company's share is the broker's price, which the wizard asks for instead)
      const civilLiabilityIds = policies
        .filter((p: RenewalPolicy) => p.policy_type_parent === 'CIVIL_LIABILITY')
        .map((p: RenewalPolicy) => p.id);
      const companyCostById = new Map<string, number | null>();
      const brokerBuyPriceById = new Map<string, number | null>();
      if (civilLiabilityIds.length > 0) {
        const { data: costs, error: costsError } = await supabase
          .from('policies')
          .select('id, payed_for_company, broker_buy_price')
          .in('id', civilLiabilityIds);
        if (costsError) throw costsError;
        costs?.forEach(c => {
          companyCostById.set(c.id, c.payed_for_company);
          brokerBuyPriceById.set(c.id, c.broker_buy_price);
        });
      }
      
      // A package belongs to one car and can only hold the add-ons the wizard shows for its main type
      // (one of each); everything else is renewed separately
      const allowedAddonTypes: string[] = PACKAGE_ADDON_TYPES_BY_MAIN[mainPolicy.policy_type_parent as PolicyTypeParent] || [];
      const addonTypesTaken = new Set<string>();
      const addonPolicies = policies.filter((p: RenewalPolicy) => {
        if (p.id === mainPolicy.id || p.car_id !== mainPolicy.car_id) return false;
        if (!allowedAddonTypes.includes(p.policy_type_parent) || addonTypesTaken.has(p.policy_type_parent)) return false;
        addonTypesTaken.add(p.policy_type_parent);
        return true;
      });
      const renewSeparately = policies.filter((p: RenewalPolicy) => p.id !== mainPolicy.id && !addonPolicies.includes(p));
      if (renewSeparately.length > 0) {
        const otherCars = [...new Set(renewSeparately
          .filter((p: RenewalPolicy) => p.car_id && p.car_id !== mainPolicy.car_id)
          .map((p: RenewalPolicy) => p.car_number || '?'))];
        const sameCarCount = renewSeparately.filter((p: RenewalPolicy) => p.car_id && p.car_id === mainPolicy.car_id).length;
        const noCarCount = renewSeparately.filter((p: RenewalPolicy) => !p.car_id).length;
        const parts = [
          ...otherCars.map(car => `السيارة ${car}`),
          ...(sameCarCount > 0 ? [`${sameCarCount} وثيقة أخرى على نفس السيارة`] : []),
          ...(noCarCount > 0 ? [`${noCarCount} وثيقة بدون سيارة`] : []),
        ];
        toast.warning(`جدّد بشكل منفصل (من ملف العميل): ${parts.join('، ')}`, { duration: 15000 });
      }

      // Build addons from the other policies of the same car
      const addons = addonPolicies
        .map((p: RenewalPolicy) => ({
          type: p.policy_type_parent.toLowerCase() as 'elzami' | 'third_full' | 'road_service' | 'accident_fee_exemption' | 'civil_liability',
          companyId: p.company_id || '',
          insurancePrice: p.insurance_price,
          policyTypeChild: p.policy_type_child || undefined,
          companyCost: companyCostById.get(p.id),
          originalEndDate: p.end_date,
        }));
      
      // Prepare renewal data
      const renewal: RenewalData = {
        clientId: client.client_id,
        carId: mainPolicy.car_id,
        categorySlug: 'THIRD_FULL', // For cars
        policyTypeParent: mainPolicy.policy_type_parent,
        policyTypeChild: mainPolicy.policy_type_child || undefined,
        companyId: mainPolicy.company_id || '',
        insurancePrice: mainPolicy.insurance_price,
        brokerBuyPrice: brokerBuyPriceById.get(mainPolicy.id),
        companyCost: companyCostById.get(mainPolicy.id),
        packageAddons: addons.length > 0 ? addons : undefined,
        originalEndDate: mainPolicy.end_date,
      };
      
      setRenewalData(renewal);
      setWizardOpen(true);
    } catch (error) {
      console.error('Error preparing renewal:', error);
      toast.error('فشل في تحضير التجديد');
    } finally {
      setRenewingClientId(null);
    }
  };

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return '-';
    return new Date(dateStr).toLocaleDateString('en-GB');
  };

  const formatDateTime = (dateStr: string | null) => {
    if (!dateStr) return '-';
    const date = new Date(dateStr);
    return `${date.toLocaleDateString('en-GB')} ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  };

  const createdTotalPages = Math.ceil(createdTotalRows / PAGE_SIZE);
  const renewalsTotalPages = Math.ceil(renewalsTotalRows / PAGE_SIZE);
  const renewedTotalPages = Math.ceil(renewedTotalRows / PAGE_SIZE);

  return (
    <MainLayout>
      <Helmet>
        <title>تقارير الوثائق | AB Insurance CRM</title>
      </Helmet>

      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">تقارير الوثائق</h1>
            <p className="text-muted-foreground">متابعة الوثائق المنشأة والتجديدات</p>
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="grid w-full max-w-lg grid-cols-3">
            <TabsTrigger value="created" className="gap-2">
              <FileText className="h-4 w-4" />
              الوثائق المنشأة
            </TabsTrigger>
            <TabsTrigger value="renewals" className="gap-2">
              <RefreshCw className="h-4 w-4" />
              التجديدات
            </TabsTrigger>
            <TabsTrigger value="renewed" className="gap-2">
              <CheckCircle className="h-4 w-4" />
              تم التجديد
            </TabsTrigger>
          </TabsList>

          {/* Created Policies Tab */}
          <TabsContent value="created" className="space-y-4 mt-6">
            {/* Filters */}
            <Card className="p-4">
              <div className="flex flex-wrap gap-3">
                <Select value={createdDatePreset} onValueChange={(v) => { setCreatedDatePreset(v); setCreatedPage(0); }}>
                  <SelectTrigger className="w-[150px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="today">اليوم</SelectItem>
                    <SelectItem value="yesterday">أمس</SelectItem>
                    <SelectItem value="last_7_days">آخر 7 أيام</SelectItem>
                    <SelectItem value="last_30_days">آخر 30 يوم</SelectItem>
                    <SelectItem value="this_week">هذا الأسبوع</SelectItem>
                    <SelectItem value="last_week">الأسبوع الماضي</SelectItem>
                    <SelectItem value="this_month">هذا الشهر</SelectItem>
                    <SelectItem value="last_month">الشهر الماضي</SelectItem>
                    <SelectItem value="specific_date">تاريخ محدد</SelectItem>
                    <SelectItem value="custom">نطاق مخصص</SelectItem>
                  </SelectContent>
                </Select>

                {/* Single date picker for specific date */}
                {createdDatePreset === 'specific_date' && (
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">التاريخ:</span>
                    <ArabicDatePicker
                      value={createdFromDate}
                      onChange={(date) => {
                        setCreatedFromDate(date);
                        setCreatedToDate(date);
                      }}
                    />
                  </div>
                )}

                {/* Two date pickers for custom range */}
                {createdDatePreset === 'custom' && (
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">من:</span>
                    <ArabicDatePicker
                      value={createdFromDate}
                      onChange={(date) => setCreatedFromDate(date)}
                    />
                    <span className="text-sm text-muted-foreground">إلى:</span>
                    <ArabicDatePicker
                      value={createdToDate}
                      onChange={(date) => setCreatedToDate(date)}
                    />
                  </div>
                )}

                {/* Date range display badge for preset selections */}
                {createdDatePreset !== 'custom' && createdDatePreset !== 'specific_date' && formatDateRangeDisplay() && (
                  <Badge variant="outline" className="px-2 py-1 font-mono text-xs h-10 flex items-center">
                    <Calendar className="h-3 w-3 ml-1" />
                    {formatDateRangeDisplay()}
                  </Badge>
                )}

                {/* Created By filter - Admin only */}
                {isAdmin && (
                  <Select value={createdByFilter} onValueChange={(v) => { setCreatedByFilter(v); setCreatedPage(0); }}>
                    <SelectTrigger className="w-[160px]">
                      <SelectValue placeholder="أنشأه" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">كل المستخدمين</SelectItem>
                      {users.map(u => (
                        <SelectItem key={u.id} value={u.id}>{u.display_name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                <Select value={createdPolicyTypeFilter} onValueChange={(v) => { setCreatedPolicyTypeFilter(v); setCreatedPage(0); }}>
                  <SelectTrigger className="w-[140px]">
                    <SelectValue placeholder="النوع" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">كل الأنواع</SelectItem>
                    {Object.entries(policyTypeFilterLabels).map(([k, v]) => (
                      <SelectItem key={k} value={k}>{v}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={createdCompanyFilter} onValueChange={(v) => { setCreatedCompanyFilter(v); setCreatedPage(0); }}>
                  <SelectTrigger className="w-[160px]">
                    <SelectValue placeholder="الشركة" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">كل الشركات</SelectItem>
                    {companies.map(c => (
                      <SelectItem key={c.id} value={c.id}>{c.name_ar || c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <div className="relative flex-1 min-w-[200px]">
                  <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="بحث بالاسم، الهاتف، الهوية، رقم الملف، رقم السيارة..."
                    value={createdSearch}
                    onChange={(e) => { setCreatedSearch(e.target.value); setCreatedPage(0); }}
                    className="pr-10"
                  />
                </div>
              </div>
            </Card>

            {/* Table */}
            <Card className="overflow-hidden">
              {createdLoading ? (
                <div className="p-4 space-y-2">
                  {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
                </div>
              ) : createdPolicies.length === 0 ? (
                <div className="text-center py-12">
                  <FileText className="h-12 w-12 mx-auto mb-3 text-muted-foreground/50" />
                  <p className="text-muted-foreground">لا توجد وثائق</p>
                </div>
              ) : (
                <>
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead className="w-10"></TableHead>
                        <TableHead className="text-right">تاريخ الإنشاء</TableHead>
                        <TableHead className="text-right">أنشأه</TableHead>
                        <TableHead className="text-right">العميل</TableHead>
                        <TableHead className="text-right">الهاتف</TableHead>
                        <TableHead className="text-right">السيارة</TableHead>
                        <TableHead className="text-right">النوع</TableHead>
                        <TableHead className="text-right">الشركة</TableHead>
                        <TableHead className="text-right">الفترة</TableHead>
                        <TableHead className="text-right">السعر</TableHead>
                        <TableHead className="text-right">الحالة</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {createdPolicies.map(policy => (
                        <React.Fragment key={policy.id}>
                          <TableRow 
                            className={cn(
                              "hover:bg-muted/30 cursor-pointer",
                              expandedPolicyId === policy.id && "bg-muted/40"
                            )}
                            onClick={() => fetchPolicyPayments(policy.id, policy.package_policy_ids)}
                          >
                            <TableCell className="w-10">
                              {loadingPayments === policy.id ? (
                                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                              ) : (
                                <ChevronDown 
                                  className={cn(
                                    "h-4 w-4 text-muted-foreground transition-transform",
                                    expandedPolicyId === policy.id && "rotate-180"
                                  )} 
                                />
                              )}
                            </TableCell>
                            <TableCell className="font-mono text-xs">{formatDateTime(policy.created_at)}</TableCell>
                            <TableCell>
                              <div>
                                <p className="font-medium text-sm">{policy.created_by_name || '-'}</p>
                                {policy.branch_name && (
                                  <p className="text-xs text-muted-foreground">{policy.branch_name}</p>
                                )}
                              </div>
                            </TableCell>
                            <TableCell>
                              <div>
                                <p className="font-medium">{policy.client_name}</p>
                                {policy.client_file_number && (
                                  <p className="text-xs text-muted-foreground">{policy.client_file_number}</p>
                                )}
                              </div>
                            </TableCell>
                            <TableCell onClick={(e) => e.stopPropagation()}>
                              <ClickablePhone phone={policy.client_phone} />
                            </TableCell>
                            <TableCell className="font-mono">{policy.car_number || '-'}</TableCell>
                            <TableCell>
                              {policy.is_package ? (
                                <div className="flex flex-col gap-1">
                                  <Badge variant="default" className="text-xs gap-1 bg-primary">
                                    <Package className="h-3 w-3" />
                                    باقة ({policy.package_count})
                                  </Badge>
                                  <div className="text-[10px] text-muted-foreground leading-relaxed">
                                    {(() => {
                                      const serviceTypes = ['ROAD_SERVICE', 'ACCIDENT_FEE_EXEMPTION'];
                                      const mainTypes = (policy.package_types || []).filter(t => !serviceTypes.includes(t));
                                      const hasServices = (policy.package_types || []).some(t => serviceTypes.includes(t));
                                      const serviceNames = policy.package_service_names?.filter(Boolean) || [];
                                      
                                      const parts = mainTypes.map(t => policyTypeLabels[t] || t);
                                      
                                      if (hasServices) {
                                        if (serviceNames.length > 0) {
                                          parts.push(`خدمات الطريق (${serviceNames.join(' + ')})`);
                                        } else {
                                          // fallback to generic labels
                                          (policy.package_types || []).filter(t => serviceTypes.includes(t)).forEach(t => {
                                            parts.push(policyTypeLabels[t] || t);
                                          });
                                        }
                                      }
                                      
                                      return parts.join(' + ');
                                    })()}
                                  </div>
                                </div>
                              ) : (
                                <Badge variant="secondary" className="text-xs">
                                {getInsuranceTypeLabel(policy.policy_type_parent as any, policy.policy_type_child as any)}
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              {policy.is_package && policy.package_companies?.length > 0 ? (
                                <div className="flex flex-col gap-0.5">
                                  {policy.package_companies.filter(Boolean).map((name: string, i: number) => (
                                    <span key={i} className="text-sm">{name}</span>
                                  ))}
                                </div>
                              ) : (
                                policy.company_name_ar || policy.company_name || '-'
                              )}
                            </TableCell>
                            <TableCell className="text-xs">
                              {formatDate(policy.start_date)} - {formatDate(policy.end_date)}
                            </TableCell>
                            <TableCell className="font-bold">₪{policy.insurance_price.toLocaleString()}</TableCell>
                            <TableCell>
                              <Badge 
                                variant={policy.payment_status === 'paid' ? 'success' : policy.payment_status === 'partial' ? 'warning' : 'destructive'}
                                className="gap-1"
                              >
                                {policy.payment_status === 'paid' && <CheckCircle className="h-3 w-3" />}
                                {policy.payment_status === 'partial' && <Clock className="h-3 w-3" />}
                                {policy.payment_status === 'unpaid' && <AlertCircle className="h-3 w-3" />}
                                {policy.payment_status === 'paid' ? 'مدفوع' : policy.payment_status === 'partial' ? `باقي ₪${policy.remaining.toLocaleString()}` : 'غير مدفوع'}
                              </Badge>
                            </TableCell>
                          </TableRow>
                          
                          {/* Expanded Payment Activity Row */}
                          {expandedPolicyId === policy.id && policyPayments[policy.id] && (
                            <TableRow key={`${policy.id}-payments`} className="bg-muted/20">
                              <TableCell colSpan={11} className="p-0">
                                <div className="px-6 py-4 border-t border-dashed">
                                  <div className="flex items-center gap-2 mb-3">
                                    <CreditCard className="h-4 w-4 text-primary" />
                                    <span className="font-medium text-sm">سجل الدفعات</span>
                                    <Badge variant="outline" className="text-xs">
                                      {policyPayments[policy.id].length} دفعة
                                    </Badge>
                                  </div>
                                  
                                  {policyPayments[policy.id].length === 0 ? (
                                    <p className="text-sm text-muted-foreground py-2">لا توجد دفعات مسجلة</p>
                                  ) : (
                                    <div className="space-y-2">
                                      {policyPayments[policy.id].map((payment, idx) => (
                                        <div 
                                          key={payment.id} 
                                          className="flex items-center gap-4 p-3 rounded-lg bg-background border text-sm"
                                        >
                                          <div className={cn(
                                            "rounded-full p-2",
                                            payment.payment_type === 'cash' ? "bg-success/10 text-success" :
                                            payment.payment_type === 'cheque' || payment.payment_type === 'customer_cheque' ? "bg-warning/10 text-warning" :
                                            "bg-primary/10 text-primary"
                                          )}>
                                            {payment.payment_type === 'cash' ? (
                                              <Banknote className="h-4 w-4" />
                                            ) : (
                                              <CreditCard className="h-4 w-4" />
                                            )}
                                          </div>
                                          <div className="flex-1">
                                            <p className="font-medium">
                                              ₪{payment.amount.toLocaleString()}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                              {paymentTypeLabels[payment.payment_type] || payment.payment_type}
                                            </p>
                                          </div>
                                          <div className="text-left">
                                            <p className="font-mono text-xs">{formatDate(payment.payment_date)}</p>
                                            <p className="text-xs text-muted-foreground">
                                              أنشئت: {formatDateTime(payment.created_at)}
                                            </p>
                                          </div>
                                        </div>
                                      ))}
                                      
                                      {/* Summary */}
                                      <div className="flex items-center justify-between pt-2 border-t mt-2">
                                        <span className="text-sm font-medium">المجموع المدفوع:</span>
                                        <span className="font-bold text-success">
                                          ₪{policyPayments[policy.id].reduce((sum, p) => sum + p.amount, 0).toLocaleString()}
                                        </span>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </React.Fragment>
                      ))}
                    </TableBody>
                  </Table>

                  {/* Pagination */}
                  <div className="flex items-center justify-between p-4 border-t">
                    <p className="text-sm text-muted-foreground">
                      إجمالي: {createdTotalRows} وثيقة/باقة
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCreatedPage(p => Math.max(0, p - 1))}
                        disabled={createdPage === 0}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                      <span className="text-sm">
                        {createdPage + 1} / {createdTotalPages || 1}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCreatedPage(p => p + 1)}
                        disabled={createdPage >= createdTotalPages - 1}
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </Card>
          </TabsContent>

          {/* Renewals Tab */}
          <TabsContent value="renewals" className="space-y-4 mt-6">
            {/* Enhanced Summary Cards - with Skeleton for loading */}
            {renewalsLoading && !renewalsSummary ? (
              <div className="space-y-4">
                {/* Main Stats Row - 3 Large Cards Skeleton */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {[1, 2, 3].map((i) => (
                    <Card key={i} className="p-6">
                      <div className="flex items-center justify-between">
                        <div className="space-y-3 flex-1">
                          <Skeleton className="h-4 w-32" />
                          <Skeleton className="h-10 w-24" />
                          <Skeleton className="h-3 w-28" />
                        </div>
                        <Skeleton className="h-12 w-12 rounded-full" />
                      </div>
                    </Card>
                  ))}
                </div>
                {/* Secondary Stats Row - 5 Small Cards Skeleton */}
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <Card key={i} className="p-4 text-center">
                      <Skeleton className="h-3 w-20 mx-auto mb-2" />
                      <Skeleton className="h-8 w-12 mx-auto" />
                    </Card>
                  ))}
                </div>
              </div>
            ) : renewalsSummary && (
              <div className="space-y-4">
                {/* Main Stats Row - 3 Large Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* إجمالي بحاجة للتجديد */}
                  <Card className="p-6 bg-gradient-to-br from-primary/10 to-primary/5 border-primary/20">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-muted-foreground">إجمالي بحاجة للتجديد</p>
                        <p className="text-4xl font-bold text-primary mt-1">{renewalsSummary.total_expiring}</p>
                        <p className="text-xs text-muted-foreground mt-2">
                          {renewalsSummary.total_expiring} عميل • ₪{(renewalsSummary.total_value || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}
                        </p>
                      </div>
                      <Users className="h-12 w-12 text-primary/30" />
                    </div>
                  </Card>

                  {/* لم يتم التواصل - أولوية عالية */}
                  <Card className="p-6 bg-gradient-to-br from-amber-500/10 to-amber-500/5 border-amber-500/20">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-muted-foreground">لم يتم التواصل</p>
                        <p className="text-4xl font-bold text-amber-600 mt-1">{renewalsSummary.not_contacted}</p>
                        <p className="text-xs text-amber-600/70 mt-2">بحاجة لاتخاذ إجراء</p>
                      </div>
                      <AlertCircle className="h-12 w-12 text-amber-500/30" />
                    </div>
                  </Card>

                  {/* تم التجديد */}
                  <Card className="p-6 bg-gradient-to-br from-green-500/10 to-green-500/5 border-green-500/20">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-muted-foreground">تم التجديد</p>
                        <p className="text-4xl font-bold text-green-600 mt-1">{renewalsSummary.renewed}</p>
                        <p className="text-xs text-green-600/70 mt-2">
                          {renewalsSummary.total_expiring > 0 
                            ? `${Math.round((renewalsSummary.renewed / renewalsSummary.total_expiring) * 100)}% نسبة التحويل`
                            : '0% نسبة التحويل'}
                        </p>
                      </div>
                      <CheckCircle className="h-12 w-12 text-green-500/30" />
                    </div>
                  </Card>
                </div>

                {/* Secondary Stats Row - 5 Small Cards */}
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  <Card className="p-4 text-center">
                    <p className="text-xs text-muted-foreground">تم إرسال SMS</p>
                    <p className="text-2xl font-bold text-blue-600">{renewalsSummary.sms_sent}</p>
                  </Card>
                  <Card className="p-4 text-center">
                    <p className="text-xs text-muted-foreground">تم الاتصال</p>
                    <p className="text-2xl font-bold text-amber-600">{renewalsSummary.called}</p>
                  </Card>
                  <Card className="p-4 text-center">
                    <p className="text-xs text-muted-foreground">غير مهتم</p>
                    <p className="text-2xl font-bold text-red-600">{renewalsSummary.not_interested}</p>
                  </Card>
                  <Card className="p-4 text-center">
                    <p className="text-xs text-muted-foreground">باقات</p>
                    <p className="text-2xl font-bold text-purple-600">{renewalsSummary.total_packages || 0}</p>
                  </Card>
                  <Card className="p-4 text-center">
                    <p className="text-xs text-muted-foreground">وثائق مفردة</p>
                    <p className="text-2xl font-bold text-slate-600">{renewalsSummary.total_single || 0}</p>
                  </Card>
                </div>
              </div>
            )}

            {/* Filters */}
            <Card className="p-4">
              <div className="flex flex-wrap gap-3">
                <ArabicMonthPicker
                  value={renewalsMonth}
                  onChange={(val) => {
                    setRenewalsMonth(val);
                    setRenewalsDaysFilter('month');
                    setRenewalsPage(0);
                  }}
                  className="w-[160px]"
                />

                <Select value={renewalsDaysFilter} onValueChange={(v) => { setRenewalsDaysFilter(v); setRenewalsPage(0); }}>
                  <SelectTrigger className="w-[160px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="month">كل الشهر</SelectItem>
                    <SelectItem value="7">خلال 7 أيام</SelectItem>
                    <SelectItem value="14">خلال 14 يوم</SelectItem>
                    <SelectItem value="30">خلال 30 يوم</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={renewalsPolicyTypeFilter} onValueChange={(v) => { setRenewalsPolicyTypeFilter(v); setRenewalsPage(0); }}>
                  <SelectTrigger className="w-[140px]">
                    <SelectValue placeholder="النوع" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">كل الأنواع</SelectItem>
                    {Object.entries(policyTypeFilterLabels).map(([k, v]) => (
                      <SelectItem key={k} value={k}>{v}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={renewalsCreatedByFilter} onValueChange={(v) => { setRenewalsCreatedByFilter(v); setRenewalsPage(0); }}>
                  <SelectTrigger className="w-[160px]">
                    <SelectValue placeholder="أنشأه" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">كل المستخدمين</SelectItem>
                    {users.map(u => (
                      <SelectItem key={u.id} value={u.id}>{u.display_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <div className="relative flex-1 min-w-[200px]">
                  <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="بحث..."
                    value={renewalsSearch}
                    onChange={(e) => { setRenewalsSearch(e.target.value); setRenewalsPage(0); }}
                    className="pr-10"
                  />
                </div>

                <div className="flex gap-2 mr-auto">
                  {/* PDF للمسؤولين فقط */}
                  {isAdmin && (
                    <Button variant="outline" onClick={handleGeneratePdf} disabled={generatingPdf}>
                      {generatingPdf ? <Loader2 className="h-4 w-4 animate-spin ml-2" /> : <Download className="h-4 w-4 ml-2" />}
                      تصدير PDF
                    </Button>
                  )}
                  {/* SMS للجميع */}
                  <Button onClick={handleSendReminders} disabled={sendingReminders || renewalClients.length === 0}>
                    {sendingReminders ? <Loader2 className="h-4 w-4 animate-spin ml-2" /> : <Send className="h-4 w-4 ml-2" />}
                    إرسال تذكيرات SMS {renewalClients.length > 0 && `(${renewalsTotalRows})`}
                  </Button>
                </div>
              </div>
            </Card>

            {/* Sub-tabs for Pending / Declined */}
            <div className="flex gap-2">
              <Button
                variant={renewalSubTab === 'pending' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setRenewalSubTab('pending')}
                className="gap-2"
              >
                <Clock className="h-4 w-4" />
                بانتظار التجديد
              </Button>
              <Button
                variant={renewalSubTab === 'declined' ? 'destructive' : 'outline'}
                size="sm"
                onClick={() => setRenewalSubTab('declined')}
                className="gap-2"
              >
                <XCircle className="h-4 w-4" />
                لا يريدون التجديد
              </Button>
              <Button
                variant={renewalSubTab === 'renewed' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setRenewalSubTab('renewed')}
                className={cn("gap-2", renewalSubTab === 'renewed' && "bg-green-600 hover:bg-green-700")}
              >
                <CheckCircle className="h-4 w-4" />
                تم التجديد
              </Button>
            </div>

            {/* Pending Table */}
            {renewalSubTab === 'pending' && (
            <Card className="overflow-hidden">
              {renewalsLoading ? (
                <div className="p-4 space-y-2">
                  {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
                </div>
              ) : renewalClients.length === 0 ? (
                <div className="text-center py-12">
                  <Calendar className="h-12 w-12 mx-auto mb-3 text-muted-foreground/50" />
                  <p className="text-muted-foreground">لا يوجد عملاء لديهم وثائق منتهية في هذه الفترة</p>
                </div>
              ) : (
                <>
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead className="w-8">#</TableHead>
                        <TableHead className="text-right">العميل</TableHead>
                        <TableHead className="text-right">رقم السيارة</TableHead>
                        <TableHead className="text-right">النوع</TableHead>
                        <TableHead className="text-right">الشركة</TableHead>
                        <TableHead className="text-right">تاريخ الانتهاء</TableHead>
                        <TableHead className="text-right">المتبقي</TableHead>
                        <TableHead className="text-right">السعر</TableHead>
                        <TableHead className="text-right">الحالة</TableHead>
                        <TableHead className="w-10"></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {renewalClients.map((client, clientIndex) => (
                        <React.Fragment key={client.client_id}>
                          {/* Client summary row */}
                          <TableRow 
                            className={cn(
                              "hover:bg-muted/30 cursor-pointer border-b",
                              expandedClientId === client.client_id && "bg-primary/5",
                              client.days_remaining <= 0 && "bg-destructive/5"
                            )}
                            onClick={() => fetchClientPolicies(client.client_id)}
                          >
                            <TableCell className="w-8 text-center text-muted-foreground text-xs">
                              {clientIndex + 1 + renewalsPage * 50}
                            </TableCell>
                            <TableCell onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center gap-2">
                                {loadingClientPolicies === client.client_id ? (
                                  <Loader2 className="h-3 w-3 animate-spin text-muted-foreground shrink-0" />
                                ) : (
                                  <ChevronDown 
                                    className={cn(
                                      "h-3 w-3 text-muted-foreground transition-transform shrink-0",
                                      expandedClientId === client.client_id && "rotate-180"
                                    )} 
                                  />
                                )}
                                <div>
                                  <button
                                    onClick={() => navigate(`/clients/${client.client_id}`, { 
                                      state: { from: '/reports/policies', tab: 'renewals' }
                                    })}
                                    className="font-medium hover:text-primary hover:underline transition-colors text-right"
                                  >
                                    {client.client_name}
                                  </button>
                                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                    {client.client_phone && (
                                      <ClickablePhone phone={client.client_phone} />
                                    )}
                                    {client.client_file_number && (
                                      <span>#{client.client_file_number}</span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {client.car_numbers?.slice(0, 2).map((num, i) => (
                                  <Badge key={i} variant="outline" className="font-mono text-xs bg-primary/5">
                                    {num}
                                  </Badge>
                                ))}
                                {(client.car_numbers?.length || 0) > 2 && (
                                  <span className="text-xs text-muted-foreground">+{client.car_numbers!.length - 2}</span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {(client.policy_types || []).map(type => (
                                  <Badge key={type} variant="secondary" className="text-xs">
                                    {policyTypeLabels[type] || type}
                                  </Badge>
                                ))}
                              </div>
                            </TableCell>
                            <TableCell className="text-sm text-muted-foreground">
                              {client.policies_count > 1 ? (
                                <Badge variant="outline" className="text-xs">
                                  {client.policies_count} شركات
                                </Badge>
                              ) : '-'}
                            </TableCell>
                            <TableCell className="font-mono text-sm">{formatDate(client.earliest_end_date)}</TableCell>
                            <TableCell>
                              <Badge variant={
                                client.days_remaining <= 0 ? 'destructive' :
                                client.days_remaining <= 7 ? 'destructive' :
                                client.days_remaining <= 14 ? 'warning' : 'secondary'
                              }>
                                {client.days_remaining === 0 ? 'اليوم!' :
                                 client.days_remaining < 0 ? `متأخر ${Math.abs(client.days_remaining)} يوم` :
                                 `${client.days_remaining} يوم`}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-bold">₪{client.total_insurance_price.toLocaleString()}</TableCell>
                            <TableCell>
                              <Badge className={cn('border text-xs', renewalStatusColors[client.worst_renewal_status])}>
                                {renewalStatusLabels[client.worst_renewal_status]}
                              </Badge>
                            </TableCell>
                            <TableCell onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center gap-1">
                              {client.client_phone && (
                                <Button
                                  asChild
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-[#25D366] hover:text-[#25D366] hover:bg-[#25D366]/10"
                                >
                                  <a
                                    href={getRenewalWhatsAppUrl(client)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="فتح واتساب"
                                    aria-label="فتح واتساب"
                                  >
                                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                                      <path d="M.057 24l1.687-6.163a11.867 11.867 0 0 1-1.587-5.946C.16 5.335 5.495 0 12.05 0a11.82 11.82 0 0 1 8.413 3.488 11.82 11.82 0 0 1 3.48 8.414c-.003 6.557-5.338 11.892-11.893 11.892a11.9 11.9 0 0 1-5.688-1.448L.057 24zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884a9.86 9.86 0 0 0 1.51 5.26l-.999 3.648 3.978-1.607zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.149-.173.198-.297.298-.495.099-.198.05-.372-.025-.521-.074-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51l-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413z"/>
                                    </svg>
                                  </a>
                                </Button>
                              )}
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" className="h-8 w-8">
                                    <MoreVertical className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem onClick={() => {
                                    setSelectedRenewalClient(client);
                                    setNewStatus(client.worst_renewal_status);
                                    setStatusNotes(client.renewal_notes || '');
                                    setUpdateStatusOpen(true);
                                  }}>
                                    <MessageSquare className="h-4 w-4 ml-2" />
                                    تحديث الحالة ({client.policies_count} وثيقة)
                                  </DropdownMenuItem>
                                  {client.client_phone && (
                                    <>
                                      <DropdownMenuItem 
                                        onClick={() => handleSendSingleSms(client)}
                                        disabled={sendingSingleSms === client.client_id}
                                      >
                                        {sendingSingleSms === client.client_id ? (
                                          <Loader2 className="h-4 w-4 ml-2 animate-spin" />
                                        ) : (
                                          <Send className="h-4 w-4 ml-2" />
                                        )}
                                        إرسال تذكير SMS ({client.policies_count} وثيقة)
                                      </DropdownMenuItem>
                                      <DropdownMenuItem asChild>
                                        <a href={`tel:${client.client_phone}`}>
                                          <Phone className="h-4 w-4 ml-2" />
                                          اتصال
                                        </a>
                                      </DropdownMenuItem>
                                    </>
                                  )}
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem 
                                    onClick={() => handleRenewFromReport(client)}
                                    disabled={renewingClientId === client.client_id}
                                  >
                                    {renewingClientId === client.client_id ? (
                                      <Loader2 className="h-4 w-4 ml-2 animate-spin" />
                                    ) : (
                                      <RefreshCw className="h-4 w-4 ml-2" />
                                    )}
                                    تجديد ({client.policies_count} وثيقة)
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                              </div>
                            </TableCell>
                          </TableRow>
                          
                          {/* Expanded Policies - as sub-rows in the same table */}
                          {expandedClientId === client.client_id && clientPolicies[client.client_id] && (
                            clientPolicies[client.client_id].map((policy, pIdx) => (
                              <TableRow key={policy.id} className="bg-muted/10 border-b border-dashed">
                                <TableCell className="text-center text-xs text-muted-foreground">{pIdx + 1}</TableCell>
                                <TableCell>
                                  <span className="text-xs text-muted-foreground mr-4">↳</span>
                                </TableCell>
                                <TableCell>
                                  <Badge variant="outline" className="font-mono text-xs bg-primary/10 border-primary/30">
                                    {policy.car_number || '-'}
                                  </Badge>
                                </TableCell>
                                <TableCell>
                                  <Badge variant="secondary" className="text-xs">
                                    {getInsuranceTypeLabel(policy.policy_type_parent as any, policy.policy_type_child as any)}
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-sm">
                                  {policy.company_name_ar || policy.company_name || '-'}
                                </TableCell>
                                <TableCell className="font-mono text-sm">{formatDate(policy.end_date)}</TableCell>
                                <TableCell>
                                  <ExpiryBadge endDate={policy.end_date} showDays={true} />
                                </TableCell>
                                <TableCell className="font-bold">₪{policy.insurance_price.toLocaleString()}</TableCell>
                                <TableCell>
                                  <Badge className={cn('border text-xs', renewalStatusColors[policy.renewal_status])}>
                                    {renewalStatusLabels[policy.renewal_status]}
                                  </Badge>
                                </TableCell>
                                <TableCell></TableCell>
                              </TableRow>
                            ))
                          )}
                        </React.Fragment>
                      ))}
                    </TableBody>
                  </Table>

                  {/* Pagination */}
                  <div className="flex items-center justify-between p-4 border-t">
                    <p className="text-sm text-muted-foreground">
                      إجمالي: {renewalsTotalRows} عميل
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setRenewalsPage(p => Math.max(0, p - 1))}
                        disabled={renewalsPage === 0}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                      <span className="text-sm">
                        {renewalsPage + 1} / {renewalsTotalPages || 1}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setRenewalsPage(p => p + 1)}
                        disabled={renewalsPage >= renewalsTotalPages - 1}
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </Card>
            )}

            {/* Declined Tab */}
            {renewalSubTab === 'declined' && (
              <Card className="overflow-hidden">
                {declinedLoading ? (
                  <div className="p-4 space-y-2">
                    {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
                  </div>
                ) : declinedClients.length === 0 ? (
                  <div className="text-center py-12">
                    <XCircle className="h-12 w-12 mx-auto mb-3 text-muted-foreground/50" />
                    <p className="text-muted-foreground">لا يوجد عملاء رفضوا التجديد في هذا الشهر</p>
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead className="text-right">العميل</TableHead>
                        <TableHead className="text-right">الهاتف</TableHead>
                        <TableHead className="text-right">سبب الرفض</TableHead>
                        <TableHead className="text-right">تاريخ التحديث</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {declinedClients.map(item => {
                        const client = item.clients as any;
                        return (
                          <TableRow key={item.id}>
                            <TableCell>
                              <div>
                                <p className="font-medium">{client?.full_name || '-'}</p>
                                {client?.file_number && (
                                  <p className="text-xs text-muted-foreground">{client.file_number}</p>
                                )}
                              </div>
                            </TableCell>
                            <TableCell onClick={(e) => e.stopPropagation()}>
                              <ClickablePhone phone={client?.phone_number} />
                            </TableCell>
                            <TableCell>
                              <p className="text-sm text-destructive">{item.decline_reason || '-'}</p>
                            </TableCell>
                            <TableCell className="text-sm font-mono">
                              {item.updated_at ? new Date(item.updated_at).toLocaleDateString('en-GB') : '-'}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </Card>
            )}

            {/* Renewed Sub-tab */}
            {renewalSubTab === 'renewed' && (
              <div className="space-y-4">
              {/* Filters */}
              <Card className="p-4">
                <div className="flex flex-wrap gap-3">
                  <ArabicMonthPicker
                    value={renewedMonth}
                    onChange={(val) => { setRenewedMonth(val); setRenewedPage(0); }}
                    className="w-[160px]"
                  />
                  <Select value={renewedPolicyTypeFilter} onValueChange={(v) => { setRenewedPolicyTypeFilter(v); setRenewedPage(0); }}>
                    <SelectTrigger className="w-[140px]">
                      <SelectValue placeholder="النوع" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">كل الأنواع</SelectItem>
                      {Object.entries(policyTypeFilterLabels).map(([k, v]) => (
                        <SelectItem key={k} value={k}>{v}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select value={renewedCreatedByFilter} onValueChange={(v) => { setRenewedCreatedByFilter(v); setRenewedPage(0); }}>
                    <SelectTrigger className="w-[160px]">
                      <SelectValue placeholder="أنشأه" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">كل المستخدمين</SelectItem>
                      {users.map(u => (
                        <SelectItem key={u.id} value={u.id}>{u.display_name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="بحث..."
                      value={renewedSearch}
                      onChange={(e) => { setRenewedSearch(e.target.value); setRenewedPage(0); }}
                      className="pr-10"
                    />
                  </div>
                </div>
              </Card>

              <Card className="overflow-hidden">
                {renewedLoading ? (
                  <div className="p-4 space-y-2">
                    {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
                  </div>
                ) : renewedClients.length === 0 ? (
                  <div className="text-center py-12">
                    <CheckCircle className="h-12 w-12 mx-auto mb-3 text-muted-foreground/50" />
                    <p className="text-muted-foreground">لا يوجد عملاء قاموا بالتجديد في هذه الفترة</p>
                  </div>
                ) : (
                  <>
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-muted/50">
                          <TableHead className="w-10"></TableHead>
                          <TableHead className="text-right">العميل</TableHead>
                          <TableHead className="text-right">الهاتف</TableHead>
                          <TableHead className="text-right">الوثائق القديمة</TableHead>
                          <TableHead className="text-right">انتهت بتاريخ</TableHead>
                          <TableHead className="text-right">السعر القديم</TableHead>
                          <TableHead className="text-right">الوثائق الجديدة</TableHead>
                          <TableHead className="text-right">بدأت بتاريخ</TableHead>
                          <TableHead className="text-right">السعر الجديد</TableHead>
                          <TableHead className="text-right">التجديد بواسطة</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {renewedClients.map(client => (
                          <TableRow key={client.client_id} className="hover:bg-muted/30">
                            <TableCell className="w-10"></TableCell>
                            <TableCell>
                              <button
                                onClick={() => navigate(`/clients/${client.client_id}`, {
                                  state: { from: '/reports/policies', tab: 'renewals' }
                                })}
                                className="font-medium hover:text-primary hover:underline transition-colors text-right"
                              >
                                {client.client_name}
                              </button>
                              {client.client_file_number && (
                                <p className="text-xs text-muted-foreground">{client.client_file_number}</p>
                              )}
                              {client.has_package && (
                                <Badge variant="default" className="text-xs gap-1 mt-1 bg-primary">
                                  <Package className="h-3 w-3" />
                                  باقة
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <ClickablePhone phone={client.client_phone} />
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="font-bold">
                                {client.policies_count} وثيقة
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono">{formatDate(client.earliest_end_date)}</TableCell>
                            <TableCell className="font-bold text-muted-foreground">₪{client.total_insurance_price.toLocaleString()}</TableCell>
                            <TableCell>
                              <Badge variant="default" className="font-bold bg-green-600">
                                {client.new_policies_count} وثيقة
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono text-green-600">{formatDate(client.new_start_date)}</TableCell>
                            <TableCell className="font-bold text-green-600">₪{client.new_total_price.toLocaleString()}</TableCell>
                            <TableCell>
                              {client.renewed_by_name ? (
                                <span className="text-sm">{client.renewed_by_name}</span>
                              ) : (
                                <span className="text-muted-foreground text-sm">—</span>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>

                    {/* Pagination */}
                    <div className="flex items-center justify-between p-4 border-t">
                      <p className="text-sm text-muted-foreground">
                        إجمالي: {renewedTotalRows} عميل تم تجديد وثائقهم
                      </p>
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" onClick={() => setRenewedPage(p => Math.max(0, p - 1))} disabled={renewedPage === 0}>
                          <ChevronRight className="h-4 w-4" />
                        </Button>
                        <span className="text-sm">{renewedPage + 1} / {renewedTotalPages || 1}</span>
                        <Button variant="outline" size="sm" onClick={() => setRenewedPage(p => p + 1)} disabled={renewedPage >= renewedTotalPages - 1}>
                          <ChevronLeft className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </>
                )}
              </Card>
              </div>
            )}
          </TabsContent>

          {/* Renewed Clients Tab (kept for backward compatibility) */}
          <TabsContent value="renewed" className="space-y-4 mt-6">
            {/* Filters */}
            <Card className="p-4">
              <div className="flex flex-wrap gap-3">
                <ArabicMonthPicker
                  value={renewedMonth}
                  onChange={(val) => { setRenewedMonth(val); setRenewedPage(0); }}
                  className="w-[160px]"
                />

                <Select value={renewedPolicyTypeFilter} onValueChange={(v) => { setRenewedPolicyTypeFilter(v); setRenewedPage(0); }}>
                  <SelectTrigger className="w-[140px]">
                    <SelectValue placeholder="النوع" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">كل الأنواع</SelectItem>
                    {Object.entries(policyTypeFilterLabels).map(([k, v]) => (
                      <SelectItem key={k} value={k}>{v}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={renewedCreatedByFilter} onValueChange={(v) => { setRenewedCreatedByFilter(v); setRenewedPage(0); }}>
                  <SelectTrigger className="w-[160px]">
                    <SelectValue placeholder="أنشأه" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">كل المستخدمين</SelectItem>
                    {users.map(u => (
                      <SelectItem key={u.id} value={u.id}>{u.display_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <div className="relative flex-1 min-w-[200px]">
                  <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="بحث..."
                    value={renewedSearch}
                    onChange={(e) => { setRenewedSearch(e.target.value); setRenewedPage(0); }}
                    className="pr-10"
                  />
                </div>
              </div>
            </Card>

            {/* Table */}
            <Card className="overflow-hidden">
              {renewedLoading ? (
                <div className="p-4 space-y-2">
                  {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
                </div>
              ) : renewedClients.length === 0 ? (
                <div className="text-center py-12">
                  <CheckCircle className="h-12 w-12 mx-auto mb-3 text-muted-foreground/50" />
                  <p className="text-muted-foreground">لا يوجد عملاء قاموا بالتجديد في هذه الفترة</p>
                </div>
              ) : (
                <>
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead className="w-10"></TableHead>
                        <TableHead className="text-right">العميل</TableHead>
                        <TableHead className="text-right">الهاتف</TableHead>
                        <TableHead className="text-right">الوثائق القديمة</TableHead>
                        <TableHead className="text-right">انتهت بتاريخ</TableHead>
                        <TableHead className="text-right">السعر القديم</TableHead>
                        <TableHead className="text-right">الوثائق الجديدة</TableHead>
                        <TableHead className="text-right">بدأت بتاريخ</TableHead>
                        <TableHead className="text-right">السعر الجديد</TableHead>
                        <TableHead className="text-right">التجديد بواسطة</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {renewedClients.map(client => (
                        <React.Fragment key={client.client_id}>
                          <TableRow 
                            className={cn(
                              "hover:bg-muted/30 cursor-pointer",
                              expandedRenewedClientId === client.client_id && "bg-muted/40"
                            )}
                            onClick={() => setExpandedRenewedClientId(
                              expandedRenewedClientId === client.client_id ? null : client.client_id
                            )}
                          >
                            <TableCell className="w-10">
                              <ChevronDown 
                                className={cn(
                                  "h-4 w-4 text-muted-foreground transition-transform",
                                  expandedRenewedClientId === client.client_id && "rotate-180"
                                )} 
                              />
                            </TableCell>
                            <TableCell onClick={(e) => e.stopPropagation()}>
                              <div>
                                <button
                                  onClick={() => navigate(`/clients/${client.client_id}`, { 
                                    state: { from: '/reports/policies', tab: 'renewed' }
                                  })}
                                  className="font-medium hover:text-primary hover:underline transition-colors text-right"
                                >
                                  {client.client_name}
                                </button>
                                {client.client_file_number && (
                                  <p className="text-xs text-muted-foreground">{client.client_file_number}</p>
                                )}
                                {client.has_package && (
                                  <Badge variant="default" className="text-xs gap-1 mt-1 bg-primary">
                                    <Package className="h-3 w-3" />
                                    باقة
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell onClick={(e) => e.stopPropagation()}>
                              <ClickablePhone phone={client.client_phone} />
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="font-bold">
                                {client.policies_count} وثيقة
                              </Badge>
                              <div className="flex flex-wrap gap-1 mt-1">
                                {(client.policy_types || []).map(type => (
                                  <span key={type} className="text-[10px] text-muted-foreground">
                                    {policyTypeLabels[type] || type}
                                  </span>
                                ))}
                              </div>
                            </TableCell>
                            <TableCell className="font-mono">{formatDate(client.earliest_end_date)}</TableCell>
                            <TableCell className="font-bold text-muted-foreground">₪{client.total_insurance_price.toLocaleString()}</TableCell>
                            <TableCell>
                              <Badge variant="default" className="font-bold bg-green-600">
                                {client.new_policies_count} وثيقة
                              </Badge>
                              <div className="flex flex-wrap gap-1 mt-1">
                                {(client.new_policy_types || []).map(type => (
                                  <span key={type} className="text-[10px] text-green-600">
                                    {policyTypeLabels[type] || type}
                                  </span>
                                ))}
                              </div>
                            </TableCell>
                            <TableCell className="font-mono text-green-600">{formatDate(client.new_start_date)}</TableCell>
                            <TableCell className="font-bold text-green-600">₪{client.new_total_price.toLocaleString()}</TableCell>
                            <TableCell>
                              {client.renewed_by_name ? (
                                <div className="flex items-center gap-2">
                                  <div className="h-6 w-6 rounded-full bg-primary/10 flex items-center justify-center">
                                    <span className="text-xs font-medium text-primary">
                                      {client.renewed_by_name.charAt(0)}
                                    </span>
                                  </div>
                                  <span className="text-sm">{client.renewed_by_name}</span>
                                </div>
                              ) : (
                                <span className="text-muted-foreground text-sm">—</span>
                              )}
                            </TableCell>
                          </TableRow>
                          
                          {/* Expanded Details Row */}
                          {expandedRenewedClientId === client.client_id && (
                            <TableRow key={`${client.client_id}-details`} className="bg-muted/20">
                              <TableCell colSpan={10} className="p-0">
                                <div className="px-6 py-4 border-t border-dashed">
                                  <div className="grid grid-cols-2 gap-6">
                                    {/* Old Policies */}
                                    <div>
                                      <div className="flex items-center gap-2 mb-3">
                                        <XCircle className="h-4 w-4 text-muted-foreground" />
                                        <span className="font-medium text-sm">الوثائق المنتهية</span>
                                        <Badge variant="outline" className="text-xs">
                                          {client.policies_count} وثيقة
                                        </Badge>
                                      </div>
                                      <div className="space-y-2">
                                        {(client.policy_types || []).map((type, idx) => (
                                          <div key={idx} className="flex items-center gap-2 p-2 rounded bg-background border text-sm">
                                            <Badge variant="secondary" className="text-xs">
                                              {policyTypeLabels[type] || type}
                                            </Badge>
                                            <span className="text-muted-foreground">انتهت: {formatDate(client.earliest_end_date)}</span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                    
                                    {/* New Policies */}
                                    <div>
                                      <div className="flex items-center gap-2 mb-3">
                                        <CheckCircle className="h-4 w-4 text-green-600" />
                                        <span className="font-medium text-sm text-green-600">الوثائق الجديدة</span>
                                        <Badge variant="default" className="text-xs bg-green-600">
                                          {client.new_policies_count} وثيقة
                                        </Badge>
                                      </div>
                                      <div className="space-y-2">
                                        {(client.new_policy_types || []).map((type, idx) => (
                                          <div key={idx} className="flex items-center gap-2 p-2 rounded bg-green-50 border border-green-200 text-sm">
                                            <Badge className="text-xs bg-green-600">
                                              {policyTypeLabels[type] || type}
                                            </Badge>
                                            <span className="text-green-700">بدأت: {formatDate(client.new_start_date)}</span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </React.Fragment>
                      ))}
                    </TableBody>
                  </Table>

                  {/* Pagination */}
                  <div className="flex items-center justify-between p-4 border-t">
                    <p className="text-sm text-muted-foreground">
                      إجمالي: {renewedTotalRows} عميل تم تجديد وثائقهم
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setRenewedPage(p => Math.max(0, p - 1))}
                        disabled={renewedPage === 0}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                      <span className="text-sm">
                        {renewedPage + 1} / {renewedTotalPages || 1}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setRenewedPage(p => p + 1)}
                        disabled={renewedPage >= renewedTotalPages - 1}
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      {/* Update Status Dialog */}
      <Dialog open={updateStatusOpen} onOpenChange={setUpdateStatusOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>تحديث حالة التجديد</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <p className="text-sm text-muted-foreground mb-2">العميل: {selectedRenewalClient?.client_name}</p>
              <p className="text-sm text-muted-foreground">عدد الوثائق: {selectedRenewalClient?.policies_count} وثيقة</p>
              <p className="text-xs text-muted-foreground mt-1">
                سيتم تطبيق الحالة على جميع وثائق هذا العميل
              </p>
            </div>
            <Select value={newStatus} onValueChange={setNewStatus}>
              <SelectTrigger>
                <SelectValue placeholder="اختر الحالة" />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(renewalStatusLabels).map(([k, v]) => (
                  <SelectItem key={k} value={k}>{v}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Textarea
              placeholder="ملاحظات..."
              value={statusNotes}
              onChange={(e) => setStatusNotes(e.target.value)}
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUpdateStatusOpen(false)}>إلغاء</Button>
            <Button onClick={handleUpdateStatus} disabled={updatingStatus || !newStatus}>
              {updatingStatus && <Loader2 className="h-4 w-4 animate-spin ml-2" />}
              حفظ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Policy Wizard for Renewal */}
      <PolicyWizard
        open={wizardOpen}
        onOpenChange={(open) => {
          setWizardOpen(open);
          if (!open) {
            setRenewalData(null);
          }
        }}
        onSaved={() => {
          setWizardOpen(false);
          setRenewalData(null);
          toast.success('تم تجديد الوثيقة بنجاح');
          // Refresh data - client will move to "Renewed" automatically via DB trigger
          setClientPolicies({});
          setExpandedClientId(null);
          fetchRenewals();
        }}
        renewalData={renewalData ?? undefined}
      />

      {/* Renewal Assistant */}
      <RenewalAssistant
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        month={renewalsMonth}
        onActionComplete={(action) => {
          fetchRenewals();
          if (renewalSubTab === 'declined') fetchDeclinedClients();
          if (action === 'renewed') {
            setRenewalSubTab('renewed');
            fetchRenewedClients();
          }
        }}
      />
    </MainLayout>
  );
}
