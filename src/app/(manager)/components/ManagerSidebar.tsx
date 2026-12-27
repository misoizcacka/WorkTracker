import React, { useState, useRef } from 'react';
import { View, StyleSheet, Pressable, Animated, Platform, Modal, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Link, usePathname, useRouter } from 'expo-router';
import { theme } from '../../../theme';
import { useSession } from '../../../context/AuthContext';
import { Text } from '../../../components/Themed';
import { Logo } from '~/components/Logo';
import { useTranslation } from 'react-i18next';
import { useProfile } from '../../../context/ProfileContext';
import UserAvatar from '../../../components/UserAvatar';

const SIDEBAR_COLLAPSED_WIDTH = 64;
const SIDEBAR_EXPANDED_WIDTH = 240;

interface SidebarItemProps {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  href: string;
  isActive: boolean;
  isExpanded: boolean;
}

const SidebarItem = ({ icon, label, href, isActive, isExpanded }: SidebarItemProps) => {
  const [isHovered, setIsHovered] = useState(false);

  return (
    <Link href={href as any} asChild>
      <Pressable 
        onHoverIn={() => setIsHovered(true)}
        onHoverOut={() => setIsHovered(false)}
        style={StyleSheet.flatten([
          styles.item, 
          isActive && styles.activeItem,
          isHovered && !isActive && styles.hoveredItem,
          !isExpanded && styles.collapsedItem
        ])}
      >
        <Ionicons 
          name={icon} 
          size={22} 
          color={isActive ? theme.colors.primary : (isHovered ? theme.colors.headingText : theme.colors.iconColor)} 
        />
        {isExpanded && (
          <Text 
            numberOfLines={1} 
            fontType={isActive ? "bold" : "regular"}
            style={StyleSheet.flatten([
              styles.label, 
              isActive && styles.activeLabel,
              isHovered && !isActive && styles.hoveredLabel
            ])}
          >
            {label}
          </Text>
        )}
      </Pressable>
    </Link>
  );
};

const MenuItem = ({ icon, label, onPress, danger, trailing }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  danger?: boolean;
  trailing?: keyof typeof Ionicons.glyphMap;
}) => (
  <Pressable onPress={onPress} style={(state: any) => [styles.menuItem, state.hovered && styles.menuItemHovered]}>
    <Ionicons name={icon} size={18} color={danger ? theme.colors.danger : theme.colors.iconColor} />
    <Text style={[styles.menuLabel, danger && styles.menuLabelDanger]} fontType="medium">{label}</Text>
    {trailing ? <Ionicons name={trailing} size={14} color={theme.colors.disabledText} /> : null}
  </Pressable>
);

export const ManagerSidebar = () => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isProfileHovered, setIsProfileHovered] = useState(false);
  // Account, support and sign out live in a small menu behind the profile row.
  const [menuOpen, setMenuOpen] = useState(false);
  const router = useRouter();
  const { profile } = useProfile();
  const animation = useRef(new Animated.Value(SIDEBAR_COLLAPSED_WIDTH)).current;
  const iconOpacity = useRef(new Animated.Value(1)).current;
  const fullOpacity = useRef(new Animated.Value(0)).current;
  const pathname = usePathname();
  const { signOut, userRole } = useSession();
  const { t } = useTranslation();

  const toggleSidebar = (expand: boolean) => {
    setIsExpanded(expand);
    Animated.parallel([
      Animated.spring(animation, {
        toValue: expand ? SIDEBAR_EXPANDED_WIDTH : SIDEBAR_COLLAPSED_WIDTH,
        useNativeDriver: false,
        friction: 7,
        tension: 50,
      }),
      Animated.timing(iconOpacity, {
        toValue: expand ? 0 : 1,
        duration: 150,
        useNativeDriver: true,
      }),
      Animated.timing(fullOpacity, {
        toValue: expand ? 1 : 0,
        duration: 200,
        delay: expand ? 80 : 0,
        useNativeDriver: true,
      }),
    ]).start();
  };

  // Paths that belong to each top-level group — so "Team" is active on any Team sub-page
  const teamPaths = ['/(manager)/employees', '/(manager)/worker-assignments', '/(manager)/corrections', '/(manager)/time-off'];
  const locationPaths = ['/(manager)/projects', '/(manager)/common-locations', '/(manager)/map-overview', '/(manager)/location-replay'];

  const isNavItemActive = (href: string): boolean => {
    if (href === '/(manager)/employees') return teamPaths.some(p => pathname.startsWith(p));
    if (href === '/(manager)/projects') return locationPaths.some(p => pathname.startsWith(p));
    return pathname.startsWith(href);
  };

  const navItems = [
    { icon: 'home-outline', label: t('manager.sidebar.home'), href: '/(manager)/dashboard' },
    { icon: 'people-outline', label: t('manager.sidebar.team'), href: '/(manager)/employees' },
    { icon: 'map-outline', label: t('manager.sidebar.locations'), href: '/(manager)/projects' },
    { icon: 'document-text-outline', label: t('manager.sidebar.reports'), href: '/(manager)/reports' },
  ];

  const handleMouseEnter = () => {
    if (Platform.OS === 'web') toggleSidebar(true);
  };

  const handleMouseLeave = () => {
    // Stay open while the profile menu is showing; it closes the sidebar itself.
    if (Platform.OS === 'web' && !menuOpen) toggleSidebar(false);
  };

  const closeMenu = () => {
    setMenuOpen(false);
    toggleSidebar(false);
  };

  const menuAction = (action: () => void) => () => {
    closeMenu();
    action();
  };

  return (
    <View style={{ width: SIDEBAR_COLLAPSED_WIDTH, zIndex: 100, backgroundColor: theme.colors.cardBackground }}>
      <Animated.View 
        style={StyleSheet.flatten([
          styles.container, 
          { 
            width: animation,
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            elevation: isExpanded ? 10 : 0,
            shadowColor: '#000',
            shadowOffset: { width: 4, height: 0 },
            shadowOpacity: isExpanded ? 0.1 : 0,
            shadowRadius: 10,
          }
        ])}
        // @ts-ignore
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        <View style={styles.topSection}>
          <Link href="/(manager)/dashboard" asChild>
            <Pressable style={styles.logoContainer}>
              {/* K icon centered in collapsed 64px bar — fades out on expand */}
              <Animated.View style={[styles.logoIcon, { opacity: iconOpacity }]}>
                <Logo variant="icon" />
              </Animated.View>
              {/* Full logo left-aligned with nav items — fades in on expand */}
              <Animated.View style={[styles.logoFull, { opacity: fullOpacity }]}>
                <Logo variant="full" size="medium" />
              </Animated.View>
            </Pressable>
          </Link>

          <View style={styles.navContainer}>
            {navItems.map((item) => (
              <SidebarItem 
                key={item.href}
                icon={item.icon as any}
                label={item.label}
                href={item.href}
                isActive={isNavItemActive(item.href)}
                isExpanded={isExpanded}
              />
            ))}
          </View>
        </View>

        <View style={styles.bottomSection}>
          <Pressable
            onPress={() => setMenuOpen(true)}
            onHoverIn={() => setIsProfileHovered(true)}
            onHoverOut={() => setIsProfileHovered(false)}
            accessibilityLabel={t('manager.sidebar.accountMenu')}
            style={StyleSheet.flatten([
              styles.profileRow,
              (isProfileHovered || menuOpen) && styles.hoveredItem,
              pathname.startsWith('/(manager)/account') && styles.activeItem,
              !isExpanded && styles.collapsedItem,
            ])}
          >
            <UserAvatar avatarUrl={profile?.avatar_url} size={32} />
            {isExpanded && (
              <View style={styles.profileText}>
                <Text style={styles.profileName} fontType="medium" numberOfLines={1}>{profile?.full_name || ''}</Text>
                <Text style={styles.profileRole} numberOfLines={1}>
                  {userRole === 'owner' ? t('manager.account.roleOwner') : t('manager.account.roleManager')}
                </Text>
              </View>
            )}
            {isExpanded && <Ionicons name="chevron-up" size={16} color={theme.colors.disabledText} />}
          </Pressable>
        </View>

        <Modal transparent visible={menuOpen} animationType="fade" onRequestClose={closeMenu}>
          <Pressable style={styles.menuBackdrop} onPress={closeMenu}>
            <View style={styles.menu}>
              <MenuItem icon="person-circle-outline" label={t('manager.sidebar.account')} onPress={menuAction(() => router.push('/(manager)/account'))} />
              <MenuItem icon="help-circle-outline" label={t('manager.account.support')} onPress={menuAction(() => Linking.openURL('https://koordinate.app/support'))} trailing="open-outline" />
              <View style={styles.menuDivider} />
              <MenuItem icon="log-out-outline" label={t('manager.sidebar.signOut')} onPress={menuAction(() => signOut())} danger />
            </View>
          </Pressable>
        </Modal>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    height: '100%',
    backgroundColor: theme.colors.cardBackground,
    borderRightWidth: 1,
    borderRightColor: theme.colors.cardBorder,
    justifyContent: 'space-between',
    paddingVertical: 16,
    zIndex: 100,
  },
  topSection: {
    flex: 1,
  },
  logoContainer: {
    height: 40,
    marginBottom: 24,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  // K icon: centered in the 64px collapsed bar
  logoIcon: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Full logo: left-aligned matching nav item padding
  logoFull: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 20,
    justifyContent: 'center',
  },
  navContainer: {
    flex: 1,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginHorizontal: 8,
    borderRadius: 8,
    height: 48,
  },
  collapsedItem: {
    paddingHorizontal: 0,
    justifyContent: 'center',
    marginHorizontal: 0,
  },
  activeItem: {
    backgroundColor: theme.colors.primaryMuted,
  },
  hoveredItem: {
    backgroundColor: theme.colors.pageBackground,
  },
  label: {
    marginLeft: 12,
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    fontWeight: '500',
    flex: 1,
  },
  activeLabel: {
    color: theme.colors.primary,
    fontWeight: '600',
  },
  hoveredLabel: {
    color: theme.colors.headingText,
  },
  // No line above: the avatar already sets the profile row apart from the navigation.
  bottomSection: {
    marginTop: 16,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 52,
    paddingHorizontal: 12,
    marginHorizontal: 8,
    borderRadius: 8,
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  profileText: { flex: 1, minWidth: 0 },
  profileName: { fontSize: theme.fontSizes.sm, color: theme.colors.headingText },
  profileRole: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginTop: 1 },
  // Full-screen transparent layer: a click anywhere outside the menu closes it.
  menuBackdrop: { flex: 1 },
  // Opens above the profile row, inside the expanded sidebar width.
  menu: {
    position: 'absolute',
    left: 8,
    bottom: 76,
    width: SIDEBAR_EXPANDED_WIDTH - 16,
    paddingVertical: 6,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    ...theme.shadow.soft,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 40,
    paddingHorizontal: 12,
    marginHorizontal: 6,
    borderRadius: 6,
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  menuItemHovered: { backgroundColor: theme.colors.pageBackground },
  menuLabel: { flex: 1, fontSize: theme.fontSizes.sm, color: theme.colors.headingText },
  menuLabelDanger: { color: theme.colors.danger },
  menuDivider: { height: 1, backgroundColor: theme.colors.divider, marginVertical: 6 },
});
