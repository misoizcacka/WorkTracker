/**
 * Company deletion (owner "Danger zone" card and the link on the subscription lock screen).
 * Off by default. Turn it on only where the delete-company function and the
 * 20261202100000_company_deletion migration are deployed:
 *   EXPO_PUBLIC_ENABLE_COMPANY_DELETION=true
 * Locally this lives in frontend/.env.local (not committed).
 */
export const COMPANY_DELETION_ENABLED = process.env.EXPO_PUBLIC_ENABLE_COMPANY_DELETION === 'true';
