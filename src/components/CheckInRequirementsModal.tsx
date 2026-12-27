import React, { useState, useEffect, useRef } from 'react';
import { View, StyleSheet, Modal, TouchableOpacity, ScrollView, Platform, ActivityIndicator, AppState, AppStateStatus } from 'react-native';
import { Text } from './Themed';
import { theme } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as BackgroundLocation from '../../modules/background-location';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from './Button';

// Bottom sheet: radius.xl with spacing(3) padding, so the items inside get the nested radius (16).
const SHEET_PADDING = theme.spacing(3);
const INNER_RADIUS = theme.nestedRadius(theme.radius.xl, SHEET_PADDING);

interface Requirement {
  id: string;
  title: string;
  description: string;
  status: 'pending' | 'checking' | 'granted' | 'denied';
  icon: keyof typeof Ionicons.glyphMap;
  action?: () => Promise<void>;
}

interface CheckInRequirementsModalProps {
  visible: boolean;
  onDismiss: () => void;
  onAllRequirementsMet: () => void;
}

const CheckInRequirementsModal: React.FC<CheckInRequirementsModalProps> = ({
  visible,
  onDismiss,
  onAllRequirementsMet
}) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [checking, setChecking] = useState(false);
  const appState = useRef(AppState.currentState);

  const checkAllRequirements = async () => {
    setChecking(true);

    const reqs: Requirement[] = [
      {
        id: 'location_foreground',
        title: t('worker.permissions.locationForeground'),
        description: t('worker.permissions.locationForegroundDesc'),
        status: 'checking',
        icon: 'location',
      },
      {
        id: 'location_background',
        title: t('worker.permissions.locationBackground'),
        description: t('worker.permissions.locationBackgroundDesc'),
        status: 'checking',
        icon: 'navigate',
      },
      {
        id: 'notifications',
        title: t('worker.permissions.notifications'),
        description: t('worker.permissions.notificationsDesc'),
        status: 'checking',
        icon: 'notifications',
      },
    ];

    if (Platform.OS === 'android') {
      reqs.push({
        id: 'battery',
        title: t('worker.permissions.batteryOptimization'),
        description: t('worker.permissions.batteryOptimizationDesc'),
        status: 'checking',
        icon: 'battery-charging',
      });
    }

    setRequirements(reqs);

    // Check location permissions
    try {
      const foreground = await Location.getForegroundPermissionsAsync();
      reqs[0].status = foreground.granted ? 'granted' : 'denied';
      reqs[0].action = async () => {
        const result = await Location.requestForegroundPermissionsAsync();
        if (result.granted) {
          await checkAllRequirements();
        }
      };

      const background = await Location.getBackgroundPermissionsAsync();
      reqs[1].status = background.granted ? 'granted' : 'denied';
      reqs[1].action = async () => {
        const result = await Location.requestBackgroundPermissionsAsync();
        if (result.granted) {
          await checkAllRequirements();
        }
      };

      // Check notification permission
      const notif = await Notifications.getPermissionsAsync();
      reqs[2].status = notif.granted ? 'granted' : 'denied';
      reqs[2].action = async () => {
        const result = await Notifications.requestPermissionsAsync();
        if (result.granted) {
          await checkAllRequirements();
        }
      };

      // Check battery optimization (Android only)
      if (Platform.OS === 'android') {
        const batteryOptDisabled = BackgroundLocation.isBatteryOptimizationDisabled();
        reqs[3].status = batteryOptDisabled ? 'granted' : 'denied';
        reqs[3].action = async () => {
          await BackgroundLocation.openBatteryOptimizationSettings();
          // Recheck will happen when app comes back to foreground via AppState listener
        };
      }

      setRequirements([...reqs]);
      setChecking(false);

      // Check if all are granted
      const allGranted = reqs.every(r => r.status === 'granted');
      if (allGranted) {
        onAllRequirementsMet();
      }
    } catch (error) {
      console.error('Error checking requirements:', error);
      setChecking(false);
    }
  };

  // Recheck permissions when app comes back to foreground (user returns from settings)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      if (appState.current.match(/inactive|background/) && nextAppState === 'active' && visible) {
        // App came to foreground - recheck all permissions
        console.log('App came to foreground, rechecking permissions...');
        checkAllRequirements();
      }
      appState.current = nextAppState;
    });

    return () => {
      subscription?.remove();
    };
  }, [visible]);

  useEffect(() => {
    if (visible) {
      checkAllRequirements();
    }
  }, [visible]);

  const getStatusIcon = (status: Requirement['status']) => {
    switch (status) {
      case 'checking':
        return <ActivityIndicator size="small" color={theme.colors.primary} />;
      case 'granted':
        return <Ionicons name="checkmark-circle" size={22} color={theme.colors.success} />;
      case 'denied':
        return <Ionicons name="close-circle" size={22} color={theme.colors.danger} />;
      default:
        return <Ionicons name="help-circle" size={22} color={theme.colors.bodyText} />;
    }
  };

  const allGranted = requirements.length > 0 && requirements.every(r => r.status === 'granted');
  const hasAnyDenied = requirements.some(r => r.status === 'denied');

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onDismiss}
    >
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.handle} />

          <View style={styles.header}>
            <View style={styles.headerIcon}>
              <Ionicons name="shield-checkmark-outline" size={22} color={theme.colors.headingText} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.title} fontType="bold">{t('worker.permissions.setupRequired')}</Text>
              <Text style={styles.subtitle}>{t('worker.permissions.setupSubtitle')}</Text>
            </View>
          </View>

          <ScrollView
            style={styles.content}
            contentContainerStyle={styles.contentContainer}
            showsVerticalScrollIndicator={false}
          >
            {requirements.map((req) => (
              <View key={req.id} style={styles.requirementItem}>
                <View style={styles.requirementIcon}>
                  <Ionicons name={req.icon} size={18} color={theme.colors.headingText} />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.requirementTitle} fontType="bold">{req.title}</Text>
                  <Text style={styles.requirementDescription}>{req.description}</Text>
                  {req.status === 'denied' && req.action && (
                    <Button
                      title={t('worker.permissions.grant')}
                      onPress={req.action}
                      size="sm"
                      style={styles.grantButton}
                      icon={<Ionicons name="arrow-forward" size={14} color={theme.colors.pageBackground} />}
                    />
                  )}
                </View>
                <View style={styles.requirementStatus}>
                  {getStatusIcon(req.status)}
                </View>
              </View>
            ))}

            {allGranted && (
              <View style={styles.successBox}>
                <Ionicons name="checkmark-circle" size={22} color={theme.statusColors.successText} />
                <View style={styles.flex}>
                  <Text style={styles.successTitle} fontType="bold">{t('worker.permissions.allSet')}</Text>
                  <Text style={styles.successText}>{t('worker.permissions.allSetDesc')}</Text>
                </View>
              </View>
            )}

            {hasAnyDenied && !checking && (
              <View style={styles.infoBox}>
                <Ionicons name="information-circle-outline" size={18} color={theme.colors.iconColor} />
                <Text style={styles.infoText}>
                  <Text fontType="bold" style={styles.infoTitle}>{t('worker.permissions.whyNeeded')}</Text> {t('worker.permissions.whyNeededDesc')}
                </Text>
              </View>
            )}
          </ScrollView>

          <View style={[styles.actions, { paddingBottom: SHEET_PADDING + insets.bottom }]}>
            {!allGranted && (
              <Button
                type="outline"
                title={t('common.cancel')}
                onPress={onDismiss}
                size="lg"
                radius={INNER_RADIUS}
                style={styles.flex}
              />
            )}
            <Button
              title={allGranted ? t('worker.permissions.continueCheckIn') : t('worker.permissions.refreshStatus')}
              onPress={allGranted ? onAllRequirementsMet : checkAllRequirements}
              loading={checking}
              size="lg"
              radius={INNER_RADIUS}
              style={styles.flex}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: theme.colors.cardBackground,
    borderTopLeftRadius: theme.radius.xl,
    borderTopRightRadius: theme.radius.xl,
    maxHeight: '85%',
    overflow: 'hidden',
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: theme.colors.divider,
    marginTop: theme.spacing(1),
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    paddingHorizontal: SHEET_PADDING,
    paddingTop: theme.spacing(2),
    paddingBottom: theme.spacing(2),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.pageBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
  },
  subtitle: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  content: {
    flexGrow: 0,
  },
  contentContainer: {
    padding: SHEET_PADDING,
    gap: theme.spacing(1.5),
  },
  // One white item per permission, with the light outline.
  requirementItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(1.5),
    backgroundColor: theme.colors.cardBackground,
    padding: theme.spacing(2),
    borderRadius: INNER_RADIUS,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  requirementIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.pageBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  requirementTitle: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  requirementDescription: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    lineHeight: 18,
    marginTop: 2,
  },
  grantButton: {
    alignSelf: 'flex-start',
    marginTop: theme.spacing(1.5),
  },
  requirementStatus: {
    paddingTop: 6,
  },
  successBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(1.5),
    backgroundColor: theme.statusColors.successBackground,
    padding: theme.spacing(2),
    borderRadius: INNER_RADIUS,
  },
  successTitle: {
    fontSize: theme.fontSizes.md,
    color: theme.statusColors.successText,
  },
  successText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    lineHeight: 18,
    marginTop: 2,
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    backgroundColor: theme.colors.pageBackground,
    padding: theme.spacing(2),
    borderRadius: INNER_RADIUS,
  },
  infoTitle: {
    color: theme.colors.headingText,
  },
  infoText: {
    flex: 1,
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    lineHeight: 20,
  },
  actions: {
    flexDirection: 'row',
    gap: theme.spacing(1.5),
    paddingHorizontal: SHEET_PADDING,
    paddingTop: theme.spacing(2),
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
  },
});

export default CheckInRequirementsModal;
