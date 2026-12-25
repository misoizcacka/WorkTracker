import React, { useState, useEffect, useMemo } from 'react';
import { Modal, View, StyleSheet, TouchableOpacity, ActivityIndicator, Platform } from 'react-native';
import { TextInput } from './Input';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Themed';
import { Card } from './Card';
import { Button } from './Button';
import { theme } from '../theme';
import { useTranslation } from 'react-i18next';

const QUICK_SELECT = [0, 15, 30, 45, 60];
const DEFAULT_BREAK_MINUTES = 30;

interface BreakDurationModalProps {
  visible: boolean;
  workedMinutes: number;        // total worked time in minutes
  /** Minutes recorded with the break button, and how many breaks. The dialog starts with these. */
  recordedBreakMinutes?: number;
  recordedBreakCount?: number;
  onConfirm: (breakMinutes: number) => void;
  onCancel: () => void;
  isLoading?: boolean;
}


const BreakDurationModal: React.FC<BreakDurationModalProps> = ({
  visible,
  workedMinutes,
  recordedBreakMinutes = 0,
  recordedBreakCount = 0,
  onConfirm,
  onCancel,
  isLoading = false,
}) => {
  const { t } = useTranslation();
  const [inputValue, setInputValue] = useState(String(DEFAULT_BREAK_MINUTES));
    const insets = useSafeAreaInsets();

  const formatDuration = (minutes: number): string => {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hours === 0) return t('worker.breakDuration.durationMinutes', { minutes: mins });
    if (mins === 0) return t('worker.breakDuration.durationHours', { hours });
    return t('worker.breakDuration.durationHoursMinutes', { hours, minutes: mins });
  };

  const hasRecordedBreaks = recordedBreakCount > 0;
  const startValue = hasRecordedBreaks ? Math.min(recordedBreakMinutes, workedMinutes) : DEFAULT_BREAK_MINUTES;

  // Each time the dialog opens: the breaks recorded with the break button, or the default.
  useEffect(() => {
    if (visible) {
      setInputValue(String(startValue));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const breakMinutes = useMemo(() => {
    const parsed = parseInt(inputValue, 10);
    return isNaN(parsed) ? null : parsed;
  }, [inputValue]);

  const payableMinutes = useMemo(() => {
    if (breakMinutes === null) return null;
    return workedMinutes - breakMinutes;
  }, [workedMinutes, breakMinutes]);

  const validationError = useMemo(() => {
    if (inputValue === '' || inputValue === null) return t('worker.breakDuration.errorRequired');
    if (breakMinutes === null || isNaN(breakMinutes)) return t('worker.breakDuration.errorRequired');
    if (breakMinutes < 0) return t('worker.breakDuration.errorNegative');
    if (breakMinutes > workedMinutes) return t('worker.breakDuration.errorExceedsWorked');
    return null;
  }, [inputValue, breakMinutes, workedMinutes, t]);

  const isValid = validationError === null && breakMinutes !== null;

  const handleInputChange = (text: string) => {
    // Strip non-numeric characters â€” only whole numbers allowed
    const cleaned = text.replace(/[^0-9]/g, '');
    setInputValue(cleaned);
  };

  const handleQuickSelect = (minutes: number) => {
    setInputValue(String(minutes));
  };

  const handleConfirm = () => {
    if (!isValid || breakMinutes === null || isLoading) return;
    // Immediately call onConfirm to prevent double-tap issues
    onConfirm(breakMinutes);
  };

  return (
    <Modal
      animationType="fade"
      transparent
      visible={visible}
      onRequestClose={onCancel}
    >
      <View style={styles.overlay}>
        <View style={styles.container}>
          <Card style={styles.card}>
            {/* Header */}
            <View style={styles.header}>
              <View>
                <Text style={styles.title} fontType="bold">{t('worker.breakDuration.title')}</Text>
                <Text style={styles.subtitle}>{t('worker.breakDuration.subtitle')}</Text>
              </View>
              <TouchableOpacity style={styles.closeButton} onPress={onCancel} disabled={isLoading}>
                <Ionicons name="close" size={22} color={theme.colors.bodyText} />
              </TouchableOpacity>
            </View>

            <View style={styles.body}>
              {/* Numeric input */}
              <Text style={styles.inputLabel} fontType="bold">{t('worker.breakDuration.inputLabel')}</Text>
              <View style={[styles.inputWrapper, validationError && styles.inputWrapperError]}>
                <TextInput
                  style={styles.input}
                  value={inputValue}
                  onChangeText={handleInputChange}
                  keyboardType="number-pad"
                  maxLength={4}
                  selectTextOnFocus
                  placeholderTextColor={theme.colors.disabledText}
                  editable={!isLoading}
                />
                <Text style={styles.inputSuffix}>{t('worker.breakDuration.minutesSuffix')}</Text>
              </View>
              {validationError ? (
                <Text style={styles.errorText}>{validationError}</Text>
              ) : null}

              {hasRecordedBreaks ? (
                <View style={styles.recordedBox}>
                  <Ionicons name="cafe-outline" size={16} color={theme.colors.bodyText} />
                  <Text style={styles.recordedText}>
                    {t('worker.breakDuration.recordedBreaks', { minutes: recordedBreakMinutes, count: recordedBreakCount })}
                    {breakMinutes !== null && breakMinutes !== startValue ? '\n' + t('worker.breakDuration.changedFromRecorded') : ''}
                  </Text>
                </View>
              ) : null}

              {/* Quick select */}
              <Text style={styles.quickLabel} fontType="bold">{t('worker.breakDuration.quickSelect')}</Text>
              <View style={styles.quickRow}>
                {QUICK_SELECT.map(val => {
                  const isSelected = inputValue === String(val);
                  return (
                    <TouchableOpacity
                      key={val}
                      style={[styles.quickButton, isSelected && styles.quickButtonSelected]}
                      onPress={() => handleQuickSelect(val)}
                      disabled={isLoading}
                    >
                      <Text
                        style={[styles.quickButtonText, isSelected && styles.quickButtonTextSelected]}
                        fontType={isSelected ? 'bold' : 'regular'}
                      >
                        {val}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Live summary */}
              <View style={styles.summary}>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>{t('worker.breakDuration.workedTime')}</Text>
                  <Text style={styles.summaryValue} fontType="medium">
                    {formatDuration(workedMinutes)}
                  </Text>
                </View>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>{t('worker.breakDuration.breakTime')}</Text>
                  <Text style={styles.summaryValue} fontType="medium">
                    {breakMinutes !== null && breakMinutes >= 0 ? formatDuration(breakMinutes) : '—'}
                  </Text>
                </View>
                <View style={[styles.summaryRow, styles.summaryRowPayable]}>
                  <Text style={styles.payableLabel} fontType="bold">{t('worker.breakDuration.payableTime')}</Text>
                  <Text
                    style={[
                      styles.payableValue,
                      { color: isValid ? theme.colors.primary : theme.colors.disabledText },
                    ]}
                    fontType="bold"
                  >
                    {isValid && payableMinutes !== null ? formatDuration(payableMinutes) : t('worker.breakDuration.durationHoursMinutes', { hours: 0, minutes: 0 })}
                  </Text>
                </View>
              </View>
            </View>

            {/* Footer */}
            <View style={[styles.footer, { paddingBottom: theme.spacing(3) + insets.bottom }]}>
              <TouchableOpacity
                style={styles.cancelButton}
                onPress={onCancel}
                disabled={isLoading}
              >
                <Text style={styles.cancelText} fontType="medium">{t('common.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.confirmButton, (!isValid || isLoading) && styles.confirmButtonDisabled]}
                onPress={handleConfirm}
                disabled={!isValid || isLoading}
                activeOpacity={0.7}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Text style={styles.confirmText} fontType="bold">{t('worker.breakDuration.confirmCheckout')}</Text>
                )}
              </TouchableOpacity>
            </View>
          </Card>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  container: {
    width: '100%',
  },
  card: {
    padding: 0,
    borderRadius: 0,
    borderTopLeftRadius: theme.radius.xl,
    borderTopRightRadius: theme.radius.xl,
    backgroundColor: theme.colors.cardBackground,
    overflow: 'hidden',
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: theme.colors.borderColor,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: theme.spacing(3),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderColor,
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
  closeButton: {
    backgroundColor: theme.colors.pageBackground,
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
  },
  body: {
    padding: theme.spacing(3),
    gap: theme.spacing(2),
  },
  inputLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: theme.spacing(0.5),
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.pageBackground,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing(2),
    height: 52,
  },
  inputWrapperError: {
    borderColor: theme.colors.danger,
  },
  input: {
    flex: 1,
    fontSize: 28,
    fontWeight: '600',
    color: theme.colors.headingText,
    height: '100%',
  },
  inputSuffix: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    marginLeft: 8,
  },
  recordedBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    backgroundColor: theme.colors.pageBackground,
    borderRadius: theme.radius.md,
    padding: theme.spacing(1.5),
  },
  recordedText: {
    flex: 1,
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    lineHeight: 20,
  },
  errorText: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.danger,
    marginTop: -theme.spacing(1),
  },
  quickLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: theme.spacing(0.5),
  },
  quickRow: {
    flexDirection: 'row',
    gap: theme.spacing(1),
  },
  quickButton: {
    flex: 1,
    height: 40,
    borderRadius: theme.radius.md,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: theme.colors.pageBackground,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  quickButtonSelected: {
    backgroundColor: theme.colors.primaryMuted,
    borderColor: theme.colors.primary,
  },
  quickButtonText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
  },
  quickButtonTextSelected: {
    color: theme.colors.primary,
  },
  summary: {
    backgroundColor: theme.colors.pageBackground,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    padding: theme.spacing(2),
    gap: theme.spacing(1),
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryRowPayable: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.borderColor,
    paddingTop: theme.spacing(1),
    marginTop: theme.spacing(0.5),
  },
  summaryLabel: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
  },
  summaryValue: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.headingText,
  },
  payableLabel: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  payableValue: {
    fontSize: theme.fontSizes.md,
  },
  footer: {
    flexDirection: 'row',
    gap: theme.spacing(1.5),
    padding: theme.spacing(3),
    borderTopWidth: 1,
    borderTopColor: theme.colors.borderColor,
  },
  cancelButton: {
    flex: 1,
    height: 50,
    borderRadius: theme.radius.md,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: theme.colors.pageBackground,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  cancelText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
  },
  confirmButton: {
    flex: 2,
    height: 50,
    borderRadius: theme.radius.md,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: theme.colors.danger,
  },
  confirmButtonDisabled: {
    opacity: 0.5,
  },
  confirmText: {
    color: 'white',
    fontSize: theme.fontSizes.md,
  },
});

export default BreakDurationModal;






