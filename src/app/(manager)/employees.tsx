import React, { useState, useContext, useMemo, useEffect } from "react";
import { View, StyleSheet, useWindowDimensions, Image, TouchableOpacity, ScrollView, ActivityIndicator, Platform, Share, Modal, Pressable } from 'react-native';
import { SkeletonBlock, SkeletonGroup } from '../../components/Skeleton';
import { TextInput } from '../../components/Input';
import { Text } from "../../components/Themed";
import Toast from 'react-native-toast-message';
import moment from "moment";
import AnimatedScreen from "../../components/AnimatedScreen";
import SubNavBar from "../../components/SubNavBar";
import { theme } from "../../theme";
import { Button } from "../../components/Button";
import { InvitesContext } from "../../context/InvitesContext";
import { EmployeesContext } from "../../context/EmployeesContext";
import InvitePersonModal from "../../components/InvitePersonModal";
import { Card } from "../../components/Card";
import EditPersonModal from "../../components/EditPersonModal";
import RemovePersonModal from "../../components/RemovePersonModal";
import { Employee, Invite } from "../../types";
import { Ionicons } from '@expo/vector-icons';
import { SegmentedFilter } from '../../components/SegmentedFilter';
import UserAvatar from "../../components/UserAvatar";
import { useSession } from "../../context/AuthContext";
import { useLocalSearchParams, useRouter } from "expo-router";
import HourlyRateModal from "../../components/HourlyRateModal";
import { RowActionsMenu, RowAction } from "../../components/RowActionsMenu";
import { useTranslation } from 'react-i18next';




type PendingInviteRow = {
  id: string;
  full_name: string;
  phone_number: null;
  employee_number: null;
  status: 'pending';
  role: 'worker' | 'manager';
  company_id: string;
  avatar_url: null;
  created_at: string;
  reporting_to: string | null;
  token: string;
};

type CombinedEmployeeType = Employee | PendingInviteRow;

export default function ManagerEmployees() {
  const { width } = useWindowDimensions();
  const router = useRouter();
  const employeesContext = useContext(EmployeesContext);
  const invitesContext = useContext(InvitesContext);
  const { user, userRole } = useSession();
  const { t, i18n } = useTranslation();
  
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [searchTerm, statusFilter]);
  const [inviteModalVisible, setInviteModalVisible] = useState(false);
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [removeModalVisible, setRemoveModalVisible] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [accessLinkModalVisible, setAccessLinkModalVisible] = useState(false);
  const [accessLink, setAccessLink] = useState('');
  const [accessInviteCode, setAccessInviteCode] = useState<string | null>(null);
  const [accessLinkWorkerName, setAccessLinkWorkerName] = useState('');
  const [loading, setLoading] = useState(false); // Used for general loading states, e.g., invite cancellation
  const [isCancellingInvite, setIsCancellingInvite] = useState<string | null>(null); // To track which invite is being cancelled
  const [hourlyRateModalVisible, setHourlyRateModalVisible] = useState(false);
  const [selectedRateEmployee, setSelectedRateEmployee] = useState<Employee | null>(null);

  const fixedColumnWidths = {
    avatar: 60,
    joined: 140,
    actions: 60,
  };

  const flexibleColumnMinLengths = {
    name: 220, // Name, #employee number, role tag (managers) and status badge (pending/disabled)
    reportingTo: 150, // Owners only; a manager only sees their own workers
  };

  const fixedWidthsSum = Object.values(fixedColumnWidths).reduce((sum, width) => sum + width, 0);
  const flexibleMinWidthsSum = flexibleColumnMinLengths.name + (userRole === 'owner' ? flexibleColumnMinLengths.reportingTo : 0);

  const minTableContentWidth = fixedWidthsSum + flexibleMinWidthsSum; // This will be the minimum width the table content needs.

  if (!employeesContext || !invitesContext) {
    return <Text>{t('manager.employees.loading')}</Text>; // Consider a proper loading component
  }

  const { employees, seatsUsed, seatLimit, effectiveSeatLimit, updateEmployee, deleteEmployee, enableEmployee, getEmployeeById } = employeesContext;
  const { invites, deleteInvite, createInvite, getInviteLink } = invitesContext;
  const isOwner = userRole === 'owner';

  const combinedList = useMemo(() => {
    const visibleInvites = invites.filter(invite => {
      if (invite.employee_id) return false;
      if (isOwner) return true;
      return invite.role === 'worker' && invite.reporting_to === user?.id;
    });

    const pendingInvites = visibleInvites.map(invite => ({
      id: invite.id, // Use invite.id for unique key
      full_name: invite.full_name,
      phone_number: null, // Invites don't have phone_number yet
      employee_number: null, // Invites don't have employee_number yet
      status: 'pending' as const,
      role: invite.role,
      company_id: invite.company_id,
      avatar_url: null, // Invites don't have avatar_url yet
      created_at: invite.created_at,
      reporting_to: invite.reporting_to ?? null, // Use reporting_to from invite
      token: invite.token,
    }));
    return [...employees, ...pendingInvites];
  }, [employees, invites, isOwner, user?.id]);

  const shareLink = async (link: string) => {
    if (Platform.OS === 'web' && navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(link);
      Toast.show({ 
        type: 'success', 
        text1: t('manager.employees.linkCopiedTitle'), 
        text2: t('manager.employees.linkCopiedMessage')
      });
      return;
    }

    await Share.share({
      message: link,
      url: link,
    });
  };

  const handleCancelPending = async (item: CombinedEmployeeType) => {
    if (item.status === 'pending') {
      setIsCancellingInvite(item.id);
      try {
        await deleteInvite(item.id); // Call deleteInvite from InvitesContext
        Toast.show({ 
          type: 'success', 
          text1: t('manager.employees.inviteCancelledTitle'), 
          text2: t('manager.employees.inviteCancelledMessage', { name: item.full_name })
        });
      } catch (error) {
        console.error("Failed to cancel pending invite", error);
        Toast.show({ 
          type: 'error', 
          text1: t('manager.employees.errorTitle'), 
          text2: t('manager.employees.failedToCancelInvite')
        });
      } finally {
        setIsCancellingInvite(null);
      }
    }
  };

  const handleSharePendingInvite = async (item: CombinedEmployeeType & { token?: string }) => {
    if (!item.token) {
      return;
    }

    try {
      await shareLink(getInviteLink({ token: item.token }));
    } catch (error) {
      Toast.show({ 
        type: 'error', 
        text1: t('manager.employees.errorTitle'), 
        text2: t('manager.employees.failedToShareLink')
      });
    }
  };

  const handleGenerateAccessLink = async (employee: Employee) => {
    if (employee.id === user?.id) {
      Toast.show({ 
        type: 'info', 
        text1: t('manager.employees.notAvailableTitle'), 
        text2: t('manager.employees.cannotInviteSelf')
      });
      return;
    }

    setLoading(true);
    try {
      const result = await createInvite({ employee_id: employee.id });
      if (!result?.inviteLink) {
        throw new Error('Missing invite link.');
      }

      setAccessLink(result.inviteLink);
      setAccessInviteCode(result.invite.invite_code ?? null);
      setAccessLinkWorkerName(employee.full_name);
      setAccessLinkModalVisible(true);
      Toast.show({
        type: 'success',
        text1: t('manager.employees.accessLinkReadyTitle'),
        text2: t('manager.employees.accessLinkReadyMessage', { name: employee.full_name })
      });
    } catch (error) {
      console.error("Failed to generate access link", error);
      Toast.show({ 
        type: 'error', 
        text1: t('manager.employees.errorTitle'), 
        text2: t('manager.employees.failedToGenerateLink')
      });
    } finally {
      setLoading(false);
    }
  };

  const managerCount = isOwner ? employees.filter(e => e.role === 'manager').length : 0;
  const visibleWorkerCount = employees.filter(e => e.role === 'worker').length;
  const seatUtilization = effectiveSeatLimit > 0 ? (seatsUsed / effectiveSeatLimit) * 100 : 0;
  const showSeatWarning = isOwner && seatUtilization >= 80;
  const [seatWarningExpanded, setSeatWarningExpanded] = useState(false);

  const getStatusStyle = (status: Employee['status']) => {
    // Soft badges: a light tint with dark text. Only unusual states (pending, disabled) are shown.
    switch (status) {
      case "active": return { color: theme.statusColors.successBackground, textColor: theme.statusColors.successText, text: t('manager.employees.statusActive') };
      case "pending": return { color: theme.statusColors.pendingBackground, textColor: theme.statusColors.pendingText, text: t('manager.employees.statusPending') };
      case "disabled": return { color: theme.colors.errorBackground, textColor: theme.colors.errorText, text: t('manager.employees.statusDisabled') };
      default: return { color: theme.statusColors.neutralBackground, textColor: theme.statusColors.neutralText, text: t('manager.employees.statusUnknown') };
    }
  };

  const getRoleLabel = (role: string) => {
    switch (role) {
      case 'worker': return t('manager.employees.roleWorker');
      case 'manager': return t('manager.employees.roleManager');
      case 'owner': return t('manager.employees.roleOwner');
      default: return role;
    }
  };

  const handleInvite = () => {
    // Check seat limit for owners
    if (isOwner && seatsUsed >= effectiveSeatLimit) {
      Toast.show({
        type: 'error',
        text1: t('manager.employees.seatLimitReached'),
        text2: t('manager.employees.seatLimitInviteToast', { limit: effectiveSeatLimit }),
        autoHide: true,
        visibilityTime: 5000,
        onPress: () => {
          router.push('/(manager)/account');
        },
      });
      return;
    }
    setInviteModalVisible(true);
  };

  // The dashboard's "Invite worker" opens this screen with ?invite=1.
  const params = useLocalSearchParams<{ invite?: string }>();
  useEffect(() => {
    if (params.invite !== '1') return;
    router.setParams({ invite: undefined });
    handleInvite();
  }, [params.invite]);

  const handleEdit = (employee: Employee) => { // Only active employees can be edited
    setSelectedEmployee(employee);
    setEditModalVisible(true);
  };
  const handleDelete = (employee: Employee) => { // Only active employees can be deleted via this flow
    setSelectedEmployee(employee);
    setRemoveModalVisible(true);
  };
  const handleSaveEmployee = async (updatedEmployee: Employee) => {
    await updateEmployee(updatedEmployee);
    setEditModalVisible(false);
  };
  const handleConfirmRemoveEmployee = async (employeeToRemove: Employee) => {
    setLoading(true);
    await deleteEmployee(employeeToRemove.id);
    setLoading(false);
    setRemoveModalVisible(false);
  };

  const filteredItems = combinedList.filter((item: CombinedEmployeeType) => {
    const nameMatch = item.full_name.toLowerCase().includes(searchTerm.toLowerCase());
    const statusMatch = statusFilter === 'All' || item.status === statusFilter.toLowerCase();
    return nameMatch && statusMatch;
  });

  // 25 rows per page; back to page 1 whenever the search or filter changes.
  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const pagedItems = filteredItems.slice(pageStart, pageStart + PAGE_SIZE);

  const statusOptions = [
    { label: t('manager.employees.filterAll'), value: 'All' },
    { label: t('manager.employees.filterActive'), value: 'Active' },
    { label: t('manager.employees.filterPending'), value: 'Pending' },
    { label: t('manager.employees.filterDisabled'), value: 'Disabled' },
  ];

  const handleEnable = (employee: Employee) => {
    if (employee.role === 'worker' && seatsUsed >= effectiveSeatLimit) {
      Toast.show({ type: 'error', text1: t('manager.employees.seatLimitReached'), text2: t('manager.employees.seatLimitEnableToast') });
      return;
    }
    enableEmployee(employee.id).catch(err => {
      Toast.show({
        type: 'error',
        text1: t('manager.employees.errorTitle'),
        text2: err.message || t('manager.employees.failedToEnableEmployee')
      });
    });
  };

  // Items for the three-dots menu. Actions that don't apply to a row are left out.
  const getRowActions = (
    item: CombinedEmployeeType & { token?: string },
    isPendingInvite: boolean,
    isCurrentUser: boolean,
  ): RowAction[] => {
    if (isPendingInvite) {
      return [
        { key: 'invite', label: t('manager.employees.actionInviteCode'), icon: 'link-outline', onPress: () => handleSharePendingInvite(item) },
        { key: 'cancel', label: t('manager.employees.actionCancelInvite'), icon: 'close-circle-outline', tone: 'danger', onPress: () => handleCancelPending(item) },
      ];
    }

    const employee = item as Employee;
    const actions: RowAction[] = [
      { key: 'edit', label: t('manager.employees.actionEdit'), icon: 'pencil-outline', onPress: () => handleEdit(employee) },
    ];
    if (!isCurrentUser) {
      actions.push({ key: 'invite', label: t('manager.employees.actionInviteCode'), icon: 'link-outline', disabled: loading, onPress: () => handleGenerateAccessLink(employee) });
    }
    if (isOwner && employee.role === 'worker') {
      actions.push({
        key: 'rate',
        label: t('manager.employees.actionHourlyRate'),
        icon: 'cash-outline',
        onPress: () => { setSelectedRateEmployee(employee); setHourlyRateModalVisible(true); },
      });
    }
    if (employee.status === 'disabled') {
      actions.push({ key: 'enable', label: t('manager.employees.actionEnable'), icon: 'checkmark-circle-outline', tone: 'success', onPress: () => handleEnable(employee) });
    } else {
      actions.push({ key: 'disable', label: t('manager.employees.actionDisable'), icon: 'ban-outline', tone: 'danger', onPress: () => handleDelete(employee) });
    }
    return actions;
  };

  const renderEmployeeRow = (item: CombinedEmployeeType & { token?: string }) => {
    const statusStyle = getStatusStyle(item.status as Employee['status']);
    const isPendingInvite = item.status === 'pending';
    const isCurrentUser = !isPendingInvite && item.id === user?.id;
    const reportingToName = item.role === 'worker' && item.reporting_to ? getEmployeeById(item.reporting_to)?.full_name : null;

    return (
      <Pressable
        key={item.id}
        // Clicking a row edits the person; a pending invite shows its code instead.
        onPress={() => (isPendingInvite ? handleSharePendingInvite(item) : handleEdit(item as Employee))}
        style={(state: any) => [styles.tableRow, state.hovered && styles.tableRowHovered]}
      >
        <View style={[styles.tableCell, { width: fixedColumnWidths.avatar }]}>
          <UserAvatar avatarUrl={item.avatar_url} size={40} />
        </View>
        <View style={[styles.nameCell, { flex: 1, minWidth: flexibleColumnMinLengths.name }]}>
          <View style={styles.nameLine}>
            <Text style={[styles.nameText, item.status === 'disabled' && styles.nameTextMuted]} fontType="medium" numberOfLines={1} ellipsizeMode="tail">{item.full_name}</Text>
            {/* Workers are the normal case: only managers and owners get a role tag. */}
            {item.role !== 'worker' && (
              <View style={[styles.statusBadge, styles.roleBadge]}>
                <Text style={[styles.statusText, { color: theme.statusColors.neutralText }]} fontType="regular">{getRoleLabel(item.role)}</Text>
              </View>
            )}
            {/* Only unusual states get a badge; active is the normal case. */}
            {item.status !== 'active' && (
              <View style={[styles.statusBadge, { backgroundColor: statusStyle.color }]}>
                <Text style={[styles.statusText, { color: statusStyle.textColor }]} fontType="regular">{statusStyle.text}</Text>
              </View>
            )}
          </View>
          {(item as Employee).employee_number ? (
            <Text style={styles.employeeNumberText} fontType="regular" numberOfLines={1}>
              #{(item as Employee).employee_number}
            </Text>
          ) : null}
        </View>
        <Text style={[styles.tableCellText, { width: fixedColumnWidths.joined }]} numberOfLines={1} ellipsizeMode="tail">{moment(item.created_at).format("MMM D, YYYY")}</Text>
        {isOwner && (
          <Text style={[styles.tableCellText, { flex: 1, minWidth: flexibleColumnMinLengths.reportingTo }, !reportingToName && styles.tableCellEmpty]} numberOfLines={1} ellipsizeMode="tail">
            {reportingToName || '—'}
          </Text>
        )}
        <View style={[styles.tableCellActions, { width: fixedColumnWidths.actions }]}>
          <RowActionsMenu
            accessibilityLabel={t('manager.employees.moreActions')}
            loading={isPendingInvite && isCancellingInvite === item.id}
            actions={getRowActions(item, isPendingInvite, isCurrentUser)}
          />
        </View>
      </Pressable>
    );
  };

  const TableHeader = () => (
    <View style={styles.tableHeaderRow}>
      <View style={[styles.tableHeaderSpacer, { width: fixedColumnWidths.avatar }]} />
      <Text style={[styles.tableHeaderCell, { flex: 1, minWidth: flexibleColumnMinLengths.name }]} fontType="bold">{t('manager.employees.colName')}</Text>
      <Text style={[styles.tableHeaderCell, { width: fixedColumnWidths.joined }]} fontType="bold">{t('manager.employees.colJoined')}</Text>
      {isOwner && (
        <Text style={[styles.tableHeaderCell, { flex: 1, minWidth: flexibleColumnMinLengths.reportingTo }]} fontType="bold">{t('manager.employees.colReportingTo')}</Text>
      )}
      <View style={[styles.tableHeaderSpacer, { width: fixedColumnWidths.actions }]} />
    </View>
  );

  // Placeholder rows while the team loads.
  const SkeletonRows = () => (
    <SkeletonGroup>
      {[0, 1, 2, 3, 4].map(i => (
        <View key={i} style={styles.tableRow}>
          <View style={[styles.tableCell, { width: fixedColumnWidths.avatar }]}>
            <SkeletonBlock width={40} height={40} radius={20} />
          </View>
          <View style={[styles.nameCell, { flex: 1, minWidth: flexibleColumnMinLengths.name, gap: 6 }]}>
            <SkeletonBlock width={i % 2 === 0 ? '55%' : '40%'} height={13} />
            <SkeletonBlock width={50} height={11} />
          </View>
          <View style={[styles.tableCell, { width: fixedColumnWidths.joined, alignItems: 'flex-start' }]}>
            <SkeletonBlock width={90} height={12} />
          </View>
          {isOwner && (
            <View style={[styles.tableCell, { flex: 1, minWidth: flexibleColumnMinLengths.reportingTo, alignItems: 'flex-start' }]}>
              <SkeletonBlock width={110} height={12} />
            </View>
          )}
          <View style={{ width: fixedColumnWidths.actions }} />
        </View>
      ))}
    </SkeletonGroup>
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
      {/* Worker App Download Banner */}
      <View style={styles.downloadBanner}>
        <View style={styles.downloadBannerContent}>
          <Ionicons name="phone-portrait-outline" size={24} color={theme.colors.primary} />
          <View style={styles.downloadBannerText}>
            <Text style={styles.downloadBannerTitle} fontType="bold">
              {t('manager.employees.workerAppBanner', { defaultValue: 'Your Workers Need the Koordinate Mobile App' })}
            </Text>
            <Text style={styles.downloadBannerSubtitle} fontType="regular">
              {t('manager.employees.shareDownloadLink', { defaultValue: 'Share this link with your workers' })}: <Text fontType="bold">koordinate.app/download</Text>
            </Text>
          </View>
          <TouchableOpacity
            style={styles.copyLinkButton}
            onPress={async () => {
              const appDomain = process.env.EXPO_PUBLIC_APP_DOMAIN || 'koordinate.app';
              const downloadUrl = `https://${appDomain}/download`;
              
              if (Platform.OS === 'web') {
                await navigator.clipboard.writeText(downloadUrl);
              } else {
                await Share.share({ message: downloadUrl });
              }
              
              Toast.show({
                type: 'success',
                text1: t('common.copied', { defaultValue: 'Copied!' }),
                text2: t('manager.employees.linkCopied', { defaultValue: 'Download link copied to clipboard' }),
              });
            }}
          >
            <Ionicons name="copy-outline" size={18} color="white" />
            <Text style={styles.copyLinkButtonText} fontType="medium">
              {t('manager.employees.copyLink', { defaultValue: 'Copy Link' })}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Scheduled Downgrade Warning Banner */}
      {employeesContext.scheduledSeatLimit !== null && 
       employeesContext.scheduledSeatLimit < seatLimit && (
        <View style={styles.warningBanner}>
          <View style={styles.warningBannerContent}>
            <Ionicons name="warning-outline" size={24} color={theme.colors.warning} />
            <View style={styles.warningBannerText}>
              <Text style={styles.warningBannerTitle} fontType="bold">
                {t('manager.employees.scheduledDowngradeTitle', { current: seatLimit, scheduled: employeesContext.scheduledSeatLimit })}
              </Text>
              <Text style={styles.warningBannerSubtitle} fontType="regular">
                {t('manager.employees.scheduledDowngradeMessage', {
                  when: employeesContext.scheduledSeatEffectiveAt
                    ? t('manager.employees.scheduledDowngradeOnDate', {
                        date: new Date(employeesContext.scheduledSeatEffectiveAt).toLocaleDateString('sr-Latn', { year: 'numeric', month: 'short', day: 'numeric' }),
                      })
                    : t('manager.employees.scheduledDowngradeAtRenewal'),
                  limit: employeesContext.scheduledSeatLimit,
                })}
              </Text>
            </View>
          </View>
        </View>
      )}

      <View style={styles.pageHeader}>
        <Text style={styles.pageTitle} fontType="bold">{t('manager.employees.title')}</Text>
        <Text style={styles.pageSubtitle}>{t('manager.employees.subtitle')}</Text>
      </View>
      <View style={styles.mainContentCard}>
        <View style={styles.headerControls}>
          <View style={styles.searchAndFilter}>
            <View style={styles.searchBox}>
              <Ionicons name="search-outline" size={16} color={theme.colors.bodyText} />
              <TextInput
                style={styles.searchInput}
                placeholder={t('manager.employees.searchPlaceholder')}
                value={searchTerm}
                onChangeText={setSearchTerm}
                placeholderTextColor={theme.colors.disabledText}
              />
            </View>
            <SegmentedFilter
              options={statusOptions}
              value={statusFilter}
              onChange={setStatusFilter}
            />
          </View>
          <View style={styles.headerStatsAndButton}>
            {isOwner ? (
              <View style={styles.statItemWrapper}>
                <TouchableOpacity 
                  style={styles.statItem}
                  onPress={() => {
                    if (showSeatWarning) {
                      setSeatWarningExpanded(!seatWarningExpanded);
                    }
                  }}
                  disabled={!showSeatWarning}
                >
                  <View style={styles.statValueContainer}>
                    <Text style={styles.statValue} fontType="bold">{seatsUsed}/{effectiveSeatLimit}</Text>
                    {showSeatWarning && (
                      <Ionicons 
                        name={seatUtilization >= 100 ? "alert-circle" : "warning"} 
                        size={18} 
                        color={seatUtilization >= 100 ? theme.colors.danger : theme.colors.warning} 
                        style={styles.statWarningIcon} 
                      />
                    )}
                  </View>
                  <Text style={styles.statLabel} fontType="regular">{t('manager.employees.seatsUsed')}</Text>
                </TouchableOpacity>
                
                {showSeatWarning && seatWarningExpanded && (
                  <View style={styles.seatWarningDropdown}>
                    <View style={styles.seatWarningItem}>
                      <Ionicons
                        name={seatUtilization >= 100 ? "alert-circle-outline" : "warning-outline"}
                        size={18}
                        color={seatUtilization >= 100 ? theme.colors.danger : theme.colors.warning}
                      />
                      <View style={styles.seatWarningTextContainer}>
                        <Text style={styles.seatWarningTitle} fontType="medium">
                          {seatUtilization >= 100
                            ? t('manager.employees.seatLimitReached')
                            : t('manager.employees.seatLimitNearlyReached')}
                        </Text>
                        <Text style={styles.seatWarningMessage} fontType="regular">
                          {seatUtilization >= 100
                            ? t('manager.employees.seatLimitReachedMessage', { used: seatsUsed, limit: effectiveSeatLimit })
                            : t('manager.employees.seatLimitWarningMessage', { used: seatsUsed, limit: effectiveSeatLimit, percent: Math.round(seatUtilization) })}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.seatWarningDivider} />
                    <TouchableOpacity
                      style={styles.seatWarningButton}
                      onPress={() => {
                        setSeatWarningExpanded(false);
                        router.push('/(manager)/account');
                      }}
                    >
                      <Text style={styles.seatWarningButtonText} fontType="medium">
                        {t('manager.employees.upgradeSeats')}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            ) : (
              <View style={styles.statItem}>
                <Text style={styles.statValue} fontType="bold">{visibleWorkerCount}</Text>
                <Text style={styles.statLabel} fontType="regular">{t('manager.employees.workers')}</Text>
              </View>
            )}
            {isOwner ? (
              <View style={styles.statItem}>
                <Text style={styles.statValue} fontType="bold">{managerCount}</Text>
                <Text style={styles.statLabel} fontType="regular">{t('manager.employees.managers')}</Text>
              </View>
            ) : null}
            <Button 
              title={t('manager.employees.invite')} 
              onPress={handleInvite} 
              style={[styles.createButton, (isOwner && seatsUsed >= effectiveSeatLimit) && styles.createButtonDisabled]} 
              textStyle={styles.createButtonText}
              disabled={isOwner && seatsUsed >= effectiveSeatLimit}
            />
          </View>
        </View>


        {/* Header stays in place; only the rows scroll. Wide tables also scroll sideways. */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={true}
          contentContainerStyle={{ flexGrow: 1, minWidth: minTableContentWidth }}
          style={{ flex: 1, zIndex: 1 }}
        >
          <View style={{ flex: 1 }}>
            <TableHeader />
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator>
              {employeesContext.loading && employees.length === 0 ? <SkeletonRows /> : pagedItems.map(renderEmployeeRow)}
            </ScrollView>
          </View>
        </ScrollView>
        {totalPages > 1 && (
          <View style={styles.paginationBar}>
            <Text style={styles.paginationText}>
              {t('manager.employees.showingRange', { from: pageStart + 1, to: Math.min(pageStart + PAGE_SIZE, filteredItems.length), total: filteredItems.length })}
            </Text>
            <View style={styles.paginationActions}>
              <Button type="outline" size="sm" title={t('manager.projects.previous')} onPress={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} />
              <Button type="outline" size="sm" title={t('manager.projects.next')} onPress={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages} />
            </View>
          </View>
        )}
      </View>
      <InvitePersonModal
        visible={inviteModalVisible}
        onClose={() => setInviteModalVisible(false)}
      />
      <EditPersonModal
        visible={editModalVisible}
        onClose={() => setEditModalVisible(false)}
        employee={selectedEmployee}
        onSave={handleSaveEmployee}
        allEmployees={employees}
      />
      <RemovePersonModal
        visible={removeModalVisible}
        onClose={() => setRemoveModalVisible(false)}
        employee={selectedEmployee}
        onConfirm={handleConfirmRemoveEmployee}
        loading={loading}
      />
      {selectedRateEmployee && (
        <HourlyRateModal
          visible={hourlyRateModalVisible}
          onClose={() => { setHourlyRateModalVisible(false); setSelectedRateEmployee(null); }}
          employeeId={selectedRateEmployee.id}
          companyId={selectedRateEmployee.company_id}
          employeeName={selectedRateEmployee.full_name}
        />
      )}
      <Modal
        animationType="fade"
        transparent={true}
        visible={accessLinkModalVisible}
        onRequestClose={() => setAccessLinkModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.accessLinkModal}>
            <TouchableOpacity style={styles.modalCloseButton} onPress={() => setAccessLinkModalVisible(false)}>
              <Ionicons name="close-circle-outline" size={24} color={theme.colors.bodyText} />
            </TouchableOpacity>
            <Text style={styles.modalTitle} fontType="bold">{t('manager.employees.accessLinkTitle')}</Text>
            <Text style={styles.modalDescription} fontType="regular">
              {t('manager.employees.accessLinkDesc', { name: accessLinkWorkerName || t('manager.employees.workerFallback') })}
            </Text>
            {accessInviteCode ? (
              <View style={styles.codeCard}>
                <Text style={styles.codeLabel} fontType="bold">{t('manager.employees.inviteCode')}</Text>
                <Text style={styles.codeValue} fontType="bold">{accessInviteCode}</Text>
              </View>
            ) : null}
            <TextInput
              style={[styles.modalInput, styles.linkInput]}
              value={accessLink}
              editable={false}
              multiline
            />
            <Button
              onPress={() => shareLink(accessLink)}
              title={Platform.OS === 'web' ? t('manager.employees.copyLink') : t('manager.employees.shareLink')}
              style={styles.modalPrimaryButton}
              textStyle={styles.modalPrimaryButtonText}
            />
            <Button
              onPress={() => setAccessLinkModalVisible(false)}
              title={t('manager.employees.done')}
              type="outline"
              style={styles.modalSecondaryButton}
            />
          </View>
        </View>
      </Modal>
      </AnimatedScreen>
    </View>
  );
}

const PAGE_SIZE = 25;

const styles = StyleSheet.create({
  paginationBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: theme.spacing(2),
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
  },
  paginationText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  paginationActions: { flexDirection: 'row', gap: theme.spacing(1) },
  container: {
    flex: 1,
    backgroundColor: theme.colors.pageBackground,
    padding: theme.spacing(2),
  },
  downloadBanner: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    padding: theme.spacing(2.5),
    marginTop: theme.spacing(2),
    marginHorizontal: theme.spacing(2),
    marginBottom: theme.spacing(3),
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  downloadBannerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(2),
    flexWrap: 'wrap',
  },
  downloadBannerText: {
    flex: 1,
    minWidth: 200,
  },
  downloadBannerTitle: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(0.5),
  },
  downloadBannerSubtitle: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    lineHeight: 20,
  },
  copyLinkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    paddingHorizontal: theme.spacing(2),
    paddingVertical: theme.spacing(1.25),
    borderRadius: theme.radius.md,
    gap: theme.spacing(0.75),
  },
  copyLinkButtonText: {
    color: 'white',
    fontSize: theme.fontSizes.sm,
  },
  warningBanner: {
    marginHorizontal: theme.spacing(2),
    marginBottom: theme.spacing(2),
    padding: theme.spacing(2),
    backgroundColor: theme.colors.warning + '15',
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.warning + '40',
  },
  warningBannerContent: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(2),
  },
  warningBannerText: {
    flex: 1,
  },
  warningBannerTitle: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(0.5),
  },
  warningBannerSubtitle: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    lineHeight: 20,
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
  mainContentCard: {
    flex: 1,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: theme.spacing(3),
    marginHorizontal: theme.spacing(2), // Match dashboard's column margin
    marginBottom: theme.spacing(2),
    overflow: 'visible', // Allow dropdown to overflow
  },
  headerControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: theme.spacing(3), // Increased margin for better separation
    zIndex: 1001, // Higher than dropdown to ensure controls are on top
  },
  searchAndFilter: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing(1.5),
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 260,
    height: 36,
    paddingHorizontal: theme.spacing(1.5),
    gap: theme.spacing(1),
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: theme.radius.pill,
  },
  // Borderless, so the Input component leaves its size alone and the box above draws the shape.
  searchInput: {
    flex: 1,
    height: '100%',
    fontSize: theme.fontSizes.sm,
    color: theme.colors.headingText,
    ...Platform.select({ web: { outlineWidth: 0 } as any }),
  },
  headerStatsAndButton: { 
    flexDirection: 'row', 
    alignItems: 'center',
    zIndex: 1001,
  },
  statItem: { alignItems: 'center', marginHorizontal: theme.spacing(1.5) },
  statItemWrapper: {
    position: 'relative',
    marginHorizontal: theme.spacing(1.5),
    zIndex: 1002, // Higher than parent to ensure dropdown appears above everything
  },
  statValueContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(0.5),
  },
  statWarningIcon: {
    marginLeft: theme.spacing(0.5),
  },
  statValue: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
  },
  statLabel: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    marginTop: theme.spacing(0.5),
  },
  seatWarningDropdown: {
    position: 'absolute',
    top: '100%',
    right: 0,
    marginTop: theme.spacing(0.5),
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    minWidth: 300,
    maxWidth: 380,
    ...Platform.select({
      web: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.15,
        shadowRadius: 12,
      },
      native: {
        elevation: 8,
      },
    }),
    zIndex: 9999,
  },
  seatWarningItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(1.5),
    paddingVertical: theme.spacing(1.5),
    paddingHorizontal: theme.spacing(2),
  },
  seatWarningTextContainer: {
    flex: 1,
  },
  seatWarningTitle: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.headingText,
    marginBottom: 2,
  },
  seatWarningMessage: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    lineHeight: 18,
  },
  seatWarningDivider: {
    height: 1,
    backgroundColor: theme.colors.divider,
  },
  seatWarningButton: {
    alignItems: 'center',
    justifyContent: 'center',
    margin: theme.spacing(1.5),
    paddingVertical: theme.spacing(0.75),
    paddingHorizontal: theme.spacing(1.5),
    borderRadius: 6,
    borderWidth: 1,
    borderColor: theme.colors.primary + '40',
    backgroundColor: theme.colors.primary + '10',
  },
  seatWarningButtonText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.primary,
  },
  createButton: {
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.md,
    paddingVertical: 10,
    paddingHorizontal: 15,
    marginLeft: theme.spacing(2),
  },
  createButtonDisabled: {
    backgroundColor: theme.colors.disabledText,
    opacity: 0.5,
  },
  createButtonText: { color: "white", fontSize: theme.fontSizes.md },
  // tableWrapperCard removed

  tableHeaderRow: {
    flexDirection: 'row',
    backgroundColor: theme.colors.cardBackground,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  tableHeaderCell: {
    padding: theme.spacing(2),
    color: theme.colors.headingText,
    textAlign: 'left',
  },
  tableHeaderSpacer: {
    padding: theme.spacing(2),
  },
  tableRowHovered: {
    backgroundColor: theme.colors.pageBackground,
  },
  tableCellEmpty: {
    color: theme.colors.disabledText,
  },
  roleBadge: {
    backgroundColor: theme.statusColors.neutralBackground,
  },
  nameCell: {
    paddingVertical: theme.spacing(1.5),
    paddingHorizontal: theme.spacing(2),
    justifyContent: 'center',
  },
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
  },
  nameText: {
    flexShrink: 1,
    color: theme.colors.headingText,
    fontSize: theme.fontSizes.md,
  },
  nameTextMuted: {
    color: theme.colors.disabledText,
  },
  employeeNumberText: {
    marginTop: 2,
    color: theme.colors.bodyText,
    fontSize: theme.fontSizes.xs,
  },
  // tableHeaderCellAvatar removed
  // tableHeaderCellActions removed
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
    backgroundColor: 'transparent',
  },
  tableCell: {
    padding: theme.spacing(2),
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  // tableCellAvatar removed
  tableCellText: {
    padding: theme.spacing(2),
    color: theme.colors.bodyText,
    textAlign: 'left',
    fontSize: theme.fontSizes.md,
  },
  tableCellActions: {
    flexDirection: 'row', // Re-added for consistency within actions
    justifyContent: 'space-around', // Re-added for consistency within actions
    alignItems: 'center',
    padding: theme.spacing(1),
  },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  avatarPlaceholder: {
    width: 40,
    height: 40,
    textAlign: 'center',
    lineHeight: 40,
  },
  statusBadge: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: theme.radius.pill,
  },
  statusText: {
    color: theme.statusColors.neutralText,
    fontSize: theme.fontSizes.xs,
    textTransform: 'capitalize',
  },
  actionButton: {
    width: 30,
    height: 30,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    backgroundColor: theme.colors.cardBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonDanger: {
    borderColor: theme.colors.danger + '40',
    backgroundColor: theme.colors.errorBackground,
  },
  actionButtonSuccess: {
    borderColor: theme.colors.success + '40',
    backgroundColor: theme.colors.success + '10',
  },
  actionButtonText: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginTop: theme.spacing(0.5),
  },
  // Styles for PendingInvites
  invitesCard: {
    marginBottom: theme.spacing(2),
    padding: theme.spacing(2),
  },
  invitesTitle: {
    fontSize: theme.fontSizes.lg,
    fontWeight: 'bold',
    color: theme.colors.headingText,
    marginBottom: theme.spacing(1.5),
  },
  inviteRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: theme.spacing(1),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  inviteInfo: {
    flex: 1,
  },
  inviteName: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
  },
  inviteEmail: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  accessLinkModal: {
    width: '90%',
    maxWidth: 420,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: theme.spacing(4),
    alignItems: 'center',
  },
  modalCloseButton: {
    position: 'absolute',
    top: 10,
    right: 10,
    zIndex: 1,
    padding: 5,
  },
  modalTitle: {
    fontSize: theme.fontSizes.xl,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(2),
    textAlign: 'center',
  },
  modalDescription: {
    color: theme.colors.bodyText,
    textAlign: 'center',
    marginBottom: theme.spacing(2),
  },
  codeCard: {
    width: '100%',
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: theme.radius.lg,
    padding: theme.spacing(2),
    backgroundColor: theme.colors.pageBackground,
    alignItems: 'center',
    marginBottom: theme.spacing(2),
  },
  codeLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: theme.spacing(0.5),
  },
  codeValue: {
    fontSize: 24,
    letterSpacing: 3,
    color: theme.colors.headingText,
  },
  modalInput: {
    width: '100%',
    borderColor: theme.colors.cardBorder,
    borderWidth: 1,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing(2),
    color: theme.colors.bodyText,
    marginBottom: theme.spacing(2),
  },
  linkInput: {
    minHeight: 90,
    textAlignVertical: 'top',
    paddingVertical: theme.spacing(2),
  },
  modalPrimaryButton: {
    width: '100%',
    minHeight: 52,
    borderRadius: theme.radius.lg,
    marginBottom: theme.spacing(1.5),
  },
  modalPrimaryButtonText: {
    fontSize: theme.fontSizes.md,
  },
  modalSecondaryButton: {
    width: '100%',
    minHeight: 52,
    borderRadius: theme.radius.lg,
  },
});
