import { createClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
export const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

/**
 * True if the page was opened from a password reset email (Supabase adds type=recovery to the
 * link). Read before the client below processes and removes the tokens from the URL.
 */
export const openedFromRecoveryLink: boolean = (() => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.hash.replace(/^#/, '') + '&' + window.location.search.replace(/^\?/, ''));
  return params.get('type') === 'recovery';
})();

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    storage: AsyncStorage,
    autoRefreshToken: true,
    // Detect OAuth/email tokens in URL and auto-exchange for session (web only)
    // This enables email verification links to work when opened in new tabs
    detectSessionInUrl: Platform.OS === 'web',
    // On web, Supabase's navigator.locks causes a console error when the lock
    // can't be acquired immediately on init. Known bug: github.com/supabase/supabase-js/issues/1517
    // Workaround: bypass the LockManager on web with a simple pass-through function.
    ...(Platform.OS === 'web' && {
      lock: async <R,>(_name: string, _acquireTimeout: number, fn: () => Promise<R>): Promise<R> => fn(),
    }),
  },
});
