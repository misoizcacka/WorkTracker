import React from 'react';
import { Modal, View, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { Text } from './Themed';
import { Button } from './Button';
import { theme } from '../theme';
import { Ionicons } from '@expo/vector-icons';

interface ConfirmationModalProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  type?: 'info' | 'warning' | 'danger';
}

// Dialog: radius.xl with spacing(3) padding, so the buttons get the nested radius (16).
const DIALOG_PADDING = theme.spacing(3);
const INNER_RADIUS = theme.nestedRadius(theme.radius.xl, DIALOG_PADDING);

export default function ConfirmationModal({
  visible,
  onClose,
  onConfirm,
  title,
  message,
  confirmText,
  cancelText,
  type = 'info',
}: ConfirmationModalProps) {
  const iconName = type === 'danger' ? 'alert-circle-outline' : type === 'warning' ? 'warning-outline' : 'information-circle-outline';
  const iconColor = type === 'danger' ? theme.colors.danger : type === 'warning' ? theme.colors.warning : theme.colors.headingText;
  const iconBackground = type === 'danger' ? theme.colors.errorBackground : type === 'warning' ? theme.colors.warningMuted : theme.colors.pageBackground;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.dialog}>
          <View style={styles.header}>
            <View style={[styles.iconContainer, { backgroundColor: iconBackground }]}>
              <Ionicons name={iconName} size={22} color={iconColor} />
            </View>
            <Text style={styles.title} fontType="bold">{title}</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Ionicons name="close" size={20} color={theme.colors.bodyText} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} showsVerticalScrollIndicator={false}>
            <Text style={styles.message}>{message}</Text>
          </ScrollView>

          <View style={styles.footer}>
            <Button
              title={cancelText}
              onPress={onClose}
              type="outline"
              radius={INNER_RADIUS}
              style={styles.flex}
            />
            <Button
              title={confirmText}
              onPress={onConfirm}
              type={type === 'danger' ? 'danger' : 'primary'}
              radius={INNER_RADIUS}
              style={styles.flex}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing(2),
  },
  dialog: {
    width: '100%',
    maxWidth: 450,
    maxHeight: '80%',
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    padding: DIALOG_PADDING,
    paddingBottom: theme.spacing(2),
  },
  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    flex: 1,
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.pageBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  body: {
    flexGrow: 0,
  },
  bodyContent: {
    paddingHorizontal: DIALOG_PADDING,
    paddingBottom: DIALOG_PADDING,
  },
  message: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    lineHeight: 22,
  },
  footer: {
    flexDirection: 'row',
    gap: theme.spacing(1.5),
    padding: DIALOG_PADDING,
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
  },
  flex: {
    flex: 1,
  },
});
