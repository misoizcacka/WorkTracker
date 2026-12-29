import { supabase } from '../utils/supabase';

export type ConsentType = 'terms' | 'privacy' | 'dpa' | 'location_tracking' | 'worker_tracking_notice';

// Date of the version a user accepts. Update together with LAST_UPDATED on the legal page,
// so the consent log always says which text was shown.
export const LEGAL_DOCUMENT_VERSIONS: Partial<Record<ConsentType, string>> = {
  terms: '2026-12-28-v2',
  privacy: '2026-12-28-v2',
  dpa: '2026-12-28-v2',
};

// Date of the automatic check-in / check-out consent texts (worker.account.autoCheck*ConsentMessage).
// Update it whenever those texts change, so the consent log says which text the worker agreed to.
export const AUTOMATION_CONSENT_VERSION = '2026-12-04';

interface LogConsentParams {
  userId: string;
  consentType: ConsentType;
  documentVersion?: string;
  ipAddress?: string;
  userAgent?: string;
  companyId?: string | null;
  companyName?: string | null;
  acceptedAt?: string;
}

/**
 * Log user consent / acknowledgement for GDPR compliance.
 * Records when and what the user accepted. Returns true if the row was stored.
 */
export async function logConsent({
  userId,
  consentType,
  documentVersion,
  ipAddress,
  userAgent,
  companyId,
  companyName,
  acceptedAt,
}: LogConsentParams): Promise<boolean> {
  try {
    const { error } = await supabase.from('consent_logs').insert({
      user_id: userId,
      consent_type: consentType,
      document_version: documentVersion ?? LEGAL_DOCUMENT_VERSIONS[consentType] ?? 'v1.0-2026-10-20',
      ip_address: ipAddress,
      user_agent: userAgent,
      company_id: companyId ?? null,
      company_name: companyName ?? null,
      ...(acceptedAt ? { accepted_at: acceptedAt } : {}),
    });

    if (error) {
      console.error('Failed to log consent:', error);
      // Don't throw - consent logging failure shouldn't block user flow
      return false;
    }
    return true;
  } catch (err) {
    console.error('Error logging consent:', err);
    return false;
  }
}

/**
 * Returns true/false if the server could be reached, or null if it could not be checked.
 */
export async function hasConsent(
  userId: string,
  consentType: ConsentType,
  documentVersion: string,
): Promise<boolean | null> {
  try {
    const { count, error } = await supabase
      .from('consent_logs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('consent_type', consentType)
      .eq('document_version', documentVersion);
    if (error) return null;
    return (count ?? 0) > 0;
  } catch {
    return null;
  }
}

/**
 * Get all consent logs for a user
 */
export async function getUserConsents(userId: string) {
  const { data, error } = await supabase
    .from('consent_logs')
    .select('*')
    .eq('user_id', userId)
    .order('accepted_at', { ascending: false });

  if (error) {
    console.error('Failed to fetch user consents:', error);
    return [];
  }

  return data || [];
}