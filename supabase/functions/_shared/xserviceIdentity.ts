export interface XServiceIdentity {
  id: string;
  number: string | null;
}

interface SyncIdentityRow {
  policy_id: string;
  xservice_policy_id: string | null;
  response_payload: unknown;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Only creation acknowledgements with a stored remote ID establish identity.
// An update acknowledgement may have matched a different invoice by its date.
export function identitiesFromSyncRows(rows: SyncIdentityRow[]): Map<string, XServiceIdentity> {
  const identities = new Map<string, XServiceIdentity>();
  for (const row of rows) {
    if (identities.has(row.policy_id) || !row.xservice_policy_id || !uuidPattern.test(row.xservice_policy_id)) continue;
    const payload = row.response_payload;
    const number = payload && typeof payload === 'object' && 'policy_number' in payload
      ? String(payload.policy_number ?? '') : '';
    identities.set(row.policy_id, { id: row.xservice_policy_id, number: /^\d+$/.test(number) ? number : null });
  }
  return identities;
}

export function xserviceFunctionUrl(apiUrl: string, name: string): string {
  const url = new URL(apiUrl);
  const marker = '/functions/v1/';
  const index = url.pathname.indexOf(marker);
  url.pathname = index >= 0 ? url.pathname.slice(0, index) + marker + name : url.pathname.replace(/\/+$/, '') + marker + name;
  url.search = '';
  url.hash = '';
  return url.toString();
}

export function remoteDatesMatch(remote: { id: string; start_date: string; end_date: string },
  identity: XServiceIdentity, dates: { start_date: string; end_date: string }): boolean {
  return remote.id === identity.id && remote.start_date.slice(0, 10) === dates.start_date &&
    remote.end_date.slice(0, 10) === dates.end_date;
}

export async function loadXServiceIdentities(client: any, policyIds: string[]): Promise<Map<string, XServiceIdentity>> {
  const { data, error } = await client.from('xservice_sync_log')
    .select('policy_id, xservice_policy_id, response_payload')
    .in('policy_id', policyIds).eq('status', 'success')
    .not('xservice_policy_id', 'is', null).order('created_at', { ascending: true });
  if (error) throw error;
  return identitiesFromSyncRows(data || []);
}

export async function readXServicePolicy(apiUrl: string, identity: XServiceIdentity) {
  const response = await fetch(xserviceFunctionUrl(apiUrl, 'get-public-invoice'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ policy_id: identity.id }),
  });
  if (!response.ok) throw new Error('تعذّر التحقق من فاتورة X-Service الأصلية');
  const result = await response.json();
  const policy = result?.policy;
  if (policy?.id !== identity.id || typeof policy.start_date !== 'string' || typeof policy.end_date !== 'string') {
    throw new Error('تعذّر العثور على فاتورة X-Service المرتبطة');
  }
  return { id: policy.id as string, number: String(policy.policy_number),
    start_date: policy.start_date as string, end_date: policy.end_date as string };
}