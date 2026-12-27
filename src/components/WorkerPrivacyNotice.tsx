import React from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Linking, Platform } from 'react-native';
import { Text } from './Themed';
import { theme } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useSession } from '../context/AuthContext';
import { acknowledgeWorkerNotice } from '../services/workerNotice';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from './Button';

interface Props {
  onAccept: () => void;
}

export function WorkerPrivacyNotice({ onAccept }: Props) {
  const { t } = useTranslation();
  const { user, userCompanyId, userCompanyName } = useSession();
  const [submitting, setSubmitting] = React.useState(false);
  const employer = userCompanyName?.trim() || t('worker.privacy.employerFallback');
  const insets = useSafeAreaInsets();

  const handleAccept = async () => {
    if (submitting) return;
    setSubmitting(true);
    // This is a notice, not a consent request. We only record that this worker saw this version.
    if (user?.id) {
      await acknowledgeWorkerNotice(user.id, userCompanyId, userCompanyName?.trim() || null);
    }
    onAccept();
  };

  const sections = [
    { heading: t('worker.privacy.purposeHeading'), body: t('worker.privacy.purposeBody', { employer }), icon: 'briefcase-outline' as const },
    { heading: t('worker.privacy.locationHeading'), body: t('worker.privacy.locationBody', { employer }), icon: 'location-outline' as const },
    { heading: t('worker.privacy.viewHeading', { employer }), body: t('worker.privacy.viewBody', { employer }), icon: 'map-outline' as const },
    { heading: t('worker.privacy.dataHeading'), body: t('worker.privacy.dataBody'), icon: 'document-text-outline' as const },
    { heading: t('worker.privacy.retentionHeading'), body: t('worker.privacy.retentionBody'), icon: 'time-outline' as const },
    { heading: t('worker.privacy.rightsHeading'), body: t('worker.privacy.rightsBody', { employer }), icon: 'shield-checkmark-outline' as const },
  ];

  return (
    <View style={styles.container}>
      <ScrollView 
        contentContainerStyle={[
          styles.content,
          { paddingBottom: theme.spacing(4) + 52 + theme.spacing(3) + insets.bottom }
        ]} 
        showsVerticalScrollIndicator={false}
      >
        {/* Icon */}
        <View style={styles.iconWrap}>
          <View style={styles.iconCircle}>
            <Ionicons name="shield-checkmark-outline" size={32} color={theme.colors.headingText} />
          </View>
        </View>

        <Text style={styles.title} fontType="bold">{t('worker.privacy.title')}</Text>
        <Text style={styles.intro} fontType="regular">{t('worker.privacy.intro', { employer })}</Text>

        {sections.map((section, i) => (
          <View key={i} style={styles.section}>
            <View style={styles.sectionHeader}>
              <Ionicons name={section.icon} size={18} color={theme.colors.iconColor} />
              <Text style={styles.sectionHeading} fontType="bold">{section.heading}</Text>
            </View>
            <Text style={styles.sectionBody} fontType="regular">{section.body}</Text>
          </View>
        ))}

        <TouchableOpacity
          style={styles.policyLink}
          onPress={() => Linking.openURL('https://koordinate.app/privacy')}
          activeOpacity={0.7}
        >
          <Text style={styles.policyLinkText} fontType="regular">{t('worker.privacy.policyLink')}</Text>
          <Ionicons name="open-outline" size={14} color={theme.colors.primary} />
        </TouchableOpacity>

        <Text style={styles.poweredBy} fontType="regular">{t('worker.privacy.poweredBy', { employer })}</Text>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, theme.spacing(2)) }]}>
        <Button
          title={t('worker.privacy.confirm')}
          onPress={handleAccept}
          loading={submitting}
          size="lg"
          style={styles.acceptButton}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.pageBackground,
  },
  content: {
    padding: theme.spacing(4),
  },
  iconWrap: {
    alignItems: 'center',
    marginBottom: theme.spacing(3),
    marginTop: theme.spacing(2),
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 24,
    color: theme.colors.headingText,
    textAlign: 'center',
    marginBottom: theme.spacing(1.5),
  },
  intro: {
    fontSize: 15,
    color: theme.colors.bodyText,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: theme.spacing(4),
  },
  section: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    padding: theme.spacing(2),
    marginBottom: theme.spacing(1.5),
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
    marginBottom: theme.spacing(1),
  },
  sectionHeading: {
    fontSize: 14,
    color: theme.colors.headingText,
  },
  sectionBody: {
    fontSize: 14,
    color: theme.colors.bodyText,
    lineHeight: 21,
  },
  policyLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing(0.5),
    marginTop: theme.spacing(2),
    marginBottom: theme.spacing(1),
  },
  policyLinkText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.headingText,
    textDecorationLine: 'underline',
  },
  poweredBy: {
    fontSize: 11,
    color: theme.colors.disabledText,
    textAlign: 'center',
    marginTop: theme.spacing(2),
  },
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: theme.spacing(3),
    paddingTop: theme.spacing(2),
    backgroundColor: theme.colors.pageBackground,
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
  },
  acceptButton: {
    width: '100%',
  },
});
