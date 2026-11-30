import { Platform, useWindowDimensions } from 'react-native';
import { theme } from '../theme';

export type ControlSize = 'sm' | 'md' | 'lg';

/**
 * One size scale for buttons and text inputs, so they always line up.
 *  - Desktop web (width >= 900): 30 / 36 / 44 px. GitHub (Primer) uses 28 / 32 / 40; ours is a little taller.
 *  - Phones and narrow web: 36 / 44 / 48 px, so touch targets stay comfortable
 *    (Apple asks for 44 pt, Material for 48 dp).
 * The corners use theme.radius.lg, which is a full pill at these heights. That is the app's look.
 */
export const WEB_BREAKPOINT = 900;

export const CONTROL_SCALES = {
  web: {
    sm: { height: 30, fontSize: 12, paddingHorizontal: 14 },
    md: { height: 36, fontSize: 13, paddingHorizontal: 18 },
    lg: { height: 44, fontSize: 14, paddingHorizontal: 22 },
    radius: theme.radius.lg,
    inputFontSize: 14,
  },
  touch: {
    sm: { height: 36, fontSize: 13, paddingHorizontal: 14 },
    md: { height: 44, fontSize: 14, paddingHorizontal: 16 },
    lg: { height: 48, fontSize: 15, paddingHorizontal: 20 },
    radius: theme.radius.lg,
    // 16 stops mobile Safari from zooming in when an input is focused
    inputFontSize: Platform.OS === 'web' ? 16 : 15,
  },
} as const;

export function useControlScale() {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' && width >= WEB_BREAKPOINT ? CONTROL_SCALES.web : CONTROL_SCALES.touch;
}
