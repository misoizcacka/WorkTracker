import React, { useState } from 'react';
import { View, Text, TouchableOpacity, FlatList, StyleSheet, Modal } from 'react-native';
import { TextInput } from './Input';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '~/theme';
import { useTranslation } from 'react-i18next';

interface SearchableDropdownProps<T> {
  data: T[];
  placeholder: string;
  onSelect: (item: T) => void;
  labelExtractor?: (item: T) => string;
  keyExtractor: (item: T) => string;
  selectedValue?: T | null;
  renderItem?: (item: T) => React.ReactNode;
  itemStyle?: object;
  style?: object;
}

export function SearchableDropdown<T>({
  data,
  placeholder,
  onSelect,
  labelExtractor,
  keyExtractor,
  selectedValue,
  renderItem,
  itemStyle,
  style,
}: SearchableDropdownProps<T>) {
  const { t } = useTranslation();
  const [searchText, setSearchText] = useState('');
  const [modalVisible, setModalVisible] = useState(false);

  const filteredData = labelExtractor
    ? data.filter(item =>
        labelExtractor(item).toLowerCase().includes(searchText.toLowerCase())
      )
    : data;

  const handleSelectItem = (item: T) => {
    onSelect(item);
    if (labelExtractor) {
      setSearchText(labelExtractor(item));
    }
    setModalVisible(false);
  };

  return (
    <View style={styles.container}>
      <TouchableOpacity style={[styles.inputContainer, style]} onPress={() => setModalVisible(true)}>
        <TextInput
          style={styles.textInput}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.bodyText}
          value={selectedValue && labelExtractor ? labelExtractor(selectedValue) : searchText}
          editable={false}
          pointerEvents="none"
        />
        <Ionicons name="chevron-down" size={20} color={theme.colors.iconColor} />
      </TouchableOpacity>

      <Modal
        transparent={true}
        animationType="fade"
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPressOut={() => setModalVisible(false)}
        >
          <View style={styles.modalContent}>
            <TextInput
              style={styles.searchTextInput}
              placeholder={t('common.searchableDropdown.searchPlaceholder')}
              placeholderTextColor={theme.colors.bodyText}
              value={searchText}
              onChangeText={setSearchText}
              autoFocus
            />
            <FlatList
              data={filteredData}
              keyExtractor={keyExtractor}
              renderItem={({ item }) =>
                renderItem ? (
                  <TouchableOpacity
                    style={[styles.item, itemStyle]}
                    onPress={() => handleSelectItem(item)}
                  >
                    {renderItem(item)}
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={styles.item}
                    onPress={() => handleSelectItem(item)}
                  >
                    <Text style={styles.itemText}>{labelExtractor ? labelExtractor(item) : ''}</Text>
                  </TouchableOpacity>
                )
              }
              ListEmptyComponent={<Text style={styles.emptyText}>{t('common.searchableDropdown.noResults')}</Text>}
            />
            <TouchableOpacity style={styles.closeButton} onPress={() => setModalVisible(false)}>
              <Text style={styles.closeButtonText}>{t('common.searchableDropdown.close')}</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    // Removed marginBottom to allow parent control
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderColor: theme.colors.borderColor,
    borderWidth: 1,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing(1.5),
    height: 40,
    backgroundColor: theme.colors.accent,
  },
  textInput: {
    flex: 1,
    color: theme.colors.headingText,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  modalContent: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.md,
    padding: theme.spacing(2),
    width: '80%',
    maxHeight: '70%',
  },
  searchTextInput: {
    height: 40,
    borderColor: theme.colors.borderColor,
    borderWidth: 1,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing(1.5),
    marginBottom: theme.spacing(1.5),
    color: theme.colors.headingText,
    backgroundColor: theme.colors.accent,
  },
  item: {
    paddingVertical: theme.spacing(1.5),
    paddingHorizontal: theme.spacing(1),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderColor,
  },
  itemText: {
    fontSize: 16,
    color: theme.colors.headingText,
  },
  emptyText: {
    textAlign: 'center',
    paddingVertical: theme.spacing(2),
    color: theme.colors.bodyText,
  },
  closeButton: {
    marginTop: theme.spacing(2),
    padding: theme.spacing(1.5),
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.md,
    alignItems: 'center',
  },
  closeButtonText: {
    color: theme.colors.cardBackground,
    fontWeight: 'bold',
  },
});
