import { supabase } from '../utils/supabase';

/** Whether managers may see a worker's route (tracking points). Off by default. */
export async function fetchRouteReplayEnabled(companyId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('companies')
    .select('route_replay_enabled')
    .eq('id', companyId)
    .single();
  if (error) throw error;
  return !!data?.route_replay_enabled;
}

/** Owner only. Goes through a database function so the change is written to the audit log. */
export async function setRouteReplayEnabled(enabled: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc('set_route_replay_enabled', { p_enabled: enabled });
  if (error) throw error;
  return !!data;
}

export interface AuditLogEntry {
  id: string;
  actor_id: string | null;
  action: string;
  target_worker_id: string | null;
  details: Record<string, any>;
  created_at: string;
}

export interface AuditLogQuery {
  from: string; // ISO, inclusive
  to: string; // ISO, exclusive
  action?: string | null;
  workerId?: string | null;
  offset?: number;
  limit?: number;
}

/** Owners only (RLS). Newest first. */
export async function fetchAuditLog(query: AuditLogQuery): Promise<AuditLogEntry[]> {
  const offset = query.offset ?? 0;
  const limit = query.limit ?? 50;
  let q = supabase
    .from('audit_log')
    .select('id, actor_id, action, target_worker_id, details, created_at')
    .gte('created_at', query.from)
    .lt('created_at', query.to)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);
  if (query.action) q = q.eq('action', query.action);
  if (query.workerId) {
    // Only ever a uuid from our own employee list; checked so it can't change the filter.
    if (!/^[0-9a-f-]{36}$/i.test(query.workerId)) throw new Error('Invalid worker id');
    q = q.or(`target_worker_id.eq.${query.workerId},actor_id.eq.${query.workerId}`);
  }
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as AuditLogEntry[];
}
