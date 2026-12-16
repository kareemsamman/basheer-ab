import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';

type PolicyTable = Database['public']['Tables']['policies'];
type TransferTable = Database['public']['Tables']['policy_transfers'];

type PolicyFlags = { transfer_keeps_balance: boolean; transfer_fee_only: boolean };
type TransferAmounts = { fee_company: number; fee_profit: number; difference_customer: number; difference_company: number };

// Keep newly migrated columns and RPC local until generated types catch up.
type TransferDatabase = Omit<Database, 'public'> & {
  public: Omit<Database['public'], 'Tables' | 'Functions'> & {
    Tables: Omit<Database['public']['Tables'], 'policies' | 'policy_transfers'> & {
      policies: Omit<PolicyTable, 'Row' | 'Insert' | 'Update'> & {
        Row: PolicyTable['Row'] & PolicyFlags;
        Insert: PolicyTable['Insert'] & Partial<PolicyFlags>;
        Update: PolicyTable['Update'] & Partial<PolicyFlags>;
      };
      policy_transfers: Omit<TransferTable, 'Row' | 'Insert' | 'Update'> & {
        Row: TransferTable['Row'] & TransferAmounts;
        Insert: TransferTable['Insert'] & Partial<TransferAmounts>;
        Update: TransferTable['Update'] & Partial<TransferAmounts>;
      };
    };
    Functions: Database['public']['Functions'] & {
      transfer_policies: {
        Args: {
          p_policy_ids: string[];
          p_charged_policy_id: string;
          p_to_car_id: string;
          p_transfer_date: string;
          p_fee_company?: number;
          p_fee_profit?: number;
          p_difference_type?: string;
          p_difference_customer?: number;
          p_difference_company?: number;
          p_collected?: boolean;
          p_note?: string | null;
          p_difference_note?: string | null;
        };
        Returns: { old_policy_id: string; new_policy_id: string }[];
      };
    };
  };
};

export const transferDb = supabase as unknown as SupabaseClient<TransferDatabase>;

// Policies that still hold money: everything not transferred, plus transferred
// originals that kept their balance.
export const HOLDS_BALANCE_FILTER = 'transferred.eq.false,transfer_keeps_balance.eq.true';

interface RenewalSource {
  insurance_price: number;
  payed_for_company: number | null;
  broker_buy_price: number | null;
  transferred_from_policy_id: string | null;
  transfer_fee_only?: boolean | null;
}

// A transfer file is priced 0, so a renewal starts from the policy it came from plus any
// price difference paid on the way.
export async function getRenewalTerms(policy: RenewalSource) {
  let insurancePrice = policy.insurance_price;
  let current = policy;
  while (current.transfer_fee_only && current.transferred_from_policy_id) {
    const { data, error } = await transferDb
      .from('policies')
      .select('insurance_price, payed_for_company, broker_buy_price, transferred_from_policy_id, transfer_fee_only')
      .eq('id', current.transferred_from_policy_id)
      .single();
    if (error) throw error;
    current = data;
    insurancePrice += current.insurance_price;
  }
  return { insurancePrice, companyCost: current.payed_for_company, brokerBuyPrice: current.broker_buy_price };
}
