import React from 'react';
import { StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Text } from './Themed';
import { theme } from '../theme';
import { useControlScale } from './controlScale';

interface SegmentedControlProps {
  values: string[];
  selectedIndex: number;
  /** Same event shape as @react-native-segmented-control, so screens did not need to change. */
  onChange: (event: { nativeEvent: { selectedSegmentIndex: number } }) => void;
  style?: ViewStyle | ViewStyle[];
  disabled?: boolean;
}

/**
 * Pill-shaped segmented control. Same height and corner shape as buttons and inputs.
 * The platform control it replaces has a fixed corner shape on iOS and cannot match the rest of the app.
 */
const SegmentedControl: React.FC<SegmentedControlProps> = ({ values, selectedIndex, onChange, style, disabled }) => {
  const scale = useControlScale();
  const flat = (StyleSheet.flatten(style) || {}) as ViewStyle;
  const { width, alignSelf, marginTop, marginBottom, marginLeft, marginRight, margin, flex } = flat;

  return (
    <View
      style={[
        styles.track,
        { height: scale.md.height, borderRadius: scale.radius },
        { width, alignSelf, marginTop, marginBottom, marginLeft, marginRight, margin, flex },
        disabled && { opacity: 0.5 },
      ]}
      accessibilityRole="tablist"
    >
      {values.map((label, index) => {
        const active = index === selectedIndex;
        return (
          <TouchableOpacity
            key={`${label}-${index}`}
            style={[styles.segment, { borderRadius: scale.radius }, active && styles.segmentActive]}
            onPress={() => !disabled && onChange({ nativeEvent: { selectedSegmentIndex: index } })}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
          >
            <Text
              style={[styles.label, { fontSize: scale.md.fontSize }, active && styles.labelActive]}
              fontType={active ? 'medium' : 'regular'}
              numberOfLines={1}
            >
              {label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    alignItems: 'stretch',
    padding: 3,
    backgroundColor: theme.colors.primaryMuted,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: theme.spacing(1.5),
  },
  segmentActive: {
    backgroundColor: theme.colors.primary,
  },
  label: {
    color: theme.colors.bodyText,
    textAlign: 'center',
  },
  labelActive: {
    color: '#ffffff',
  },
});

export default SegmentedControl;
