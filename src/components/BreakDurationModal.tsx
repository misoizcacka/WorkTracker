import React, { useState, useEffect, useMemo } from 'react';
import { Modal, View, StyleSheet, TouchableOpacity, ActivityIndicator, Platform } from 'react-native';
import { TextInput } from './Input';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Themed';
import { Button } from './Button';
import { theme } from '../theme';
import { useTranslation } from 'react-i18next';

const QUICK_SELECT = [0, 15, 30, 45, 60];
const DEFAULT_BREAK_MINUTES = 30;

// Bottom sheet: radius.xl with spacing(3) padding, so controls inside get the nested radius (16).
const SHEET_PADDING = theme.spacing(3);
const INNER_RADIUS = theme.nestedRadius(theme.radius.xl, SHEET_PADDING);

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
    // Strip non-numeric characters: only whole numbers allowed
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
        <View style={styles.sheet}>
          <View style={styles.handle} />

          {/* Header */}
          <View style={styles.header}>
            <View style={styles.flex}>
              <Text style={styles.title} fontType="bold">{t('worker.breakDuration.title')}</Text>
              <Text style={styles.subtitle}>{t('worker.breakDuration.subtitle')}</Text>
            </View>
            <TouchableOpacity style={styles.closeButton} onPress={onCancel} disabled={isLoading}>
              <Ionicons name="close" size={20} color={theme.colors.bodyText} />
            </TouchableOpacity>
          </View>

          <View style={styles.body}>
            {/* Numeric input */}
            <View>
              <Text style={styles.sectionLabel} fontType="bold">{t('worker.breakDuration.inputLabel')}</Text>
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
            </View>

            {hasRecordedBreaks ? (
              <View style={styles.notice}>
                <Ionicons name="cafe-outline" size={16} color={theme.colors.iconColor} />
                <Text style={styles.noticeText}>
                  {t('worker.breakDuration.recordedBreaks', { minutes: recordedBreakMinutes, count: recordedBreakCount })}
                  {breakMinutes !== null && breakMinutes !== startValue ? '\n' + t('worker.breakDuration.changedFromRecorded') : ''}
                </Text>
              </View>
            ) : null}

            {/* Quick select */}
            <View>
              <Text style={styles.sectionLabel} fontType="bold">{t('worker.breakDuration.quickSelect')}</Text>
              <View style={styles.quickRow}>
                {QUICK_SELECT.map(val => {
                  const isSelected = inputValue === String(val);
                  return (
                    <TouchableOpacity
                      key={val}
                      style={[styles.quickButton, isSelected && styles.quickButtonSelected]}
                      onPress={() => handleQuickSelect(val)}
                      disabled={isLoading}
                      activeOpacity={0.8}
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
            </View>

            {/* Live summary */}
            <View style={styles.summary}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('worker.breakDuration.workedTime')}</Text>
                <Text style={styles.summaryValue}>{formatDuration(workedMinutes)}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('worker.breakDuration.breakTime')}</Text>
                <Text style={styles.summaryValue}>
                  {breakMinutes !== null && breakMinutes >= 0 ? formatDuration(breakMinutes) : '—'}
                </Text>
              </View>
              <View style={[styles.summaryRow, styles.summaryRowPayable]}>
                <Text style={styles.payableLabel} fontType="bold">{t('worker.breakDuration.payableTime')}</Text>
                <Text
                  style={[styles.payableValue, !isValid && styles.payableValueInvalid]}
                  fontType="bold"
                >
                  {isValid && payableMinutes !== null ? formatDuration(payableMinutes) : t('worker.breakDuration.durationHoursMinutes', { hours: 0, minutes: 0 })}
                </Text>
              </View>
            </View>
          </View>

          {/* Footer: checking out is red, like the check-out button */}
          <View style={[styles.footer, { paddingBottom: SHEET_PADDING + insets.bottom }]}>
            <Button
              type="outline"
              title={t('common.cancel')}
              onPress={onCancel}
              disabled={isLoading}
              radius={INNER_RADIUS}
              size="lg"
              style={styles.flex}
            />
            <Button
              type="danger"
              title={t('worker.breakDuration.confirmCheckout')}
              onPress={handleConfirm}
              disabled={!isValid}
              loading={isLoading}
              radius={INNER_RADIUS}
              size="lg"
              style={styles.confirmButton}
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
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    borderTopLeftRadius: theme.radius.xl,
    borderTopRightRadius: theme.radius.xl,
    backgroundColor: theme.colors.cardBackground,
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
    alignItems: 'flex-start',
    gap: theme.spacing(2),
    paddingHorizontal: SHEET_PADDING,
    paddingTop: theme.spacing(2),
    paddingBottom: theme.spacing(2),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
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
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  body: {
    padding: SHEET_PADDING,
    gap: theme.spacing(2.5),
  },
  // Small section labels, the same as in the other dialogs.
  sectionLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: theme.spacing(1),
  },
  // Inputs: light gray with the light outline.
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.pageBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: INNER_RADIUS,
    paddingHorizontal: theme.spacing(2),
    height: 56,
  },
  inputWrapperError: {
    borderColor: theme.colors.danger,
  },
  input: {
    flex: 1,
    fontSize: 26,
    fontWeight: '600',
    color: theme.colors.headingText,
    height: '100%',
  },
  inputSuffix: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    marginLeft: 8,
  },
  errorText: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.danger,
    marginTop: theme.spacing(0.75),
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    backgroundColor: theme.colors.pageBackground,
    borderRadius: INNER_RADIUS,
    padding: theme.spacing(1.5),
  },
  noticeText: {
    flex: 1,
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    lineHeight: 20,
  },
  quickRow: {
    flexDirection: 'row',
    gap: theme.spacing(1),
  },
  // Choice buttons: white with the outline; the selected one is primaryMuted.
  quickButton: {
    flex: 1,
    height: 44,
    borderRadius: INNER_RADIUS,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  quickButtonSelected: {
    backgroundColor: theme.colors.primaryMuted,
    borderColor: theme.colors.primaryMuted,
  },
  quickButtonText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
  },
  quickButtonTextSelected: {
    color: theme.colors.headingText,
  },
  summary: {
    backgroundColor: theme.colors.pageBackground,
    borderRadius: INNER_RADIUS,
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
    borderTopColor: theme.colors.divider,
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
    color: theme.colors.headingText,
  },
  payableValueInvalid: {
    color: theme.colors.disabledText,
  },
  footer: {
    flexDirection: 'row',
    gap: theme.spacing(1.5),
    paddingHorizontal: SHEET_PADDING,
    paddingTop: theme.spacing(2),
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
  },
  confirmButton: {
    flex: 2,
  },
});

export default BreakDurationModal;
