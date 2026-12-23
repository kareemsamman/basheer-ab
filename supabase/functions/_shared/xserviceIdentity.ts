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

/** The invoice number X expects from older links. A missing remote invoice is not an error here. */
export async function xserviceNumber(apiUrl: string, identity: XServiceIdentity): Promise<string | null> {
  if (identity.number) return identity.number;
  return await readXServicePolicy(apiUrl, identity).then((remote) => remote.number).catch(() => null);
}

/** X may hold a policy whose creation reply never reached us. Asks X by our own policy id only. */
export async function findXServiceByRef(apiUrl: string, apiKey: string, policyId: string): Promise<XServiceIdentity | null> {
  const response = await fetch(xserviceFunctionUrl(apiUrl, 'ab-get-invoice'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_key: apiKey, external_ref: policyId }),
  }).catch(() => null);
  const result = response?.ok ? await response.json().catch(() => null) : null;
  return result?.exists === true && uuidPattern.test(String(result.invoice_id)) ? { id: result.invoice_id, number: null } : null;
}

/** Links a policy opened by a transfer to its origin, so services already used keep counting. */
export async function previousPolicyRefs(client: any, policy: { transferred_from_policy_id?: string | null }) {
  const previous = policy.transferred_from_policy_id;
  if (!previous) return {};
  const identity = (await loadXServiceIdentities(client, [previous])).get(previous);
  return { previous_external_ref: previous, previous_xservice_policy_id: identity?.id ?? null };
}

/** Only our own functions (service key) and signed-in active users may change anything on X. */
export async function mayUseXService(client: any, req: Request, serviceKey: string): Promise<boolean> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return false;
  if (token === serviceKey) return true;
  const { data } = await client.auth.getUser(token);
  if (!data?.user) return false;
  const { data: profile } = await client.from('profiles').select('status').eq('id', data.user.id).maybeSingle();
  return profile?.status === 'active';
}
