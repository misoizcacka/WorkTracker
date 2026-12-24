import React, { useRef, useState } from 'react';
import { View, StyleSheet, TouchableOpacity, Pressable, Modal, Platform, ActivityIndicator, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Themed';
import { theme } from '../theme';

export type RowAction = {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  tone?: 'default' | 'danger' | 'success';
  disabled?: boolean;
};

type Props = {
  actions: RowAction[];
  loading?: boolean;
  accessibilityLabel?: string;
};

const MENU_WIDTH = 200;
const ITEM_HEIGHT = 40;
const GAP = 4;
const EDGE = 8;

// Three-dots button that opens a small menu. The menu is rendered in a transparent
// Modal so it is not clipped by ScrollViews; tapping outside closes it.
export function RowActionsMenu({ actions, loading, accessibilityLabel }: Props) {
  const buttonRef = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const openMenu = () => {
    buttonRef.current?.measureInWindow((x, y, width, height) => {
      const menuHeight = actions.length * ITEM_HEIGHT + 8;
      const fitsBelow = y + height + GAP + menuHeight <= windowHeight - EDGE;
      const top = fitsBelow ? y + height + GAP : Math.max(EDGE, y - GAP - menuHeight);
      // Right-align the menu with the button, kept inside the window.
      const left = Math.min(Math.max(EDGE, x + width - MENU_WIDTH), windowWidth - MENU_WIDTH - EDGE);
      setPosition({ top, left });
      setOpen(true);
    });
  };

  const close = () => setOpen(false);

  const toneColor = (tone: RowAction['tone']) =>
    tone === 'danger' ? theme.colors.danger : tone === 'success' ? theme.colors.success : theme.colors.headingText;

  return (
    <>
      <TouchableOpacity
        ref={buttonRef}
        onPress={openMenu}
        style={[styles.trigger, open && styles.triggerActive]}
        disabled={loading || actions.length === 0}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
      >
        {loading ? (
          <ActivityIndicator size="small" color={theme.colors.iconColor} />
        ) : (
          <Ionicons name="ellipsis-vertical" size={16} color={theme.colors.iconColor} />
        )}
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="none" onRequestClose={close}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close menu" />
        <View style={[styles.menu, { top: position.top, left: position.left }]}>
          {actions.map(action => {
            const color = action.disabled ? theme.colors.disabledText : toneColor(action.tone);
            return (
              <Pressable
                key={action.key}
                disabled={action.disabled}
                onPress={() => {
                  close();
                  action.onPress();
                }}
                style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                  styles.item,
                  (pressed || hovered) && !action.disabled && styles.itemHover,
                ]}
              >
                <Ionicons name={action.icon} size={16} color={color} />
                <Text style={[styles.itemText, { color }]} fontType="regular" numberOfLines={1}>
                  {action.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    width: 30,
    height: 30,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    backgroundColor: theme.colors.cardBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  triggerActive: {
    backgroundColor: theme.colors.pageBackground,
  },
  menu: {
    position: 'absolute',
    width: MENU_WIDTH,
    paddingVertical: 4,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    ...Platform.select({
      web: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.15,
        shadowRadius: 12,
      },
      native: {
        elevation: 8,
      },
    }),
  },
  item: {
    height: ITEM_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.25),
    paddingHorizontal: theme.spacing(1.5),
  },
  itemHover: {
    backgroundColor: theme.colors.pageBackground,
  },
  itemText: {
    flex: 1,
    fontSize: theme.fontSizes.sm,
  },
});

export default RowActionsMenu;
