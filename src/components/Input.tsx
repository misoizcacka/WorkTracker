import React, { forwardRef } from 'react';
import { StyleSheet, TextInput as RNTextInput, TextInputProps } from 'react-native';
import { theme } from '../theme';
import { useControlScale } from './controlScale';

/**
 * Drop-in replacement for react-native's TextInput.
 *
 * A text input that draws its own box (it has a border or a background) gets the same
 * height and corner shape as a medium button. Height, padding, corner radius and font size
 * that a screen passes in are ignored for such inputs. Everything else (width, colours,
 * margins, border colour) still applies.
 *
 * Not touched: multiline inputs (they only get a softer corner) and borderless inputs that
 * sit inside a box drawn by a parent, such as a search field with an icon.
 */
const SIZING_KEYS = [
  'height',
  'minHeight',
  'maxHeight',
  'padding',
  'paddingVertical',
  'paddingTop',
  'paddingBottom',
  'paddingHorizontal',
  'paddingLeft',
  'paddingRight',
  'borderRadius',
  'fontSize',
  'lineHeight',
];

export interface InputProps extends TextInputProps {
  /** Corner radius override, e.g. theme.nestedRadius(...) inside a card. Defaults to the control pill. */
  radius?: number;
}

const TextInputImpl = forwardRef<RNTextInput, InputProps>(({ style, multiline, radius, ...rest }, ref) => {
  const scale = useControlScale();
  const flat = (StyleSheet.flatten(style as any) || {}) as Record<string, any>;
  const drawsOwnBox = (flat.borderWidth ?? 0) > 0 || flat.backgroundColor != null;

  if (!drawsOwnBox) {
    return <RNTextInput ref={ref} style={style} multiline={multiline} {...rest} />;
  }

  if (multiline) {
    // Keep the caller's height, only soften the corner so it does not turn into a pill.
    return (
      <RNTextInput
        ref={ref}
        multiline
        style={[style, { borderRadius: radius ?? theme.radius.md }]}
        {...rest}
      />
    );
  }

  const cleaned = { ...flat };
  SIZING_KEYS.forEach((key) => delete cleaned[key]);

  return (
    <RNTextInput
      ref={ref}
      style={[
        cleaned,
        {
          height: scale.md.height,
          borderRadius: radius ?? scale.radius,
          paddingHorizontal: scale.md.paddingHorizontal,
          paddingVertical: 0,
          fontSize: scale.inputFontSize,
        },
      ]}
      {...rest}
    />
  );
});

TextInputImpl.displayName = 'TextInput';

// Same name as the react-native class, so `import { TextInput } from './Input'` and
// `useRef<TextInput>()` keep working in the files that switch over.
export const TextInput = TextInputImpl;
export type TextInput = RNTextInput;
export default TextInput;
