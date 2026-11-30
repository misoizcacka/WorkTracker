import { supabase } from '../utils/supabase';

/**
 * Photos, message images and avatars live in private storage buckets.
 * The database keeps the old "public" style URL (or a path for avatars). To show an image we turn that
 * into a short-lived signed URL. The server only signs it if the logged-in user belongs to the
 * company that owns the file (storage policies in migration 20261203100000).
 */
export const PRIVATE_BUCKETS = ['project-images', 'project-message-images', 'avatars'] as const;
type PrivateBucket = (typeof PRIVATE_BUCKETS)[number];

const PUBLIC_URL_RE = /\/storage\/v1\/object\/(?:public|authenticated)\/([^/]+)\/([^?#]+)/;
const TTL_SECONDS = 60 * 60; // one hour
const REFRESH_BEFORE_MS = 5 * 60 * 1000; // sign again when less than five minutes are left

export interface StorageRef {
  bucket: PrivateBucket;
  path: string;
}

/** Returns bucket and path if the URL points at one of the private buckets, otherwise null. */
export function parseStorageUrl(url: string | null | undefined): StorageRef | null {
  if (!url) return null;
  const match = PUBLIC_URL_RE.exec(url);
  if (!match) return null;
  const bucket = match[1] as PrivateBucket;
  if (!PRIVATE_BUCKETS.includes(bucket)) return null;
  let path = match[2];
  try {
    path = decodeURIComponent(path);
  } catch {
    // keep the raw path
  }
  return { bucket, path };
}

interface CacheEntry {
  url: string;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<string | null>>();

// Requests made in the same moment are signed together, one call per bucket.
interface Pending {
  paths: Set<string>;
  waiters: Map<string, Array<(url: string | null) => void>>;
  timer: ReturnType<typeof setTimeout> | null;
}
const pending = new Map<PrivateBucket, Pending>();

function cacheKey(ref: StorageRef) {
  return `${ref.bucket}/${ref.path}`;
}

function fresh(entry: CacheEntry | undefined): entry is CacheEntry {
  return !!entry && entry.expiresAt - Date.now() > REFRESH_BEFORE_MS;
}

async function flush(bucket: PrivateBucket) {
  const batch = pending.get(bucket);
  if (!batch) return;
  pending.delete(bucket);
  const paths = Array.from(batch.paths);
  let results: Array<{ path: string | null; signedUrl: string; error: string | null }> = [];
  try {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(paths, TTL_SECONDS);
    if (!error && data) results = data as typeof results;
  } catch {
    // every waiter gets null below
  }
  const byPath = new Map<string, string>();
  for (const r of results) {
    if (r.path && r.signedUrl && !r.error) byPath.set(r.path, r.signedUrl);
  }
  for (const path of paths) {
    const url = byPath.get(path) ?? null;
    if (url) cache.set(`${bucket}/${path}`, { url, expiresAt: Date.now() + TTL_SECONDS * 1000 });
    (batch.waiters.get(path) ?? []).forEach((resolve) => resolve(url));
  }
}

function sign(ref: StorageRef): Promise<string | null> {
  const key = cacheKey(ref);
  const existing = inFlight.get(key);
  if (existing) return existing;

  const promise = new Promise<string | null>((resolve) => {
    let batch = pending.get(ref.bucket);
    if (!batch) {
      batch = { paths: new Set(), waiters: new Map(), timer: null };
      pending.set(ref.bucket, batch);
      batch.timer = setTimeout(() => flush(ref.bucket), 15);
    }
    batch.paths.add(ref.path);
    batch.waiters.set(ref.path, [...(batch.waiters.get(ref.path) ?? []), resolve]);
  }).finally(() => inFlight.delete(key));

  inFlight.set(key, promise);
  return promise;
}

/** A signed URL that is already known, or null. Never makes a request. */
export function getCachedSignedUrl(url: string): string | null {
  const ref = parseStorageUrl(url);
  if (!ref) return null;
  const entry = cache.get(cacheKey(ref));
  return fresh(entry) ? entry.url : null;
}

/** Returns a signed URL for a storage URL, or null if it cannot be signed. */
export async function getSignedUrl(url: string): Promise<string | null> {
  const ref = parseStorageUrl(url);
  if (!ref) return null;
  const entry = cache.get(cacheKey(ref));
  if (fresh(entry)) return entry.url;
  return sign(ref);
}

/** Forget a signed URL, for example after the image failed to load. */
export function forgetSignedUrl(url: string) {
  const ref = parseStorageUrl(url);
  if (ref) cache.delete(cacheKey(ref));
}

export function clearSignedUrlCache() {
  cache.clear();
}
