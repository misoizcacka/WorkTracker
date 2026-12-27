import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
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

// The tracker needs room next to the page's card; below this width a one-line version is shown.
const WIDE_BREAKPOINT = 900;
const TRACKER_WIDTH = 200;

const DOT = 10;
const LINE = 2;
const ROW_HEIGHT = 44;

type StepState = 'done' | 'current' | 'upcoming';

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
  const balanced = width >= 1200;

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
        <VerticalSteps step={step} completed={completed} />
      </View>
      <View style={styles.contentColumn}>{children}</View>
      {balanced ? <View style={styles.trackerColumn} /> : null}
    </View>
  );
}

function stateOf(index: number, currentIndex: number, completed: boolean): StepState {
  if (index < currentIndex || (index === currentIndex && completed)) return 'done';
  if (index === currentIndex) return 'current';
  return 'upcoming';
}

/** A thin vertical line with a dot and a label per step. */
function VerticalSteps({ step, completed }: { step: OnboardingStep; completed: boolean }) {
  const { t } = useTranslation();
  const currentIndex = STEPS.indexOf(step);
  return (
    <View accessibilityRole="list">
      {STEPS.map((s, index) => {
        const state = stateOf(index, currentIndex, completed);
        const isLast = index === STEPS.length - 1;
        // The line below a dot is dark once that step is done.
        const lineDone = state === 'done';
        return (
          <View key={s} style={styles.row} accessibilityState={{ selected: state === 'current' }}>
            <View style={styles.rail}>
              <View style={[styles.dot, state === 'done' && styles.dotDone, state === 'current' && styles.dotCurrent]} />
              {!isLast ? <View style={[styles.line, lineDone && styles.lineDone]} /> : null}
            </View>
            <Text
              style={[styles.label, state === 'done' && styles.labelDone, state === 'upcoming' && styles.labelUpcoming]}
              fontType={state === 'current' ? 'bold' : 'regular'}
              numberOfLines={1}
            >
              {t(`onboarding.steps.${s}`)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** Narrow screens: one line of text above the card. */
function CompactSteps({ step }: { step: OnboardingStep; completed: boolean }) {
  const { t } = useTranslation();
  const currentIndex = STEPS.indexOf(step);
  return (
    <Text style={styles.compact} numberOfLines={1}>
      {t('onboarding.stepOf', { current: currentIndex + 1, total: STEPS.length })}
      {'  ·  '}
      <Text style={styles.compactLabel} fontType="bold">{t(`onboarding.steps.${step}`)}</Text>
    </Text>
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
  row: {
    flexDirection: 'row',
    height: ROW_HEIGHT,
    gap: theme.spacing(1.5),
  },
  // Dot at the top of each row, line from the dot down to the next one.
  rail: {
    width: DOT,
    alignItems: 'center',
    paddingTop: 4,
  },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    backgroundColor: theme.colors.cardBorder,
  },
  dotDone: {
    backgroundColor: theme.colors.primary,
  },
  // Ring: the step you are on.
  dotCurrent: {
    backgroundColor: theme.colors.cardBackground,
    borderWidth: LINE,
    borderColor: theme.colors.primary,
  },
  line: {
    flex: 1,
    width: LINE,
    marginTop: 4,
    marginBottom: -4,
    borderRadius: LINE / 2,
    backgroundColor: theme.colors.cardBorder,
  },
  lineDone: {
    backgroundColor: theme.colors.primary,
  },
  label: {
    flex: 1,
    fontSize: theme.fontSizes.sm,
    lineHeight: 18,
    color: theme.colors.headingText,
  },
  labelDone: {
    color: theme.colors.bodyText,
  },
  labelUpcoming: {
    color: theme.colors.disabledText,
  },
  compact: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    marginBottom: theme.spacing(2),
    textAlign: 'center',
  },
  compactLabel: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.headingText,
  },
});
