import React, { useState, useMemo, useContext, useEffect, useCallback } from 'react';
import { View, StyleSheet, ActivityIndicator, FlatList, Pressable, Platform } from 'react-native';
import { TextInput } from '../../../components/Input';
import { Text } from '../../../components/Themed';
import { Ionicons } from '@expo/vector-icons';
import moment from 'moment';
import { useRouter } from 'expo-router';

import AnimatedScreen from '../../../components/AnimatedScreen';
import { theme } from '../../../theme';
import { EmployeesContext, EmployeesContextType } from '../../../context/EmployeesContext';
import CrossPlatformDatePicker from '../../../components/CrossPlatformDatePicker';
import { useSession } from '~/context/AuthContext';
import WorkerDailyDetailsPanel from '../components/WorkerDailyDetailsPanel';
import UserAvatar from '../../../components/UserAvatar';
import { supabase } from '~/utils/supabase';
import { useTranslation } from 'react-i18next';

const DailyDetailedReport = () => {
    const router = useRouter();
    const { t } = useTranslation();
    const { user } = useSession();
    const { employees } = useContext(EmployeesContext) as EmployeesContextType;

    const [selectedDate, setSelectedDate] = useState(new Date());
    const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [workersWithActivity, setWorkersWithActivity] = useState<Set<string>>(new Set());
    const [loadingActivity, setLoadingActivity] = useState(false);

    // Calculate minimum date (90 days ago from today)
    const minSelectableDate = useMemo(() => moment().subtract(90, 'days').startOf('day'), []);
    
    // Filter function to allow dates within 90 days (disable older dates)
    const filterDate = useCallback((date: Date) => {
        const dateToCheck = moment(date).startOf('day');
        const isValid = dateToCheck.isSameOrAfter(minSelectableDate);
        return isValid;
    }, [minSelectableDate]);

    // Filter out managers, guests, and the current user from the employee list
    const availableWorkers = useMemo(() => {
        return employees.filter(emp => 
            emp.role === 'worker' && 
            emp.id !== user?.id &&
            emp.full_name.toLowerCase().includes(searchTerm.toLowerCase())
        );
    }, [employees, user?.id, searchTerm]);

    // Fetch workers with activity on selected date
    useEffect(() => {
        const fetchWorkersWithActivity = async () => {
            if (availableWorkers.length === 0) return;
            
            setLoadingActivity(true);
            const viewerTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
            
            try {
                const { data, error } = await supabase.rpc('get_workers_with_activity', {
                    report_date: moment(selectedDate).format('YYYY-MM-DD'),
                    p_timezone: viewerTimeZone,
                });

                if (!error && data) {
                    setWorkersWithActivity(new Set(data.map((row: any) => row.worker_id)));
                }
            } catch (err) {
                console.error('Error fetching workers with activity:', err);
            } finally {
                setLoadingActivity(false);
            }
        };

        fetchWorkersWithActivity();
    }, [selectedDate, availableWorkers.length]);

    const renderWorkerItem = ({ item }: { item: any }) => {
        const isSelected = selectedWorkerId === item.id;
        const hasActivity = workersWithActivity.has(item.id);

        return (
            <Pressable
                style={(state: any) => [
                    styles.workerItem,
                    state.hovered && !isSelected && hasActivity && styles.workerItemHovered,
                    isSelected && styles.selectedWorkerItem,
                    !hasActivity && styles.disabledWorkerItem,
                ]}
                onPress={() => setSelectedWorkerId(item.id)}
                disabled={!hasActivity}
            >
                <UserAvatar avatarUrl={item.avatar_url} size={36} style={styles.avatar} />
                <View style={styles.workerInfo}>
                    <Text style={[styles.workerName, isSelected && styles.selectedWorkerText]} fontType="medium" numberOfLines={1}>
                        {item.full_name}
                    </Text>
                    <Text style={styles.workerSub} fontType="regular" numberOfLines={1}>
                        {hasActivity
                          ? (item.employee_number ? `#${item.employee_number}` : ' ')
                          : t('manager.reports.noActivityDate')}
                    </Text>
                </View>
                {isSelected && <Ionicons name="chevron-forward" size={16} color={theme.colors.primary} />}
            </Pressable>
        );
    };

    // Workers with activity first, then the rest (faded).
    const sortedWorkers = useMemo(() => [...availableWorkers].sort((a, b) => {
        const aActive = workersWithActivity.has(a.id) ? 0 : 1;
        const bActive = workersWithActivity.has(b.id) ? 0 : 1;
        return aActive - bActive || a.full_name.localeCompare(b.full_name);
    }), [availableWorkers, workersWithActivity]);

    return (
        <AnimatedScreen>
            <View style={styles.pageHeader}>
                <Pressable onPress={() => router.push('/(manager)/reports')} style={(state: any) => [styles.backLink, state.hovered && styles.backLinkHovered]}>
                    <Ionicons name="chevron-back" size={16} color={theme.colors.bodyText} />
                    <Text style={styles.backLinkText} fontType="medium">{t('manager.reports.title')}</Text>
                </Pressable>
                <Text style={styles.pageTitle} fontType="bold">{t('manager.reports.dailyDetailedPageTitle')}</Text>
                <Text style={styles.pageSubtitle}>{t('manager.reports.dailyDetailedPageSubtitle')}</Text>
            </View>

            {/* Two cards on the gray page, like location replay. */}
            <View style={styles.mainLayout}>
                <View style={[styles.panel, styles.leftPanel]}>
                    <Text style={styles.fieldLabel}>{t('manager.reports.selectDate')}</Text>
                    <View style={styles.datePickerContainer}>
                        <CrossPlatformDatePicker
                            date={selectedDate}
                            onDateChange={setSelectedDate}
                            mode="date"
                            filterDate={filterDate}
                            minDate={minSelectableDate.toDate()}
                            maxDate={new Date()}
                            radius={PANEL_INNER_RADIUS}
                            fullWidth
                        />
                    </View>

                    <Text style={styles.panelTitle} fontType="medium">{t('manager.reports.selectWorker')}</Text>
                    <View style={styles.searchContainer}>
                        <Ionicons name="search-outline" size={16} color={theme.colors.bodyText} />
                        <TextInput
                            style={styles.searchInput}
                            placeholder={t('manager.reports.searchWorkers')}
                            value={searchTerm}
                            onChangeText={setSearchTerm}
                            placeholderTextColor={theme.colors.disabledText}
                        />
                    </View>

                    {loadingActivity ? (
                        <ActivityIndicator size="small" color={theme.colors.primary} style={{ marginTop: theme.spacing(2) }} />
                    ) : (
                        <FlatList
                            data={sortedWorkers}
                            renderItem={renderWorkerItem}
                            keyExtractor={item => item.id}
                            contentContainerStyle={styles.workerListContent}
                            showsVerticalScrollIndicator={false}
                        />
                    )}
                </View>

                <View style={[styles.panel, styles.rightPanel]}>
                    {selectedWorkerId ? (
                        <WorkerDailyDetailsPanel workerId={selectedWorkerId} date={selectedDate} />
                    ) : (
                        <View style={styles.emptyState}>
                            <Ionicons name="analytics-outline" size={32} color={theme.colors.disabledText} />
                            <Text style={styles.emptyStateText} fontType="regular">{t('manager.reports.selectWorkerAndDate')}</Text>
                        </View>
                    )}
                </View>
            </View>
        </AnimatedScreen>
    );
};

// Concentric corners: panels are radius.lg with spacing(2) padding, so inner elements get 24 - 16 = 8.
const PANEL_INNER_RADIUS = theme.nestedRadius(theme.radius.lg, theme.spacing(2));

const styles = StyleSheet.create({
    pageHeader: {
        paddingTop: theme.spacing(3),
        paddingBottom: theme.spacing(3),
        paddingHorizontal: theme.spacing(2),
        alignItems: 'flex-start',
    },
    backLink: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
        paddingVertical: 4,
        paddingRight: theme.spacing(1),
        marginBottom: theme.spacing(1.5),
        ...Platform.select({ web: { cursor: 'pointer' } as any }),
    },
    backLinkHovered: { opacity: 0.7 },
    backLinkText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
    pageTitle: { fontSize: theme.fontSizes.xl, color: theme.colors.headingText, marginBottom: theme.spacing(0.5) },
    pageSubtitle: { fontSize: theme.fontSizes.lg, color: theme.colors.bodyText },
    mainLayout: {
        flex: 1,
        flexDirection: 'row',
        gap: theme.spacing(2),
        marginHorizontal: theme.spacing(2),
        marginBottom: theme.spacing(2),
    },
    panel: {
        backgroundColor: theme.colors.cardBackground,
        borderRadius: theme.radius.lg,
        borderWidth: 1,
        borderColor: theme.colors.cardBorder,
        overflow: 'hidden',
    },
    leftPanel: { width: 280, padding: theme.spacing(2) },
    rightPanel: { flex: 1 },
    fieldLabel: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginBottom: 4 },
    datePickerContainer: { marginBottom: theme.spacing(2.5) },
    panelTitle: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText, marginBottom: theme.spacing(1.5) },
    searchContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing(1),
        height: 40,
        paddingHorizontal: theme.spacing(1.5),
        marginBottom: theme.spacing(2),
        backgroundColor: theme.colors.pageBackground,
        borderRadius: PANEL_INNER_RADIUS,
        borderWidth: 1,
        borderColor: theme.colors.cardBorder,
    },
    // Borderless, so the Input component leaves its size alone and the box above draws the shape.
    searchInput: {
        flex: 1,
        height: '100%',
        color: theme.colors.headingText,
        fontSize: theme.fontSizes.sm,
        ...Platform.select({ web: { outlineWidth: 0 } as any }),
    },
    workerListContent: { paddingBottom: theme.spacing(2) },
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
    workerItemHovered: { backgroundColor: theme.colors.pageBackground },
    selectedWorkerItem: { backgroundColor: theme.colors.primaryMuted },
    disabledWorkerItem: { opacity: 0.45, ...Platform.select({ web: { cursor: 'default' } as any }) },
    avatar: { marginRight: theme.spacing(1.25) },
    workerInfo: { flex: 1, minWidth: 0 },
    workerName: { fontSize: theme.fontSizes.md, color: theme.colors.headingText },
    selectedWorkerText: { color: theme.colors.primary },
    workerSub: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginTop: 2 },
    emptyState: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        gap: theme.spacing(1.5),
        padding: theme.spacing(4),
    },
    emptyStateText: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText, textAlign: 'center', maxWidth: 300 },
});

export default DailyDetailedReport;
