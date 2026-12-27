import React, { useState, useMemo, useEffect } from 'react';
import { View, StyleSheet, FlatList, Pressable, Platform, ActivityIndicator } from 'react-native';
import { useTranslation } from 'react-i18next';
import { TextInput } from '../../../components/Input';
import { Text } from '~/components/Themed';
import { Ionicons } from '@expo/vector-icons';
import moment from 'moment';

import { theme } from '~/theme';
import CrossPlatformDatePicker from '~/components/CrossPlatformDatePicker';
import UserAvatar from '~/components/UserAvatar';
import { supabase } from '~/utils/supabase'; // Import supabase
import { EmployeesContext, EmployeesContextType } from '~/context/EmployeesContext';

// Concentric corners: the panel is radius.lg with spacing(2) padding, so inner elements get 24 - 16 = 8.
const PANEL_INNER_RADIUS = theme.nestedRadius(theme.radius.lg, theme.spacing(2));

interface Worker { // Defined here for local use
  worker_id: string;
  full_name: string;
  avatar_url: string | null;
}

interface LocationReplayWorkerSelectorProps {
    onSelectionChange: (workerId: string | undefined, date: Date) => void;
    initialWorkerId?: string;
    initialDate?: Date;
}

const LocationReplayWorkerSelector = ({ onSelectionChange, initialWorkerId, initialDate }: LocationReplayWorkerSelectorProps) => {
    const { employees } = React.useContext(EmployeesContext) as EmployeesContextType;
    const { t } = useTranslation();
    const [searchTerm, setSearchTerm] = useState('');
    const [workers, setWorkers] = useState<Worker[]>([]); // State to hold workers with sessions
    const [selectedWorkerId, setSelectedWorkerId] = useState<string | undefined>(initialWorkerId);
    const [selectedDate, setSelectedDate] = useState<Date>(initialDate || new Date());
    const [loadingWorkers, setLoadingWorkers] = useState(false); // Loading state for worker fetching

    // Effect to fetch workers based on selectedDate
    useEffect(() => {
        const fetchWorkersWithSessions = async () => {
            setLoadingWorkers(true);
            const dateString = moment(selectedDate).format('YYYY-MM-DD');
            const { data, error } = await supabase.rpc('get_workers_with_sessions_for_date', {
                report_date: dateString,
            });

            if (error) {
                console.error('Error fetching workers with sessions:', error);
                setWorkers([]);
            } else {
                const allowedWorkerIds = new Set(
                    employees
                        .filter(employee => employee.role === 'worker' && employee.status === 'active')
                        .map(employee => employee.id)
                );
                setWorkers((data || []).filter((worker: Worker) => allowedWorkerIds.has(worker.worker_id)));
            }
            setLoadingWorkers(false);
        };

        fetchWorkersWithSessions();
    }, [selectedDate, employees]);

    // Filter workers based on search term
    const filteredWorkers = useMemo(() => {
        // Filter the 'workers' (those with sessions) based on the search term
        return workers.filter((worker: Worker) =>
            worker.full_name.toLowerCase().includes(searchTerm.toLowerCase())
        );
    }, [workers, searchTerm]);

    useEffect(() => {
        // When initialWorkerId or initialDate changes from props, update internal state
        // Only update if they actually differ to avoid infinite loops
        if (initialWorkerId !== undefined && initialWorkerId !== selectedWorkerId) {
            setSelectedWorkerId(initialWorkerId);
        }
        if (initialDate !== undefined && initialDate.getTime() !== selectedDate.getTime()) {
            setSelectedDate(initialDate);
        }
    }, [initialWorkerId, initialDate]); // Removed selectedWorkerId and selectedDate from deps

    const handleWorkerPress = (worker: Worker) => {
        setSelectedWorkerId(worker.worker_id);
        onSelectionChange(worker.worker_id, selectedDate);
    };

    const handleDateChange = (newDate: Date) => {
        setSelectedDate(newDate);
        onSelectionChange(selectedWorkerId, newDate);
    };

    const renderWorkerItem = ({ item }: { item: Worker }) => { // Changed type to Worker
        const isSelected = selectedWorkerId === item.worker_id; // Changed to item.worker_id

        return (
            <Pressable
                onPress={() => handleWorkerPress(item)}
                style={(state: any) => [styles.workerItem, state.hovered && !isSelected && styles.workerItemHovered, isSelected && styles.selectedWorkerItem]}
            >
                    <Ionicons
                        name={isSelected ? "checkbox" : "square-outline"}
                        size={20}
                        color={isSelected ? theme.colors.primary : theme.colors.bodyText}
                        style={styles.workerIcon}
                    />
                    <UserAvatar avatarUrl={item.avatar_url} size={40} style={styles.avatar} />
                    <View style={styles.itemInfo}>
                        <Text style={[styles.itemName, isSelected && styles.selectedWorkerText]} fontType="medium">{item.full_name}</Text>
                    </View>
                    {isSelected && <Ionicons name="chevron-forward" size={16} color={theme.colors.primary} />}
            </Pressable>
        );
    };

    return (
        <View style={styles.container}>
            <Text style={styles.panelTitle} fontType="medium">{t('manager.locationReplay.workers')}</Text>

            <Text style={styles.fieldLabel}>{t('manager.locationReplay.date')}</Text>
            <View style={styles.datePickerContainer}>
                <CrossPlatformDatePicker
                    date={selectedDate}
                    onDateChange={handleDateChange}
                    mode="date"
                    maxDate={new Date()}
                    radius={PANEL_INNER_RADIUS}
                    fullWidth
                />
            </View>

            <TextInput
                style={styles.searchInput}
                radius={PANEL_INNER_RADIUS}
                placeholder={t('manager.locationReplay.searchWorkers')}
                value={searchTerm}
                onChangeText={setSearchTerm}
                placeholderTextColor={theme.colors.disabledText}
            />
            {loadingWorkers ? (
                <ActivityIndicator size="small" color={theme.colors.primary} style={{ marginTop: theme.spacing(2) }} />
            ) : workers.length === 0 ? (
                <Text style={styles.noWorkersText} fontType="regular">{t('manager.locationReplay.noWorkersOnDate')}</Text>
            ) : (
                <FlatList
                    data={filteredWorkers}
                    renderItem={renderWorkerItem}
                    keyExtractor={item => item.worker_id} // Changed to item.worker_id
                    contentContainerStyle={styles.workerListContent}
                />
            )}
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: theme.colors.cardBackground,
        padding: theme.spacing(2),
    },
    panelTitle: {
        fontSize: theme.fontSizes.lg,
        color: theme.colors.headingText,
        marginBottom: theme.spacing(2),
    },
    fieldLabel: {
        fontSize: theme.fontSizes.xs,
        color: theme.colors.bodyText,
        marginBottom: 4,
    },
    datePickerContainer: {
        marginBottom: theme.spacing(1.5),
    },
    searchInput: {
        borderColor: theme.colors.cardBorder,
        borderWidth: 1,
        marginBottom: theme.spacing(2),
        backgroundColor: theme.colors.pageBackground,
        color: theme.colors.headingText,
    },
    workerListContent: {
        paddingBottom: theme.spacing(2),
    },
    // Lists you pick from: plain rows, gray on hover, primaryMuted when selected.
    workerItem: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: theme.spacing(1.25),
        borderRadius: PANEL_INNER_RADIUS,
        marginBottom: theme.spacing(0.5),
        backgroundColor: 'transparent',
        ...Platform.select({ web: { cursor: 'pointer' } as any }),
    },
    workerItemHovered: {
        backgroundColor: theme.colors.pageBackground,
    },
    selectedWorkerItem: {
        backgroundColor: theme.colors.primaryMuted,
    },
    workerIcon: {
        marginRight: theme.spacing(1.5),
    },
    avatar: {
        width: 40,
        height: 40,
        borderRadius: 20,
        marginRight: theme.spacing(1.5),
    },
    avatarPlaceholder: {
        width: 40,
        height: 40,
        marginRight: theme.spacing(2),
        textAlign: 'center',
        lineHeight: 40,
    },
    itemInfo: {
        flex: 1,
    },
    itemName: {
        color: theme.colors.headingText,
    },
    selectedWorkerText: {
        color: theme.colors.primary,
    },
    itemSubtitle: {
        fontSize: 11,
        color: theme.colors.bodyText,
        marginTop: 2,
    },
    noWorkersText: {
        textAlign: 'center',
        marginTop: theme.spacing(3),
        color: theme.colors.disabledText,
        fontSize: theme.fontSizes.md,
    }
});

export default LocationReplayWorkerSelector;
