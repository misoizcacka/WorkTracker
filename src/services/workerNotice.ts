import AsyncStorage from '@react-native-async-storage/async-storage';
import { hasConsent, logConsent } from './consent';

/**
 * Bump this whenever the worker tracking notice changes in a way that workers
 * must see again. Every worker is shown the notice once per version.
 */
export const WORKER_NOTICE_VERSION = 'worker-notice-v2-2026-12-01';

const NOTICE_TYPE = 'worker_tracking_notice' as const;
const storageKey = (userId: string) => `worker_notice_ack:${userId}:${WORKER_NOTICE_VERSION}`;

interface PendingAck {
  companyId: string | null;
  companyName: string | null;
  acceptedAt: string;
}

async function sendPending(userId: string, pending: PendingAck): Promise<boolean> {
  const ok = await logConsent({
    userId,
    consentType: NOTICE_TYPE,
    documentVersion: WORKER_NOTICE_VERSION,
    companyId: pending.companyId,
    companyName: pending.companyName,
    acceptedAt: pending.acceptedAt,
  });
  if (ok) await AsyncStorage.setItem(storageKey(userId), 'synced');
  return ok;
}

/**
 * True if this user has acknowledged the current notice version.
 * Checks the device first (so offline workers are not blocked), then the server.
 * If the server cannot be reached and nothing is stored locally, the notice is shown.
 */
export async function isWorkerNoticeAcknowledged(userId: string): Promise<boolean> {
  try {
    const local = await AsyncStorage.getItem(storageKey(userId));
    if (local === 'synced') return true;
    if (local) {
      // Acknowledged on this device but the upload failed earlier: try again now.
      try {
        await sendPending(userId, JSON.parse(local) as PendingAck);
      } catch {
        // keep the pending record for the next launch
      }
      return true;
    }
  } catch {
    // fall through to the server check
  }

  const onServer = await hasConsent(userId, NOTICE_TYPE, WORKER_NOTICE_VERSION);
  if (onServer) {
    await AsyncStorage.setItem(storageKey(userId), 'synced').catch(() => {});
    return true;
  }
  return false;
}

/** Stores the acknowledgement locally first, then uploads it. Never throws. */
export async function acknowledgeWorkerNotice(
  userId: string,
  companyId: string | null,
  companyName: string | null,
): Promise<void> {
  const pending: PendingAck = { companyId, companyName, acceptedAt: new Date().toISOString() };
  try {
    await AsyncStorage.setItem(storageKey(userId), JSON.stringify(pending));
  } catch (err) {
    console.warn('Could not store notice acknowledgement locally:', err);
  }
  await sendPending(userId, pending);
}