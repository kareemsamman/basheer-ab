import { describe, expect, test } from 'bun:test';
import { identitiesFromSyncRows, remoteDatesMatch, xserviceFunctionUrl } from '../supabase/functions/_shared/xserviceIdentity';

const source = 'a8bdac56-e1ec-466a-8fdc-847b8150b608';
const correct = '08eb82e2-a098-4c7c-9201-c28b40125ed4';
const other = 'a1c00c1e-f403-46ec-a9ba-6c933c944b37';

describe('X-Service invoice identity', () => {
  test('invoice 26001700 remains the target even if a date update returned invoice 26001699', () => {
    const identities = identitiesFromSyncRows([
      { policy_id: source, xservice_policy_id: correct, response_payload: { policy_id: correct, policy_number: 26001700 } },
      { policy_id: source, xservice_policy_id: null, response_payload: { policy_id: other, policy_number: 26001699 } },
    ]);
    expect(identities.get(source)).toEqual({ id: correct, number: '26001700' });
  });
  test('an unlinked update is not evidence of an original invoice', () => {
    expect(identitiesFromSyncRows([{ policy_id: source, xservice_policy_id: null,
      response_payload: { policy_id: other, policy_number: 26001699 } }]).size).toBe(0);
  });
  test('an ignored start-date edit cannot count as successful sync', () => {
    expect(remoteDatesMatch({ id: correct, start_date: '2026-11-25', end_date: '2027-11-30' },
      { id: correct, number: '26001700' }, { start_date: '2026-12-01', end_date: '2027-11-30' })).toBe(false);
  });
  test('the same invoice with 01/12/2026–30/11/2027 is verified', () => {
    expect(remoteDatesMatch({ id: correct, start_date: '2026-12-01', end_date: '2027-11-30' },
      { id: correct, number: '26001700' }, { start_date: '2026-12-01', end_date: '2027-11-30' })).toBe(true);
  });
  test('endpoint replacement does not leave a creation path in the update URL', () => {
    expect(xserviceFunctionUrl('https://example.com/functions/v1/ab-sync-receive/', 'ab-sync-update'))
      .toBe('https://example.com/functions/v1/ab-sync-update');
  });
});