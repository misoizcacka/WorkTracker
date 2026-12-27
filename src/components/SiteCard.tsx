import React from 'react';
import { View, StyleSheet, Pressable, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from './SecureImage';
import { Text } from './Themed';
import { RowActionsMenu, RowAction } from './RowActionsMenu';
import { SkeletonBlock } from './Skeleton';
import { theme } from '../theme';

/**
 * Card for a work site (project or common location) in a grid on the gray page.
 * Projects and common locations use the same card, so both grids look and size the same.
 */

// Low enough that names and addresses stay the main content; the image is only for recognition.
export const SITE_CARD_BANNER_HEIGHT = 96;

/** Columns for a site grid at a given window width. */
export function siteGridColumns(width: number): number {
  if (width < 640) return 1;
  if (width < 1024) return 2;
  if (width < 1280) return 3;
  if (width < 1680) return 4;
  return 5;
}

/** Web: CSS grid. Native: the cards get an explicit width instead (see siteCardWidth). */
export function siteGridStyle(columns: number): any {
  return Platform.OS === 'web'
    ? { display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: theme.spacing(2), alignContent: 'start' }
    : null;
}

export function siteCardWidth(gridWidth: number, columns: number): number | undefined {
  if (Platform.OS === 'web' || gridWidth <= 0) return undefined;
  return Math.max(0, (gridWidth - theme.spacing(2) * (columns - 1)) / columns);
}

function initialsOf(name: string): string {
  return name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
}

interface SiteCardProps {
  name: string;
  color: string;
  imageUri?: string | null;
  address?: string | null;
  /** Shown as a badge on the banner, e.g. "Closed". Only for unusual states. */
  badge?: string | null;
  dimmed?: boolean;
  footerLeft: string;
  footerRight?: string;
  actions: RowAction[];
  actionsLabel: string;
  onPress: () => void;
  width?: number;
}

export function SiteCard({
  name, color, imageUri, address, badge, dimmed, footerLeft, footerRight, actions, actionsLabel, onPress, width,
}: SiteCardProps) {
  return (
    <View style={[styles.outer, width ? { width } : { width: '100%' }]}>
      <Pressable onPress={onPress} style={(state: any) => [styles.card, state.hovered && styles.cardHovered]}>
        <View style={styles.banner}>
          {imageUri ? (
            <Image source={{ uri: imageUri }} style={[styles.bannerFill, dimmed && styles.dimmed]} resizeMode="cover" />
          ) : (
            <View style={[styles.bannerFill, styles.bannerFallback, { backgroundColor: color }, dimmed && styles.dimmed]}>
              <Text style={styles.initials} fontType="bold">{initialsOf(name)}</Text>
            </View>
          )}
          {badge ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText} fontType="medium">{badge}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.body}>
          <View style={styles.nameRow}>
            <View style={[styles.colorDot, { backgroundColor: color }]} />
            <Text style={styles.name} fontType="bold" numberOfLines={1}>{name}</Text>
            <RowActionsMenu accessibilityLabel={actionsLabel} actions={actions} />
          </View>

          <View style={styles.metaItem}>
            <Ionicons name="location-outline" size={14} color={address ? theme.colors.bodyText : theme.colors.disabledText} />
            <Text style={[styles.metaText, !address && styles.metaEmpty]} fontType="regular" numberOfLines={1}>
              {address || '—'}
            </Text>
          </View>

          <View style={styles.footer}>
            <View style={styles.metaItem}>
              <Ionicons name="people-outline" size={14} color={theme.colors.bodyText} />
              <Text style={styles.metaText} fontType="regular">{footerLeft}</Text>
            </View>
            {footerRight ? <Text style={styles.footerRight} fontType="regular">{footerRight}</Text> : null}
          </View>
        </View>
      </Pressable>
    </View>
  );
}

/** Loading placeholder with the same size as a SiteCard. Use inside a SkeletonGroup. */
export function SiteCardSkeleton({ width }: { width?: number }) {
  return (
    <View style={[styles.outer, width ? { width } : { width: '100%' }]}>
      <View style={styles.card}>
        <SkeletonBlock height={SITE_CARD_BANNER_HEIGHT} radius={0} />
        <View style={styles.body}>
          <SkeletonBlock width="60%" height={14} />
          <SkeletonBlock width="80%" height={12} />
          <View style={styles.footer}>
            <SkeletonBlock width={70} height={12} />
            <SkeletonBlock width={90} height={12} />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    ...Platform.select({ native: { marginBottom: theme.spacing(2) } }),
  },
  card: {
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    backgroundColor: theme.colors.cardBackground,
    overflow: 'hidden',
    ...Platform.select({
      web: { cursor: 'pointer', transition: 'border-color 0.15s ease, box-shadow 0.15s ease' } as any,
    }),
  },
  cardHovered: {
    borderColor: theme.colors.borderColor,
    ...Platform.select({ web: { boxShadow: '0 2px 8px rgba(0, 0, 0, 0.05)' } as any }),
  },
  banner: { width: '100%', height: SITE_CARD_BANNER_HEIGHT, position: 'relative' },
  bannerFill: { width: '100%', height: '100%' },
  bannerFallback: { alignItems: 'center', justifyContent: 'center' },
  dimmed: { opacity: 0.5 },
  initials: { fontSize: 30, color: 'rgba(255,255,255,0.9)', letterSpacing: 2 },
  badge: {
    position: 'absolute',
    top: theme.spacing(1.5),
    left: theme.spacing(1.5),
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  badgeText: { fontSize: theme.fontSizes.xs, color: 'white' },
  body: { padding: theme.spacing(2), gap: theme.spacing(1) },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
    marginRight: -theme.spacing(1), // let the ⋮ button sit closer to the edge
  },
  colorDot: { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
  name: { fontSize: theme.fontSizes.md, color: theme.colors.headingText, flex: 1 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  metaText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText, flexShrink: 1 },
  metaEmpty: { color: theme.colors.disabledText },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: theme.spacing(1),
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
    paddingTop: theme.spacing(1),
    marginTop: theme.spacing(0.5),
  },
  footerRight: { fontSize: theme.fontSizes.xs, color: theme.colors.disabledText },
});
