import React, { useState, useEffect } from 'react';
import { View, StyleSheet, TouchableOpacity, Modal, TouchableWithoutFeedback } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import moment from 'moment';
import { theme } from '../../theme';
import * as Haptics from 'expo-haptics';
import { Text } from '../Themed';

// Bottom sheet with radius.lg and spacing(2) padding: the month buttons follow its curve.
const SHEET_PADDING = theme.spacing(2);
const BUTTON_RADIUS = theme.nestedRadius(theme.radius.lg, SHEET_PADDING);

const MONTH_ROWS = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [9, 10, 11]];

interface CustomMonthPickerProps {
  isVisible: boolean;
  onClose: () => void;
  onMonthSelect: (startDate: Date, endDate: Date) => void;
  initialDate?: Date;
}

const CustomMonthPicker: React.FC<CustomMonthPickerProps> = ({
  isVisible,
  onClose,
  onMonthSelect,
  initialDate,
}) => {
  const [selectedYear, setSelectedYear] = useState(moment(initialDate).year());
  const [selectedMonth, setSelectedMonth] = useState(moment(initialDate).month());

  useEffect(() => {
    if (initialDate) {
      setSelectedYear(moment(initialDate).year());
      setSelectedMonth(moment(initialDate).month());
    }
  }, [initialDate]);

  // Month names in the app language (moment's locale follows the selected language).
  const monthNames = moment.monthsShort();

  const handleMonthPress = (monthIndex: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const startDate = moment({ year: selectedYear, month: monthIndex }).startOf('month').toDate();
    const endDate = moment({ year: selectedYear, month: monthIndex }).endOf('month').toDate();
    onMonthSelect(startDate, endDate);
    onClose();
  };

  const isFuture = (year: number, month: number) => {
    const currentYear = moment().year();
    const currentMonth = moment().month();
    return year > currentYear || (year === currentYear && month > currentMonth);
  };

  const nextDisabled = selectedYear >= moment().year();

  return (
    <Modal
      animationType="fade"
      transparent={true}
      visible={isVisible}
      onRequestClose={onClose}
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.centeredView}>
          <TouchableWithoutFeedback>
            <View style={styles.sheet}>
              <View style={styles.handle} />
              <View style={styles.yearSelector}>
                <TouchableOpacity onPress={() => setSelectedYear(selectedYear - 1)} style={styles.arrow}>
                  <Ionicons name="chevron-back" size={22} color={theme.colors.headingText} />
                </TouchableOpacity>
                <Text style={styles.yearText} fontType="bold">{selectedYear}</Text>
                <TouchableOpacity
                  onPress={() => setSelectedYear(selectedYear + 1)}
                  style={styles.arrow}
                  disabled={nextDisabled}
                >
                  <Ionicons
                    name="chevron-forward"
                    size={22}
                    color={nextDisabled ? theme.colors.disabledText : theme.colors.headingText}
                  />
                </TouchableOpacity>
              </View>
              <View style={styles.monthGrid}>
                {MONTH_ROWS.map((row, rowIndex) => (
                  <View key={rowIndex} style={styles.monthRow}>
                    {row.map((monthIndex) => {
                      const isSelected = selectedYear === moment(initialDate).year() && monthIndex === selectedMonth;
                      const isCurrentMonth = selectedYear === moment().year() && monthIndex === moment().month();
                      const isDisabled = isFuture(selectedYear, monthIndex);

                      return (
                        <TouchableOpacity
                          key={monthIndex}
                          style={[
                            styles.monthButton,
                            isCurrentMonth && styles.currentMonthButton,
                            isSelected && styles.selectedMonthButton,
                            isDisabled && styles.disabledMonthButton,
                          ]}
                          onPress={() => handleMonthPress(monthIndex)}
                          disabled={isDisabled}
                          activeOpacity={0.8}
                        >
                          <Text
                            style={[styles.monthText, isSelected && styles.selectedMonthText]}
                            fontType={isSelected ? 'bold' : 'regular'}
                          >
                            {monthNames[monthIndex]}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ))}
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const styles = StyleSheet.create({
  centeredView: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  sheet: {
    borderTopLeftRadius: theme.radius.lg,
    borderTopRightRadius: theme.radius.lg,
    padding: SHEET_PADDING,
    paddingBottom: theme.spacing(5),
    width: '100%',
    backgroundColor: theme.colors.cardBackground,
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: theme.colors.divider,
    marginBottom: theme.spacing(1),
  },
  yearSelector: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing(2),
  },
  arrow: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.pageBackground,
  },
  yearText: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
  },
  monthGrid: {
    gap: theme.spacing(1),
  },
  monthRow: {
    flexDirection: 'row',
    gap: theme.spacing(1),
  },
  // Choice buttons: white with the outline; the selected one is primaryMuted.
  monthButton: {
    flex: 1,
    height: 48,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: BUTTON_RADIUS,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  currentMonthButton: {
    borderColor: theme.colors.headingText,
  },
  selectedMonthButton: {
    backgroundColor: theme.colors.primaryMuted,
    borderColor: theme.colors.primaryMuted,
  },
  disabledMonthButton: {
    opacity: 0.4,
  },
  monthText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    textTransform: 'capitalize',
  },
  selectedMonthText: {
    color: theme.colors.headingText,
  },
});

export default CustomMonthPicker;
