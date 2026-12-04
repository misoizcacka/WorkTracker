import { View, StyleSheet, ScrollView, Modal, Alert, ActivityIndicator, FlatList, Image, TouchableOpacity, useWindowDimensions, Platform } from 'react-native';
import { TextInput } from '../../components/Input';
import { Text } from '../../components/Themed';
import moment from 'moment';

import AnimatedScreen from '../../components/AnimatedScreen';
import SubNavBar from '../../components/SubNavBar';
import { Card } from '../../components/Card';
import { theme } from '../../theme';
import { EmployeesContext } from '../../context/EmployeesContext';
import { useState, useContext, useMemo, useEffect, useRef } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { supabase } from '../../utils/supabase';
import { WorkSession, Employee } from '~/types';
import ThemedInput from '~/components/ThemedInput';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '~/components/Button';
import UserAvatar from '~/components/UserAvatar';
import CrossPlatformDatePicker from '../../components/CrossPlatformDatePicker';
import { useTranslation } from 'react-i18next';


const CorrectionsPage = () => {
    const { employees } = useContext(EmployeesContext)!;
    const { t } = useTranslation();

    const [selectedWorker, setSelectedWorker] = useState<Employee | null>(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedMonth, setSelectedMonth] = useState(moment().month() + 1); // moment months are 0-indexed
    const [selectedYear, setSelectedYear] = useState(moment().year());
    const [sessions, setSessions] = useState<WorkSession[]>([]);
    const [loading, setLoading] = useState(false);
    
    const [isModalVisible, setModalVisible] = useState(false);
    const [editingSession, setEditingSession] = useState<WorkSession | null>(null);
    const [editBreak, setEditBreak] = useState('');
    const [editCorrection, setEditCorrection] = useState('');
    const [editStartTime, setEditStartTime] = useState<Date>(new Date());
    const [editEndTime, setEditEndTime] = useState<Date | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [checkOutLoading, setCheckOutLoading] = useState<string | null>(null);
    
    const [isCheckOutModalVisible, setCheckOutModalVisible] = useState(false);
    const [sessionToCheckOut, setSessionToCheckOut] = useState<WorkSession | null>(null);

    const handlePrevMonth = () => {
        const newDate = moment({ year: selectedYear, month: selectedMonth - 1 }).subtract(1, 'month');
        setSelectedYear(newDate.year());
        setSelectedMonth(newDate.month() + 1);
    };

    const handleNextMonth = () => {
        const newDate = moment({ year: selectedYear, month: selectedMonth - 1 }).add(1, 'month');
        setSelectedYear(newDate.year());
        setSelectedMonth(newDate.month() + 1);
    };

    const filteredWorkers = useMemo(() => {
        return employees.filter((employee: Employee) =>
            employee.full_name.toLowerCase().includes(searchTerm.toLowerCase()) &&
            employee.role === 'worker' && // Only show workers
            employee.status === 'active' // Only show active workers
        );
    }, [employees, searchTerm]);

    const fetchSessions = async () => {
        if (!selectedWorker) {
            setSessions([]);
            return;
        }
        setLoading(true);

        const startOfMonth = moment().year(selectedYear).month(selectedMonth - 1).startOf('month').toISOString();
        const endOfMonth = moment().year(selectedYear).month(selectedMonth - 1).endOf('month').toISOString();
        
        const { data, error } = await supabase
            .from('work_sessions')
            .select('*')
            .eq('worker_id', selectedWorker.id)
            .gte('start_time', startOfMonth)
            .lte('start_time', endOfMonth)
            .order('start_time', { ascending: true });
        
        if (error) {
            Alert.alert(t('manager.corrections.errorFetchingSessions'), error.message);
            setSessions([]);
        } else {
            setSessions(data || []);
        }
        setLoading(false);
    };

    useEffect(() => {
        fetchSessions();
    }, [selectedWorker, selectedMonth, selectedYear]);

    // The dashboard's "Missing check-outs" opens a session here:
    // ?workerId=…&sessionId=…&date=YYYY-MM-DD (the session's start day).
    const router = useRouter();
    const params = useLocalSearchParams<{ workerId?: string; sessionId?: string; date?: string }>();
    const pendingSessionIdRef = useRef<string | null>(null);

    useEffect(() => {
        if (!params.workerId) return;
        const worker = employees.find((e: Employee) => e.id === params.workerId);
        if (!worker) return; // employees not loaded yet; runs again when they are
        const day = params.date ? moment(params.date, 'YYYY-MM-DD', true) : null;
        if (day?.isValid()) {
            setSelectedYear(day.year());
            setSelectedMonth(day.month() + 1);
        }
        setSelectedWorker(worker);
        pendingSessionIdRef.current = params.sessionId ?? null;
        router.setParams({ workerId: undefined, sessionId: undefined, date: undefined });
    }, [params.workerId, employees]);

    useEffect(() => {
        const id = pendingSessionIdRef.current;
        if (!id || loading) return;
        const session = sessions.find(s => s.id === id);
        if (session) {
            pendingSessionIdRef.current = null;
            openEditModal(session);
        }
    }, [sessions, loading]);

    const openEditModal = (session: WorkSession) => {
        setEditingSession(session);
        setEditBreak((session.total_break_minutes || 0).toString());
        setEditCorrection((session.correction_minutes || 0).toString());
        setEditStartTime(new Date(session.start_time));
        setEditEndTime(session.end_time ? new Date(session.end_time) : null);
        setModalVisible(true);
    };

    const handleCheckOut = (session: WorkSession) => {
        setSessionToCheckOut(session);
        setCheckOutModalVisible(true);
    };

    const confirmCheckOut = async () => {
        if (!sessionToCheckOut) return;
        
        console.log('Checking out session:', sessionToCheckOut.id);
        setCheckOutLoading(sessionToCheckOut.id);
        setCheckOutModalVisible(false);
        
        try {
            const now = new Date().toISOString();
            console.log('Setting end_time to:', now);
            
            const { data, error } = await supabase
                .from('work_sessions')
                .update({ end_time: now })
                .eq('id', sessionToCheckOut.id)
                .select();

            console.log('Update result:', { data, error });
            
            if (error) throw error;
            
            await fetchSessions();
        } catch (err: any) {
            console.error('Checkout error:', err);
            Alert.alert(t('manager.corrections.errorTitle'), err.message || t('manager.corrections.failedToCheckOut'));
        } finally {
            setCheckOutLoading(null);
            setSessionToCheckOut(null);
        }
    };

    const handleSaveChanges = async () => {
        if (!editingSession) return;
        setIsSaving(true);

        try {
            const { error } = await supabase
                .from('work_sessions')
                .update({
                    start_time: editStartTime.toISOString(),
                    end_time: editEndTime ? editEndTime.toISOString() : null,
                    total_break_minutes: parseInt(editBreak) || 0,
                    correction_minutes: parseInt(editCorrection) || 0,
                })
                .eq('id', editingSession.id);

            if (error) throw error;
            
            Alert.alert(t('manager.corrections.successTitle'), t('manager.corrections.sessionUpdated'));
            setModalVisible(false);
            fetchSessions();
        } catch (error: any) {
            Alert.alert(t('manager.corrections.errorUpdatingSession'), error.message);
        } finally {
            setIsSaving(false);
        }
    };

    const _renderWorkerItem = ({ item }: { item: Employee }) => {
        const isSelected = selectedWorker?.id === item.id;

        return (
            <TouchableOpacity onPress={() => setSelectedWorker(item)} style={[styles.workerItem, isSelected && styles.selectedWorkerItem]}>
                    <Ionicons
                        name={isSelected ? "checkbox" : "square-outline"}
                        size={20}
                        color={isSelected ? theme.colors.primary : theme.colors.bodyText}
                        style={styles.workerIcon}
                    />
                    <UserAvatar avatarUrl={item.avatar_url} size={40} style={styles.avatar} />
                    <View style={styles.itemInfo}>
                        <Text style={[styles.itemName, isSelected && styles.selectedWorkerText]} fontType="medium">{item.full_name}</Text>
                        {item.employee_number && (
                          <Text style={styles.itemSubtext} fontType="regular">#{item.employee_number}</Text>
                        )}
                    </View>
                    {isSelected && <Ionicons name="chevron-forward" size={16} color={theme.colors.primary} />}
            </TouchableOpacity>
        );
    };

    const SessionTableHeader = () => (
        <View style={styles.tableHeaderRow}>
            <Text style={styles.tableHeaderCell} fontType="bold">{t('manager.corrections.colDate')}</Text>
            <Text style={styles.tableHeaderCell} fontType="bold">{t('manager.corrections.startTime')}</Text>
            <Text style={styles.tableHeaderCell} fontType="bold">{t('manager.corrections.endTime')}</Text>
            <Text style={styles.tableHeaderCell} fontType="bold">{t('manager.corrections.colDuration')}</Text>
            <Text style={styles.tableHeaderCell} fontType="bold">{t('manager.corrections.colBreak')}</Text>
            <Text style={styles.tableHeaderCell} fontType="bold">{t('manager.corrections.colCorrection')}</Text>
            <Text style={styles.tableHeaderCellActions}></Text>
        </View>
    );

    return (
        <View style={{ flex: 1 }}>
          <SubNavBar items={[
            { label: t('manager.navigation.employees'), href: '/(manager)/employees' },
            { label: t('manager.navigation.assignments'), href: '/(manager)/worker-assignments' },
            { label: t('manager.navigation.corrections'), href: '/(manager)/corrections' },
            { label: t('manager.navigation.timeOff'), href: '/(manager)/time-off' },
          ]} />
          <AnimatedScreen>
          <View style={styles.pageHeader}>
            <Text style={styles.pageTitle} fontType="bold">{t('manager.corrections.title')}</Text>
            <Text style={styles.pageSubtitle}>{t('manager.corrections.subtitle')}</Text>
          </View>
            <View style={styles.mainContentCard}>
                
                <View style={styles.mainLayout}>
                    <View style={styles.leftPanel}>
                        <Text style={styles.panelTitle} fontType="medium">{t('manager.corrections.workers')}</Text>
                        <TextInput
                            style={styles.searchInput}
                            placeholder={t('manager.corrections.searchWorkers')}
                            value={searchTerm}
                            onChangeText={setSearchTerm}
                            placeholderTextColor="#999"
                        />
                        <FlatList
                            data={filteredWorkers}
                            renderItem={_renderWorkerItem}
                            keyExtractor={item => item.id}
                            contentContainerStyle={styles.workerListContent}
                        />
                    </View>

                    <View style={styles.rightPanel}>
                        <View style={styles.sessionHeaderControls}>
                            <View style={styles.monthNavigator}>
                                <TouchableOpacity style={styles.monthNavButton} onPress={handlePrevMonth}>
                                    <Ionicons name="chevron-back" size={24} color={theme.colors.primary} />
                                </TouchableOpacity>
                                <Text style={styles.monthDisplayText} fontType="bold">
                                    {moment({ year: selectedYear, month: selectedMonth - 1 }).format('MMMM YYYY')}
                                </Text>
                                <TouchableOpacity style={styles.monthNavButton} onPress={handleNextMonth}>
                                    <Ionicons name="chevron-forward" size={24} color={theme.colors.primary} />
                                </TouchableOpacity>
                            </View>
                        </View>

                        <Card style={styles.tableWrapperCard}>
                            {selectedWorker === null ? (
                                <View style={styles.noSessionsContainer}>
                                    <Text style={styles.noSessionsText} fontType="regular">{t('manager.corrections.selectWorker')}</Text>
                                </View>
                            ) : loading ? (
                                <ActivityIndicator size="large" color={theme.colors.primary} style={{ marginTop: 50 }}/>
                            ) : sessions.length === 0 ? (
                                <View style={styles.noSessionsContainer}>
                                    <Text style={styles.noSessionsText} fontType="regular">{t('manager.corrections.noSessions')}</Text>
                                </View>
                            ) : (
                                <>
                                    <SessionTableHeader />
                                    <ScrollView contentContainerStyle={styles.sessionsListContent}>
                                        {sessions.map((session: WorkSession) => {
                                            const isActive = !session.end_time;
                                            return (
                                                <View key={session.id} style={styles.tableRow}>
                                                    <View style={styles.tableCell}>
                                                        <Text style={styles.tableCellText} fontType="regular">{moment(session.start_time).format('MMM D')}</Text>
                                                    </View>
                                                    <View style={styles.tableCell}>
                                                        <Text style={styles.tableCellText} fontType="regular">
                                                            {moment(session.start_time).format('HH:mm')}
                                                        </Text>
                                                        {session.check_in_method === 'auto' && (
                                                            <View style={styles.autoBadge}>
                                                                <Text style={styles.autoBadgeText} fontType="bold">{t('manager.corrections.autoCheckInBadge')}</Text>
                                                            </View>
                                                        )}
                                                    </View>
                                                    <View style={styles.tableCell}>
                                                        <Text style={styles.tableCellText} fontType="regular">
                                                            {session.end_time ? moment(session.end_time).format('HH:mm') : '—'}
                                                        </Text>
                                                        {!!session.end_time && session.check_out_method === 'auto' && (
                                                            <View style={styles.autoBadge}>
                                                                <Text style={styles.autoBadgeText} fontType="bold">{t('manager.corrections.autoCheckInBadge')}</Text>
                                                            </View>
                                                        )}
                                                        {isActive && (
                                                            <View style={styles.activeBadge}>
                                                                <Text style={styles.activeBadgeText} fontType="bold">{t('manager.corrections.activeBadge')}</Text>
                                                            </View>
                                                        )}
                                                    </View>
                                                    <View style={styles.tableCell}>
                                                        <Text style={styles.tableCellText} fontType="regular">
                                                            {session.end_time 
                                                                ? t('manager.corrections.hoursShort', { value: ((moment(session.end_time).diff(moment(session.start_time), 'minutes') - session.total_break_minutes) / 60).toFixed(1) })
                                                                : '—'
                                                            }
                                                        </Text>
                                                    </View>
                                                    <View style={styles.tableCell}>
                                                        <Text style={styles.tableCellText} fontType="regular">{t('manager.corrections.minutesShort', { value: session.total_break_minutes })}</Text>
                                                    </View>
                                                    <View style={styles.tableCell}>
                                                        <Text style={[styles.tableCellText, { color: session.correction_minutes >= 0 ? theme.colors.success : theme.colors.danger }]} fontType="medium">
                                                            {t('manager.corrections.minutesShort', { value: `${session.correction_minutes >= 0 ? '+' : ''}${session.correction_minutes}` })}
                                                        </Text>
                                                    </View>
                                                    <View style={styles.tableCellActions}>
                                                        {isActive ? (
                                                            <TouchableOpacity onPress={() => handleCheckOut(session)} disabled={!!checkOutLoading}>
                                                                {checkOutLoading === session.id ? (
                                                                    <ActivityIndicator size="small" color={theme.colors.danger} />
                                                                ) : (
                                                                    <View style={styles.checkOutButton}>
                                                                        <Ionicons name="log-out-outline" size={20} color="white" />
                                                                        <Text style={styles.checkOutButtonText} fontType="bold">{t('manager.corrections.endButton')}</Text>
                                                                    </View>
                                                                )}
                                                            </TouchableOpacity>
                                                        ) : (
                                                            <TouchableOpacity onPress={() => openEditModal(session)} style={styles.actionButton}>
                                                                <Ionicons name="pencil-outline" size={16} color={theme.colors.iconColor} />
                                                            </TouchableOpacity>
                                                        )}
                                                    </View>
                                                </View>
                                            );
                                        })}
                                    </ScrollView>
                                </>
                            )}
                        </Card>
                    </View>
                </View>

                {/* Modal for editing session */}
                <Modal
                    animationType="fade"
                    transparent={true}
                    visible={isModalVisible}
                    onRequestClose={() => setModalVisible(false)}
                >
                    <View style={styles.centeredView}>
                        <Card style={styles.modalCard}>
                            <View style={styles.modalHeader}>
                                <Text style={styles.modalTitle} fontType="bold">{t('manager.corrections.adjustSession')}</Text>
                                <TouchableOpacity onPress={() => setModalVisible(false)}>
                                    <Ionicons name="close" size={24} color={theme.colors.bodyText} />
                                </TouchableOpacity>
                            </View>

                            <View style={styles.sessionSummary}>
                                <View style={styles.summaryRow}>
                                    <View style={styles.summaryItem}>
                                        <Text style={styles.summaryLabel} fontType="medium">{t('manager.corrections.colDate')}</Text>
                                        <Text style={styles.summaryValue} fontType="bold">
                                            {moment(editingSession?.start_time).format('MMM D, YYYY')}
                                        </Text>
                                    </View>
                                    <View style={styles.summaryItem}>
                                        <Text style={styles.summaryLabel} fontType="medium">{t('manager.corrections.colTime')}</Text>
                                        <Text style={styles.summaryValue} fontType="bold">
                                            {moment(editingSession?.start_time).format('HH:mm')} - {editingSession?.end_time ? moment(editingSession?.end_time).format('HH:mm') : t('manager.corrections.active')}
                                        </Text>
                                    </View>
                                </View>
                            </View>
                            
                            <View style={styles.fieldRow}>
                                <View style={styles.fieldContainer}>
                                    <Text style={styles.label} fontType="bold">{t('manager.corrections.breakMinutes')}</Text>
                                    <ThemedInput
                                        style={styles.modalInput}
                                        value={editBreak}
                                        onChangeText={setEditBreak}
                                        keyboardType="numeric"
                                        placeholder={t('manager.corrections.breakPlaceholder')}
                                    />
                                    <Text style={styles.fieldHint}>{t('manager.corrections.breakMinutesHint')}</Text>
                                </View>
                            </View>

                            <View style={styles.fieldRow}>
                                <View style={styles.fieldContainer}>
                                    <Text style={styles.label} fontType="bold">{t('manager.corrections.correctionMinutes')}</Text>
                                    <View style={styles.stepperContainer}>
                                        <TouchableOpacity 
                                            style={styles.stepperButton}
                                            onPress={() => setEditCorrection(((parseInt(editCorrection) || 0) - 5).toString())}
                                        >
                                            <Ionicons name="remove" size={20} color={theme.colors.primary} />
                                        </TouchableOpacity>
                                        <ThemedInput
                                            style={styles.stepperInput}
                                            value={editCorrection}
                                            onChangeText={setEditCorrection}
                                            keyboardType="numbers-and-punctuation"
                                            placeholder="0"
                                        />
                                        <TouchableOpacity 
                                            style={styles.stepperButton}
                                            onPress={() => setEditCorrection(((parseInt(editCorrection) || 0) + 5).toString())}
                                        >
                                            <Ionicons name="add" size={20} color={theme.colors.primary} />
                                        </TouchableOpacity>
                                    </View>
                                    <View style={styles.presetButtons}>
                                        <TouchableOpacity 
                                            style={styles.presetButton}
                                            onPress={() => setEditCorrection('-15')}
                                        >
                                            <Text style={styles.presetButtonText} fontType="medium">-15</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity 
                                            style={styles.presetButton}
                                            onPress={() => setEditCorrection('-5')}
                                        >
                                            <Text style={styles.presetButtonText} fontType="medium">-5</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity 
                                            style={[styles.presetButton, styles.presetButtonZero]}
                                            onPress={() => setEditCorrection('0')}
                                        >
                                            <Text style={[styles.presetButtonText, styles.presetButtonZeroText]} fontType="medium">0</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity 
                                            style={styles.presetButton}
                                            onPress={() => setEditCorrection('5')}
                                        >
                                            <Text style={styles.presetButtonText} fontType="medium">+5</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity 
                                            style={styles.presetButton}
                                            onPress={() => setEditCorrection('15')}
                                        >
                                            <Text style={styles.presetButtonText} fontType="medium">+15</Text>
                                        </TouchableOpacity>
                                    </View>
                                    <Text style={styles.fieldHint}>{t('manager.corrections.correctionStepperHint')}</Text>
                                </View>
                            </View>

                            <View style={styles.modalFooter}>
                                <Button 
                                    onPress={handleSaveChanges} 
                                    style={styles.saveButton}
                                    disabled={isSaving}
                                    loading={isSaving}
                                    title={t('manager.corrections.saveAdjustments')}
                                />
                            </View>
                        </Card>
                    </View>
                </Modal>

                {/* Checkout Confirmation Modal */}
                <Modal
                    animationType="fade"
                    transparent={true}
                    visible={isCheckOutModalVisible}
                    onRequestClose={() => setCheckOutModalVisible(false)}
                >
                    <View style={styles.centeredView}>
                        <Card style={styles.checkoutModalCard}>
                            <View style={styles.modalHeader}>
                                <Text style={styles.modalTitle} fontType="bold">{t('manager.corrections.remoteCheckout')}</Text>
                                <TouchableOpacity onPress={() => setCheckOutModalVisible(false)}>
                                    <Ionicons name="close" size={24} color={theme.colors.bodyText} />
                                </TouchableOpacity>
                            </View>

                            <View style={styles.checkoutModalContent}>
                                <View style={styles.warningIconContainer}>
                                    <Ionicons name="warning-outline" size={48} color={theme.colors.warning} />
                                </View>
                                <Text style={styles.checkoutModalText} fontType="regular">
                                    {t('manager.corrections.remoteCheckoutConfirm')}
                                </Text>
                                <Text style={styles.checkoutModalSubtext} fontType="regular">
                                    {t('manager.corrections.remoteCheckoutHint')}
                                </Text>
                            </View>

                            <View style={styles.checkoutModalFooter}>
                                <Button
                                    title={t('common.cancel')}
                                    onPress={() => setCheckOutModalVisible(false)}
                                    style={styles.cancelButton}
                                    textStyle={styles.cancelButtonText}
                                />
                                <Button
                                    title={t('manager.corrections.checkOut')}
                                    onPress={confirmCheckOut}
                                    style={styles.confirmCheckOutButton}
                                    textStyle={styles.confirmCheckOutButtonText}
                                />
                            </View>
                        </Card>
                    </View>
                </Modal>
            </View>
          </AnimatedScreen>
        </View>
    );
};

const styles = StyleSheet.create({
    mainContentCard: {
        flex: 1,
        backgroundColor: theme.colors.cardBackground,
        borderRadius: theme.radius.lg,
        borderWidth: 1,
        borderColor: theme.colors.borderColor,
        overflow: 'hidden',
        marginHorizontal: theme.spacing(2),
        marginBottom: theme.spacing(2),
        ...Platform.select({
          web: {
            shadowColor: '#000',
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.05,
            shadowRadius: 10,
          },
          native: { elevation: 6 },
        }),
    },
    pageHeader: {
        paddingVertical: theme.spacing(4),
        paddingHorizontal: theme.spacing(2),
        backgroundColor: theme.colors.background,
        alignItems: 'flex-start',
    },
    pageTitle: {
        fontSize: theme.fontSizes.xl,
        color: theme.colors.headingText,
        marginBottom: theme.spacing(0.5),
    },
    pageSubtitle: {
        fontSize: theme.fontSizes.lg,
        color: theme.colors.bodyText,
    },
    mainLayout: { flex: 1, flexDirection: 'row' },
    leftPanel: {
        width: 280,
        backgroundColor: theme.colors.cardBackground,
        borderRightWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.borderColor,
        padding: theme.spacing(2),
    },
    rightPanel: {
        flex: 1,
        backgroundColor: theme.colors.cardBackground,
        padding: theme.spacing(2),
    },
    panelTitle: {
        fontSize: theme.fontSizes.lg,
        color: theme.colors.headingText,
        marginBottom: theme.spacing(2),
    },
    searchInput: {
        height: theme.spacing(5),
        borderColor: theme.colors.borderColor,
        borderWidth: 1,
        borderRadius: theme.radius.md,
        paddingHorizontal: theme.spacing(2),
        marginBottom: theme.spacing(2),
        backgroundColor: theme.colors.pageBackground,
        color: theme.colors.headingText,
    },
    workerListContent: { paddingBottom: theme.spacing(2) },
    workerItem: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: theme.spacing(1.5),
        borderRadius: theme.radius.md,
        marginBottom: theme.spacing(1),
        backgroundColor: theme.colors.pageBackground,
    },
    selectedWorkerItem: {
        backgroundColor: theme.colors.primaryMuted,
        borderColor: theme.colors.primary,
        borderWidth: 1,
    },
    workerIcon: {
        marginRight: theme.spacing(1.5),
    },
    avatar: { width: 40, height: 40, borderRadius: 20, marginRight: theme.spacing(1.5) },
    itemInfo: { flex: 1 },
    itemName: { color: theme.colors.headingText },
    itemSubtext: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginTop: 2 },
    selectedWorkerText: {
        color: theme.colors.primary,
    },
    itemSubtitle: { fontSize: 11, color: theme.colors.bodyText, marginTop: 2 },
    sessionHeaderControls: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: theme.spacing(2),
    },
    monthNavigator: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.colors.pageBackground,
        borderRadius: theme.radius.lg,
        paddingVertical: theme.spacing(0.5),
        paddingHorizontal: theme.spacing(1.5),
        borderWidth: 1,
        borderColor: theme.colors.borderColor,
    },
    monthNavButton: { padding: theme.spacing(1) },
    monthDisplayText: {
        fontSize: theme.fontSizes.md,
        color: theme.colors.headingText,
        marginHorizontal: theme.spacing(1.5),
        width: 160,
        textAlign: 'center',
    },
    tableWrapperCard: { flex: 1, overflow: 'hidden' },
    noSessionsContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: theme.spacing(2),
    },
    noSessionsText: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText, textAlign: 'center' },
    tableHeaderRow: {
        flexDirection: 'row',
        backgroundColor: theme.colors.cardBackground,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.borderColor,
        paddingVertical: theme.spacing(2),
    },
    tableHeaderCell: {
        paddingHorizontal: theme.spacing(2),
        color: theme.colors.bodyText,
        textAlign: 'center',
        flex: 1,
        fontSize: theme.fontSizes.xs,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    tableHeaderCellActions: { 
        width: 100, 
        paddingHorizontal: theme.spacing(2),
    },
    tableRow: {
        flexDirection: 'row',
        alignItems: 'center',
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.borderColor,
        backgroundColor: theme.colors.cardBackground,
        paddingVertical: theme.spacing(2),
    },
    tableCell: { 
        flex: 1, 
        alignItems: 'center', 
        justifyContent: 'center',
        paddingHorizontal: theme.spacing(1),
    },
    tableCellText: { 
        color: theme.colors.bodyText, 
        fontSize: theme.fontSizes.md,
        textAlign: 'center',
    },
    tableCellActions: { 
        width: 100, 
        alignItems: 'center', 
        justifyContent: 'center',
        paddingHorizontal: theme.spacing(2),
    },
    sessionsListContent: { paddingBottom: theme.spacing(1) },
    activeBadge: {
        backgroundColor: theme.colors.success + '20',
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 4,
        marginTop: 4,
    },
    activeBadgeText: { color: theme.colors.success, fontSize: 10, letterSpacing: 0.5 },
    autoBadge: {
        backgroundColor: theme.colors.primary + '20',
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 4,
        marginTop: 4,
    },
    autoBadgeText: { color: theme.colors.primary, fontSize: 10, letterSpacing: 0.5 },
    checkOutButton: {
        backgroundColor: theme.colors.danger,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: theme.radius.md,
        gap: 4,
    },
    checkOutButtonText: { 
        color: 'white', 
        fontSize: 12, 
        letterSpacing: 0.5,
    },
    actionButton: {
        width: 30,
        height: 30,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: theme.colors.borderColor,
        backgroundColor: theme.colors.pageBackground,
        justifyContent: 'center',
        alignItems: 'center',
    },
    centeredView: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.4)',
    },
    modalCard: {
        width: '90%',
        maxWidth: 450,
        padding: 0,
        borderRadius: theme.radius.xl,
        overflow: 'hidden',
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: theme.spacing(3),
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.borderColor,
    },
    modalTitle: { fontSize: 18, color: theme.colors.headingText },
    sessionSummary: {
        backgroundColor: theme.colors.pageBackground,
        padding: theme.spacing(2),
        margin: theme.spacing(3),
        borderRadius: theme.radius.lg,
    },
    summaryRow: {
        flexDirection: 'row',
        gap: theme.spacing(3),
    },
    summaryItem: {
        flex: 1,
    },
    summaryLabel: { fontSize: 12, color: theme.colors.bodyText, textTransform: 'uppercase' },
    summaryValue: { fontSize: 16, color: theme.colors.headingText, marginTop: 4 },
    fieldRow: { paddingHorizontal: theme.spacing(3), marginBottom: theme.spacing(3) },
    fieldContainer: { width: '100%' },
    label: { fontSize: 14, color: theme.colors.bodyText, marginBottom: 8 },
    modalInput: { height: 50, backgroundColor: theme.colors.pageBackground, borderRadius: theme.radius.md },
    stepperContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing(2),
        marginBottom: theme.spacing(2),
    },
    stepperButton: {
        width: 44,
        height: 50,
        backgroundColor: theme.colors.pageBackground,
        borderRadius: theme.radius.md,
        borderWidth: 1,
        borderColor: theme.colors.borderColor,
        justifyContent: 'center',
        alignItems: 'center',
    },
    stepperInput: {
        flex: 1,
        height: 50,
        backgroundColor: theme.colors.pageBackground,
        borderRadius: theme.radius.md,
        textAlign: 'center',
        fontSize: 18,
        fontWeight: '600',
    },
    presetButtons: {
        flexDirection: 'row',
        gap: theme.spacing(1),
        marginBottom: theme.spacing(1),
    },
    presetButton: {
        flex: 1,
        height: 36,
        backgroundColor: theme.colors.pageBackground,
        borderRadius: theme.radius.md,
        borderWidth: 1,
        borderColor: theme.colors.borderColor,
        justifyContent: 'center',
        alignItems: 'center',
    },
    presetButtonZero: {
        backgroundColor: theme.colors.primary + '10',
        borderColor: theme.colors.primary,
    },
    presetButtonText: {
        fontSize: 13,
        color: theme.colors.bodyText,
    },
    presetButtonZeroText: {
        color: theme.colors.primary,
    },
    fieldHint: { fontSize: 12, color: theme.colors.disabledText, marginTop: 6 },
    modalFooter: {
        padding: theme.spacing(3),
        borderTopWidth: 1,
        borderTopColor: theme.colors.borderColor,
    },
    saveButton: { height: 52, backgroundColor: theme.colors.primary },
    checkoutModalCard: {
        width: '90%',
        maxWidth: 400,
        padding: 0,
        borderRadius: theme.radius.xl,
        overflow: 'hidden',
    },
    checkoutModalContent: {
        padding: theme.spacing(4),
        alignItems: 'center',
    },
    warningIconContainer: {
        width: 80,
        height: 80,
        borderRadius: 40,
        backgroundColor: theme.colors.warning + '15',
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: theme.spacing(2),
    },
    checkoutModalText: {
        fontSize: 16,
        color: theme.colors.headingText,
        textAlign: 'center',
        marginBottom: theme.spacing(1),
    },
    checkoutModalSubtext: {
        fontSize: 14,
        color: theme.colors.bodyText,
        textAlign: 'center',
    },
    checkoutModalFooter: {
        flexDirection: 'row',
        padding: theme.spacing(3),
        gap: theme.spacing(2),
        borderTopWidth: 1,
        borderTopColor: theme.colors.borderColor,
    },
    cancelButton: {
        flex: 1,
        height: 48,
        backgroundColor: theme.colors.pageBackground,
        borderWidth: 1,
        borderColor: theme.colors.borderColor,
    },
    cancelButtonText: {
        color: theme.colors.headingText,
    },
    confirmCheckOutButton: {
        flex: 1,
        height: 48,
        backgroundColor: theme.colors.danger,
    },
    confirmCheckOutButtonText: {
        color: 'white',
    },
});

export default CorrectionsPage;

