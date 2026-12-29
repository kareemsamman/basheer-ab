import { useState, useEffect, useCallback, useMemo } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useBranches } from "@/hooks/useBranches";
import { supabase } from "@/integrations/supabase/client";
import { digitsOnly, isValidIsraeliId, isValidPhoneNumber10, hasRequiredClientPhone } from "@/lib/validation";
import { isCivilLiabilityCarType } from "@/lib/insuranceTypes";
import { calculatePolicyEndDate, calculateRenewalPolicyDates, policyPeriodError, todayDate } from "@/lib/policyDates";
import type {
  InsuranceCategory,
  Client,
  CarRecord,
  Company,
  Broker,
  RoadService,
  AccidentFeeService,
  PackageAddon,
  PaymentLine,
  ValidationErrors,
  NewClientForm,
  NewCarForm,
  PolicyForm,
  WizardStep,
  PricingBreakdown,
  RenewalData,
} from "./types";
import { User, Car, FileText, CreditCard, Building2 } from "lucide-react";
import type { ClientChild, NewChildForm } from "@/types/clientChildren";

const DRAFT_KEY = "abcrm:policyWizardDraft:v3";

// The package add-on slots, all off. A function so every reset gets fresh objects (saving tags them).
const emptyPackageAddons = (): PackageAddon[] => [
  { type: "elzami", enabled: false, company_id: "", insurance_price: "", elzami_commission: 0, start_date: "", end_date: "" },
  { type: "third_full", enabled: false, company_id: "", insurance_price: "", policy_type_child: "THIRD", broker_buy_price: "", start_date: "", end_date: "" },
  { type: "road_service", enabled: false, road_service_id: "", company_id: "", insurance_price: "", start_date: "", end_date: "" },
  { type: "accident_fee_exemption", enabled: false, accident_fee_service_id: "", company_id: "", insurance_price: "", start_date: "", end_date: "" },
  { type: "civil_liability", enabled: false, company_id: "", insurance_price: "", company_cost: "", start_date: "", end_date: "" },
];

interface UsePolicyWizardStateProps {
  open: boolean;
  defaultBrokerId?: string;
  defaultBrokerDirection?: 'from_broker' | 'to_broker';
  preselectedClientId?: string;
  renewalData?: RenewalData;
}

export function usePolicyWizardState({ open, defaultBrokerId, defaultBrokerDirection, preselectedClientId, renewalData }: UsePolicyWizardStateProps) {
  const { user, isAdmin, branchId: userBranchId } = useAuth();
  const { branches } = useBranches();
  const initialBrokerDirection = defaultBrokerDirection || "";

  // Core wizard state
  const [currentStep, setCurrentStep] = useState(1);
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [saving, setSaving] = useState(false);

  // Branch - default to Beit Hanina for admin
  const BEIT_HANINA_ID = "146727e4-170a-4f65-b3f8-679a9beb3016";
  const [selectedBranchId, setSelectedBranchId] = useState<string>(() => {
    // Default to Beit Hanina for admin if it exists in branches
    return isAdmin ? BEIT_HANINA_ID : "";
  });
  const effectiveBranchId = isAdmin ? selectedBranchId : userBranchId;

  // Insurance Category
  const [categories, setCategories] = useState<InsuranceCategory[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<InsuranceCategory | null>(null);
  const isLightMode = selectedCategory?.mode === "LIGHT";

  // Client
  const [clientSearch, setClientSearch] = useState("");
  const [clients, setClients] = useState<Client[]>([]);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [createNewClient, setCreateNewClient] = useState(false);
  const [newClient, setNewClient] = useState<NewClientForm>({
    full_name: "",
    id_number: "",
    phone_number: "",
    phone_number_2: "",
    birth_date: "",
    under24_type: "none",
    under24_driver_name: "",
    under24_driver_id: "",
    notes: "",
  });
  const [loadingClients, setLoadingClients] = useState(false);
  const [checkingDuplicate, setCheckingDuplicate] = useState(false);

  // Reset state when wizard closes
  useEffect(() => {
    if (!open) {
      setSelectedClient(null);
      setCreateNewClient(false);
      setClientSearch("");
      setClients([]);
    }
  }, [open]);

  // The wizard stays mounted between sessions: start every one with fresh dates, not those of an
  // abandoned policy or renewal, or of the day the page was loaded (a renewal then sets its own)
  useEffect(() => {
    if (!open) return;
    setPolicy(prev => ({ ...prev, start_date: todayDate(), end_date: getInitialEndDate(), issue_date: todayDate() }));
    setPackageAddons(prev => prev.map(addon => ({ ...addon, start_date: "", end_date: "" })));
  }, [open]);

  // Auto-select preselected client
  useEffect(() => {
    if (!preselectedClientId || !open) return;
    let cancelled = false;

    const fetchPreselectedClient = async () => {
      setLoadingClients(true);
      const { data, error } = await supabase
        .from('clients')
        .select('id, full_name, id_number, file_number, phone_number, less_than_24, under24_type, under24_driver_name, under24_driver_id, broker_id, accident_notes')
        .eq('id', preselectedClientId)
        .single();
      
      if (cancelled) return;
      setLoadingClients(false);
      if (!error && data) {
        setSelectedClient(data as Client);
        setCreateNewClient(false);
      }
    };

    fetchPreselectedClient();
    return () => { cancelled = true; };
  }, [preselectedClientId, open]);

  // Track if renewal data has been processed (to avoid re-processing)
  const [renewalProcessed, setRenewalProcessed] = useState(false);

  // Process renewal data to pre-populate the form
  useEffect(() => {
    if (!renewalData || !open || renewalProcessed) return;
    
    const processRenewalData = async () => {
      try {
        // 1. Fetch and select client
        const { data: clientData } = await supabase
          .from('clients')
          .select('id, full_name, id_number, file_number, phone_number, less_than_24, under24_type, under24_driver_name, under24_driver_id, broker_id')
          .eq('id', renewalData.clientId)
          .single();
        
        if (clientData) {
          setSelectedClient(clientData as Client);
          setCreateNewClient(false);
        }

        // 2. Fetch category by slug
        const { data: categoryData } = await supabase
          .from('insurance_categories')
          .select('*')
          .eq('slug', renewalData.categorySlug)
          .eq('is_active', true)
          .single();
        
        if (categoryData) {
          setSelectedCategory({
            ...categoryData,
            mode: categoryData.mode as 'FULL' | 'LIGHT',
          });
        }

        // 3. Fetch and select car (if exists)
        if (renewalData.carId) {
          const { data: carData } = await supabase
            .from('cars')
            .select('*')
            .eq('id', renewalData.carId)
            .single();
          
          if (carData) {
            setSelectedCar(carData as CarRecord);
            setCreateNewCar(false);
          }
        }

        // 4. Calculate new dates: start = original end_date + 1 day, end = start + 1 year - 1 day
        let newStartDate = todayDate();
        let newEndDate = getInitialEndDate();
        
        if (renewalData.originalEndDate) {
          const renewalDates = calculateRenewalPolicyDates(renewalData.originalEndDate);
          if (renewalDates.startDate) {
            newStartDate = renewalDates.startDate;
            newEndDate = renewalDates.endDate;
          }
        }

        // 5. Set policy form
        setPolicy(prev => ({
          ...prev,
          policy_type_parent: renewalData.policyTypeParent,
          policy_type_child: renewalData.policyTypeChild || '',
          company_id: renewalData.companyId,
          insurance_price: String(renewalData.insurancePrice),
          broker_buy_price: renewalData.brokerBuyPrice ? String(renewalData.brokerBuyPrice) : '',
          company_cost: renewalData.companyCost != null ? String(renewalData.companyCost) : '',
          start_date: newStartDate,
          end_date: newEndDate,
          notes: renewalData.notes || '',
        }));

        // 6. Set package mode and addons if exists
        // (packages exist only under an ELZAMI / THIRD_FULL main - a hidden package must not be saved)
        const mainCanHavePackage = renewalData.policyTypeParent === 'ELZAMI' || renewalData.policyTypeParent === 'THIRD_FULL';
        if (mainCanHavePackage && renewalData.packageAddons && renewalData.packageAddons.length > 0) {
          setPackageMode(true);
          
          // Build package addons from renewal data
          const newAddons: PackageAddon[] = emptyPackageAddons();

          renewalData.packageAddons.forEach(addon => {
            // The add-on of the main's own type is hidden in the package builder; keep the first of each type
            if (addon.type === renewalData.policyTypeParent.toLowerCase()) return;
            const idx = newAddons.findIndex(a => a.type === addon.type && !a.enabled);
            if (idx !== -1) {
              const addonDates = calculateRenewalPolicyDates(addon.originalEndDate || '');
              newAddons[idx] = {
                ...newAddons[idx],
                enabled: true,
                company_id: addon.companyId,
                insurance_price: String(addon.insurancePrice),
                road_service_id: addon.roadServiceId,
                accident_fee_service_id: addon.accidentFeeServiceId,
                policy_type_child: addon.policyTypeChild as '' | 'THIRD' | 'FULL' || '',
                broker_buy_price: addon.brokerBuyPrice ? String(addon.brokerBuyPrice) : '',
                company_cost: addon.companyCost != null ? String(addon.companyCost) : '',
                // Each component continues from its own end date, not from the main policy's
                start_date: addonDates.startDate || newStartDate,
                end_date: addonDates.endDate || newEndDate,
              };
            }
          });
          
          setPackageAddons(newAddons);
        } else {
          // The wizard stays mounted between sessions: drop a package left over from an unsaved one
          setPackageMode(false);
          setPackageAddons(emptyPackageAddons());
        }

        // 7. Set selected children IDs
        if (renewalData.childrenIds && renewalData.childrenIds.length > 0) {
          setSelectedChildIds(renewalData.childrenIds);
          
          // Fetch children data
          const { data: childrenData } = await supabase
            .from('client_children')
            .select('*')
            .in('id', renewalData.childrenIds);
          
          if (childrenData) {
            setClientChildren(childrenData as ClientChild[]);
          }
        }

        // Mark as processed
        setRenewalProcessed(true);
        
        // Move to step 3 (policy details) since client/car are pre-selected
        // Actually, let's stay on step 1 to allow review
        // but make sure steps are unlocked
      } catch (error) {
        console.error('Error processing renewal data:', error);
      }
    };

    processRenewalData();
  }, [renewalData, open, renewalProcessed]);

  // Reset renewalProcessed when dialog closes
  useEffect(() => {
    if (!open) {
      setRenewalProcessed(false);
    }
  }, [open]);

  const [clientCars, setClientCars] = useState<CarRecord[]>([]);
  const [selectedCar, setSelectedCar] = useState<CarRecord | null>(null);
  const [createNewCar, setCreateNewCar] = useState(false);
  const [newCar, setNewCar] = useState<NewCarForm>({
    car_number: "",
    manufacturer_name: "",
    model: "",
    year: "",
    color: "",
    car_type: "car",
    car_value: "",
    license_expiry: "",
  });
  const [existingCar, setExistingCar] = useState<CarRecord | null>(null);
  const [carConflict, setCarConflict] = useState<string | null>(null);
  const [loadingCars, setLoadingCars] = useState(false);
  const [fetchingCarData, setFetchingCarData] = useState(false);
  const [carDataFetched, setCarDataFetched] = useState(false);

  // Policy
  const getInitialEndDate = () => calculatePolicyEndDate(todayDate());

  const [companies, setCompanies] = useState<Company[]>([]);
  const [brokers, setBrokers] = useState<Broker[]>([]);
  const [policy, setPolicy] = useState<PolicyForm>({
    policy_type_parent: "",
    policy_type_child: "",
    company_id: "",
    start_date: todayDate(),
    end_date: getInitialEndDate(),
    issue_date: todayDate(),
    insurance_price: "",
    broker_buy_price: "",
    full_car_value: "",
    office_commission: "0",
    company_cost: "",
    cancelled: false,
    transferred: false,
    notes: "",
    road_service_id: "",
    accident_fee_service_id: "",
  });
  const [policyBrokerId, setPolicyBrokerId] = useState<string>(defaultBrokerId || "");
  const [brokerDirection, setBrokerDirection] = useState<"from_broker" | "to_broker" | "">(initialBrokerDirection);
  const [loadingCompanies, setLoadingCompanies] = useState(false);

  // Road Services & Accident Fees
  const [roadServices, setRoadServices] = useState<RoadService[]>([]);
  const [accidentFeeServices, setAccidentFeeServices] = useState<AccidentFeeService[]>([]);

  // Package mode
  const [packageMode, setPackageMode] = useState(false);
  const [packageAddons, setPackageAddons] = useState<PackageAddon[]>(emptyPackageAddons);
  const [packageRoadServices, setPackageRoadServices] = useState<RoadService[]>([]);
  const [packageRoadServiceCompanies, setPackageRoadServiceCompanies] = useState<Company[]>([]);
  const [packageAccidentCompanies, setPackageAccidentCompanies] = useState<Company[]>([]);
  const [packageAccidentFeeServices, setPackageAccidentFeeServices] = useState<AccidentFeeService[]>([]);
  const [packageElzamiCompanies, setPackageElzamiCompanies] = useState<Company[]>([]);
  const [packageThirdFullCompanies, setPackageThirdFullCompanies] = useState<Company[]>([]);
  const [packageCivilLiabilityCompanies, setPackageCivilLiabilityCompanies] = useState<Company[]>([]);

  // Payments
  const [payments, setPayments] = useState<PaymentLine[]>([]);

  // Files
  const [insuranceFiles, setInsuranceFiles] = useState<File[]>([]);
  const [crmFiles, setCrmFiles] = useState<File[]>([]);

  // Children / Additional Drivers (Phase 3)
  const [clientChildren, setClientChildren] = useState<ClientChild[]>([]);
  const [selectedChildIds, setSelectedChildIds] = useState<string[]>([]);
  const [newChildren, setNewChildren] = useState<NewChildForm[]>([]);

  // Pricing calculation - updated to support ELZAMI and THIRD_FULL in package
  const pricing: PricingBreakdown = useMemo(() => {
    const basePrice = parseFloat(policy.insurance_price) || 0;
    
    // ELZAMI addon
    const elzamiAddon = packageAddons.find(a => a.type === 'elzami');
    const elzamiPrice = packageMode && elzamiAddon?.enabled ? parseFloat(elzamiAddon.insurance_price) || 0 : 0;
    
    // THIRD_FULL addon (when ELZAMI is main)
    const thirdFullAddon = packageAddons.find(a => a.type === 'third_full');
    const thirdFullPrice = packageMode && thirdFullAddon?.enabled ? parseFloat(thirdFullAddon.insurance_price) || 0 : 0;
    
    // Road service addon
    const roadAddon = packageAddons.find(a => a.type === 'road_service');
    const roadServicePrice = packageMode && roadAddon?.enabled ? parseFloat(roadAddon.insurance_price) || 0 : 0;
    
    // Accident fee addon
    const accidentAddon = packageAddons.find(a => a.type === 'accident_fee_exemption');
    const accidentFeePrice = packageMode && accidentAddon?.enabled ? parseFloat(accidentAddon.insurance_price) || 0 : 0;

    // Civil liability addon
    const civilAddon = packageAddons.find(a => a.type === 'civil_liability');
    const civilLiabilityPrice = packageMode && civilAddon?.enabled ? parseFloat(civilAddon.insurance_price) || 0 : 0;

    // Office commission - from main policy (if ELZAMI) or from ELZAMI addon
    const mainIsElzami = policy.policy_type_parent === 'ELZAMI';
    const mainCommission = mainIsElzami ? parseFloat(policy.office_commission) || 0 : 0;
    const addonCommission = packageMode && elzamiAddon?.enabled ? parseFloat(elzamiAddon.office_commission || '0') || 0 : 0;
    const officeCommission = mainCommission + addonCommission;
    
    const totalPrice = basePrice + elzamiPrice + thirdFullPrice + roadServicePrice + accidentFeePrice + civilLiabilityPrice;
    
    // If main policy is ELZAMI, its price doesn't go to client wallet
    // If ELZAMI is an addon, addon price doesn't go to client wallet
    // But office commission ALWAYS goes to client wallet/debt
    const elzamiTotal = mainIsElzami ? basePrice : elzamiPrice;
    const payablePrice = totalPrice - elzamiTotal + officeCommission;
    
    return {
      basePrice,
      elzamiPrice,
      thirdFullPrice,
      roadServicePrice,
      accidentFeePrice,
      civilLiabilityPrice,
      officeCommission,
      totalPrice,
      payablePrice,
    };
  }, [policy.insurance_price, policy.policy_type_parent, policy.office_commission, packageMode, packageAddons]);

  // Payment validation
  const totalPaidPayments = payments.filter((p) => !p.refused && !p.locked && p.source !== 'system').reduce((sum, p) => sum + (p.amount || 0), 0);
  const displayTotal = pricing.payablePrice;
  const remainingToPay = displayTotal - totalPaidPayments;
  const paymentsExceedPrice = totalPaidPayments > displayTotal && displayTotal > 0;

  // Civil liability is offered for cargo and bus cars only, and its company share is entered by hand
  const currentCarType = createNewCar ? newCar.car_type : (selectedCar?.car_type || existingCar?.car_type || null);
  const isFilledAmount = (value?: string) => !!value && value.trim() !== '' && parseFloat(value) >= 0;

  // Steps configuration with validation
  const steps: WizardStep[] = useMemo(() => {
    const step1Valid = !!(selectedClient || (createNewClient && newClient.full_name.trim() && digitsOnly(newClient.id_number).length === 9));
    const step2Valid = isLightMode ? true : !!(selectedCar || existingCar || (createNewCar && newCar.car_number && !carConflict));
    
    // Package addons validation - find by type instead of index
    const elzamiAddon = packageAddons.find(a => a.type === 'elzami');
    const thirdFullAddon = packageAddons.find(a => a.type === 'third_full');
    const roadServiceAddon = packageAddons.find(a => a.type === 'road_service');
    const accidentFeeAddon = packageAddons.find(a => a.type === 'accident_fee_exemption');
    
    const elzamiAddonValid = !packageMode || !elzamiAddon?.enabled || 
      (elzamiAddon.company_id && parseFloat(elzamiAddon.insurance_price) > 0);
    const thirdFullAddonValid = !packageMode || !thirdFullAddon?.enabled ||
      (thirdFullAddon.company_id && thirdFullAddon.policy_type_child && parseFloat(thirdFullAddon.insurance_price) > 0 &&
       (thirdFullAddon.policy_type_child !== 'FULL' || !!(thirdFullAddon.car_value && parseFloat(thirdFullAddon.car_value) > 0) || !!(selectedCar?.car_value && selectedCar.car_value > 0)));
    const roadServiceAddonValid = !packageMode || !roadServiceAddon?.enabled || 
      (roadServiceAddon.road_service_id && roadServiceAddon.company_id && parseFloat(roadServiceAddon.insurance_price) > 0);
    const accidentFeeAddonValid = !packageMode || !accidentFeeAddon?.enabled ||
      (accidentFeeAddon.accident_fee_service_id && accidentFeeAddon.company_id && parseFloat(accidentFeeAddon.insurance_price) > 0);

    const civilCarAllowed = isCivilLiabilityCarType(currentCarType);
    const civilAddon = packageAddons.find(a => a.type === 'civil_liability');
    const civilAddonValid = !packageMode || !civilAddon?.enabled ||
      (civilCarAllowed && civilAddon.company_id && parseFloat(civilAddon.insurance_price) > 0 && isFilledAmount(civilAddon.company_cost));
    // Broker-linked company: the broker's price is the company share
    const mainCompanyHasBroker = !!companies.find(c => c.id === policy.company_id)?.broker_id;
    const civilMainValid = policy.policy_type_parent !== 'CIVIL_LIABILITY' ||
      (civilCarAllowed && (mainCompanyHasBroker ? isFilledAmount(policy.broker_buy_price) : isFilledAmount(policy.company_cost)));

    // FULL insurance requires car value to be entered
    const fullInsuranceCarValueValid = 
      policy.policy_type_parent !== 'THIRD_FULL' || 
      policy.policy_type_child !== 'FULL' ||
      !!(policy.full_car_value && parseFloat(policy.full_car_value) > 0);
    
    const step3Valid = !!(policy.company_id && policy.start_date && policy.end_date && policy.insurance_price && fullInsuranceCarValueValid && elzamiAddonValid && thirdFullAddonValid && roadServiceAddonValid && accidentFeeAddonValid && civilAddonValid && civilMainValid);
    const step4Valid = !paymentsExceedPrice;

    if (isLightMode) {
      return [
        { id: 1, key: "branch_type_client", title: "النوع والعميل", icon: Building2, isUnlocked: true, isValid: step1Valid && !!selectedCategory },
        { id: 2, key: "policy", title: "الوثيقة", icon: FileText, isUnlocked: step1Valid && !!selectedCategory, isValid: step3Valid },
        { id: 3, key: "payments", title: "الدفعات", icon: CreditCard, isUnlocked: step1Valid && step3Valid, isValid: step4Valid },
      ];
    }

    return [
      { id: 1, key: "branch_type_client", title: "النوع والعميل", icon: Building2, isUnlocked: true, isValid: step1Valid && !!selectedCategory },
      { id: 2, key: "car", title: "السيارة", icon: Car, isUnlocked: step1Valid && !!selectedCategory, isValid: step2Valid },
      { id: 3, key: "policy", title: "الوثيقة", icon: FileText, isUnlocked: step1Valid && step2Valid, isValid: step3Valid },
      { id: 4, key: "payments", title: "الدفعات", icon: CreditCard, isUnlocked: step1Valid && step2Valid && step3Valid, isValid: step4Valid },
    ];
  }, [
    selectedClient, createNewClient, newClient, selectedCategory, isLightMode,
    selectedCar, existingCar, createNewCar, newCar, carConflict,
    policy, paymentsExceedPrice, packageMode, packageAddons, companies,
  ]);

  // Get current step index for the steps array
  const currentStepData = steps.find((s) => s.id === currentStep);

  // Reset functions
  const resetCarData = useCallback(() => {
    setSelectedCar(null);
    setCreateNewCar(false);
    setNewCar({
      car_number: "",
      manufacturer_name: "",
      model: "",
      year: "",
      color: "",
      car_type: "car",
      car_value: "",
      license_expiry: "",
    });
    setExistingCar(null);
    setCarConflict(null);
    setCarDataFetched(false);
  }, []);

  const resetPolicyData = useCallback(() => {
    setPolicy({
      policy_type_parent: selectedCategory?.mode === "FULL" ? selectedCategory.slug : "",
      policy_type_child: "",
      company_id: "",
      start_date: todayDate(),
      end_date: getInitialEndDate(),
      issue_date: todayDate(),
      insurance_price: "",
      broker_buy_price: "",
      full_car_value: "",
      office_commission: "0",
      company_cost: "",
      cancelled: false,
      transferred: false,
      notes: "",
      road_service_id: "",
      accident_fee_service_id: "",
    });
    setPolicyBrokerId(defaultBrokerId || "");
    setBrokerDirection("");
    setPackageMode(false);
    setPackageAddons(emptyPackageAddons());
  }, [selectedCategory, defaultBrokerId]);

  const resetPayments = useCallback(() => {
    setPayments([]);
  }, []);

  const resetChildren = useCallback(() => {
    setClientChildren([]);
    setSelectedChildIds([]);
    setNewChildren([]);
  }, []);

  const resetForm = useCallback(() => {
    setCurrentStep(1);
    setSelectedClient(null);
    setCreateNewClient(false);
    setNewClient({
      full_name: "",
      id_number: "",
      phone_number: "",
      phone_number_2: "",
      birth_date: "",
      under24_type: "none",
      under24_driver_name: "",
      under24_driver_id: "",
      notes: "",
    });
    resetCarData();
    resetPolicyData();
    resetPayments();
    resetChildren();
    setInsuranceFiles([]);
    setCrmFiles([]);
    setErrors({});
    setSelectedCategory(null);
  }, [resetCarData, resetPolicyData, resetPayments, resetChildren]);

  // Validation
  const validateStep = useCallback((stepId: number): boolean => {
    const newErrors: ValidationErrors = {};
    const step = steps.find((s) => s.id === stepId);
    if (!step) return false;

    switch (step.key) {
      case "branch_type_client":
        if (!selectedCategory) newErrors.category = "الرجاء اختيار نوع التأمين";
        if (!selectedClient && !createNewClient) {
          newErrors.client = "الرجاء اختيار عميل أو إنشاء عميل جديد";
        }
        if (selectedClient && !createNewClient && !hasRequiredClientPhone(selectedClient.phone_number)) {
          newErrors.client = "لا يمكن إنشاء بوليصة بدون رقم هاتف صحيح للعميل؛ أضف رقم هاتف من 10 أرقام في حساب العميل أولاً";
        }
        if (createNewClient) {
          if (!newClient.full_name.trim()) newErrors.full_name = "الاسم مطلوب";
          const id = digitsOnly(newClient.id_number);
          if (!id) newErrors.id_number = "رقم الهوية مطلوب";
          else if (id.length !== 9) newErrors.id_number = "رقم الهوية يجب أن يكون 9 أرقام";
          else if (!isValidIsraeliId(id)) newErrors.id_number = "رقم الهوية غير صحيح";
          const phone = digitsOnly(newClient.phone_number);
          if (!phone) newErrors.phone_number = "رقم الهاتف مطلوب";
          else if (!hasRequiredClientPhone(newClient.phone_number)) newErrors.phone_number = "رقم الهاتف يجب أن يكون 10 أرقام";
          const phone2 = digitsOnly(newClient.phone_number_2);
          if (phone2.length > 0 && !isValidPhoneNumber10(phone2)) {
            newErrors.phone_number_2 = "رقم الهاتف يجب أن يكون 10 أرقام";
          }
          if (newClient.under24_type === "additional_driver") {
            if (!newClient.under24_driver_name?.trim()) newErrors.under24_driver_name = "اسم السائق مطلوب";
            const driverId = digitsOnly(newClient.under24_driver_id);
            if (!driverId || driverId.length !== 9) newErrors.under24_driver_id = "رقم هوية السائق يجب أن يكون 9 أرقام";
            else if (!isValidIsraeliId(driverId)) newErrors.under24_driver_id = "رقم هوية السائق غير صحيح";
          }
        }
        break;

      case "car":
        if (!selectedCar && !existingCar && !createNewCar) {
          newErrors.car = "الرجاء اختيار سيارة أو إضافة سيارة جديدة";
        }
        if (createNewCar) {
          if (!newCar.car_number.trim()) newErrors.car_number = "رقم السيارة مطلوب";
          if (carConflict) newErrors.car_number = carConflict;
          if (!newCar.model?.trim()) newErrors.model = "الموديل مطلوب";
          if (!newCar.year?.trim()) newErrors.year = "سنة الصنع مطلوبة";
        }
        break;

      case "policy":
        if (!policy.company_id) newErrors.company_id = "شركة التأمين مطلوبة";
        if (!policy.start_date) newErrors.start_date = "تاريخ البداية مطلوب";
        else {
          const periodError = policyPeriodError(policy.start_date, policy.end_date);
          if (periodError) newErrors.end_date = periodError;
        }
        if (!policy.insurance_price) newErrors.insurance_price = "السعر مطلوب";
        else if (parseFloat(policy.insurance_price) <= 0) newErrors.insurance_price = "السعر يجب أن يكون أكبر من صفر";
        if (policy.policy_type_parent === "THIRD_FULL" && !policy.policy_type_child) {
          newErrors.policy_type_child = "النوع الفرعي مطلوب";
        }
        // Validate car value for FULL insurance
        if (policy.policy_type_parent === "THIRD_FULL" && policy.policy_type_child === "FULL") {
          const carValue = policy.full_car_value || 
                           selectedCar?.car_value?.toString() || 
                           (createNewCar ? newCar.car_value : existingCar?.car_value?.toString());
          if (!carValue || parseFloat(carValue) <= 0) {
            newErrors.full_car_value = "قيمة السيارة مطلوبة للتأمين الشامل";
          }
        }
        if (policy.policy_type_parent === "ROAD_SERVICE" && !policy.road_service_id) {
          newErrors.road_service_id = "الرجاء اختيار خدمة الطريق";
        }
        if (policy.policy_type_parent === "CIVIL_LIABILITY") {
          if (!isCivilLiabilityCarType(currentCarType)) {
            newErrors.policy_type_parent = "المسؤولية المدنية متاحة لسيارات الشحن والاوتوبس فقط";
          }
          // Broker-linked company: the broker's price is the company share
          const companyHasBroker = !!companies.find(c => c.id === policy.company_id)?.broker_id;
          if (policy.company_id && companyHasBroker && !isFilledAmount(policy.broker_buy_price)) {
            newErrors.broker_buy_price = "سعر الشراء من الوسيط مطلوب";
          } else if (policy.company_id && !companyHasBroker && !isFilledAmount(policy.company_cost)) {
            newErrors.company_cost = "المبلغ للشركة مطلوب";
          }
        }
        if (policyBrokerId && policyBrokerId !== "none" && !brokerDirection) {
          newErrors.broker_direction = "الرجاء اختيار نوع التعامل مع الوسيط";
        }
        if (packageMode) {
          for (const addon of packageAddons) {
            if (!addon.enabled) continue;
            const periodError = policyPeriodError(addon.start_date || policy.start_date, addon.end_date || policy.end_date);
            if (periodError) newErrors[`addon_${addon.type}_dates`] = periodError;
          }
        }
        // Package addons validation - find by type
        const elzamiAddon = packageAddons.find(a => a.type === 'elzami');
        const thirdFullAddon = packageAddons.find(a => a.type === 'third_full');
        const roadAddon = packageAddons.find(a => a.type === 'road_service');
        const accidentAddon = packageAddons.find(a => a.type === 'accident_fee_exemption');
        
        if (packageMode && elzamiAddon?.enabled) {
          if (!elzamiAddon.company_id) newErrors.addon_elzami_company = "الرجاء اختيار الشركة";
          if (!elzamiAddon.insurance_price || parseFloat(elzamiAddon.insurance_price) <= 0) {
            newErrors.addon_elzami_price = "السعر مطلوب";
          }
        }
        if (packageMode && thirdFullAddon?.enabled) {
          if (!thirdFullAddon.company_id) newErrors.addon_thirdfull_company = "الرجاء اختيار الشركة";
          if (!thirdFullAddon.policy_type_child) newErrors.addon_thirdfull_child = "الرجاء اختيار النوع الفرعي";
          if (!thirdFullAddon.insurance_price || parseFloat(thirdFullAddon.insurance_price) <= 0) {
            newErrors.addon_thirdfull_price = "السعر مطلوب";
          }
          // Validate car value for FULL insurance addon
          if (thirdFullAddon.policy_type_child === 'FULL') {
            const addonCarVal = thirdFullAddon.car_value || selectedCar?.car_value?.toString();
            if (!addonCarVal || parseFloat(addonCarVal) <= 0) {
              newErrors.addon_thirdfull_car_value = "قيمة السيارة مطلوبة للتأمين الشامل";
            }
          }
        }
        if (packageMode && roadAddon?.enabled) {
          if (!roadAddon.road_service_id) newErrors.addon_road_service = "الرجاء اختيار نوع الخدمة";
          if (!roadAddon.company_id) newErrors.addon_road_company = "الرجاء اختيار الشركة";
          if (!roadAddon.insurance_price || parseFloat(roadAddon.insurance_price) <= 0) {
            newErrors.addon_road_price = "السعر مطلوب";
          }
        }
        if (packageMode && accidentAddon?.enabled) {
          if (!accidentAddon.accident_fee_service_id) newErrors.addon_accident_service = "الرجاء اختيار نوع الخدمة";
          if (!accidentAddon.company_id) newErrors.addon_accident_company = "الرجاء اختيار الشركة";
          if (!accidentAddon.insurance_price || parseFloat(accidentAddon.insurance_price) <= 0) {
            newErrors.addon_accident_price = "السعر مطلوب";
          }
        }
        const civilAddon = packageAddons.find(a => a.type === 'civil_liability');
        if (packageMode && civilAddon?.enabled) {
          if (!isCivilLiabilityCarType(currentCarType)) {
            newErrors.addon_civil_car = "المسؤولية المدنية متاحة لسيارات الشحن والاوتوبس فقط";
          }
          if (!civilAddon.company_id) newErrors.addon_civil_company = "الرجاء اختيار الشركة";
          if (!civilAddon.insurance_price || parseFloat(civilAddon.insurance_price) <= 0) {
            newErrors.addon_civil_price = "السعر مطلوب";
          }
          if (!isFilledAmount(civilAddon.company_cost)) newErrors.addon_civil_cost = "المبلغ للشركة مطلوب";
        }
        break;

      case "payments":
        if (paymentsExceedPrice) {
          newErrors.payments = "مجموع الدفعات يتجاوز سعر التأمين";
        }
        break;
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }, [
    steps, selectedCategory, selectedClient, createNewClient, newClient,
    selectedCar, existingCar, createNewCar, newCar, carConflict,
    policy, policyBrokerId, brokerDirection, paymentsExceedPrice,
    packageMode, packageAddons, companies,
  ]);

  // Navigate to step
  const goToStep = useCallback((stepId: number) => {
    const targetStep = steps.find((s) => s.id === stepId);
    if (targetStep?.isUnlocked) {
      setCurrentStep(stepId);
    }
  }, [steps]);

  // Clear draft
  const clearDraft = useCallback(() => {
    try {
      sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      // ignore
    }
  }, []);

  return {
    // Core state
    currentStep,
    setCurrentStep,
    errors,
    setErrors,
    saving,
    setSaving,
    steps,
    currentStepData,
    goToStep,

    // Branch
    selectedBranchId,
    setSelectedBranchId,
    effectiveBranchId,
    branches,
    isAdmin,

    // Category
    categories,
    setCategories,
    selectedCategory,
    setSelectedCategory,
    isLightMode,

    // Client
    clientSearch,
    setClientSearch,
    clients,
    setClients,
    selectedClient,
    setSelectedClient,
    createNewClient,
    setCreateNewClient,
    newClient,
    setNewClient,
    loadingClients,
    setLoadingClients,
    checkingDuplicate,
    setCheckingDuplicate,

    // Car
    clientCars,
    setClientCars,
    selectedCar,
    setSelectedCar,
    createNewCar,
    setCreateNewCar,
    newCar,
    setNewCar,
    existingCar,
    setExistingCar,
    carConflict,
    setCarConflict,
    loadingCars,
    setLoadingCars,
    fetchingCarData,
    setFetchingCarData,
    carDataFetched,
    setCarDataFetched,

    // Policy
    companies,
    setCompanies,
    brokers,
    setBrokers,
    policy,
    setPolicy,
    policyBrokerId,
    setPolicyBrokerId,
    brokerDirection,
    setBrokerDirection,
    loadingCompanies,
    setLoadingCompanies,

    // Services
    roadServices,
    setRoadServices,
    accidentFeeServices,
    setAccidentFeeServices,

    // Package
    packageMode,
    setPackageMode,
    packageAddons,
    setPackageAddons,
    packageRoadServices,
    setPackageRoadServices,
    packageRoadServiceCompanies,
    setPackageRoadServiceCompanies,
    packageAccidentCompanies,
    setPackageAccidentCompanies,
    packageAccidentFeeServices,
    setPackageAccidentFeeServices,
    packageElzamiCompanies,
    setPackageElzamiCompanies,
    packageThirdFullCompanies,
    setPackageThirdFullCompanies,
    packageCivilLiabilityCompanies,
    setPackageCivilLiabilityCompanies,

    // Payments
    payments,
    setPayments,
    pricing,
    totalPaidPayments,
    remainingToPay,
    paymentsExceedPrice,

    // Files
    insuranceFiles,
    setInsuranceFiles,
    crmFiles,
    setCrmFiles,

    // Children / Additional Drivers
    clientChildren,
    setClientChildren,
    selectedChildIds,
    setSelectedChildIds,
    newChildren,
    setNewChildren,

    // Functions
    resetCarData,
    resetPolicyData,
    resetPayments,
    resetChildren,
    resetForm,
    validateStep,
    clearDraft,

    // Auth
    user,
    userBranchId,
  };
}
