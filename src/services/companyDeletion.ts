import { supabase } from '../utils/supabase';

export type DeleteCompanyAction = 'request' | 'delete_now' | 'cancel';

export type DeleteCompanyErrorCode =
  | 'NAME_MISMATCH'
  | 'BAD_PASSWORD'
  | 'NOT_OWNER'
  | 'NOT_SCHEDULED'
  | 'SUBSCRIPTION_ENDED'
  | 'STRIPE_UNVERIFIED'
  | 'USE_END_OF_PERIOD'
  | 'UNAUTHORIZED'
  | 'BAD_REQUEST'
  | 'INTERNAL';

export class DeleteCompanyError extends Error {
  code: DeleteCompanyErrorCode;
  constructor(code: DeleteCompanyErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface DeleteCompanyResult {
  mode: 'scheduled' | 'deleted' | 'cancelled';
  scheduledFor?: string;
}

interface Params {
  companyId: string;
  action: DeleteCompanyAction;
  companyName?: string;
  password?: string;
}

/** Calls the owner-only delete-company edge function. Throws DeleteCompanyError. */
export async function requestCompanyDeletion(params: Params): Promise<DeleteCompanyResult> {
  const { data, error } = await supabase.functions.invoke('delete-company', { body: params });

  if (error) {
    let code: DeleteCompanyErrorCode = 'INTERNAL';
    let message = 'Something went wrong.';
    try {
      // For non-2xx responses the body is on error.context
      const body = await (error as any).context?.json?.();
      if (body?.code) code = body.code;
      if (body?.error) message = body.error;
    } catch {
      // keep the defaults
    }
    throw new DeleteCompanyError(code, message);
  }

  if (!data?.ok) throw new DeleteCompanyError('INTERNAL', 'Unexpected response.');
  return { mode: data.mode, scheduledFor: data.scheduledFor };
}

/** The date the owner scheduled the deletion for, or null. */
export async function getScheduledDeletion(companyId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('companies')
    .select('deletion_scheduled_for')
    .eq('id', companyId)
    .maybeSingle();
  if (error) return null;
  return data?.deletion_scheduled_for ?? null;
}
