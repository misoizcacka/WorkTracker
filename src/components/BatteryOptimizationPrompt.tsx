import React, { useState, useEffect } from 'react';
import { View, StyleSheet, Modal, TouchableOpacity, ScrollView, Platform } from 'react-native';
import { Text } from './Themed';
import { theme } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import * as BackgroundLocation from '../../modules/background-location';
import { useTranslation } from 'react-i18next';
import { Button } from './Button';

// Dialog: radius.xl with spacing(3) padding, so the boxes and buttons get the nested radius (16).
const DIALOG_PADDING = theme.spacing(3);
const INNER_RADIUS = theme.nestedRadius(theme.radius.xl, DIALOG_PADDING);

interface BatteryOptimizationPromptProps {
  visible: boolean;
  onDismiss: () => void;
  onSettingsOpened: () => void;
}

const BatteryOptimizationPrompt: React.FC<BatteryOptimizationPromptProps> = ({
  visible,
  onDismiss,
  onSettingsOpened
}) => {
  const { t } = useTranslation();
  const [manufacturer, setManufacturer] = useState('');

  useEffect(() => {
    if (Platform.OS === 'android') {
      const mfr = BackgroundLocation.getDeviceManufacturer().toLowerCase();
      setManufacturer(mfr);
    }
  }, []);

  const handleOpenSettings = async () => {
    try {
      await BackgroundLocation.openBatteryOptimizationSettings();
      onSettingsOpened();
    } catch (error) {
      console.error('Failed to open battery settings:', error);
    }
  };

  const getDeviceSteps = () => {
    switch (manufacturer) {
      case 'samsung':
        return [
          t('worker.batteryOptimization.steps.tapOpenSettings'),
          t('worker.batteryOptimization.steps.selectUnrestricted'),
          t('worker.batteryOptimization.steps.samsungBackgroundLimits'),
          t('worker.batteryOptimization.steps.samsungSleepingApps'),
        ];
      
      case 'xiaomi':
      case 'redmi':
        return [
          t('worker.batteryOptimization.steps.tapOpenSettings'),
          t('worker.batteryOptimization.steps.xiaomiNoRestrictions'),
          t('worker.batteryOptimization.steps.xiaomiBatteryPerformance'),
          t('worker.batteryOptimization.steps.xiaomiChooseApps'),
        ];
      
      case 'huawei':
      case 'honor':
        return [
          t('worker.batteryOptimization.steps.tapOpenSettings'),
          t('worker.batteryOptimization.steps.allowBackgroundActivity'),
          t('worker.batteryOptimization.steps.huaweiAppLaunch'),
          t('worker.batteryOptimization.steps.huaweiManageManually'),
          t('worker.batteryOptimization.steps.huaweiEnableLaunch'),
        ];
      
      case 'oppo':
      case 'realme':
        return [
          t('worker.batteryOptimization.steps.tapOpenSettings'),
          t('worker.batteryOptimization.steps.allowBackgroundActivity'),
          t('worker.batteryOptimization.steps.oppoBatterySaver'),
          t('worker.batteryOptimization.steps.oppoBatterySaverExceptions'),
        ];
      
      case 'oneplus':
        return [
          t('worker.batteryOptimization.steps.tapOpenSettings'),
          t('worker.batteryOptimization.steps.selectDontOptimize'),
          t('worker.batteryOptimization.steps.oneplusBatteryOptimization'),
          t('worker.batteryOptimization.steps.oneplusFindApp'),
        ];
      
      default:
        return [
          t('worker.batteryOptimization.steps.tapOpenSettings'),
          t('worker.batteryOptimization.steps.selectUnrestricted'),
          t('worker.batteryOptimization.steps.accurateTracking'),
        ];
    }
  };

  // "Open Settings" opens the battery optimization list (not a per-app dialog), so the worker
  // first has to find the app in that list.
  const getInstructions = () => {
    const [first, ...rest] = getDeviceSteps();
    return [first, t('worker.batteryOptimization.steps.findAppInList'), ...rest];
  };

  const getDeviceName = () => {
    switch (manufacturer) {
      case 'samsung': return 'Samsung';
      case 'xiaomi': return 'Xiaomi';
      case 'redmi': return 'Redmi';
      case 'huawei': return 'Huawei';
      case 'honor': return 'Honor';
      case 'oppo': return 'Oppo';
      case 'realme': return 'Realme';
      case 'oneplus': return 'OnePlus';
      default: return 'Android';
    }
  };

  if (Platform.OS !== 'android') {
    return null;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onDismiss}
    >
      <View style={styles.overlay}>
        <View style={styles.dialog}>
          <View style={styles.header}>
            <View style={styles.headerIcon}>
              <Ionicons name="battery-charging-outline" size={22} color={theme.colors.warning} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.title} fontType="bold">{t('worker.batteryOptimization.title')}</Text>
              <Text style={styles.subtitle}>
                {t('worker.batteryOptimization.setupRequired', { device: getDeviceName() })}
              </Text>
            </View>
          </View>

          <ScrollView style={styles.content} contentContainerStyle={styles.contentContainer} showsVerticalScrollIndicator={false}>
            <Text style={styles.description}>{t('worker.batteryOptimization.description')}</Text>

            <View style={styles.instructionsList}>
              {getInstructions().map((instruction, index) => (
                <View key={index} style={styles.instructionItem}>
                  <View style={styles.stepNumber}>
                    <Text style={styles.stepNumberText} fontType="bold">{index + 1}</Text>
                  </View>
                  <Text style={styles.instructionText}>{instruction}</Text>
                </View>
              ))}
            </View>

            <View style={styles.whyBox}>
              <Ionicons name="information-circle-outline" size={18} color={theme.colors.iconColor} />
              <Text style={styles.whyText}>
                <Text fontType="bold" style={styles.whyTitle}>{t('worker.batteryOptimization.whyTitle')}</Text> {t('worker.batteryOptimization.whyText', { device: getDeviceName() })}
              </Text>
            </View>
          </ScrollView>

          <View style={styles.actions}>
            <Button
              type="outline"
              title={t('worker.batteryOptimization.later')}
              onPress={onDismiss}
              size="lg"
              radius={INNER_RADIUS}
              style={styles.flex}
            />
            <Button
              title={t('worker.batteryOptimization.openSettings')}
              onPress={handleOpenSettings}
              size="lg"
              radius={INNER_RADIUS}
              style={styles.flex}
              icon={<Ionicons name="settings-outline" size={18} color={theme.colors.pageBackground} />}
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
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing(2),
  },
  dialog: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    width: '100%',
    maxWidth: 500,
    maxHeight: '85%',
    overflow: 'hidden',
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    padding: DIALOG_PADDING,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.warningMuted,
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
    padding: DIALOG_PADDING,
  },
  description: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    marginBottom: theme.spacing(2.5),
    lineHeight: 22,
  },
  instructionsList: {
    gap: theme.spacing(1.5),
    marginBottom: theme.spacing(2.5),
  },
  instructionItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(1.5),
  },
  stepNumber: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumberText: {
    color: theme.colors.pageBackground,
    fontSize: theme.fontSizes.sm,
  },
  instructionText: {
    flex: 1,
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
    lineHeight: 22,
    paddingTop: 2,
  },
  whyBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: theme.colors.pageBackground,
    padding: theme.spacing(2),
    borderRadius: INNER_RADIUS,
    gap: theme.spacing(1),
  },
  whyTitle: {
    color: theme.colors.headingText,
  },
  whyText: {
    flex: 1,
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    lineHeight: 20,
  },
  actions: {
    flexDirection: 'row',
    padding: DIALOG_PADDING,
    gap: theme.spacing(1.5),
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
  },
});

export default BatteryOptimizationPrompt;
