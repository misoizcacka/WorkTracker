import React from 'react';
import { StyleSheet } from 'react-native';
import { Dropdown as RNDropdown } from 'react-native-element-dropdown';
import type { DropdownProps } from 'react-native-element-dropdown/lib/typescript/components/Dropdown/model';
import { useControlScale } from './controlScale';

/**
 * Drop-in replacement for react-native-element-dropdown's Dropdown.
 * The closed dropdown gets the same height and corner shape as a medium button and a text input.
 * Height, padding, corner radius and font size that a screen passes in are ignored.
 * The list that opens below keeps its own style.
 */
const SIZING_KEYS = [
  'height', 'minHeight', 'maxHeight',
  'padding', 'paddingVertical', 'paddingTop', 'paddingBottom',
  'paddingHorizontal', 'paddingLeft', 'paddingRight',
  'borderRadius',
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function Dropdown(props: DropdownProps<any> & {
  /** Corner radius override, e.g. theme.nestedRadius(...) inside a card. Defaults to the control pill. */
  radius?: number;
}) {
  const scale = useControlScale();
  const { style, placeholderStyle, selectedTextStyle, inputSearchStyle, radius, ...rest } = props;

  const cleaned = { ...((StyleSheet.flatten(style as any) as Record<string, unknown>) || {}) };
  SIZING_KEYS.forEach((key) => delete cleaned[key]);

  const withFont = (s: unknown) => {
    const flat = { ...((StyleSheet.flatten(s as any) as Record<string, unknown>) || {}) };
    delete flat.fontSize;
    delete flat.lineHeight;
    return [flat, { fontSize: scale.inputFontSize }];
  };

  return (
    <RNDropdown
      {...rest}
      style={[
        cleaned,
        {
          height: scale.md.height,
          borderRadius: radius ?? scale.radius,
          paddingHorizontal: scale.md.paddingHorizontal,
          paddingVertical: 0,
        },
      ]}
      placeholderStyle={withFont(placeholderStyle)}
      selectedTextStyle={withFont(selectedTextStyle)}
      inputSearchStyle={inputSearchStyle}
    />
  );
}

export default Dropdown;
