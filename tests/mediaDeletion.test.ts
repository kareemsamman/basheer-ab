import { describe, expect, test } from 'bun:test';
import { canDeleteVisibleMedia } from '../supabase/functions/delete-media/permissions';

describe('customer attachment deletion', () => {
  test('worker can delete customer attachments uploaded by an administrator', () => {
    for (const entity_type of ['client', 'policy', 'policy_insurance', 'policy_crm']) {
      expect(canDeleteVisibleMedia({ entity_type, uploaded_by: 'administrator' }, 'worker', false)).toBe(true);
    }
  });
  test('worker cannot delete unrelated media belonging to someone else', () => {
    expect(canDeleteVisibleMedia({ entity_type: 'worker', uploaded_by: 'administrator' }, 'worker', false)).toBe(false);
  });
  test('existing uploader and administrator access remains available', () => {
    expect(canDeleteVisibleMedia({ entity_type: null, uploaded_by: 'worker' }, 'worker', false)).toBe(true);
    expect(canDeleteVisibleMedia({ entity_type: null, uploaded_by: 'other' }, 'administrator', true)).toBe(true);
  });
});