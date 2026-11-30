import React from "react";
import {
  TouchableOpacity,
  StyleSheet,
  GestureResponderEvent,
  ViewStyle,
  TextStyle,
  ActivityIndicator,
  View,
  Platform,
  useWindowDimensions,
} from "react-native";
import { Text } from "../components/Themed"; // Import custom Text
import { theme } from "../theme";

export type ButtonSize = "sm" | "md" | "lg";

interface ButtonProps {
  title?: string;
  onPress?: (event: GestureResponderEvent) => void;
  /** outline: transparent with a border, for secondary actions. */
  type?: "primary" | "danger" | "secondary" | "outline";
  /** Height and font size come from the size and the screen, see SCALES below. */
  size?: ButtonSize;
  disabled?: boolean;
  style?: ViewStyle | ViewStyle[] | any;
  textStyle?: TextStyle | any;
  children?: React.ReactNode;
  fontType?: keyof typeof theme.font;
  loading?: boolean;
  icon?: React.ReactNode;
}

/**
 * Button sizes.
 *  - Desktop web (width >= 900): 30 / 36 / 44 px. GitHub (Primer) uses 28 / 32 / 40; ours is a little taller.
 *  - Phones and narrow web: 36 / 44 / 48 px, so touch targets stay comfortable
 *    (Apple asks for 44 pt, Material for 48 dp).
 * The corners use theme.radius.lg, which is a full pill at these heights. That is the app's look.
 */
const WEB_BREAKPOINT = 900;
const SCALES = {
  web: {
    sm: { height: 30, fontSize: 12, paddingHorizontal: 14 },
    md: { height: 36, fontSize: 13, paddingHorizontal: 18 },
    lg: { height: 44, fontSize: 14, paddingHorizontal: 22 },
    radius: theme.radius.lg,
  },
  touch: {
    sm: { height: 36, fontSize: 13, paddingHorizontal: 14 },
    md: { height: 44, fontSize: 14, paddingHorizontal: 16 },
    lg: { height: 48, fontSize: 15, paddingHorizontal: 20 },
    radius: theme.radius.lg,
  },
} as const;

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
}) => {
  const { width } = useWindowDimensions();
  const scale = Platform.OS === "web" && width >= WEB_BREAKPOINT ? SCALES.web : SCALES.touch;
  const dims = scale[size];
  const inactive = disabled || loading;

  const backgroundColor =
    type === "primary"
      ? theme.colors.primary
      : type === "danger"
      ? theme.colors.danger
      : type === "outline"
      ? "transparent"
      : theme.colors.accent;

  const buttonStyle = [
    styles.button,
    {
      minHeight: dims.height,
      paddingHorizontal: dims.paddingHorizontal,
      borderRadius: scale.radius,
      backgroundColor: inactive ? (type === "outline" ? "transparent" : theme.colors.borderColor) : backgroundColor,
    },
    type === "secondary" && styles.secondaryButton,
    type === "outline" && { borderWidth: 1, borderColor: inactive ? theme.colors.borderColor : theme.colors.primary },
    withoutSizing(style),
    // The size always wins over anything the caller passed in.
    { minHeight: dims.height, borderRadius: scale.radius },
  ];

  const textColor = type === "outline" ? theme.colors.primary : theme.colors.pageBackground;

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
