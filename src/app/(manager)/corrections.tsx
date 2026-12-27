import { View, StyleSheet, ScrollView, Modal, Alert, ActivityIndicator, FlatList, Image, TouchableOpacity, useWindowDimensions, Platform, Pressable } from 'react-native';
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
import { useControlScale } from '~/components/controlScale';
import UserAvatar from '~/components/UserAvatar';
import { RowActionsMenu } from '~/components/RowActionsMenu';
import { SkeletonBlock, SkeletonGroup } from '~/components/Skeleton';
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
    
    const controlScale = useControlScale();
    const [isModalVisible, setModalVisible] = useState(false);
    const [editingSession, setEditingSession] = useState<WorkSession | null>(null);
    const [editBreak, setEditBreak] = useState('');
    // Minutes the worker recorded with the break button, per session id (from work_session_breaks).
    // The worker enters the break total at check-out and may change it; both values are shown.
    const [recordedBreaks, setRecordedBreaks] = useState<Record<string, number>>({});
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
            await fetchRecordedBreaks(data || []);
        }
        setLoading(false);
    };

    const fetchRecordedBreaks = async (rows: WorkSession[]) => {
        const ids = rows.map(s => s.id);
        if (ids.length === 0) {
            setRecordedBreaks({});
            return;
        }
        const { data, error } = await supabase
            .from('work_session_breaks')
            .select('session_id, start_time, end_time')
            .in('session_id', ids);
        if (error) {
            console.warn('Could not load recorded breaks:', error.message);
            setRecordedBreaks({});
            return;
        }
        const endOf = Object.fromEntries(rows.map(s => [s.id, s.end_time]));
        const totals: Record<string, number> = {};
        for (const b of data || []) {
            // An open break counts until the session ended (or until now for an open session).
            const end = b.end_time ?? endOf[b.session_id] ?? new Date().toISOString();
            const minutes = Math.max(0, moment(end).diff(moment(b.start_time), 'minutes'));
            totals[b.session_id] = (totals[b.session_id] ?? 0) + minutes;
        }
        setRecordedBreaks(totals);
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
            <Pressable
                onPress={() => setSelectedWorker(item)}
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
                        {item.employee_number && (
                          <Text style={styles.itemSubtext} fontType="regular">#{item.employee_number}</Text>
                        )}
                    </View>
                    {isSelected && <Ionicons name="chevron-forward" size={16} color={theme.colors.primary} />}
            </Pressable>
        );
    };

    // Month totals for the selected worker (finished sessions only).
    const monthTotals = sessions.reduce((acc, s) => {
        if (!s.end_time) return acc;
        const worked = moment(s.end_time).diff(moment(s.start_time), 'minutes') - (s.total_break_minutes || 0);
        acc.workedHours += Math.max(0, worked + (s.correction_minutes || 0)) / 60;
        acc.breakMinutes += s.total_break_minutes || 0;
        acc.correctionMinutes += s.correction_minutes || 0;
        return acc;
    }, { workedHours: 0, breakMinutes: 0, correctionMinutes: 0 });

    const renderSessionRow = (session: WorkSession) => {
        const isActive = !session.end_time;
        const start = moment(session.start_time);
        const dash = <Text style={[styles.tableCellText, styles.tableCellEmpty]} fontType="regular">—</Text>;
        const autoTag = <View style={styles.autoBadge}><Text style={styles.autoBadgeText} fontType="bold">{t('manager.corrections.autoCheckInBadge')}</Text></View>;
        return (
            <Pressable
                key={session.id}
                // Finished sessions open the correction dialog; open ones are ended with the button only.
                onPress={isActive ? undefined : () => openEditModal(session)}
                disabled={isActive}
                style={(state: any) => [styles.tableRow, state.hovered && !isActive && styles.tableRowHovered]}
            >
                <View style={styles.tableCell}>
                    <Text style={styles.tableCellText} fontType="regular">{start.format('ddd, D MMM')}</Text>
                </View>
                <View style={[styles.tableCell, styles.timeCol]}>
                    <View style={styles.timeLine}>
                        <Text style={styles.tableCellText} fontType="regular">{start.format('HH:mm')}</Text>
                        {session.check_in_method === 'auto' && autoTag}
                        <Text style={styles.tableCellText} fontType="regular">–</Text>
                        {isActive ? (
                            <View style={styles.activeBadge}><Text style={styles.activeBadgeText} fontType="bold">{t('manager.corrections.activeBadge')}</Text></View>
                        ) : (
                            <>
                                <Text style={styles.tableCellText} fontType="regular">{moment(session.end_time).format('HH:mm')}</Text>
                                {session.check_out_method === 'auto' && autoTag}
                            </>
                        )}
                    </View>
                </View>
                <View style={styles.tableCell}>
                    {isActive ? dash : (
                        <Text style={styles.tableCellText} fontType="regular">
                            {t('manager.corrections.hoursShort', { value: ((moment(session.end_time).diff(start, 'minutes') - session.total_break_minutes) / 60).toFixed(1) })}
                        </Text>
                    )}
                </View>
                <View style={styles.tableCell}>
                    {session.total_break_minutes ? (
                        <Text style={styles.tableCellText} fontType="regular">{t('manager.corrections.minutesShort', { value: session.total_break_minutes })}</Text>
                    ) : dash}
                    {!isActive && recordedBreaks[session.id] !== undefined && recordedBreaks[session.id] !== (session.total_break_minutes || 0) ? (
                        <View style={styles.breakDiff} accessibilityLabel={t('manager.corrections.breakChangedA11y', { value: recordedBreaks[session.id] })}>
                            <Ionicons name="alert-circle-outline" size={12} color={theme.statusColors.pendingText} />
                            <Text style={styles.breakDiffText} fontType="regular">
                                {t('manager.corrections.breakRecorded', { value: recordedBreaks[session.id] })}
                            </Text>
                        </View>
                    ) : null}
                </View>
                <View style={styles.tableCell}>
                    {session.correction_minutes ? (
                        <View style={[styles.correctionPill, session.correction_minutes > 0 ? styles.correctionPlus : styles.correctionMinus]}>
                            <Text style={[styles.correctionPillText, { color: session.correction_minutes > 0 ? theme.statusColors.successText : theme.colors.errorText }]} fontType="bold">
                                {t('manager.corrections.minutesShort', { value: `${session.correction_minutes > 0 ? '+' : ''}${session.correction_minutes}` })}
                            </Text>
                        </View>
                    ) : dash}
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
                        <RowActionsMenu
                            accessibilityLabel={t('manager.employees.moreActions')}
                            actions={[
                                { key: 'edit', label: t('manager.corrections.editCorrection'), icon: 'pencil-outline', onPress: () => openEditModal(session) },
                            ]}
                        />
                    )}
                </View>
            </Pressable>
        );
    };

    const SessionTableHeader = () => (
        <View style={styles.tableHeaderRow}>
            <Text style={styles.tableHeaderCell} fontType="bold">{t('manager.corrections.colDate')}</Text>
            <Text style={[styles.tableHeaderCell, styles.timeCol]} fontType="bold">{t('manager.corrections.colTime')}</Text>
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
                            radius={PANEL_INNER_RADIUS}
                            placeholder={t('manager.corrections.searchWorkers')}
                            value={searchTerm}
                            onChangeText={setSearchTerm}
                            placeholderTextColor={theme.colors.disabledText}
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
                                    <Ionicons name="chevron-back" size={18} color={theme.colors.headingText} />
                                </TouchableOpacity>
                                <Text style={styles.monthDisplayText} fontType="bold">
                                    {moment({ year: selectedYear, month: selectedMonth - 1 }).format('MMMM YYYY')}
                                </Text>
                                <TouchableOpacity style={styles.monthNavButton} onPress={handleNextMonth}>
                                    <Ionicons name="chevron-forward" size={18} color={theme.colors.headingText} />
                                </TouchableOpacity>
                            </View>
                            {selectedWorker !== null && !loading && sessions.length > 0 && (
                                <View style={styles.statsRow}>
                                    <View style={styles.statItem}>
                                        <Text style={styles.statValue} fontType="bold">{t('manager.corrections.hoursShort', { value: monthTotals.workedHours.toFixed(1) })}</Text>
                                        <Text style={styles.statLabel}>{t('manager.corrections.statWorked')}</Text>
                                    </View>
                                    <View style={styles.statItem}>
                                        <Text style={styles.statValue} fontType="bold">{t('manager.corrections.minutesShort', { value: monthTotals.breakMinutes })}</Text>
                                        <Text style={styles.statLabel}>{t('manager.corrections.statBreaks')}</Text>
                                    </View>
                                    <View style={styles.statItem}>
                                        <Text style={[styles.statValue, monthTotals.correctionMinutes !== 0 && { color: monthTotals.correctionMinutes > 0 ? theme.statusColors.successText : theme.colors.errorText }]} fontType="bold">
                                            {t('manager.corrections.minutesShort', { value: `${monthTotals.correctionMinutes > 0 ? '+' : ''}${monthTotals.correctionMinutes}` })}
                                        </Text>
                                        <Text style={styles.statLabel}>{t('manager.corrections.statCorrections')}</Text>
                                    </View>
                                </View>
                        )}
                        </View>

                        <Card style={styles.tableWrapperCard}>
                            {selectedWorker === null ? (
                                <View style={styles.noSessionsContainer}>
                                    <Text style={styles.noSessionsText} fontType="regular">{t('manager.corrections.selectWorker')}</Text>
                                </View>
                            ) : loading ? (
                                <SkeletonGroup>
                                    <SessionTableHeader />
                                    {[0, 1, 2, 3, 4].map(i => (
                                        <View key={i} style={styles.tableRow}>
                                            {[0, 1, 2, 3, 4].map(c => (
                                                <View key={c} style={[styles.tableCell, c === 1 && styles.timeCol]}>
                                                    <SkeletonBlock width={c === 0 ? 50 : 40} height={12} />
                                                </View>
                                            ))}
                                            <View style={styles.tableCellActions} />
                                        </View>
                                    ))}
                                </SkeletonGroup>
                            ) : sessions.length === 0 ? (
                                <View style={styles.noSessionsContainer}>
                                    <Text style={styles.noSessionsText} fontType="regular">{t('manager.corrections.noSessions')}</Text>
                                </View>
                            ) : (
                                <>
                                    <SessionTableHeader />
                                    <ScrollView contentContainerStyle={styles.sessionsListContent}>
                                        {sessions.map((session: WorkSession) => renderSessionRow(session))}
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
                                <View>
                                    <Text style={styles.modalTitle} fontType="bold">{t('manager.corrections.adjustSession')}</Text>
                                    {selectedWorker && <Text style={styles.modalSubtitle}>{selectedWorker.full_name}</Text>}
                                </View>
                                <TouchableOpacity style={styles.closeButton} onPress={() => setModalVisible(false)}>
                                    <Ionicons name="close" size={24} color={theme.colors.bodyText} />
                                </TouchableOpacity>
                            </View>

                            <View style={styles.sessionSummary}>
                                <View style={styles.summaryItem}>
                                    <Text style={styles.summaryLabel}>{t('manager.corrections.colDate')}</Text>
                                    <Text style={styles.summaryValue} fontType="medium">
                                        {moment(editingSession?.start_time).format('MMM D, YYYY')}
                                    </Text>
                                </View>
                                <View style={styles.summaryItem}>
                                    <Text style={styles.summaryLabel}>{t('manager.corrections.colTime')}</Text>
                                    <Text style={styles.summaryValue} fontType="medium">
                                        {moment(editingSession?.start_time).format('HH:mm')} – {editingSession?.end_time ? moment(editingSession?.end_time).format('HH:mm') : t('manager.corrections.active')}
                                    </Text>
                                </View>
                            </View>

                            <Text style={styles.sectionLabel} fontType="bold">{t('manager.corrections.breakMinutes')}</Text>
                            <View style={styles.fieldRow}>
                                <ThemedInput
                                    style={styles.modalInput}
                                    radius={MODAL_INNER_RADIUS}
                                    value={editBreak}
                                    onChangeText={setEditBreak}
                                    keyboardType="numeric"
                                    placeholder={t('manager.corrections.breakPlaceholder')}
                                />
                                <Text style={styles.fieldHint}>{t('manager.corrections.breakMinutesHint')}</Text>
                                {editingSession && recordedBreaks[editingSession.id] !== undefined ? (
                                    <Text style={styles.fieldHint}>
                                        {t('manager.corrections.breakRecordedHint', { value: recordedBreaks[editingSession.id] })}
                                    </Text>
                                ) : null}
                            </View>

                            <Text style={styles.sectionLabel} fontType="bold">{t('manager.corrections.correctionMinutes')}</Text>
                            <View style={styles.fieldRow}>
                                <View style={styles.stepperContainer}>
                                    <TouchableOpacity
                                        style={[styles.stepperButton, { height: controlScale.md.height }]}
                                        onPress={() => setEditCorrection(((parseInt(editCorrection) || 0) - 5).toString())}
                                    >
                                        <Ionicons name="remove" size={20} color={theme.colors.headingText} />
                                    </TouchableOpacity>
                                    <ThemedInput
                                        style={styles.stepperInput}
                                        radius={MODAL_INNER_RADIUS}
                                        value={editCorrection}
                                        onChangeText={setEditCorrection}
                                        keyboardType="numbers-and-punctuation"
                                        placeholder="0"
                                    />
                                    <TouchableOpacity
                                        style={[styles.stepperButton, { height: controlScale.md.height }]}
                                        onPress={() => setEditCorrection(((parseInt(editCorrection) || 0) + 5).toString())}
                                    >
                                        <Ionicons name="add" size={20} color={theme.colors.headingText} />
                                    </TouchableOpacity>
                                </View>
                                <View style={styles.presetButtons}>
                                    {[-15, -5, 0, 5, 15].map((value) => {
                                        const isActive = (parseInt(editCorrection) || 0) === value;
                                        return (
                                            <Pressable
                                                key={value}
                                                style={(state: any) => [
                                                    styles.presetButton,
                                                    state.hovered && !isActive && styles.presetButtonHovered,
                                                    isActive && styles.presetButtonActive,
                                                ]}
                                                onPress={() => setEditCorrection(value.toString())}
                                            >
                                                <Text style={[styles.presetButtonText, isActive && styles.presetButtonActiveText]} fontType="medium">
                                                    {value > 0 ? `+${value}` : value}
                                                </Text>
                                            </Pressable>
                                        );
                                    })}
                                </View>
                                <Text style={styles.fieldHint}>{t('manager.corrections.correctionStepperHint')}</Text>
                            </View>

                            <View style={styles.modalFooter}>
                                <Button
                                    type="outline"
                                    title={t('common.cancel')}
                                    onPress={() => setModalVisible(false)}
                                    style={styles.footerCancelButton}
                                    radius={MODAL_INNER_RADIUS}
                                />
                                <Button
                                    onPress={handleSaveChanges}
                                    style={styles.saveButton}
                                    radius={MODAL_INNER_RADIUS}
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
                                <TouchableOpacity style={styles.closeButton} onPress={() => setCheckOutModalVisible(false)}>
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
                                    radius={MODAL_INNER_RADIUS}
                                    textStyle={styles.cancelButtonText}
                                />
                                <Button
                                    title={t('manager.corrections.checkOut')}
                                    onPress={confirmCheckOut}
                                    style={styles.confirmCheckOutButton}
                                    radius={MODAL_INNER_RADIUS}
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

// Concentric corners: inner radius = outer radius - gap to the outer edge.
// Panels are radius.lg with spacing(2) padding; dialogs are radius.xl with spacing(3) padding.
const PANEL_INNER_RADIUS = theme.nestedRadius(theme.radius.lg, theme.spacing(2));
const MODAL_INNER_RADIUS = theme.nestedRadius(theme.radius.xl, theme.spacing(3));

const styles = StyleSheet.create({
    mainContentCard: {
        flex: 1,
        marginHorizontal: theme.spacing(2),
        marginBottom: theme.spacing(2),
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
    mainLayout: {
        flex: 1,
        flexDirection: 'row',
        gap: theme.spacing(2),
    },
    leftPanel: {
        width: 280,
        backgroundColor: theme.colors.cardBackground,
        borderRadius: theme.radius.lg,
        borderWidth: 1,
        borderColor: theme.colors.cardBorder,
        overflow: 'hidden',
        padding: theme.spacing(2),
    },
    rightPanel: {
        flex: 1,
        backgroundColor: theme.colors.cardBackground,
        borderRadius: theme.radius.lg,
        borderWidth: 1,
        borderColor: theme.colors.cardBorder,
        overflow: 'hidden',
        padding: theme.spacing(2),
    },
    panelTitle: {
        fontSize: theme.fontSizes.lg,
        color: theme.colors.headingText,
        marginBottom: theme.spacing(2),
    },
    searchInput: {
        height: theme.spacing(5),
        borderColor: theme.colors.cardBorder,
        borderWidth: 1,
        borderRadius: PANEL_INNER_RADIUS,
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
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: theme.spacing(2),
        marginBottom: theme.spacing(2),
    },
    monthNavigator: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: theme.colors.cardBackground,
        borderRadius: PANEL_INNER_RADIUS,
        borderWidth: 1,
        borderColor: theme.colors.cardBorder,
        height: 40,
        paddingHorizontal: theme.spacing(0.5),
    },
    monthNavButton: { padding: theme.spacing(1), borderRadius: theme.nestedRadius(PANEL_INNER_RADIUS, theme.spacing(0.5)) },
    monthDisplayText: {
        fontSize: theme.fontSizes.md,
        color: theme.colors.headingText,
        marginHorizontal: theme.spacing(1),
        width: 140,
        textAlign: 'center',
    },
    tableWrapperCard: {
        flex: 1,
        overflow: 'hidden',
        padding: 0,
        borderWidth: 0,
        borderRadius: 0,
    },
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
        borderBottomColor: theme.colors.divider,
        paddingVertical: theme.spacing(2),
    },
    tableHeaderCell: {
        paddingHorizontal: theme.spacing(2),
        color: theme.colors.bodyText,
        textAlign: 'left',
        flex: 1,
        fontSize: theme.fontSizes.xs,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    tableHeaderCellActions: { 
        width: 110, 
        paddingHorizontal: theme.spacing(2),
    },
    tableRow: {
        flexDirection: 'row',
        alignItems: 'center',
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.divider,
        backgroundColor: 'transparent',
        paddingVertical: theme.spacing(2),
    },
    tableCell: { 
        flex: 1, 
        alignItems: 'flex-start', 
        justifyContent: 'center',
        paddingHorizontal: theme.spacing(1),
    },
    tableCellText: { 
        color: theme.colors.bodyText, 
        fontSize: theme.fontSizes.md,
        textAlign: 'left',
    },
    timeCol: { flex: 1.8 },
    timeLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
    tableCellEmpty: { color: theme.colors.disabledText },
    // The worker changed the break time recorded with the break button.
    breakDiff: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
    breakDiffText: { fontSize: theme.fontSizes.xs, color: theme.statusColors.pendingText },
    tableRowHovered: { backgroundColor: theme.colors.pageBackground },
    statsRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing(3) },
    statItem: { alignItems: 'flex-end' },
    statValue: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText },
    statLabel: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginTop: 2 },
    correctionPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: theme.radius.pill },
    correctionPlus: { backgroundColor: theme.statusColors.successBackground },
    correctionMinus: { backgroundColor: theme.colors.errorBackground },
    correctionPillText: { fontSize: theme.fontSizes.sm },
    tableCellActions: { 
        width: 110, 
        alignItems: 'center', 
        justifyContent: 'center',
        paddingHorizontal: theme.spacing(2),
    },
    sessionsListContent: { paddingBottom: 0, },
    activeBadge: {
        backgroundColor: theme.statusColors.successBackground,
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 4,
    },
    activeBadgeText: { color: theme.statusColors.successText, fontSize: 10, letterSpacing: 0.5 },
    autoBadge: {
        backgroundColor: theme.statusColors.neutralBackground,
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 4,
    },
    autoBadgeText: { color: theme.statusColors.neutralText, fontSize: 10, letterSpacing: 0.5 },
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
    centeredView: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.6)',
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
        alignItems: 'flex-start',
        padding: theme.spacing(3),
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.divider,
    },
    modalTitle: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText },
    modalSubtitle: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText, marginTop: 2 },
    closeButton: {
        backgroundColor: theme.colors.pageBackground,
        width: 36,
        height: 36,
        borderRadius: 18,
        justifyContent: 'center',
        alignItems: 'center',
    },
    // Full-width info band under the header, same as the current-rate row in HourlyRateModal.
    sessionSummary: {
        flexDirection: 'row',
        gap: theme.spacing(3),
        paddingHorizontal: theme.spacing(3),
        paddingVertical: theme.spacing(2),
        backgroundColor: theme.colors.pageBackground,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.divider,
    },
    summaryItem: { flex: 1 },
    summaryLabel: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText },
    summaryValue: { fontSize: theme.fontSizes.md, color: theme.colors.headingText, marginTop: 2 },
    sectionLabel: {
        fontSize: theme.fontSizes.xs,
        color: theme.colors.bodyText,
        textTransform: 'uppercase',
        letterSpacing: 0.6,
        paddingHorizontal: theme.spacing(3),
        paddingTop: theme.spacing(2),
        paddingBottom: theme.spacing(1),
    },
    fieldRow: { paddingHorizontal: theme.spacing(3), paddingBottom: theme.spacing(1) },
    modalInput: { backgroundColor: theme.colors.pageBackground, borderColor: theme.colors.cardBorder },
    stepperContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing(1),
        marginBottom: theme.spacing(1),
    },
    // Buttons are white with a gray outline (like Button type="outline"); inputs are light gray.
    stepperButton: {
        width: 44,
        backgroundColor: theme.colors.cardBackground,
        borderRadius: MODAL_INNER_RADIUS,
        borderWidth: 1,
        borderColor: theme.colors.borderColor,
        justifyContent: 'center',
        alignItems: 'center',
        ...Platform.select({ web: { cursor: 'pointer' } as any }),
    },
    stepperInput: {
        flex: 1,
        backgroundColor: theme.colors.pageBackground,
        borderColor: theme.colors.cardBorder,
        textAlign: 'center',
    },
    presetButtons: {
        flexDirection: 'row',
        gap: theme.spacing(1),
    },
    presetButton: {
        flex: 1,
        height: 32,
        backgroundColor: theme.colors.cardBackground,
        borderRadius: MODAL_INNER_RADIUS,
        borderWidth: 1,
        borderColor: theme.colors.borderColor,
        justifyContent: 'center',
        alignItems: 'center',
        ...Platform.select({ web: { cursor: 'pointer' } as any }),
    },
    presetButtonHovered: { backgroundColor: theme.colors.pageBackground },
    presetButtonActive: {
        backgroundColor: theme.colors.primaryMuted,
        borderColor: theme.colors.primaryMuted,
    },
    presetButtonText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
    presetButtonActiveText: { color: theme.colors.primary },
    fieldHint: { fontSize: theme.fontSizes.xs, color: theme.colors.disabledText, marginTop: 6, lineHeight: 16 },
    modalFooter: {
        flexDirection: 'row',
        gap: theme.spacing(1.5),
        padding: theme.spacing(3),
        marginTop: theme.spacing(2),
        borderTopWidth: 1,
        borderTopColor: theme.colors.divider,
    },
    footerCancelButton: { flex: 1 },
    saveButton: { flex: 2 },    checkoutModalCard: {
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
        backgroundColor: theme.colors.warningMuted,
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
        borderTopColor: theme.colors.divider,
    },
    cancelButton: {
        flex: 1,
        height: 48,
        backgroundColor: theme.colors.cardBackground,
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

