export const theme = {
  colors: {
    // User-defined colors
    pageBackground: "#fafafb",
    cardBackground: "#ffffff",
    // Very light outline of cards and card-like panels (white cards on the light gray page).
    // Dividers, inputs and table lines keep using borderColor.
    cardBorder: "#ececef",
    // Lines between rows inside a card (lists, tables). Lighter than borderColor.
    divider: "#ececef",
    // Placeholder blocks shown while a screen loads.
    skeleton: "#ececef",
    headingText: "#1A1A1C",
    bodyText: "#3A3A3C",
    iconColor: "#5A5A5C",
    borderColor: "#bebebeff",
    disabledText: "#A9A9A9",

    // Existing brand/status colors (keeping for now, will check usage later)
    primary: "#000000", // navy
    primaryDark: "#000000", // navy
    primaryMuted: "#E5E7EB", // light blue for muted primary
    secondary: "#c00000", // red
    accent: "#bbbbbbff", // light gray accent for highlights

    success: "#16A34A", // balanced green
    warning: "#F59E0B", // subtle amber
    warningMuted: "#FFF3E0", // light orange background
    danger: "#c00000", // standard red for errors
    errorBackground: "#FFEBEE", // light red for error backgrounds
    errorText: "#c00000", // dark red for error text
    background: "#fafafb",
  },

  branding: {
    logoWidth: 90,
    logoHeight: 24,
    logoWidthSmall: 60,
    logoHeightSmall: 20,
    logoWidthMedium: 90,
    logoHeightMedium: 24 ,
  },

  statusColors: {
    successBackground: '#E6F4EA',
    successText: '#16A34A', // Using success color
    warningBackground: '#FDECEC',
    warningText: '#DC2626', // Using danger color for warnings related to order violation
    neutralBackground: '#F0F4F8',
    neutralText: '#3A3A3C',

    // New status colors for assignments
    activeBackground: '#E6E6FA', // Light primary muted for active
    activeText: '#000000', // Dark primary for active
    completedBackground: '#E0E1E5', // Border color for completed background
    completedText: '#5A5A5C', // Icon color for completed text
    nextBackground: '#D1FAE5', // A lighter success shade for 'next'
    nextText: '#065F46', // A darker success shade for 'next'
    pendingBackground: '#FFFBEB', // A lighter warning shade for 'pending'
    pendingText: '#92400E', // A darker warning shade for 'pending'
  },

  spacing: (n: number) => n * 8,

  /**
   * Concentric corners: an element inside a rounded container, `gap` px from its edge, gets
   * outer radius − gap, so both curves run parallel (like iOS). Never below 4.
   * Example: card radius.lg (24) with spacing(2) (16) padding → 8 for a control in its corner.
   */
  nestedRadius: (outer: number, gap: number) => Math.max(outer - gap, 4),

  radius: {
    sm: 8,
    md: 12,
    lg: 24,
    pill: 999,
    xl: 40,
  },

  font: {
    regular: "WorkSans-Regular",
    medium: "WorkSans-Light",
    bold: "WorkSans-Bold",
  },

  fontSizes: {
    xs: 11,
    sm: 13,
    md: 14,
    lg: 17,
    xl: 20,
  },

  iconSizes: {
    flag: 10,
  },

  shadow: {
    // Very light lift for white cards on the gray page (cards have no outline).
    card: {
      shadowColor: "#000",
      shadowOpacity: 0.04,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 2 },
      elevation: 1,
    },
    soft: {
      shadowColor: "#000",
      shadowOpacity: 0.08,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 6 },
      elevation: 6,
    },
  },
};
