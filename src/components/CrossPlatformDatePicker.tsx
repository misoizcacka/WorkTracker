import React, { useState, useEffect } from 'react';
import { Platform, View, Button, StyleSheet, TouchableOpacity } from 'react-native';
import { Text } from './Themed';
import DateTimePickerModal from 'react-native-modal-datetime-picker';
import moment from 'moment';
import DatePicker, { registerLocale } from 'react-datepicker';
import { enUS } from 'date-fns/locale';
import { createPortal } from 'react-dom';
import 'react-datepicker/dist/react-datepicker.css';
import { theme } from '../theme'; // Import the theme
import { Ionicons } from '@expo/vector-icons';
import { useControlScale } from './controlScale';

interface CrossPlatformDatePickerProps {
  date: Date;
  onDateChange: (newDate: Date) => void;
  mode?: "date" | "month";
  filterDate?: (date: Date) => boolean; // Function to filter/disable dates (web)
  maxDate?: Date; // Maximum selectable date
  minDate?: Date; // Minimum selectable date
  /** Corner radius override, e.g. theme.nestedRadius(...) inside a dialog. Defaults to the control pill. */
  radius?: number;
  /** Stretch to the full width of the parent, like a text input. */
  fullWidth?: boolean;
}

const Portal = ({ children }: { children?: React.ReactNode }) => {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    return () => setMounted(false);
  }, []);

  return mounted ? createPortal(children, document.body) : null;
};

const datePickerStyles = `
  .react-datepicker {
    font-family: 'WorkSans-Regular', sans-serif;
    border-color: ${theme.colors.cardBorder};
    border-radius: ${theme.radius.sm}px;
    background-color: ${theme.colors.cardBackground};
    z-index: 99999;
  }
  .kd-datepicker-full {
    display: block;
    width: 100%;
  }
  .react-datepicker-popper {
    z-index: 99999 !important;
  }
  .react-datepicker__header {
    background-color: ${theme.colors.cardBackground};
    border-bottom-color: ${theme.colors.divider};
    border-top-left-radius: ${theme.radius.sm}px;
    border-top-right-radius: ${theme.radius.sm}px;
  }
  .react-datepicker__current-month,
  .react-datepicker__day-name {
    color: ${theme.colors.headingText};
  }
  .react-datepicker__day--selected,
  .react-datepicker__day--keyboard-selected {
    background-color: ${theme.colors.primaryMuted};
    color: ${theme.colors.primary};
    border-radius: ${theme.radius.sm}px;
  }
  .react-datepicker__day--selected:hover,
  .react-datepicker__day--keyboard-selected:hover {
    background-color: ${theme.colors.primaryMuted};
    color: ${theme.colors.primary};
  }
  .react-datepicker__day--in-range {
    background-color: ${theme.colors.primaryMuted};
  }
  .react-datepicker__day--in-selecting-range {
    background-color: ${theme.colors.primaryMuted};
  }
  .react-datepicker__day:hover {
    background-color: ${theme.colors.primaryMuted};
    border-radius: ${theme.radius.sm}px;
  }
  .react-datepicker__navigation-icon::before {
    border-color: ${theme.colors.headingText};
  }
  .react-datepicker__day-name, .react-datepicker__day, .react-datepicker__time-name {
    color: ${theme.colors.bodyText};
  }
  .react-datepicker__day--disabled {
    color: ${theme.colors.disabledText} !important;
    opacity: 0.4;
    cursor: not-allowed !important;
    text-decoration: line-through;
  }
  .react-datepicker__day--disabled:hover {
    background-color: transparent !important;
  }
`;

const CrossPlatformDatePicker: React.FC<CrossPlatformDatePickerProps> = ({ date, onDateChange, mode = "date", filterDate, maxDate, minDate, radius, fullWidth }) => {
  const scale = useControlScale();
  const [isPickerVisible, setPickerVisible] = useState(false);
  // Same height and corner shape as buttons and inputs.
  const controlStyle = {
    height: scale.md.height,
    borderRadius: radius ?? scale.radius,
    paddingHorizontal: scale.md.paddingHorizontal,
    paddingVertical: 0,
    justifyContent: 'center' as const,
    ...(fullWidth ? { width: '100%' as const, minWidth: 0 } : {}),
  };
  const controlText = { fontSize: scale.md.fontSize };

  const showPicker = () => {
    setPickerVisible(true);
  };

  const hidePicker = () => {
    setPickerVisible(false);
  };

  const handleConfirm = (selectedDate: Date) => {
    onDateChange(selectedDate);
    hidePicker();
  };

  if (Platform.OS === 'web') {
    registerLocale('en-US', enUS);

    // Custom input for the date picker to make it look like a button
    const CustomInput = React.forwardRef<HTMLButtonElement, { value?: string; onClick?: () => void }>(({ value, onClick }, ref) => (
      <TouchableOpacity style={[styles.button, controlStyle]} onPress={onClick}>
        <View style={styles.buttonContent}>
          <Ionicons name="calendar-outline" size={16} color={theme.colors.primary} />
          <Text style={[styles.buttonText, controlText]} fontType="medium">{value || (mode === "month" ? 'Select Month' : 'Select Date')}</Text>
        </View>
      </TouchableOpacity>
    ));

    return (
      <>
        <style>{datePickerStyles}</style>
          <DatePicker
            selected={date}
            onChange={(newDate: Date | null) => {
              if (newDate) {
                onDateChange(newDate);
              }
            }}
            customInput={<CustomInput />}
            dateFormat={mode === "month" ? "MM/yyyy" : "MMMM d, yyyy"}
            showMonthYearPicker={mode === "month"}
            locale="en-US"
            popperPlacement="bottom-start"
            popperContainer={Portal}
            wrapperClassName={fullWidth ? 'kd-datepicker-full' : undefined}
            filterDate={filterDate}
            minDate={minDate}
            maxDate={maxDate}
          />
      </>
    );
  }

  // Native implementation
  return (
    <View style={fullWidth ? { width: '100%' } : undefined}>
      <TouchableOpacity style={[styles.button, controlStyle]} onPress={showPicker}>
        <View style={styles.buttonContent}>
          <Ionicons name="calendar-outline" size={16} color={theme.colors.primary} />
          <Text style={[styles.buttonText, controlText]} fontType="medium">{mode === "month" ? moment(date).format('MMMM YYYY') : moment(date).format('MMMM D, YYYY')}</Text>
        </View>
      </TouchableOpacity>
      <DateTimePickerModal
        isVisible={isPickerVisible}
        mode="date" // Native picker only supports 'date' mode for month selection
        onConfirm={(selectedDate: Date) => {
          if (mode === "month") {
            onDateChange(moment(selectedDate).startOf('month').toDate());
          } else {
            onDateChange(selectedDate);
          }
          hidePicker();
        }}
        onCancel={hidePicker}
        date={date}
        minimumDate={minDate}
        maximumDate={maxDate}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  button: {
    // Same look as text inputs: light gray fill, light outline.
    backgroundColor: theme.colors.pageBackground,
    paddingVertical: theme.spacing(1.25),
    paddingHorizontal: theme.spacing(2),
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    minWidth: 160,
    ...Platform.select({
      web: {
        cursor: 'pointer',
        transition: 'all 0.2s ease',
        ':hover': {
          borderColor: theme.colors.primary,
          backgroundColor: theme.colors.primaryMuted,
        },
      },
    }),
  },
  buttonText: {
    color: theme.colors.headingText,
    fontSize: theme.fontSizes.sm,
    fontWeight: '500',
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
  },
});

export default CrossPlatformDatePicker;
