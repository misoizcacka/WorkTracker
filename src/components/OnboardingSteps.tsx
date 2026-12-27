import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text } from './Themed';
import { theme } from '../theme';

/**
 * Owner signup, after the signup form itself: verify the email, choose the plan and pay, then
 * enter the company details. "Account" is listed first and shown as done, so owners see where
 * they are and how much is left. The signup form has no tracker (not standard there).
 */
export type OnboardingStep = 'account' | 'verify' | 'plan' | 'company';
const STEPS: OnboardingStep[] = ['account', 'verify', 'plan', 'company'];
const ICONS: Record<OnboardingStep, keyof typeof Ionicons.glyphMap> = {
  account: 'person-outline',
  verify: 'mail-outline',
  plan: 'card-outline',
  company: 'business-outline',
};

// The tracker card needs room next to the page's card; below this width a compact bar is shown.
const WIDE_BREAKPOINT = 900;
const TRACKER_WIDTH = 240;

// Tracker card: radius.xl with spacing(2) padding, so the step rows get the nested radius.
const PANEL_PADDING = theme.spacing(2);
const ROW_RADIUS = theme.nestedRadius(theme.radius.lg, PANEL_PADDING);
const ICON_BOX = 32;

interface Props {
  step: OnboardingStep;
  /** The current step is finished too (e.g. the payment success page). */
  completed?: boolean;
  children: React.ReactNode;
}

/** Places the step tracker next to (wide) or above (narrow) the page's card. */
export function OnboardingLayout({ step, completed = false, children }: Props) {
  const { width } = useWindowDimensions();
  const wide = width >= WIDE_BREAKPOINT;
  // Empty column on the right keeps the card centred on the page when there is room for it.
  const balanced = width >= 1240;

  if (!wide) {
    return (
      <View style={styles.narrowWrap}>
        <CompactSteps step={step} completed={completed} />
        {children}
      </View>
    );
  }

  return (
    <View style={styles.wideRow}>
      <View style={styles.trackerColumn}>
        <StepsPanel step={step} completed={completed} />
      </View>
      <View style={styles.contentColumn}>{children}</View>
      {balanced ? <View style={styles.trackerColumn} /> : null}
    </View>
  );
}

function stateOf(index: number, currentIndex: number, completed: boolean): 'done' | 'current' | 'upcoming' {
  if (index < currentIndex || (index === currentIndex && completed)) return 'done';
  if (index === currentIndex) return 'current';
  return 'upcoming';
}

function ProgressBar({ step, completed }: { step: OnboardingStep; completed: boolean }) {
  const currentIndex = STEPS.indexOf(step);
  return (
    <View style={styles.segments}>
      {STEPS.map((s, index) => {
        const state = stateOf(index, currentIndex, completed);
        return <View key={s} style={[styles.segment, state === 'done' && styles.segmentDone, state === 'current' && styles.segmentCurrent]} />;
      })}
    </View>
  );
}

/** White card with the light outline: step count, progress bar, one row per step. */
function StepsPanel({ step, completed }: { step: OnboardingStep; completed: boolean }) {
  const { t } = useTranslation();
  const currentIndex = STEPS.indexOf(step);
  return (
    <View style={styles.panel}>
      <Text style={styles.panelEyebrow} fontType="bold">{t('onboarding.stepOf', { current: currentIndex + 1, total: STEPS.length })}</Text>
      <ProgressBar step={step} completed={completed} />

      <View style={styles.rows} accessibilityRole="list">
        {STEPS.map((s, index) => {
          const state = stateOf(index, currentIndex, completed);
          return (
            <View
              key={s}
              style={[styles.row, state === 'current' && styles.rowCurrent]}
              accessibilityState={{ selected: state === 'current' }}
            >
              <View style={[styles.iconBox, state === 'done' && styles.iconBoxDone, state === 'current' && styles.iconBoxCurrent]}>
                <Ionicons
                  name={state === 'done' ? 'checkmark' : ICONS[s]}
                  size={16}
                  color={state === 'upcoming' ? theme.colors.disabledText : state === 'done' ? theme.colors.cardBackground : theme.colors.headingText}
                />
              </View>
              <Text
                style={[styles.rowLabel, state === 'done' && styles.rowLabelDone, state === 'upcoming' && styles.rowLabelUpcoming]}
                fontType={state === 'current' ? 'bold' : 'regular'}
                numberOfLines={2}
              >
                {t(`onboarding.steps.${s}`)}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function CompactSteps({ step, completed }: { step: OnboardingStep; completed: boolean }) {
  const { t } = useTranslation();
  const currentIndex = STEPS.indexOf(step);
  return (
    <View style={styles.compact}>
      <View style={styles.compactHeader}>
        <View style={styles.iconBoxCurrent}>
          <Ionicons name={ICONS[step]} size={14} color={theme.colors.headingText} />
        </View>
        <Text style={styles.compactLabel} fontType="bold" numberOfLines={1}>{t(`onboarding.steps.${step}`)}</Text>
        <Text style={styles.compactStepOf}>{t('onboarding.stepOf', { current: currentIndex + 1, total: STEPS.length })}</Text>
      </View>
      <ProgressBar step={step} completed={completed} />
    </View>
  );
}

const styles = StyleSheet.create({
  narrowWrap: {
    width: '100%',
    alignItems: 'center',
  },
  wideRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing(4),
  },
  trackerColumn: {
    width: TRACKER_WIDTH,
  },
  contentColumn: {
    flexShrink: 1,
    maxWidth: 600,
    width: '100%',
    alignItems: 'center',
  },
  panel: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: PANEL_PADDING,
  },
  panelEyebrow: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: theme.spacing(1),
    paddingHorizontal: theme.spacing(0.5),
  },
  segments: {
    flexDirection: 'row',
    gap: 4,
  },
  segment: {
    flex: 1,
    height: 4,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.cardBorder,
  },
  segmentDone: {
    backgroundColor: theme.colors.primary,
  },
  // Half-filled look for the step in progress.
  segmentCurrent: {
    backgroundColor: theme.colors.borderColor,
  },
  rows: {
    marginTop: theme.spacing(2),
    gap: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    paddingVertical: theme.spacing(1),
    paddingHorizontal: theme.spacing(1),
    borderRadius: ROW_RADIUS,
  },
  // The step you are on: light gray row, like a selected item.
  rowCurrent: {
    backgroundColor: theme.colors.primaryMuted,
  },
  iconBox: {
    width: ICON_BOX,
    height: ICON_BOX,
    borderRadius: ICON_BOX / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.pageBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  iconBoxDone: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  iconBoxCurrent: {
    width: ICON_BOX,
    height: ICON_BOX,
    borderRadius: ICON_BOX / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  rowLabel: {
    flex: 1,
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  rowLabelDone: {
    color: theme.colors.bodyText,
  },
  rowLabelUpcoming: {
    color: theme.colors.disabledText,
  },
  compact: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
    gap: theme.spacing(1.25),
  },
  compactHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
  },
  compactLabel: {
    flex: 1,
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  compactStepOf: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
  },
});
