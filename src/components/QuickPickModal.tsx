import React, { useEffect, useMemo, useState } from 'react';
import { Modal, View, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Themed';
import { Card } from './Card';
import { TextInput } from './Input';
import UserAvatar from './UserAvatar';
import { theme } from '../theme';
import { useControlScale } from './controlScale';

export interface QuickPickItem {
  id: string;
  title: string;
  subtitle?: string;
  avatarUrl?: string | null;
}

interface QuickPickModalProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  items: QuickPickItem[];
  onSelect: (id: string) => void;
  onClose: () => void;
  searchPlaceholder?: string;
  emptyText?: string;
}

/** Shows a search field once the list gets longer than this. */
const SEARCH_THRESHOLD = 6;

/** A short list to pick one item from (a worker, a session), e.g. for a dashboard quick action. */
export default function QuickPickModal({
  visible,
  title,
  subtitle,
  items,
  onSelect,
  onClose,
  searchPlaceholder,
  emptyText,
}: QuickPickModalProps) {
  const [query, setQuery] = useState('');
  const scale = useControlScale();

  useEffect(() => {
    if (visible) setQuery('');
  }, [visible]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(item => item.title.toLowerCase().includes(q));
  }, [items, query]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Card style={styles.modal}>
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.title} fontType="bold">{title}</Text>
              {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Ionicons name="close" size={22} color={theme.colors.headingText} />
            </TouchableOpacity>
          </View>

          {items.length > SEARCH_THRESHOLD && (
            <View style={[styles.searchBox, { height: scale.md.height, borderRadius: scale.radius }]}>
              <Ionicons name="search" size={16} color={theme.colors.disabledText} />
              <TextInput
                style={[styles.searchInput, { fontSize: scale.inputFontSize }]}
                value={query}
                onChangeText={setQuery}
                placeholder={searchPlaceholder}
                placeholderTextColor={theme.colors.disabledText}
                autoFocus
              />
            </View>
          )}

          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
            {filtered.length === 0 ? (
              <Text style={styles.empty}>{emptyText}</Text>
            ) : (
              filtered.map(item => (
                <TouchableOpacity key={item.id} style={styles.row} onPress={() => onSelect(item.id)}>
                  <UserAvatar avatarUrl={item.avatarUrl} size={36} />
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle} fontType="medium" numberOfLines={1}>{item.title}</Text>
                    {item.subtitle ? <Text style={styles.rowSubtitle} numberOfLines={1}>{item.subtitle}</Text> : null}
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={theme.colors.disabledText} />
                </TouchableOpacity>
              ))
            )}
          </ScrollView>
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
    padding: theme.spacing(3),
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: theme.spacing(2),
  },
  headerText: {
    flex: 1,
    paddingRight: theme.spacing(1),
  },
  title: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
  },
  subtitle: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    marginTop: 4,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.pageBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    paddingHorizontal: theme.spacing(1.5),
    marginBottom: theme.spacing(1),
  },
  searchInput: {
    flex: 1,
    height: '100%',
    paddingHorizontal: theme.spacing(1),
    color: theme.colors.headingText,
  },
  list: {
    flexGrow: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing(1.25),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderColor,
  },
  rowText: {
    flex: 1,
    marginLeft: theme.spacing(1.5),
  },
  rowTitle: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  rowSubtitle: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  empty: {
    textAlign: 'center',
    color: theme.colors.disabledText,
    paddingVertical: theme.spacing(3),
  },
});
