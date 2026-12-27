import React from 'react';
import { Modal, View, FlatList, TouchableOpacity, StyleSheet, SafeAreaView, useWindowDimensions } from 'react-native';
import { theme } from '~/theme';
import { Ionicons } from '@expo/vector-icons';
import { ProcessedAssignmentStepWithStatus } from '~/context/AssignmentsContext';
import { Text } from './Themed';
import { useTranslation } from 'react-i18next';

interface AssignmentSelectionModalProps {
  isVisible: boolean;
  onClose: () => void;
  assignments: ProcessedAssignmentStepWithStatus[];
  onSelectAssignment: (assignmentId: string) => void;
  currentSelectedId: string | null;
}

// Dialog: radius.xl with spacing(3) padding, so the list items get the nested radius (16).
const DIALOG_PADDING = theme.spacing(3);
const INNER_RADIUS = theme.nestedRadius(theme.radius.xl, DIALOG_PADDING);
// Room the header (title, subtitle, padding and divider) takes inside the dialog.
const HEADER_HEIGHT = 110;

const AssignmentSelectionModal: React.FC<AssignmentSelectionModalProps> = ({
  isVisible,
  onClose,
  assignments,
  onSelectAssignment,
  currentSelectedId,
}) => {
  const { t } = useTranslation();
  // A list in a box with only a percentage max height gets no real height and is cut off,
  // so the list gets a max height in pixels: it fits its items and scrolls past that. The dialog
  // itself has no max height, so a taller header (e.g. a subtitle on two lines) never hides list rows.
  const { height: windowHeight } = useWindowDimensions();
  const listMaxHeight = Math.round(windowHeight * 0.85) - HEADER_HEIGHT;
  const renderItem = ({ item }: { item: ProcessedAssignmentStepWithStatus }) => {
    const ass = item as any;
    const isSelected = currentSelectedId === item.id;
    const name = ass.type === 'project'
      ? (ass.project?.name || t('worker.projects.unnamedProject'))
      : (ass.location?.name || t('worker.projects.unnamedLocation'));
    return (
      <TouchableOpacity
        style={[styles.item, isSelected && styles.itemSelected]}
        onPress={() => onSelectAssignment(item.id)}
        activeOpacity={0.8}
      >
        <View style={[
          styles.iconContainer,
          isSelected && styles.iconContainerSelected,
          // The project's own color, as before, so workers recognise it.
          ass.project?.color ? { backgroundColor: ass.project.color } : null,
        ]}>
          <Ionicons
            name={ass.type === 'project' ? 'business-outline' : 'pin-outline'}
            size={18}
            color={theme.colors.headingText}
          />
        </View>

        <View style={styles.textContainer}>
          <Text style={styles.itemTitle} fontType="bold" numberOfLines={1}>{name}</Text>
          {ass.type === 'project' && ass.project?.address ? (
            <Text style={styles.itemSubtitle} numberOfLines={1}>{ass.project.address}</Text>
          ) : null}
          {ass.start_time ? (
            <View style={styles.timeRow}>
              <Ionicons name="time-outline" size={12} color={theme.colors.iconColor} />
              <Text style={styles.itemTime}>{String(ass.start_time).slice(0, 5)}</Text>
            </View>
          ) : null}
        </View>

        {isSelected ? (
          <Ionicons name="checkmark-circle" size={22} color={theme.colors.headingText} />
        ) : (
          <Ionicons name="chevron-forward" size={18} color={theme.colors.disabledText} />
        )}
      </TouchableOpacity>
    );
  };

  return (
    <Modal
      animationType="fade"
      transparent={true}
      visible={isVisible}
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <SafeAreaView style={styles.centeredView}>
          <View style={styles.dialog}>
            <View style={styles.header}>
              <View style={styles.flex}>
                <Text style={styles.title} fontType="bold">{t('worker.assignmentSelection.title')}</Text>
                <Text style={styles.subtitle}>{t('worker.assignmentSelection.subtitle')}</Text>
              </View>
              <TouchableOpacity onPress={onClose} style={styles.closeButton}>
                <Ionicons name="close" size={20} color={theme.colors.bodyText} />
              </TouchableOpacity>
            </View>

            <FlatList
              data={assignments}
              renderItem={renderItem}
              keyExtractor={(item) => item.id}
              style={[styles.list, { maxHeight: listMaxHeight }]}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <View style={styles.emptyIconWrap}>
                    <Ionicons name="calendar-outline" size={28} color={theme.colors.disabledText} />
                  </View>
                  <Text style={styles.emptyText}>{t('worker.assignmentSelection.noAssignmentsToday')}</Text>
                </View>
              }
            />
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  centeredView: {
    width: '100%',
    alignItems: 'center',
  },
  // Grows with the list; the list's pixel max height keeps it within about 85% of the screen.
  dialog: {
    width: '92%',
    maxWidth: 600,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    overflow: 'hidden',
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(2),
    padding: DIALOG_PADDING,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  title: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
  },
  subtitle: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  closeButton: {
    backgroundColor: theme.colors.pageBackground,
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  list: {
    flexGrow: 0,
  },
  listContent: {
    padding: DIALOG_PADDING,
    gap: theme.spacing(1),
  },
  // Choice items: white with the outline; the selected one is primaryMuted.
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    padding: theme.spacing(1.5),
    borderRadius: INNER_RADIUS,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    backgroundColor: theme.colors.cardBackground,
  },
  itemSelected: {
    backgroundColor: theme.colors.primaryMuted,
    borderColor: theme.colors.primaryMuted,
  },
  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.pageBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconContainerSelected: {
    backgroundColor: theme.colors.cardBackground,
  },
  textContainer: {
    flex: 1,
  },
  itemTitle: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  itemSubtitle: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  itemTime: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.iconColor,
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: theme.spacing(4),
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: theme.colors.pageBackground,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: theme.spacing(1.5),
  },
  emptyText: {
    color: theme.colors.bodyText,
    fontSize: theme.fontSizes.sm,
    textAlign: 'center',
  },
});

export default AssignmentSelectionModal;
