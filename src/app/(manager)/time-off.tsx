import React, { useState, useContext, useMemo, useEffect, useCallback } from 'react';
import { View, StyleSheet, ScrollView, Modal, FlatList, TouchableOpacity, Platform, Pressable } from 'react-native';
import { TextInput } from '../../components/Input';
import { Text } from '../../components/Themed';
import moment from 'moment';
import AnimatedScreen from '../../components/AnimatedScreen';
import SubNavBar from '../../components/SubNavBar';
import { Card } from '../../components/Card';
import { theme } from '../../theme';
import { EmployeesContext } from '../../context/EmployeesContext';
import { useTimeOff } from '../../context/TimeOffContext';
import { Employee, TimeOffRecord, TimeOffType } from '~/types';
import ThemedInput from '~/components/ThemedInput';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '~/components/Button';
import UserAvatar from '~/components/UserAvatar';
import CrossPlatformDatePicker from '../../components/CrossPlatformDatePicker';
import { useTranslation } from 'react-i18next';
import { useSession } from '~/context/AuthContext';
import Toast from 'react-native-toast-message';
import { RowActionsMenu, RowAction } from '../../components/RowActionsMenu';
import { SkeletonBlock, SkeletonGroup } from '../../components/Skeleton';
import { useControlScale } from '../../components/controlScale';

const PAID_TYPES: TimeOffType[] = ['sick_leave', 'vacation', 'public_holiday', 'medical_appointment', 'other'];
const ALL_TYPES: TimeOffType[] = [...PAID_TYPES, 'unpaid_leave'];
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]; // ISO, Monday first
const MAX_DAYS = 90;
const DAY_FORMAT = 'YYYY-MM-DD';

/** All days of one absence that fall into the shown month. */
interface AbsenceGroup {
  id: string;
  days: TimeOffRecord[]; // sorted by date, ascending
  type: TimeOffType;
  totalHours: number;
  uniformHours: number | null; // null when the days have different hours
  reason: string | null;
  notes: string | null;
  isEditable: boolean; // every day is inside the editable window
  hasEditableDay: boolean;
}

type DialogMode = 'create' | 'editGroup' | 'editDay';
type DeleteTarget = { kind: 'group'; group: AbsenceGroup } | { kind: 'day'; record: TimeOffRecord };

/** Every date from start to end, inclusive. */
function datesInRange(start: Date, end: Date): string[] {
  const out: string[] = [];
  const cursor = moment(start).startOf('day');
  const last = moment(end).startOf('day');
  while (cursor.isSameOrBefore(last) && out.length <= MAX_DAYS) {
    out.push(cursor.format(DAY_FORMAT));
    cursor.add(1, 'day');
  }
  return out;
}

/** Weekdays are preselected. A range made only of weekend days keeps all of them. */
function defaultSelection(dates: string[]): string[] {
  const weekdays = dates.filter(d => moment(d).isoWeekday() <= 5);
  return weekdays.length > 0 ? weekdays : dates;
}

const formatHours = (h: number) => (Number.isInteger(h) ? String(h) : h.toFixed(1));

const TimeOffPage = () => {
  const { employees } = useContext(EmployeesContext)!;
  const {
    timeOffRecords, isLoading, updateTimeOffRecord, deleteTimeOffRecord, fetchTimeOffRecords,
    createTimeOffGroup, updateTimeOffGroup, deleteTimeOffGroup,
  } = useTimeOff();
  const { user } = useSession();
  const { t } = useTranslation();
  const controlScale = useControlScale();

  const [selectedWorker, setSelectedWorker] = useState<Employee | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(moment().month() + 1);
  const [selectedYear, setSelectedYear] = useState(moment().year());
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  const [dialogMode, setDialogMode] = useState<DialogMode | null>(null);
  const [editingGroup, setEditingGroup] = useState<AbsenceGroup | null>(null);
  const [editingDay, setEditingDay] = useState<TimeOffRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [form, setForm] = useState({
    date: new Date(),
    endDate: new Date(),
    selectedDates: [] as string[],
    type: 'sick_leave' as TimeOffType,
    hours: '8',
    reason: '',
    notes: '',
  });
  const isSickLeave = form.type === 'sick_leave';

  // Records older than last month are locked.
  const lockedBefore = moment().subtract(1, 'month').startOf('month').format(DAY_FORMAT);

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
      employee.role === 'worker' &&
      employee.status === 'active'
    );
  }, [employees, searchTerm]);

  const fetchRecords = useCallback(async () => {
    const startOfMonth = moment().year(selectedYear).month(selectedMonth - 1).startOf('month').format(DAY_FORMAT);
    const endOfMonth = moment().year(selectedYear).month(selectedMonth - 1).endOf('month').format(DAY_FORMAT);
    await fetchTimeOffRecords(startOfMonth, endOfMonth);
  }, [selectedMonth, selectedYear, fetchTimeOffRecords]);

  useEffect(() => {
    fetchRecords();
  }, [fetchRecords]);

  const groups = useMemo<AbsenceGroup[]>(() => {
    if (!selectedWorker) return [];
    const byId = new Map<string, TimeOffRecord[]>();
    timeOffRecords
      .filter(r => r.worker_id === selectedWorker.id)
      .forEach(r => {
        const key = r.group_id || r.id;
        byId.set(key, [...(byId.get(key) || []), r]);
      });
    return Array.from(byId.entries())
      .map(([id, records]) => {
        const days = [...records].sort((a, b) => a.date.localeCompare(b.date));
        const hours = days.map(d => Number(d.hours));
        return {
          id,
          days,
          type: days[0].time_off_type,
          totalHours: hours.reduce((sum, h) => sum + h, 0),
          uniformHours: hours.every(h => h === hours[0]) ? hours[0] : null,
          reason: days[0].reason || null,
          notes: days[0].notes || null,
          isEditable: days.every(d => d.date >= lockedBefore),
          hasEditableDay: days.some(d => d.date >= lockedBefore),
        };
      })
      .sort((a, b) => b.days[0].date.localeCompare(a.days[0].date));
  }, [timeOffRecords, selectedWorker, lockedBefore]);

  const getTypeLabel = (type: TimeOffType) => t(`manager.timeOff.typeLabels.${type}`, { defaultValue: type });

  const formatRange = (group: AbsenceGroup) => formatSpan(group.days[0].date, group.days[group.days.length - 1].date);

  const formatSpan = (from: string | Date, to: string | Date) => {
    const first = moment(from);
    const last = moment(to);
    if (first.isSame(last, 'day')) return first.format('ddd, D MMM');
    if (first.isSame(last, 'month')) return `${first.format('D')}–${last.format('D MMM')}`;
    return `${first.format('D MMM')} – ${last.format('D MMM')}`;
  };

  const toggleExpanded = (groupId: string) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId); else next.add(groupId);
      return next;
    });
  };

  // ---------------------------------------------------------------- dialogs

  const closeDialog = () => {
    setDialogMode(null);
    setEditingGroup(null);
    setEditingDay(null);
  };

  const openCreateDialog = () => {
    const today = new Date();
    const dates = datesInRange(today, today);
    setForm({ date: today, endDate: today, selectedDates: dates, type: 'sick_leave', hours: '8', reason: '', notes: '' });
    setEditingGroup(null);
    setEditingDay(null);
    setDialogMode('create');
  };

  const openEditGroupDialog = (group: AbsenceGroup) => {
    setForm({
      date: new Date(group.days[0].date),
      endDate: new Date(group.days[group.days.length - 1].date),
      selectedDates: [],
      type: group.type,
      hours: group.uniformHours !== null ? formatHours(group.uniformHours) : '',
      reason: group.reason || '',
      notes: group.notes || '',
    });
    setEditingGroup(group);
    setEditingDay(null);
    setDialogMode('editGroup');
  };

  const openEditDayDialog = (record: TimeOffRecord) => {
    setForm({
      date: new Date(record.date),
      endDate: new Date(record.date),
      selectedDates: [],
      type: record.time_off_type,
      hours: formatHours(Number(record.hours)),
      reason: record.reason || '',
      notes: record.notes || '',
    });
    setEditingDay(record);
    setEditingGroup(null);
    setDialogMode('editDay');
  };

  const changeRange = (start: Date, end: Date) => {
    const safeEnd = moment(end).isBefore(start, 'day') ? start : end;
    setForm(prev => ({ ...prev, date: start, endDate: safeEnd, selectedDates: defaultSelection(datesInRange(start, safeEnd)) }));
  };

  const toggleDate = (date: string) => {
    setForm(prev => ({
      ...prev,
      selectedDates: prev.selectedDates.includes(date)
        ? prev.selectedDates.filter(d => d !== date)
        : [...prev.selectedDates, date].sort(),
    }));
  };

  const rangeDates = dialogMode === 'create' ? datesInRange(form.date, form.endDate) : [];
  const hoursValue = parseFloat(form.hours.replace(',', '.'));

  const showError = (text1: string, text2?: string) => Toast.show({ type: 'error', text1, text2 });

  const handleSave = async () => {
    const hoursGiven = form.hours.trim() !== '';
    // Editing an absence with mixed hours: an empty field keeps each day's hours.
    const hoursRequired = !(dialogMode === 'editGroup' && editingGroup?.uniformHours === null);
    if ((hoursRequired || hoursGiven) && (isNaN(hoursValue) || hoursValue <= 0 || hoursValue > 24)) {
      showError(t('manager.timeOff.errorTitle'), t('manager.timeOff.invalidHours'));
      return;
    }

    // The dialog has no reason field any more. Existing reasons are kept, except for sick leave (health data).
    const reasonUpdate = isSickLeave ? { reason: null } : {};
    const notes = form.notes.trim() || null;
    const review = { status: 'approved' as const, reviewed_by: user?.id || null, reviewed_at: new Date().toISOString() };

    setIsSaving(true);
    try {
      if (dialogMode === 'create') {
        if (!selectedWorker) {
          showError(t('manager.timeOff.errorTitle'), t('manager.timeOff.selectWorkerError'));
          return;
        }
        if (rangeDates.length > MAX_DAYS) {
          showError(t('manager.timeOff.rangeTooLarge'), t('manager.timeOff.rangeTooLargeMessage', { max: MAX_DAYS }));
          return;
        }
        if (form.selectedDates.length === 0) {
          showError(t('manager.timeOff.errorTitle'), t('manager.timeOff.noDaysSelected'));
          return;
        }
        const result = await createTimeOffGroup({
          workerId: selectedWorker.id,
          dates: form.selectedDates,
          type: form.type,
          hours: hoursValue,
          reason: null,
          notes,
        });
        if (result.created.length === 0) {
          showError(t('manager.timeOff.createFailedTitle'), t('manager.timeOff.allDatesExist'));
          return;
        }
        Toast.show({
          type: 'success',
          text1: t('manager.timeOff.timeOffCreated'),
          text2: result.skipped.length > 0
            ? t('manager.timeOff.daysCreatedWithSkipped', { created: result.created.length, skipped: result.skipped.length })
            : t('manager.timeOff.daysCreated', { created: result.created.length }),
        });
      } else if (dialogMode === 'editGroup' && editingGroup) {
        await updateTimeOffGroup(
          editingGroup.id,
          { time_off_type: form.type, ...(hoursGiven ? { hours: hoursValue } : {}), ...reasonUpdate, notes, ...review },
          lockedBefore,
        );
        Toast.show({ type: 'success', text1: t('manager.timeOff.absenceUpdated') });
      } else if (dialogMode === 'editDay' && editingDay) {
        const ok = await updateTimeOffRecord(editingDay.id, {
          date: moment(form.date).format(DAY_FORMAT),
          time_off_type: form.type,
          hours: hoursValue,
          ...reasonUpdate,
          notes,
          ...review,
        });
        if (!ok) return;
        Toast.show({ type: 'success', text1: t('manager.timeOff.recordUpdated') });
      }
      closeDialog();
      fetchRecords();
    } catch (error: any) {
      showError(t('manager.timeOff.errorTitle'), error?.message);
    } finally {
      setIsSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setIsSaving(true);
    try {
      if (deleteTarget.kind === 'group') {
        await deleteTimeOffGroup(deleteTarget.group.id, lockedBefore);
        Toast.show({ type: 'success', text1: t('manager.timeOff.absenceDeleted') });
      } else {
        const ok = await deleteTimeOffRecord(deleteTarget.record.id);
        if (!ok) return;
        Toast.show({ type: 'success', text1: t('manager.timeOff.recordDeleted') });
      }
      setDeleteTarget(null);
      fetchRecords();
    } catch (error: any) {
      showError(t('manager.timeOff.errorTitle'), error?.message || t('manager.timeOff.failedToDelete'));
    } finally {
      setIsSaving(false);
    }
  };

  // ---------------------------------------------------------------- rows

  const _renderWorkerItem = ({ item }: { item: Employee }) => {
    const isSelected = selectedWorker?.id === item.id;
    return (
      <Pressable
        onPress={() => setSelectedWorker(item)}
        style={(state: any) => [localStyles.workerItem, state.hovered && !isSelected && localStyles.workerItemHovered, isSelected && localStyles.selectedWorkerItem]}
      >
        <Ionicons
          name={isSelected ? 'checkbox' : 'square-outline'}
          size={20}
          color={isSelected ? theme.colors.primary : theme.colors.bodyText}
          style={localStyles.workerIcon}
        />
        <UserAvatar avatarUrl={item.avatar_url} size={40} style={localStyles.avatar} />
        <View style={localStyles.itemInfo}>
          <Text style={[localStyles.itemName, isSelected && localStyles.selectedWorkerText]} fontType="medium">{item.full_name}</Text>
          {item.employee_number && (
            <Text style={localStyles.itemSubtext} fontType="regular">#{item.employee_number}</Text>
          )}
        </View>
        {isSelected && <Ionicons name="chevron-forward" size={16} color={theme.colors.primary} />}
      </Pressable>
    );
  };

  const typePill = (type: TimeOffType) => {
    const isUnpaid = type === 'unpaid_leave';
    return (
      <View style={[localStyles.typePill, isUnpaid ? localStyles.typePillUnpaid : localStyles.typePillPaid]}>
        <Text style={[localStyles.typePillText, { color: isUnpaid ? theme.statusColors.pendingText : theme.statusColors.neutralText }]} fontType="medium">
          {getTypeLabel(type)}
        </Text>
      </View>
    );
  };

  const dash = <Text style={[localStyles.tableCellText, localStyles.tableCellEmpty]} fontType="regular">—</Text>;
  const lockIcon = <Ionicons name="lock-closed-outline" size={16} color={theme.colors.disabledText} />;

  const renderGroupRow = (group: AbsenceGroup) => {
    const isMultiDay = group.days.length > 1;
    const isExpanded = expandedGroups.has(group.id);
    const onPress = group.isEditable
      ? () => openEditGroupDialog(group)
      : isMultiDay ? () => toggleExpanded(group.id) : undefined;

    const actions: RowAction[] = [];
    if (group.isEditable) {
      actions.push({ key: 'edit', label: t('manager.employees.actionEdit'), icon: 'pencil-outline', onPress: () => openEditGroupDialog(group) });
    }
    if (isMultiDay) {
      actions.push({
        key: 'days',
        label: isExpanded ? t('manager.timeOff.hideDays') : t('manager.timeOff.showDays'),
        icon: isExpanded ? 'chevron-up-outline' : 'list-outline',
        onPress: () => toggleExpanded(group.id),
      });
    }
    if (group.hasEditableDay) {
      actions.push({
        key: 'delete',
        label: isMultiDay ? t('manager.timeOff.deleteAbsence') : t('manager.employees.actionDelete'),
        icon: 'trash-outline',
        tone: 'danger',
        onPress: () => setDeleteTarget(isMultiDay ? { kind: 'group', group } : { kind: 'day', record: group.days[0] }),
      });
    }

    return (
      <View key={group.id}>
        <Pressable
          onPress={onPress}
          disabled={!onPress}
          style={(state: any) => [localStyles.tableRow, state.hovered && onPress && localStyles.tableRowHovered]}
        >
          <View style={localStyles.tableCell}>
            <View style={localStyles.dateCellLine}>
              {isMultiDay && (
                <Ionicons name={isExpanded ? 'chevron-down' : 'chevron-forward'} size={14} color={theme.colors.bodyText} />
              )}
              <Text style={localStyles.tableCellText} fontType="regular">{formatRange(group)}</Text>
            </View>
          </View>
          <View style={[localStyles.tableCell, localStyles.typeCol]}>{typePill(group.type)}</View>
          <View style={localStyles.tableCell}>
            <Text style={localStyles.tableCellText} fontType="regular">{formatHours(group.totalHours)}h</Text>
            {isMultiDay && (
              <Text style={localStyles.tableCellSubtext}>{t('manager.timeOff.daysCount', { count: group.days.length })}</Text>
            )}
          </View>
          <View style={[localStyles.tableCell, localStyles.textCol]}>
            {group.notes || group.reason
              ? <Text style={localStyles.tableCellText} fontType="regular" numberOfLines={1}>{group.notes || group.reason}</Text>
              : dash}
          </View>
          <View style={localStyles.tableCellActions}>
            {actions.length > 0 ? (
              <RowActionsMenu accessibilityLabel={t('manager.employees.moreActions')} actions={actions} />
            ) : lockIcon}
          </View>
        </Pressable>
        {isMultiDay && isExpanded && group.days.map(renderDayRow)}
      </View>
    );
  };

  const renderDayRow = (record: TimeOffRecord) => {
    const isEditable = record.date >= lockedBefore;
    return (
      <Pressable
        key={record.id}
        onPress={isEditable ? () => openEditDayDialog(record) : undefined}
        disabled={!isEditable}
        style={(state: any) => [localStyles.tableRow, localStyles.dayRow, state.hovered && isEditable && localStyles.tableRowHovered]}
      >
        <View style={[localStyles.tableCell, localStyles.dayCellIndent]}>
          <Text style={localStyles.dayCellText} fontType="regular">{moment(record.date).format('ddd, D MMM')}</Text>
        </View>
        <View style={[localStyles.tableCell, localStyles.typeCol]}>{typePill(record.time_off_type)}</View>
        <View style={localStyles.tableCell}>
          <Text style={localStyles.dayCellText} fontType="regular">{formatHours(Number(record.hours))}h</Text>
        </View>
        <View style={[localStyles.tableCell, localStyles.textCol]} />
        <View style={localStyles.tableCellActions}>
          {isEditable ? (
            <RowActionsMenu
              accessibilityLabel={t('manager.employees.moreActions')}
              actions={[
                { key: 'edit', label: t('manager.timeOff.editDay'), icon: 'pencil-outline', onPress: () => openEditDayDialog(record) },
                { key: 'delete', label: t('manager.timeOff.deleteDay'), icon: 'trash-outline', tone: 'danger', onPress: () => setDeleteTarget({ kind: 'day', record }) },
              ]}
            />
          ) : lockIcon}
        </View>
      </Pressable>
    );
  };

  const RecordTableHeader = () => (
    <View style={localStyles.tableHeaderRow}>
      <Text style={localStyles.tableHeaderCell} fontType="bold">{t('manager.timeOff.colDate')}</Text>
      <Text style={[localStyles.tableHeaderCell, localStyles.typeCol]} fontType="bold">{t('manager.timeOff.colType')}</Text>
      <Text style={localStyles.tableHeaderCell} fontType="bold">{t('manager.timeOff.colHours')}</Text>
      <Text style={[localStyles.tableHeaderCell, localStyles.textCol]} fontType="bold">{t('manager.timeOff.colNotes')}</Text>
      <Text style={localStyles.tableHeaderCellActions}></Text>
    </View>
  );

  const choiceChip = (key: string, label: string, isActive: boolean, onPress: () => void, extraStyle?: any) => (
    <Pressable
      key={key}
      style={(state: any) => [localStyles.chip, extraStyle, state.hovered && !isActive && localStyles.chipHovered, isActive && localStyles.chipActive]}
      onPress={onPress}
    >
      <Text style={[localStyles.chipText, isActive && localStyles.chipActiveText]} fontType="medium">{label}</Text>
    </Pressable>
  );

  const dialogTitle = dialogMode === 'create'
    ? t('manager.timeOff.addTimeOff')
    : dialogMode === 'editDay' ? t('manager.timeOff.editDay') : t('manager.timeOff.editTimeOff');

  const selectedHoursTotal = !isNaN(hoursValue) ? form.selectedDates.length * hoursValue : 0;

  const summary = dialogMode === 'editGroup' && editingGroup
    ? {
        period: formatRange(editingGroup),
        days: String(editingGroup.days.length),
        hours: `${formatHours(!isNaN(hoursValue) ? editingGroup.days.length * hoursValue : editingGroup.totalHours)}h`,
      }
    : {
        period: formatSpan(form.date, form.endDate),
        days: String(form.selectedDates.length),
        hours: `${formatHours(selectedHoursTotal)}h`,
      };

  // The range as calendar weeks (Monday first); empty cells pad the first and last week.
  const calendarWeeks: (string | null)[][] = [];
  if (rangeDates.length > 1 && rangeDates.length <= MAX_DAYS) {
    let week: (string | null)[] = Array(moment(rangeDates[0]).isoWeekday() - 1).fill(null);
    rangeDates.forEach(date => {
      week.push(date);
      if (week.length === 7) {
        calendarWeeks.push(week);
        week = [];
      }
    });
    if (week.length > 0) calendarWeeks.push([...week, ...Array(7 - week.length).fill(null)]);
  }

  return (
    <View style={{ flex: 1 }}>
      <SubNavBar items={[
        { label: t('manager.navigation.employees'), href: '/(manager)/employees' },
        { label: t('manager.navigation.assignments'), href: '/(manager)/worker-assignments' },
        { label: t('manager.navigation.corrections'), href: '/(manager)/corrections' },
        { label: t('manager.navigation.timeOff'), href: '/(manager)/time-off' },
      ]} />
      <AnimatedScreen>
        <View style={localStyles.pageHeader}>
          <Text style={localStyles.pageTitle} fontType="bold">{t('manager.timeOff.title', { defaultValue: 'Time Off Management' })}</Text>
          <Text style={localStyles.pageSubtitle}>{t('manager.timeOff.subtitle', { defaultValue: 'Manage paid and unpaid time off' })}</Text>
        </View>
        <View style={localStyles.mainContentCard}>
          <View style={localStyles.mainLayout}>
            <View style={localStyles.leftPanel}>
              <Text style={localStyles.panelTitle} fontType="medium">{t('manager.timeOff.workers')}</Text>
              <TextInput
                style={localStyles.searchInput}
                radius={PANEL_INNER_RADIUS}
                placeholder={t('manager.timeOff.searchWorkers')}
                value={searchTerm}
                onChangeText={setSearchTerm}
                placeholderTextColor={theme.colors.disabledText}
              />
              <FlatList
                data={filteredWorkers}
                renderItem={_renderWorkerItem}
                keyExtractor={item => item.id}
                contentContainerStyle={localStyles.workerListContent}
              />
            </View>

            <View style={localStyles.rightPanel}>
              <View style={localStyles.sessionHeaderControls}>
                <View style={localStyles.monthNavigator}>
                  <TouchableOpacity style={localStyles.monthNavButton} onPress={handlePrevMonth}>
                    <Ionicons name="chevron-back" size={18} color={theme.colors.headingText} />
                  </TouchableOpacity>
                  <Text style={localStyles.monthDisplayText} fontType="bold">
                    {moment({ year: selectedYear, month: selectedMonth - 1 }).format('MMMM YYYY')}
                  </Text>
                  <TouchableOpacity style={localStyles.monthNavButton} onPress={handleNextMonth}>
                    <Ionicons name="chevron-forward" size={18} color={theme.colors.headingText} />
                  </TouchableOpacity>
                </View>
                {selectedWorker && (
                  <Button
                    title={t('manager.timeOff.addTimeOff')}
                    onPress={openCreateDialog}
                    radius={PANEL_INNER_RADIUS}
                    icon={<Ionicons name="add" size={18} color={theme.colors.pageBackground} />}
                  />
                )}
              </View>

              <View style={localStyles.tableWrapper}>
                {selectedWorker === null ? (
                  <View style={localStyles.noRecordsContainer}>
                    <Text style={localStyles.noRecordsText} fontType="regular">{t('manager.timeOff.selectWorker')}</Text>
                  </View>
                ) : isLoading ? (
                  <SkeletonGroup>
                    <RecordTableHeader />
                    {[0, 1, 2, 3, 4].map(i => (
                      <View key={i} style={localStyles.tableRow}>
                        {[0, 1, 2, 3].map(col => (
                          <View key={col} style={[localStyles.tableCell, col === 1 && localStyles.typeCol, col === 3 && localStyles.textCol]}>
                            <SkeletonBlock width={col === 1 ? 70 : 45} height={12} />
                          </View>
                        ))}
                        <View style={localStyles.tableCellActions} />
                      </View>
                    ))}
                  </SkeletonGroup>
                ) : groups.length === 0 ? (
                  <View style={localStyles.noRecordsContainer}>
                    <Text style={localStyles.noRecordsText} fontType="regular">{t('manager.timeOff.noRecords')}</Text>
                  </View>
                ) : (
                  <>
                    <RecordTableHeader />
                    <ScrollView contentContainerStyle={localStyles.recordsListContent}>
                      {groups.map(renderGroupRow)}
                    </ScrollView>
                  </>
                )}
              </View>
            </View>
          </View>

          {/* Delete confirmation */}
          <Modal
            animationType="fade"
            transparent={true}
            visible={deleteTarget !== null}
            onRequestClose={() => setDeleteTarget(null)}
          >
            <View style={localStyles.overlay}>
              <View style={localStyles.deleteModalContainer}>
                <Card style={localStyles.modalCard}>
                  <View style={localStyles.modalHeader}>
                    <View style={localStyles.modalHeaderText}>
                      <Text style={localStyles.modalTitle} fontType="bold">{t('manager.timeOff.deleteTitle')}</Text>
                      {deleteTarget && (
                        <Text style={localStyles.modalSubtitle}>
                          {deleteTarget.kind === 'group'
                            ? `${getTypeLabel(deleteTarget.group.type)} · ${formatRange(deleteTarget.group)}`
                            : `${getTypeLabel(deleteTarget.record.time_off_type)} · ${moment(deleteTarget.record.date).format('MMM D, YYYY')}`}
                        </Text>
                      )}
                    </View>
                    <TouchableOpacity style={localStyles.closeButton} onPress={() => setDeleteTarget(null)} disabled={isSaving}>
                      <Ionicons name="close" size={24} color={theme.colors.bodyText} />
                    </TouchableOpacity>
                  </View>

                  <View style={localStyles.deleteModalContent}>
                    <Text style={localStyles.deleteModalText} fontType="regular">
                      {deleteTarget?.kind === 'group' ? t('manager.timeOff.deleteGroupConfirm') : t('manager.timeOff.deleteConfirm')}
                    </Text>
                  </View>

                  <View style={localStyles.modalFooter}>
                    <Button
                      type="outline"
                      title={t('common.cancel')}
                      onPress={() => setDeleteTarget(null)}
                      disabled={isSaving}
                      radius={MODAL_INNER_RADIUS}
                      style={localStyles.footerButton}
                    />
                    <Button
                      title={t('manager.timeOff.delete')}
                      onPress={confirmDelete}
                      type="danger"
                      loading={isSaving}
                      disabled={isSaving}
                      radius={MODAL_INNER_RADIUS}
                      style={localStyles.footerButton}
                    />
                  </View>
                </Card>
              </View>
            </View>
          </Modal>

          {/* Create / edit */}
          <Modal
            animationType="fade"
            transparent={true}
            visible={dialogMode !== null}
            onRequestClose={closeDialog}
          >
            <View style={localStyles.overlay}>
              <View style={localStyles.modalContainer}>
                <Card style={localStyles.modalCard}>
                  <View style={localStyles.modalHeader}>
                    <View style={localStyles.modalHeaderText}>
                      <Text style={localStyles.modalTitle} fontType="bold">{dialogTitle}</Text>
                      {selectedWorker && <Text style={localStyles.modalSubtitle}>{selectedWorker.full_name}</Text>}
                    </View>
                    <TouchableOpacity style={localStyles.closeButton} onPress={closeDialog}>
                      <Ionicons name="close" size={24} color={theme.colors.bodyText} />
                    </TouchableOpacity>
                  </View>

                  {dialogMode !== 'editDay' && (
                    <View style={localStyles.summaryBand}>
                      <View style={localStyles.summaryItem}>
                        <Text style={localStyles.summaryLabel}>{t('manager.timeOff.colDate')}</Text>
                        <Text style={localStyles.summaryValue} fontType="medium">{summary.period}</Text>
                      </View>
                      <View style={localStyles.summaryItem}>
                        <Text style={localStyles.summaryLabel}>{t('manager.timeOff.days')}</Text>
                        <Text style={localStyles.summaryValue} fontType="medium">{summary.days}</Text>
                      </View>
                      <View style={localStyles.summaryItem}>
                        <Text style={localStyles.summaryLabel}>{t('manager.timeOff.colHours')}</Text>
                        <Text style={localStyles.summaryValue} fontType="medium">{summary.hours}</Text>
                      </View>
                    </View>
                  )}

                  <ScrollView
                    style={localStyles.modalContent}
                    contentContainerStyle={localStyles.modalContentContainer}
                    showsVerticalScrollIndicator={false}
                  >
                    {dialogMode === 'create' && (
                      <>
                        <Text style={localStyles.sectionLabel} fontType="bold">{t('manager.timeOff.dateRange')}</Text>
                        <View style={localStyles.dateRow}>
                          <View style={localStyles.dateInputHalf}>
                            <Text style={localStyles.dateLabel}>{t('manager.timeOff.startDate')}</Text>
                            <CrossPlatformDatePicker
                              date={form.date}
                              onDateChange={(date) => changeRange(date, form.endDate)}
                              mode="date"
                              radius={MODAL_INNER_RADIUS}
                              fullWidth
                            />
                          </View>
                          <View style={localStyles.dateInputHalf}>
                            <Text style={localStyles.dateLabel}>{t('manager.timeOff.endDate')}</Text>
                            <CrossPlatformDatePicker
                              date={form.endDate}
                              onDateChange={(date) => changeRange(form.date, date)}
                              mode="date"
                              minDate={form.date}
                              radius={MODAL_INNER_RADIUS}
                              fullWidth
                            />
                          </View>
                        </View>

                        {rangeDates.length > 1 && rangeDates.length <= MAX_DAYS && (
                          <>
                            <Text style={localStyles.sectionLabel} fontType="bold">{t('manager.timeOff.days')}</Text>
                            <View style={localStyles.calendar}>
                              <View style={localStyles.calendarRow}>
                                {WEEKDAYS.map(i => (
                                  <Text key={i} style={[localStyles.calendarHead, i >= 6 && localStyles.calendarWeekend]} fontType="medium">
                                    {moment().isoWeekday(i).format('dd')}
                                  </Text>
                                ))}
                              </View>
                              {calendarWeeks.map((week, w) => (
                                <View key={w} style={localStyles.calendarRow}>
                                  {week.map((date, i) => {
                                    if (!date) return <View key={i} style={localStyles.calendarCell} />;
                                    const d = moment(date);
                                    const isActive = form.selectedDates.includes(date);
                                    const isWeekend = d.isoWeekday() >= 6;
                                    return (
                                      <Pressable
                                        key={date}
                                        onPress={() => toggleDate(date)}
                                        style={(state: any) => [
                                          localStyles.calendarCell,
                                          localStyles.calendarDay,
                                          state.hovered && !isActive && localStyles.chipHovered,
                                          isActive && localStyles.chipActive,
                                        ]}
                                      >
                                        <Text
                                          style={[localStyles.chipText, isWeekend && !isActive && localStyles.calendarWeekend, isActive && localStyles.chipActiveText]}
                                          fontType="medium"
                                        >
                                          {d.date() === 1 || date === rangeDates[0] ? d.format('D MMM') : d.format('D')}
                                        </Text>
                                      </Pressable>
                                    );
                                  })}
                                </View>
                              ))}
                            </View>
                            <Text style={localStyles.fieldHint}>{t('manager.timeOff.pickDaysHint')}</Text>
                          </>
                        )}
                        {rangeDates.length > MAX_DAYS && (
                          <Text style={[localStyles.fieldHint, localStyles.fieldError]}>
                            {t('manager.timeOff.rangeTooLargeMessage', { max: MAX_DAYS })}
                          </Text>
                        )}
                      </>
                    )}

                    {dialogMode === 'editDay' && (
                      <>
                        <Text style={localStyles.sectionLabel} fontType="bold">{t('manager.timeOff.date')}</Text>
                        <CrossPlatformDatePicker
                          date={form.date}
                          onDateChange={(date) => setForm(prev => ({ ...prev, date }))}
                          mode="date"
                          minDate={moment(lockedBefore).toDate()}
                          radius={MODAL_INNER_RADIUS}
                          fullWidth
                        />
                      </>
                    )}

                    <Text style={localStyles.sectionLabel} fontType="bold">{t('manager.timeOff.type')}</Text>
                    <View style={localStyles.chipRowWrap}>
                      {ALL_TYPES.map(type => choiceChip(type, getTypeLabel(type), form.type === type, () => setForm(prev => ({ ...prev, type }))))}
                    </View>

                    <Text style={localStyles.sectionLabel} fontType="bold">{t('manager.timeOff.hoursPerDay')}</Text>
                    <View style={localStyles.hoursRow}>
                      <ThemedInput
                        style={localStyles.modalInput}
                        radius={MODAL_INNER_RADIUS}
                        value={form.hours}
                        onChangeText={(text) => setForm(prev => ({ ...prev, hours: text }))}
                        keyboardType="numeric"
                        placeholder={dialogMode === 'editGroup' && editingGroup?.uniformHours === null ? t('manager.timeOff.mixedHours') : '8'}
                      />
                      {[4, 8].map(h => choiceChip(String(h), `${h}h`, hoursValue === h,
                        () => setForm(prev => ({ ...prev, hours: String(h) })),
                        [localStyles.hoursPreset, { height: controlScale.md.height }]))}
                    </View>

                    <Text style={localStyles.sectionLabel} fontType="bold">{t('manager.timeOff.notes')}</Text>
                    <ThemedInput
                      style={[localStyles.modalInput, localStyles.textArea]}
                      radius={MODAL_INNER_RADIUS}
                      value={form.notes}
                      onChangeText={(text) => setForm(prev => ({ ...prev, notes: text }))}
                      placeholder={t('manager.timeOff.notesPlaceholder')}
                      multiline
                      numberOfLines={2}
                    />
                    {isSickLeave && <Text style={localStyles.fieldHint}>{t('manager.timeOff.sickNoDiagnosisHint')}</Text>}
                  </ScrollView>

                  <View style={localStyles.modalFooter}>
                    <Button
                      type="outline"
                      title={t('common.cancel')}
                      onPress={closeDialog}
                      radius={MODAL_INNER_RADIUS}
                      style={localStyles.footerButton}
                    />
                    <Button
                      title={dialogMode === 'create' ? t('common.create', { defaultValue: 'Create' }) : t('common.save', { defaultValue: 'Save' })}
                      onPress={handleSave}
                      radius={MODAL_INNER_RADIUS}
                      style={localStyles.footerButtonPrimary}
                      disabled={isSaving}
                      loading={isSaving}
                    />
                  </View>
                </Card>
              </View>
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

const localStyles = StyleSheet.create({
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
  mainLayout: { flex: 1, flexDirection: 'row', gap: theme.spacing(2) },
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
    borderColor: theme.colors.cardBorder,
    borderWidth: 1,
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
  workerItemHovered: { backgroundColor: theme.colors.pageBackground },
  selectedWorkerItem: { backgroundColor: theme.colors.primaryMuted },
  workerIcon: { marginRight: theme.spacing(1.5) },
  avatar: { marginRight: theme.spacing(1.5) },
  itemInfo: { flex: 1 },
  itemName: { color: theme.colors.headingText },
  selectedWorkerText: { color: theme.colors.primary },
  itemSubtext: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginTop: 2 },
  sessionHeaderControls: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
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
  tableWrapper: { flex: 1, overflow: 'hidden' },
  noRecordsContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing(2),
  },
  noRecordsText: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText, textAlign: 'center' },
  tableHeaderRow: {
    flexDirection: 'row',
    backgroundColor: theme.colors.cardBackground,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
    paddingVertical: theme.spacing(2),
  },
  tableHeaderCell: {
    flex: 1,
    paddingHorizontal: theme.spacing(1),
    color: theme.colors.bodyText,
    fontSize: theme.fontSizes.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  tableHeaderCellActions: { width: 60 },
  recordsListContent: { paddingBottom: 0 },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
    backgroundColor: 'transparent',
    paddingVertical: theme.spacing(2),
  },
  tableRowHovered: { backgroundColor: theme.colors.pageBackground },
  dayRow: { paddingVertical: theme.spacing(1.25), backgroundColor: theme.colors.pageBackground },
  dayCellIndent: { paddingLeft: theme.spacing(4) },
  dayCellText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  tableCell: {
    flex: 1,
    paddingHorizontal: theme.spacing(1),
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  dateCellLine: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  typeCol: { flex: 1.4 },
  textCol: { flex: 2.5 },
  tableCellText: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText },
  tableCellSubtext: { fontSize: theme.fontSizes.xs, color: theme.colors.disabledText, marginTop: 2 },
  tableCellEmpty: { color: theme.colors.disabledText },
  tableCellActions: {
    width: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typePill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: theme.radius.pill },
  typePillPaid: { backgroundColor: theme.statusColors.neutralBackground },
  typePillUnpaid: { backgroundColor: theme.statusColors.pendingBackground },
  typePillText: { fontSize: theme.fontSizes.sm },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContainer: { width: '90%', maxWidth: 500, maxHeight: '95%' },
  deleteModalContainer: { width: '90%', maxWidth: 400 },
  modalCard: {
    padding: 0,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.colors.cardBackground,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    maxHeight: '100%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: theme.spacing(3),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  modalHeaderText: { flex: 1, marginRight: theme.spacing(2) },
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
  // Full-width info band under the header, same as in the corrections dialog.
  summaryBand: {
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
  deleteModalContent: { padding: theme.spacing(3) },
  deleteModalText: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText, lineHeight: 22 },
  modalContent: { flexGrow: 0 },
  modalContentContainer: {
    paddingHorizontal: theme.spacing(3),
    paddingBottom: theme.spacing(3),
  },
  sectionLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    paddingTop: theme.spacing(2),
    paddingBottom: theme.spacing(1),
  },
  dateRow: { flexDirection: 'row', gap: theme.spacing(1.5) },
  dateInputHalf: { flex: 1 },
  dateLabel: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginBottom: 4 },
  // Choices are white with a gray outline; the chosen one is primaryMuted, like selected rows.
  chipRowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing(1) },
  chip: {
    paddingHorizontal: theme.spacing(1.5),
    paddingVertical: theme.spacing(1),
    borderRadius: MODAL_INNER_RADIUS,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  chipHovered: { backgroundColor: theme.colors.pageBackground },
  chipActive: { backgroundColor: theme.colors.primaryMuted, borderColor: theme.colors.primaryMuted },
  chipText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  chipActiveText: { color: theme.colors.primary },
  hoursRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing(1) },
  hoursPreset: { width: 56, paddingVertical: 0 },
  // Day picker laid out as calendar weeks.
  calendar: { gap: 4 },
  calendarRow: { flexDirection: 'row', gap: 4 },
  calendarHead: {
    flex: 1,
    textAlign: 'center',
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    paddingVertical: 4,
  },
  calendarWeekend: { color: theme.colors.disabledText },
  calendarCell: { flex: 1, height: 36 },
  calendarDay: {
    borderRadius: theme.nestedRadius(MODAL_INNER_RADIUS, 4),
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  modalInput: {
    flex: 1,
    backgroundColor: theme.colors.pageBackground,
    borderColor: theme.colors.cardBorder,
  },
  textArea: {
    flex: undefined,
    minHeight: 64,
    paddingTop: theme.spacing(1.5),
    textAlignVertical: 'top',
  },
  fieldHint: { fontSize: theme.fontSizes.xs, color: theme.colors.disabledText, marginTop: 6, lineHeight: 16 },
  fieldError: { color: theme.colors.errorText },
  modalFooter: {
    flexDirection: 'row',
    gap: theme.spacing(1.5),
    padding: theme.spacing(3),
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
  },
  footerButton: { flex: 1 },
  footerButtonPrimary: { flex: 2 },
});

export default TimeOffPage;
