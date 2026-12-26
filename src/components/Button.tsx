import React from "react";
import {
  TouchableOpacity,
  StyleSheet,
  GestureResponderEvent,
  ViewStyle,
  TextStyle,
  ActivityIndicator,
  View,
} from "react-native";
import { Text } from "../components/Themed"; // Import custom Text
import { theme } from "../theme";
import { ControlSize, useControlScale } from "./controlScale";

export type ButtonSize = ControlSize;

interface ButtonProps {
  title?: string;
  onPress?: (event: GestureResponderEvent) => void;
  /** outline: white with a gray border, for secondary actions. */
  type?: "primary" | "danger" | "secondary" | "outline";
  /** Height and font size come from the size and the screen, see controlScale.ts. */
  size?: ButtonSize;
  disabled?: boolean;
  style?: ViewStyle | ViewStyle[] | any;
  textStyle?: TextStyle | any;
  children?: React.ReactNode;
  fontType?: keyof typeof theme.font;
  loading?: boolean;
  icon?: React.ReactNode;
  /** Corner radius override, e.g. theme.nestedRadius(...) inside a card. Defaults to the control pill. */
  radius?: number;
}

// Callers used to set their own heights, paddings, radii and font sizes, which made every
// button a different size. The button now owns these. Everything else (width, margins,
// colours, borders) from the caller still applies.
const SIZING_KEYS = [
  "height",
  "minHeight",
  "maxHeight",
  "padding",
  "paddingVertical",
  "paddingTop",
  "paddingBottom",
  "borderRadius",
] as const;

function withoutSizing(style: unknown, extraKeys: readonly string[] = []): Record<string, unknown> {
  const flat = { ...((StyleSheet.flatten(style as any) as Record<string, unknown>) || {}) };
  [...SIZING_KEYS, ...extraKeys].forEach((key) => delete flat[key]);
  return flat;
}

export const Button: React.FC<ButtonProps> = ({
  title,
  onPress,
  type = "primary",
  size = "md",
  disabled = false,
  style,
  textStyle,
  children,
  fontType = "regular", // Default to regular fontType for buttons
  loading = false,
  icon,
  radius,
}) => {
  const scale = useControlScale();
  const dims = scale[size];
  const inactive = disabled || loading;
  const cornerRadius = radius ?? scale.radius;

  const backgroundColor =
    type === "primary"
      ? theme.colors.primary
      : type === "danger"
      ? theme.colors.danger
      : type === "outline"
      ? theme.colors.cardBackground
      : theme.colors.accent;

  const buttonStyle = [
    styles.button,
    {
      minHeight: dims.height,
      paddingHorizontal: dims.paddingHorizontal,
      borderRadius: cornerRadius,
      backgroundColor: inactive ? (type === "outline" ? theme.colors.cardBackground : theme.colors.borderColor) : backgroundColor,
    },
    type === "secondary" && styles.secondaryButton,
    type === "outline" && { borderWidth: 1, borderColor: inactive ? theme.colors.cardBorder : theme.colors.borderColor },
    withoutSizing(style),
    // The size always wins over anything the caller passed in.
    { minHeight: dims.height, borderRadius: cornerRadius },
  ];

  const textColor = type === "outline" ? theme.colors.headingText : theme.colors.pageBackground;

  return (
    <TouchableOpacity
      onPress={!inactive ? onPress : undefined}
      style={buttonStyle}
      activeOpacity={inactive ? 1 : 0.7}
    >
      {loading ? (
        <ActivityIndicator color={textColor} size="small" />
      ) : children ? (
        children
      ) : (
        <View style={styles.contentContainer}>
          {icon && <View style={styles.iconContainer}>{icon}</View>}
          <Text
            fontType={fontType} // Use the prop, which defaults to 'regular'
            style={[
              styles.text,
              { color: inactive ? theme.colors.disabledText : textColor },
              withoutSizing(textStyle, ["fontSize", "lineHeight"]),
              { fontSize: dims.fontSize, lineHeight: dims.fontSize + 5 },
            ]}
          >
            {title}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    paddingVertical: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.15)', // Semi-transparent white background
    borderWidth: 1,
    borderColor: theme.colors.borderColor, // Light gray border
  },
  contentContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconContainer: {
    marginRight: 8,
  },
  text: {
    // fontWeight removed, fontType handled by Themed.Text
    textAlign: 'center',
  },
});
