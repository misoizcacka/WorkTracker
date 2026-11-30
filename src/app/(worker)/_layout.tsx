import React, { useEffect, useState } from "react";
import { Redirect, Tabs, useRouter } from "expo-router";
import { useSession } from "../../context/AuthContext";
import { Ionicons } from "@expo/vector-icons";
import { theme } from "../../theme";
import { Text } from "../../components/Themed";
import { SubscriptionLockScreen } from "../../components/SubscriptionLockScreen";
import { Platform } from "react-native";
import { useTranslation } from 'react-i18next';
import { WorkerPrivacyNotice } from "../../components/WorkerPrivacyNotice";
import { isWorkerNoticeAcknowledged, WORKER_NOTICE_VERSION } from "../../services/workerNotice";

// Cached at module level: if the layout remounts, the (async) check below would otherwise
// return null and blank the screen for a frame on every remount. Keyed by user and notice
// version so a different worker, or a new notice version, is never skipped.
const noticeAckCache = new Map<string, boolean>();
const noticeCacheKey = (userId: string) => `${userId}:${WORKER_NOTICE_VERSION}`;

function ProtectedWorkerLayout() {
  const { user, isLoading, userRole, isSubscriptionExpired, isCompanyIdLoading } = useSession();
  const router = useRouter();
  const { t } = useTranslation();
  const userId = user?.id ?? null;
  const [privacyAccepted, setPrivacyAccepted] = useState<boolean | null>(
    userId ? noticeAckCache.get(noticeCacheKey(userId)) ?? null : null
  );

  useEffect(() => {
    if (isLoading || !user || !userRole) return;
    if (userRole !== 'worker') {
      router.replace('/(manager)/dashboard');
    }
  }, [isLoading, user, router, userRole]);

  useEffect(() => {
    if (!userId) return;
    const cached = noticeAckCache.get(noticeCacheKey(userId));
    if (cached !== undefined) {
      setPrivacyAccepted(cached);
      return;
    }
    setPrivacyAccepted(null);
    let cancelled = false;
    isWorkerNoticeAcknowledged(userId)
      .catch(() => false)
      .then(accepted => {
        if (cancelled) return;
        if (accepted) noticeAckCache.set(noticeCacheKey(userId), true);
        setPrivacyAccepted(accepted);
      });
    return () => { cancelled = true; };
  }, [userId]);

  if (isLoading || !user || !userRole) return null;
  if (userRole !== 'worker') return null;
  if (Platform.OS === 'web') return <Redirect href="/mobile-only" />;
  if (isSubscriptionExpired) return <SubscriptionLockScreen />;

  // Wait until we know whether the notice was acknowledged
  if (privacyAccepted === null) return null;

  // Show privacy notice on first launch
  if (!privacyAccepted) {
    // The notice names the employer, so wait for the company details first
    if (isCompanyIdLoading) return null;
    return (
      <WorkerPrivacyNotice
        onAccept={() => {
          if (userId) noticeAckCache.set(noticeCacheKey(userId), true);
          setPrivacyAccepted(true);
        }}
      />
    );
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.primary,
        tabBarStyle: {
          backgroundColor: theme.colors.pageBackground,
          borderTopColor: theme.colors.borderColor,
        },
        tabBarLabel: ({ color, children }) => (
          <Text style={{ color, fontSize: 11, marginBottom: 2 }} fontType="regular">
            {children}
          </Text>
        ),
      }}
    >
      <Tabs.Screen
        name="home"
        options={{
          title: t('worker.tabs.home'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="home-outline" color={color as string} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="projects"
        options={{
          title: t('worker.tabs.projects'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="briefcase-outline" color={color as string} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="dashboard"
        options={{
          title: t('worker.tabs.dashboard'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="bar-chart-outline" color={color as string} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: t('worker.tabs.account'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person-outline" color={color as string} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="diagnostics"
        options={{ href: null }}
      />
    </Tabs>
  );
}

export default function WorkerLayout() {
  return <ProtectedWorkerLayout />;
}
