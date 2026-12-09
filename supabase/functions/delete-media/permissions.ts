interface DeletableMedia {
  uploaded_by: string | null;
  entity_type: string | null;
}

// Call only for active users and files already readable through caller RLS.
export function canDeleteVisibleMedia(file: DeletableMedia, userId: string, isAdmin: boolean) {
  const isCustomerAttachment = ['client', 'policy', 'policy_insurance', 'policy_crm'].includes(file.entity_type || '');
  return isAdmin || file.uploaded_by === userId || isCustomerAttachment;
}