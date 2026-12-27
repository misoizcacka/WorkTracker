import React from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Themed';
import { theme } from '../theme';

interface SegmentedFilterProps<T extends string> {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

/**
 * A row of options where exactly one is chosen: white pill with the light outline, the chosen one
 * primaryMuted. Same look as the filters on the projects, payroll and access-log pages.
 */
export function SegmentedFilter<T extends string>({ options, value, onChange }: SegmentedFilterProps<T>) {
  return (
    <View style={styles.segmented} accessibilityRole="tablist">
      {options.map(option => {
        const isActive = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            style={(state: any) => [styles.segment, state.hovered && !isActive && styles.segmentHovered, isActive && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, isActive && styles.segmentTextActive]} fontType="medium">{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  segmented: {
    flexDirection: 'row',
    height: 36,
    padding: 3,
    gap: 2,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: theme.radius.pill,
  },
  segment: {
    paddingHorizontal: theme.spacing(1.5),
    justifyContent: 'center',
    borderRadius: theme.radius.pill,
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  segmentHovered: { backgroundColor: theme.colors.pageBackground },
  segmentActive: { backgroundColor: theme.colors.primaryMuted },
  segmentText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  segmentTextActive: { color: theme.colors.primary },
});
