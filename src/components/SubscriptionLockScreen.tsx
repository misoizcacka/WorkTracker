import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity, ActivityIndicator, Alert, Linking, Platform } from 'react-native';
import { Text } from './Themed';
import { Button } from './Button';
import { theme } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../utils/supabase';
import { useSession } from '../context/AuthContext';
import { useTranslation } from 'react-i18next';
import Toast from 'react-native-toast-message';
import DeleteCompanyModal, { formatLongDate } from './DeleteCompanyModal';
import { COMPANY_DELETION_ENABLED } from '../utils/featureFlags';

// Card: radius.xl with spacing(3) padding, so the button gets the nested radius (16).
const CARD_PADDING = theme.spacing(3);
const INNER_RADIUS = theme.nestedRadius(theme.radius.xl, CARD_PADDING);

export const SubscriptionLockScreen = () => {
  const { userCompanyId, userCompanyName, userSubscriptionPeriodEnd, signOut, userRole } = useSession();
  const { t, i18n } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [deleteVisible, setDeleteVisible] = useState(false);

  const isOwner = userRole === 'owner' && COMPANY_DELETION_ENABLED;
  // Data is deleted 90 days after the paid period ended unless the subscription is renewed.
  const deletionDate = userSubscriptionPeriodEnd
    ? new Date(new Date(userSubscriptionPeriodEnd).getTime() + 90 * 24 * 60 * 60 * 1000)
    : null;

  const isManagerOrOwner = userRole === 'manager' || userRole === 'owner';

  // On a phone, sign-out refuses while hours or points are still waiting to be sent.
  const handleSignOut = async () => {
    const signedOut = await signOut();
    if (!signedOut) {
      Alert.alert(t('worker.account.unsentTitle'), t('worker.account.unsentMessage'));
    }
  };

  const handleManageBilling = async () => {
    if (!userCompanyId) return;
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('create-portal-session', {
        body: { companyId: userCompanyId }
      });

      if (error) throw error;
      if (data?.url) {
        if (Platform.OS === 'web') {
          window.location.href = data.url;
        } else {
          Linking.openURL(data.url);
        }
      }
    } catch (err: any) {
      console.error('Billing portal failed:', err);
      Alert.alert(t('common.error'), t('subscriptionLock.portalError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.overlay}>
      <View style={styles.card}>
        <View style={styles.iconContainer}>
          <Ionicons name="card-outline" size={32} color={theme.colors.danger} />
        </View>
        
        <Text style={styles.title} fontType="bold">{t('subscriptionLock.title')}</Text>
        
        <Text style={styles.description} fontType="regular">
          {isManagerOrOwner ? t('subscriptionLock.descriptionManager') : t('subscriptionLock.descriptionWorker')}
        </Text>

        {isManagerOrOwner && (
          <Button size="lg"
            title={t('subscriptionLock.updateBilling')}
            radius={INNER_RADIUS}
            onPress={handleManageBilling}
            loading={loading}
            disabled={loading}
            style={styles.button}
          />
        )}

        {COMPANY_DELETION_ENABLED && isManagerOrOwner && deletionDate && (
          <Text style={styles.deletionNote} fontType="regular">
            {t('manager.deleteCompany.lockDeletionDate', { date: formatLongDate(deletionDate, i18n.language) })}
          </Text>
        )}

        {isOwner && !!userCompanyId && (
          <TouchableOpacity onPress={() => setDeleteVisible(true)} style={styles.deleteLink}>
            <Text style={styles.deleteLinkText} fontType="regular">{t('manager.deleteCompany.lockDeleteButton')}</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity onPress={handleSignOut} style={styles.logoutButton}>
          <Text style={styles.logoutText} fontType="medium">{t('subscriptionLock.signOut')}</Text>
        </TouchableOpacity>

        {isOwner && !!userCompanyId && (
          <DeleteCompanyModal
            visible={deleteVisible}
            onClose={() => setDeleteVisible(false)}
            mode="lapsed"
            companyId={userCompanyId}
            companyName={userCompanyName ?? ''}
            periodEnd={null}
            onDone={async () => {
              setDeleteVisible(false);
              Toast.show({ type: 'success', text1: t('manager.deleteCompany.deletedToast') });
              await signOut({ force: true });
            }}
          />
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: theme.colors.pageBackground,
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing(3),
  },
  card: {
    width: '100%',
    maxWidth: 450,
    padding: CARD_PADDING,
    alignItems: 'center',
    borderRadius: theme.radius.xl,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  iconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: theme.colors.errorBackground,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: theme.spacing(1),
    marginBottom: theme.spacing(2),
  },
  title: {
    fontSize: theme.fontSizes.xl,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(1),
    textAlign: 'center',
  },
  description: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: theme.spacing(3),
  },
  deletionNote: {
    marginTop: theme.spacing(2),
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    textAlign: 'center',
    lineHeight: 20,
  },
  deleteLink: {
    marginTop: theme.spacing(1),
    padding: theme.spacing(1),
  },
  deleteLinkText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.danger,
    textDecorationLine: 'underline',
    textAlign: 'center',
  },
  button: {
    width: '100%',
  },
  logoutButton: {
    marginTop: theme.spacing(2),
    padding: theme.spacing(1),
  },
  logoutText: {
    color: theme.colors.bodyText,
    fontSize: theme.fontSizes.sm,
    textDecorationLine: 'underline',
  },
});
