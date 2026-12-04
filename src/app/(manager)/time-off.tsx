import React, { useState, useContext, useMemo, useEffect, useCallback } from 'react';
import { View, StyleSheet, ScrollView, Modal, ActivityIndicator, FlatList, TouchableOpacity, Platform, Alert } from 'react-native';
import { TextInput } from '../../components/Input';
import { Text } from '../../components/Themed';
import moment from 'moment';
import AnimatedScreen from '../../components/AnimatedScreen';
import SubNavBar from '../../components/SubNavBar';
import { Card } from '../../components/Card';
import { theme } from '../../theme';
import { EmployeesContext } from '../../context/EmployeesContext';
import { useTimeOff } from '../../context/TimeOffContext';
import { Employee, TimeOffRecord, TimeOffType, TimeOffStatus } from '~/types';
import ThemedInput from '~/components/ThemedInput';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '~/components/Button';
import UserAvatar from '~/components/UserAvatar';
import CrossPlatformDatePicker from '../../components/CrossPlatformDatePicker';
import { useTranslation } from 'react-i18next';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSession } from '~/context/AuthContext';
import Toast from 'react-native-toast-message';

const TimeOffPage = () => {
  const { employees } = useContext(EmployeesContext)!;
  const { timeOffRecords, isLoading, createTimeOffRecord, updateTimeOffRecord, deleteTimeOffRecord, fetchTimeOffRecords } = useTimeOff();
  const { user } = useSession();
  const { t } = useTranslation();

  const [selectedWorker, setSelectedWorker] = useState<Employee | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(moment().month() + 1);
  const [selectedYear, setSelectedYear] = useState(moment().year());
  
  const [isModalVisible, setModalVisible] = useState(false);
  const [isDeleteModalVisible, setDeleteModalVisible] = useState(false);
  const [recordToDelete, setRecordToDelete] = useState<TimeOffRecord | null>(null);
  const [editingRecord, setEditingRecord] = useState<TimeOffRecord | null>(null);
  const [isPaidLeave, setIsPaidLeave] = useState(true); // Track paid vs unpaid selection
  const [formData, setFormData] = useState({
    date: new Date(),
    endDate: new Date(), // For range selection
    isRange: false, // Toggle for single day vs range
    type: 'sick_leave' as TimeOffType,
    hours: '8',
    reason: '',
    notes: '',
  });
  const [isSaving, setIsSaving] = useState(false);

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
    const startOfMonth = moment().year(selectedYear).month(selectedMonth - 1).startOf('month').format('YYYY-MM-DD');
    const endOfMonth = moment().year(selectedYear).month(selectedMonth - 1).endOf('month').format('YYYY-MM-DD');
    await fetchTimeOffRecords(startOfMonth, endOfMonth);
  }, [selectedMonth, selectedYear, fetchTimeOffRecords]);

  useEffect(() => {
    fetchRecords();
  }, [fetchRecords]);

  const filteredRecords = useMemo(() => {
    if (!selectedWorker) return [];
    return timeOffRecords.filter(record => record.worker_id === selectedWorker.id);
  }, [timeOffRecords, selectedWorker]);

  const openCreateModal = () => {
    setEditingRecord(null);
    setIsPaidLeave(true); // Default to paid
    setFormData({
      date: new Date(),
      endDate: new Date(), // Same as start date by default (1 day)
      isRange: true, // Always true now, we just show both dates
      type: 'sick_leave',
      hours: '8',
      reason: '',
      notes: '',
    });
    setModalVisible(true);
  };

  // The dashboard's "Record time off" opens this screen with ?workerId=…&new=1.
  const router = useRouter();
  const params = useLocalSearchParams<{ workerId?: string; new?: string }>();
  useEffect(() => {
    if (!params.workerId) return;
    const worker = employees.find((e: Employee) => e.id === params.workerId);
    if (!worker) return; // employees not loaded yet; runs again when they are
    setSelectedWorker(worker);
    if (params.new === '1') openCreateModal();
    router.setParams({ workerId: undefined, new: undefined });
  }, [params.workerId, employees]);

  const openEditModal = (record: TimeOffRecord) => {
    setEditingRecord(record);
    setIsPaidLeave(record.time_off_type !== 'unpaid_leave'); // Set based on record type
    setFormData({
      date: new Date(record.date),
      endDate: new Date(record.date), // Same as date for single record
      isRange: true, // Always true
      type: record.time_off_type,
      hours: record.hours.toString(),
      reason: record.reason || '',
      notes: record.notes || '',
    });
    setModalVisible(true);
  };

  const handleSave = async () => {
    if (!selectedWorker && !editingRecord) {
      Alert.alert(t('manager.timeOff.errorTitle'), t('manager.timeOff.selectWorkerError'));
      return;
    }

    const hours = parseFloat(formData.hours);
    if (isNaN(hours) || hours <= 0 || hours > 24) {
      Alert.alert(t('manager.timeOff.errorTitle'), t('manager.timeOff.invalidHours'));
      return;
    }

    setIsSaving(true);
    try {
      if (editingRecord) {
        // Update existing record (single day only)
        const success = await updateTimeOffRecord(editingRecord.id, {
          date: moment(formData.date).format('YYYY-MM-DD'),
          time_off_type: formData.type,
          hours: hours,
          reason: formData.reason || null,
          notes: formData.notes || null,
          status: 'approved',
          reviewed_by: user?.id || null,
          reviewed_at: new Date().toISOString(),
        });

        if (success) {
          Alert.alert(t('manager.timeOff.successTitle'), t('manager.timeOff.recordUpdated'));
          setModalVisible(false);
          fetchRecords();
        }
      } else {
        // Create new record(s) - always check date range
        const startDate = moment(formData.date);
        const endDate = moment(formData.endDate);
        
        if (endDate.isBefore(startDate)) {
          Toast.show({
            type: 'error',
            text1: 'Invalid Date Range',
            text2: 'End date must be on or after start date.',
          });
          setIsSaving(false);
          return;
        }

        const daysCount = endDate.diff(startDate, 'days') + 1;
        if (daysCount > 90) {
          Toast.show({
            type: 'error',
            text1: 'Range Too Large',
            text2: 'Cannot create more than 90 days at once. Please use shorter ranges.',
          });
          setIsSaving(false);
          return;
        }

        // Create records for each day in range (even if it's just 1 day)
        let successCount = 0;
        let failCount = 0;
        
        for (let i = 0; i < daysCount; i++) {
          const currentDate = moment(startDate).add(i, 'days');
          const result = await createTimeOffRecord({
            worker_id: selectedWorker!.id,
            date: currentDate.format('YYYY-MM-DD'),
            time_off_type: formData.type,
            hours: hours,
            reason: formData.reason || null,
            notes: formData.notes || null,
            status: 'approved',
            reviewed_by: user?.id || null,
            reviewed_at: new Date().toISOString(),
          });
          
          if (result) {
            successCount++;
          } else {
            failCount++;
          }
        }

        if (successCount > 0) {
          Toast.show({
            type: 'success',
            text1: 'Time Off Created',
            text2: `${successCount} day(s) created${failCount > 0 ? `, ${failCount} skipped (already exist)` : ''}`,
          });
        } else {
          Toast.show({
            type: 'error',
            text1: 'Failed to Create',
            text2: 'All selected dates already have time off records.',
          });
        }
        
        setModalVisible(false);
        fetchRecords();
      }
    } catch (error: any) {
      Alert.alert(t('manager.timeOff.errorTitle'), error.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = (record: TimeOffRecord) => {
    setRecordToDelete(record);
    setDeleteModalVisible(true);
  };

  const confirmDelete = async () => {
    if (!recordToDelete) return;
    
    setIsSaving(true);
    const success = await deleteTimeOffRecord(recordToDelete.id);
    setIsSaving(false);
    
    if (success) {
      setDeleteModalVisible(false);
      setRecordToDelete(null);
      await fetchRecords();
    } else {
      Alert.alert(t('manager.timeOff.errorTitle'), t('manager.timeOff.failedToDelete'));
    }
  };

  const getTypeLabel = (type: TimeOffType) => {
    const labels: Record<TimeOffType, string> = {
      sick_leave: t('manager.timeOff.typeLabels.sick_leave'),
      vacation: t('manager.timeOff.typeLabels.vacation'),
      public_holiday: t('manager.timeOff.typeLabels.public_holiday'),
      parental_leave: t('manager.timeOff.typeLabels.parental_leave'),
      medical_appointment: t('manager.timeOff.typeLabels.medical_appointment'),
      unpaid_leave: t('manager.timeOff.typeLabels.unpaid_leave'),
      other: t('manager.timeOff.typeLabels.other'),
    };
    return labels[type] || type;
  };

  const getStatusBadge = (status: TimeOffStatus) => {
    const styles: Record<TimeOffStatus, { bg: string; text: string; icon: React.ComponentProps<typeof Ionicons>['name'] }> = {
      approved: { bg: '#10B981', text: '#fff', icon: 'checkmark-circle' },
      pending: { bg: '#F59E0B', text: '#fff', icon: 'time' },
      rejected: { bg: '#EF4444', text: '#fff', icon: 'close-circle' },
      cancelled: { bg: '#6B7280', text: '#fff', icon: 'ban' },
    };
    const style = styles[status];
    return (
      <View style={[localStyles.statusBadge, { backgroundColor: style.bg }]}>
        <Ionicons name={style.icon} size={14} color={style.text} />
        <Text style={[localStyles.statusBadgeText, { color: style.text }]} fontType="medium">
          {status.charAt(0).toUpperCase() + status.slice(1)}
        </Text>
      </View>
    );
  };

  const _renderWorkerItem = ({ item }: { item: Employee }) => {
    const isSelected = selectedWorker?.id === item.id;
    return (
      <TouchableOpacity onPress={() => setSelectedWorker(item)} style={[localStyles.workerItem, isSelected && localStyles.selectedWorkerItem]}>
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
      </TouchableOpacity>
    );
  };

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
                placeholder={t('manager.timeOff.searchWorkers')}
                value={searchTerm}
                onChangeText={setSearchTerm}
                placeholderTextColor="#999"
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
                    <Ionicons name="chevron-back" size={24} color={theme.colors.primary} />
                  </TouchableOpacity>
                  <Text style={localStyles.monthDisplayText} fontType="bold">
                    {moment({ year: selectedYear, month: selectedMonth - 1 }).format('MMMM YYYY')}
                  </Text>
                  <TouchableOpacity style={localStyles.monthNavButton} onPress={handleNextMonth}>
                    <Ionicons name="chevron-forward" size={24} color={theme.colors.primary} />
                  </TouchableOpacity>
                </View>
                {selectedWorker && (
                  <Button
                    title={t('manager.timeOff.addTimeOff')}
                    onPress={openCreateModal}
                    style={localStyles.addButton}
                  />
                )}
              </View>

              <Card style={localStyles.tableWrapperCard}>
                {selectedWorker === null ? (
                  <View style={localStyles.noRecordsContainer}>
                    <Ionicons name="calendar-outline" size={48} color={theme.colors.disabledText} />
                    <Text style={localStyles.noRecordsText} fontType="regular">{t('manager.timeOff.selectWorker')}</Text>
                  </View>
                ) : isLoading ? (
                  <ActivityIndicator size="large" color={theme.colors.primary} style={{ marginTop: 50 }}/>
                ) : filteredRecords.length === 0 ? (
                  <View style={localStyles.noRecordsContainer}>
                    <Ionicons name="calendar-clear-outline" size={48} color={theme.colors.disabledText} />
                    <Text style={localStyles.noRecordsText} fontType="regular">{t('manager.timeOff.noRecords')}</Text>
                  </View>
                ) : (
                  <>
                    <View style={localStyles.tableHeaderRow}>
                      <Text style={localStyles.tableHeaderCell} fontType="bold">{t('manager.timeOff.colDate')}</Text>
                      <Text style={localStyles.tableHeaderCell} fontType="bold">{t('manager.timeOff.colType')}</Text>
                      <Text style={localStyles.tableHeaderCell} fontType="bold">{t('manager.timeOff.colHours')}</Text>
                      <Text style={localStyles.tableHeaderCell} fontType="bold">{t('manager.timeOff.colReason')}</Text>
                      <Text style={localStyles.tableHeaderCell} fontType="bold">{t('manager.timeOff.colNotes')}</Text>
                      <Text style={localStyles.tableHeaderCellActions}></Text>
                    </View>
                    <ScrollView contentContainerStyle={localStyles.recordsListContent}>
                      {filteredRecords.map((record: TimeOffRecord) => {
                        const recordDate = moment(record.date);
                        const startOfLastMonth = moment().subtract(1, 'month').startOf('month');
                        const isEditable = recordDate.isSameOrAfter(startOfLastMonth);
                        
                        return (
                        <View key={record.id} style={localStyles.tableRow}>
                          <View style={localStyles.tableCell}>
                            <Text style={localStyles.tableCellText} fontType="regular">{moment(record.date).format('MMM D, YYYY')}</Text>
                          </View>
                          <View style={localStyles.tableCell}>
                            <Text style={localStyles.tableCellText} fontType="regular">{getTypeLabel(record.time_off_type)}</Text>
                          </View>
                          <View style={localStyles.tableCell}>
                            <Text style={localStyles.tableCellText} fontType="medium">{record.hours}h</Text>
                          </View>
                          <View style={localStyles.tableCell}>
                            <Text style={localStyles.tableCellText} fontType="regular" numberOfLines={1}>
                              {record.reason || '—'}
                            </Text>
                          </View>
                          <View style={localStyles.tableCell}>
                            <Text style={localStyles.tableCellText} fontType="regular" numberOfLines={1}>
                              {record.notes || '—'}
                            </Text>
                          </View>
                          <View style={localStyles.tableCellActions}>
                            {isEditable ? (
                              <>
                                <TouchableOpacity onPress={() => openEditModal(record)} style={localStyles.actionButton}>
                                  <Ionicons name="pencil-outline" size={16} color={theme.colors.iconColor} />
                                </TouchableOpacity>
                                <TouchableOpacity onPress={() => handleDelete(record)} style={[localStyles.actionButton, { marginLeft: 8 }]}>
                                  <Ionicons name="trash-outline" size={16} color={theme.colors.danger} />
                                </TouchableOpacity>
                              </>
                            ) : (
                              <Ionicons name="lock-closed" size={16} color={theme.colors.disabledText} />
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

          {/* Delete Confirmation Modal */}
          <Modal
            animationType="fade"
            transparent={true}
            visible={isDeleteModalVisible}
            onRequestClose={() => setDeleteModalVisible(false)}
          >
            <View style={localStyles.overlay}>
              <View style={localStyles.deleteModalContainer}>
                <Card style={localStyles.deleteModalCard}>
                  <View style={localStyles.deleteModalHeader}>
                    <View>
                      <Text style={localStyles.deleteModalTitle} fontType="bold">
                        {t('manager.timeOff.deleteTitle')}
                      </Text>
                    </View>
                    <TouchableOpacity 
                      style={localStyles.closeButton} 
                      onPress={() => setDeleteModalVisible(false)}
                      disabled={isSaving}
                    >
                      <Ionicons name="close" size={24} color={theme.colors.bodyText} />
                    </TouchableOpacity>
                  </View>
                  
                  <View style={localStyles.deleteModalContent}>
                    <Text style={localStyles.deleteModalText} fontType="regular">
                      {t('manager.timeOff.deleteConfirm')}
                    </Text>
                  </View>

                  <View style={localStyles.deleteModalFooter}>
                    <Button
                      title={t('manager.timeOff.delete')}
                      onPress={confirmDelete}
                      type="danger"
                      loading={isSaving}
                      disabled={isSaving}
                      style={localStyles.saveButton}
                    />
                  </View>
                </Card>
              </View>
            </View>
          </Modal>

          {/* Modal for creating/editing time off */}
          <Modal
            animationType="fade"
            transparent={true}
            visible={isModalVisible}
            onRequestClose={() => setModalVisible(false)}
          >
            <View style={localStyles.overlay}>
              <View style={localStyles.modalContainer}>
                <Card style={localStyles.modalCard}>
                  <View style={localStyles.modalHeader}>
                    <View>
                      <Text style={localStyles.modalTitle} fontType="bold">
                        {editingRecord ? t('manager.timeOff.editTimeOff') : t('manager.timeOff.addTimeOff')}
                      </Text>
                    </View>
                    <TouchableOpacity style={localStyles.closeButton} onPress={() => setModalVisible(false)}>
                      <Ionicons name="close" size={24} color={theme.colors.bodyText} />
                    </TouchableOpacity>
                  </View>

                <ScrollView 
                  style={localStyles.modalContent}
                  contentContainerStyle={localStyles.modalContentContainer}
                  showsVerticalScrollIndicator={false}
                >
                  {!editingRecord && selectedWorker && (
                    <View style={localStyles.workerInfoBox}>
                      <UserAvatar avatarUrl={selectedWorker.avatar_url} size={40} />
                      <View style={{ marginLeft: 12 }}>
                        <Text style={localStyles.workerInfoName} fontType="bold">{selectedWorker.full_name}</Text>
                        {selectedWorker.employee_number && (
                          <Text style={localStyles.workerInfoSubtext} fontType="regular">#{selectedWorker.employee_number}</Text>
                        )}
                      </View>
                    </View>
                  )}

                  {/* Date Row - both dates side by side */}
                  <View style={localStyles.fieldRow}>
                    <Text style={localStyles.label} fontType="bold">
                      {t('manager.timeOff.dateRange')}
                    </Text>
                    <View style={localStyles.dateRow}>
                      <View style={localStyles.dateInputHalf}>
                        <Text style={localStyles.dateLabel} fontType="medium">
                          {t('manager.timeOff.startDate')}
                        </Text>
                        <CrossPlatformDatePicker
                          date={formData.date}
                          onDateChange={(date) => setFormData({ ...formData, date })}
                          mode="date"
                        />
                      </View>
                      
                      <View style={localStyles.dateInputHalf}>
                        <Text style={localStyles.dateLabel} fontType="medium">
                          {t('manager.timeOff.endDate')}
                        </Text>
                        <CrossPlatformDatePicker
                          date={formData.endDate}
                          onDateChange={(date) => setFormData({ ...formData, endDate: date })}
                          mode="date"
                          minDate={formData.date}
                        />
                      </View>
                    </View>
                  </View>

                  {/* Paid/Unpaid Radio Selection */}
                  <View style={localStyles.fieldRow}>
                    <Text style={localStyles.label} fontType="bold">{t('manager.timeOff.leaveCategory')}</Text>
                    <View style={localStyles.radioGroup}>
                      <TouchableOpacity
                        style={localStyles.radioOption}
                        onPress={() => {
                          setIsPaidLeave(true);
                          setFormData({ ...formData, type: 'sick_leave' }); // Reset to first paid option
                        }}
                      >
                        <Ionicons
                          name={isPaidLeave ? "radio-button-on" : "radio-button-off"}
                          size={24}
                          color={isPaidLeave ? theme.colors.primary : theme.colors.bodyText}
                        />
                        <Text style={localStyles.radioLabel} fontType="medium">
                          {t('manager.timeOff.paidTimeOff')}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={localStyles.radioOption}
                        onPress={() => {
                          setIsPaidLeave(false);
                          setFormData({ ...formData, type: 'unpaid_leave' }); // Set to unpaid option
                        }}
                      >
                        <Ionicons
                          name={!isPaidLeave ? "radio-button-on" : "radio-button-off"}
                          size={24}
                          color={!isPaidLeave ? theme.colors.primary : theme.colors.bodyText}
                        />
                        <Text style={localStyles.radioLabel} fontType="medium">
                          {t('manager.timeOff.unpaidTimeOff')}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* Type Selection - filtered by paid/unpaid */}
                  <View style={localStyles.fieldRow}>
                    <Text style={localStyles.label} fontType="bold">{t('manager.timeOff.type')}</Text>
                    <View style={localStyles.typeSelector}>
                      {isPaidLeave ? (
                        // Paid types
                        (['sick_leave', 'vacation', 'public_holiday', 'medical_appointment', 'other'] as TimeOffType[]).map((type) => (
                          <TouchableOpacity
                            key={type}
                            style={[localStyles.typeOption, formData.type === type && localStyles.typeOptionSelected]}
                            onPress={() => setFormData({ ...formData, type })}
                          >
                            <Text style={[localStyles.typeOptionText, formData.type === type && localStyles.typeOptionTextSelected]} fontType="medium">
                              {getTypeLabel(type)}
                            </Text>
                          </TouchableOpacity>
                        ))
                      ) : (
                        // Unpaid type
                        <TouchableOpacity
                          style={[localStyles.typeOption, localStyles.typeOptionSelected]}
                          disabled
                        >
                          <Text style={[localStyles.typeOptionText, localStyles.typeOptionTextSelected]} fontType="medium">
                            {getTypeLabel('unpaid_leave')}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>

                  <View style={localStyles.fieldRow}>
                    <Text style={localStyles.label} fontType="bold">{t('manager.timeOff.hours')}</Text>
                    <View style={localStyles.hoursRow}>
                      <ThemedInput
                        style={localStyles.hoursInput}
                        value={formData.hours}
                        onChangeText={(text) => setFormData({ ...formData, hours: text })}
                        keyboardType="numeric"
                        placeholder="8"
                      />
                      <TouchableOpacity style={localStyles.presetButton} onPress={() => setFormData({ ...formData, hours: '4' })}>
                        <Text style={localStyles.presetButtonText} fontType="medium">4h</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={localStyles.presetButton} onPress={() => setFormData({ ...formData, hours: '8' })}>
                        <Text style={localStyles.presetButtonText} fontType="medium">8h</Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  <View style={localStyles.fieldRow}>
                    <Text style={localStyles.label} fontType="bold">{t('manager.timeOff.reason')}</Text>
                    <ThemedInput
                      style={localStyles.textArea}
                      value={formData.reason}
                      onChangeText={(text) => setFormData({ ...formData, reason: text })}
                      placeholder={t('manager.timeOff.reasonPlaceholder')}
                      multiline
                      numberOfLines={2}
                    />
                  </View>

                  <View style={localStyles.fieldRow}>
                    <Text style={localStyles.label} fontType="bold">{t('manager.timeOff.notes')}</Text>
                    <ThemedInput
                      style={localStyles.textArea}
                      value={formData.notes}
                      onChangeText={(text) => setFormData({ ...formData, notes: text })}
                      placeholder={t('manager.timeOff.notesPlaceholder')}
                      multiline
                      numberOfLines={2}
                    />
                  </View>
                </ScrollView>

                <View style={localStyles.modalFooter}>
                  <Button
                    title={editingRecord ? t('common.save', { defaultValue: 'Save' }) : t('common.create', { defaultValue: 'Create' })}
                    onPress={handleSave}
                    style={localStyles.saveButton}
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

const localStyles = StyleSheet.create({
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
    width: 300,
    borderRightWidth: 1,
    borderRightColor: theme.colors.borderColor,
    padding: theme.spacing(2),
  },
  panelTitle: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(1.5),
  },
  searchInput: {
    marginBottom: theme.spacing(2),
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    borderRadius: theme.radius.md,
    padding: theme.spacing(1.5),
    fontSize: theme.fontSizes.md,
  },
  workerListContent: { paddingBottom: theme.spacing(2) },
  workerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing(1.5),
    borderRadius: theme.radius.md,
    marginBottom: theme.spacing(1),
    backgroundColor: theme.colors.background,
  },
  selectedWorkerItem: {
    backgroundColor: theme.colors.primaryMuted,
    borderWidth: 1,
    borderColor: theme.colors.primary,
  },
  workerIcon: { marginRight: theme.spacing(1.5) },
  avatar: { marginRight: theme.spacing(1.5) },
  itemInfo: { flex: 1 },
  itemName: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText },
  selectedWorkerText: { color: theme.colors.primary },
  itemSubtext: { fontSize: theme.fontSizes.sm, color: theme.colors.disabledText, marginTop: 2 },
  rightPanel: { flex: 1, padding: theme.spacing(2) },
  sessionHeaderControls: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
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
  monthNavButton: {
    padding: theme.spacing(1),
  },
  monthDisplayText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
    marginHorizontal: theme.spacing(1.5),
  },
  addButton: {
    paddingHorizontal: theme.spacing(2),
    paddingVertical: theme.spacing(1),
  },
  tableWrapperCard: {
    flex: 1,
    padding: theme.spacing(2),
  },
  noRecordsContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: theme.spacing(8),
  },
  noRecordsText: {
    marginTop: theme.spacing(2),
    fontSize: theme.fontSizes.md,
    color: theme.colors.disabledText,
    textAlign: 'center',
  },
  tableHeaderRow: {
    flexDirection: 'row',
    paddingVertical: theme.spacing(1.5),
    borderBottomWidth: 2,
    borderBottomColor: theme.colors.borderColor,
    backgroundColor: theme.colors.background,
  },
  tableHeaderCell: {
    flex: 1,
    fontSize: theme.fontSizes.sm,
    color: theme.colors.headingText,
    paddingHorizontal: theme.spacing(1),
  },
  tableHeaderCellActions: {
    width: 80,
  },
  recordsListContent: { paddingBottom: theme.spacing(2) },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: theme.spacing(1.5),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderColor,
    alignItems: 'center',
  },
  tableCell: {
    flex: 1,
    paddingHorizontal: theme.spacing(1),
    justifyContent: 'center',
  },
  tableCellText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
  },
  tableCellActions: {
    width: 80,
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionButton: {
    padding: theme.spacing(1),
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing(1),
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
    gap: 4,
    alignSelf: 'flex-start',
  },
  statusBadgeText: {
    fontSize: theme.fontSizes.xs,
  },
  centeredView: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
    padding: theme.spacing(2),
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContainer: {
    width: '90%',
    maxWidth: 650, // Increased from 600 to accommodate all fields
    maxHeight: '95%', // Increased from implicit to allow taller modal
  },
  deleteModalContainer: {
    width: '90%',
    maxWidth: 400,
  },
  deleteModalCard: {
    padding: 0,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.colors.cardBackground,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  deleteModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: theme.spacing(3),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderColor,
  },
  deleteModalTitle: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
  },
  deleteModalContent: {
    padding: theme.spacing(3),
  },
  deleteModalText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    lineHeight: 22,
  },
  deleteModalFooter: {
    padding: theme.spacing(3),
    borderTopWidth: 1,
    borderTopColor: theme.colors.borderColor,
  },
  deleteFooterButton: {
    flex: 1,
  },
  modalCard: {
    padding: 0,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.colors.cardBackground,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    maxHeight: '100%', // Let container control height
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: theme.spacing(3),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderColor,
  },
  modalTitle: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
  },
  closeButton: {
    backgroundColor: theme.colors.pageBackground,
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    flex: 1, // Allow to grow
  },
  modalContentContainer: {
    padding: theme.spacing(3),
  },
  workerInfoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing(2),
    backgroundColor: theme.colors.primaryMuted,
    borderRadius: theme.radius.md,
    marginBottom: theme.spacing(2),
  },
  workerInfoName: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  workerInfoSubtext: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  fieldRow: {
    marginBottom: theme.spacing(2),
  },
  dateRow: {
    flexDirection: 'row',
    gap: theme.spacing(2),
  },
  dateInputHalf: {
    flex: 1,
  },
  dateLabel: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    marginBottom: theme.spacing(0.5),
  },
  radioGroup: {
    flexDirection: 'row',
    gap: theme.spacing(3),
  },
  radioOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
  },
  radioLabel: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
  },
  label: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(1),
  },
  typeSelector: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing(1),
  },
  typeOption: {
    paddingHorizontal: theme.spacing(2),
    paddingVertical: theme.spacing(1.5),
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  typeOptionSelected: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  typeOptionText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
  },
  typeOptionTextSelected: {
    color: '#fff',
  },
  hoursRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
  },
  hoursInput: {
    flex: 1,
  },
  presetButton: {
    paddingHorizontal: theme.spacing(2),
    paddingVertical: theme.spacing(1),
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primaryMuted,
  },
  presetButtonText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.primary,
  },
  textArea: {
    minHeight: 60,
    textAlignVertical: 'top',
  },
  statusSelector: {
    flexDirection: 'row',
    gap: theme.spacing(1),
  },
  statusOption: {
    flex: 1,
    paddingHorizontal: theme.spacing(2),
    paddingVertical: theme.spacing(1.5),
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    alignItems: 'center',
  },
  statusOptionSelected: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  statusOptionText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
  },
  statusOptionTextSelected: {
    color: '#fff',
  },
  modalFooter: {
    padding: theme.spacing(3),
    borderTopWidth: 1,
    borderTopColor: theme.colors.borderColor,
  },
  saveButton: {
    width: '100%',
  },
});

export default TimeOffPage;
