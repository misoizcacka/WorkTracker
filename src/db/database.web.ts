import { WorkSession } from '~/types';

// Mock DB implementation for web - we don't need a local SQLite DB here.
export async function getDb(): Promise<any> {
  return null;
}

export async function insertLocalAssignment(assignment: any) {
  return null;
}

export async function getLocalAssignments(workerId: string, assignedDate: string): Promise<any[]> {
  return [];
}

export async function insertLocalWorkSession(session: any) {
  return null;
}

export async function updateLocalWorkSession(session: any) {
  return null;
}

export async function getLocalWorkSessions(workerId: string, assignedDate: string): Promise<any[]> {
  return [];
}

export async function insertLocalLocationEvent(event: any) {
  return null;
}

export async function getUnsyncedLocationEvents(): Promise<any[]> {
  return [];
}

export async function markLocationEventsAsSynced(eventIds: string[]) {
  return null;
}

export async function deleteSentLocationEvents(_olderThanDays: number) {
  return null;
}

export interface LocalSessionBreak {
  id: string;
  session_id: string;
  worker_id: string;
  company_id: string;
  start_time: string;
  end_time: string | null;
  synced?: number;
}

export async function saveLocalSessionBreak(_b: LocalSessionBreak, _synced = false) {
  return null;
}

export async function getLocalSessionBreaks(_sessionId: string): Promise<LocalSessionBreak[]> {
  return [];
}

export async function getUnsyncedSessionBreaks(): Promise<LocalSessionBreak[]> {
  return [];
}

export async function markSessionBreaksSynced(_rows: LocalSessionBreak[]) {
  return null;
}

export async function deleteSyncedSessionBreaks(_olderThanDays: number) {
  return null;
}

export async function getUnsyncedWorkSessions(): Promise<WorkSession[]> {
  return [];
}

export async function markWorkSessionsAsSynced(sessionIds: string[]) {
  return null;
}
