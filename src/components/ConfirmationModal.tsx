import React from 'react';
import { Modal, View, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { Text } from './Themed';
import { Card } from './Card';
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
  const iconName = type === 'danger' ? 'alert-circle' : type === 'warning' ? 'warning' : 'information-circle';
  const iconColor = type === 'danger' ? theme.colors.danger : type === 'warning' ? theme.colors.warning : theme.colors.primary;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Card style={styles.modal}>
          <View style={styles.header}>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Ionicons name="close" size={24} color={theme.colors.headingText} />
            </TouchableOpacity>
          </View>

          <View style={styles.content}>
            <View style={[styles.iconContainer, { backgroundColor: iconColor + '20' }]}>
              <Ionicons name={iconName} size={48} color={iconColor} />
            </View>

            <Text style={styles.title} fontType="bold">{title}</Text>

            <ScrollView style={styles.messageContainer} showsVerticalScrollIndicator={false}>
              <Text style={styles.message}>{message}</Text>
            </ScrollView>
          </View>

          <View style={styles.actions}>
            <Button
              title={cancelText}
              onPress={onClose}
              type="outline"
              style={styles.cancelButton}
              textStyle={styles.buttonText}
            />
            <Button
              title={confirmText}
              onPress={onConfirm}
              type={type === 'danger' ? 'danger' : 'primary'}
              style={styles.confirmButton}
              textStyle={styles.buttonText}
            />
          </View>
        </Card>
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
  modal: {
    width: '100%',
    maxWidth: 450,
    maxHeight: '80%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: theme.spacing(2),
    paddingTop: theme.spacing(2),
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.pageBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    padding: theme.spacing(3),
    paddingTop: theme.spacing(1),
    alignItems: 'center',
  },
  iconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: theme.spacing(2),
  },
  title: {
    fontSize: theme.fontSizes.xl,
    color: theme.colors.headingText,
    textAlign: 'center',
    marginBottom: theme.spacing(2),
  },
  messageContainer: {
    maxHeight: 300,
    width: '100%',
  },
  message: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    textAlign: 'center',
    lineHeight: 22,
  },
  actions: {
    flexDirection: 'row',
    padding: theme.spacing(3),
    paddingTop: theme.spacing(2),
    gap: theme.spacing(2),
  },
  cancelButton: {
    flex: 1,
  },
  confirmButton: {
    flex: 1,
  },
  buttonText: {
    fontSize: theme.fontSizes.sm,
  },
});
