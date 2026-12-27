import React, { useState, useContext, useMemo, useEffect } from "react";
import { View, StyleSheet, useWindowDimensions, TouchableOpacity, Platform, ScrollView, Modal } from 'react-native';
import moment from "moment";
import { TextInput } from '../../components/Input';
import { Text } from "~/components/Themed";
import AnimatedScreen from "~/components/AnimatedScreen";
import SubNavBar from "~/components/SubNavBar";
import { theme } from "~/theme";
import { fetchCommonLocations, deleteCommonLocation } from "~/services/commonLocations";
import { Ionicons } from "@expo/vector-icons";
import { Button } from "~/components/Button";
import { Card } from "~/components/Card";
import { AssignmentsContext } from "~/context/AssignmentsContext";
import { CreateCommonLocationModal } from "~/components/CreateCommonLocationModal";
import { SkeletonGroup } from "~/components/Skeleton";
import { SiteCard, SiteCardSkeleton, siteGridColumns, siteGridStyle, siteCardWidth } from "~/components/SiteCard";
import { CommonLocation } from "~/types";
import Toast from 'react-native-toast-message';
import { useTranslation } from "react-i18next";

// Deterministic colour from a string, so each location gets a unique stable colour
const BANNER_COLORS = [
  '#1E6B4A', '#2D5F8A', '#7C3F5E', '#4A5C2D', '#6B3A1E',
  '#2D4A7C', '#5E3F7C', '#3A6B4A', '#8A5C2D', '#1E4A6B',
];
function colorFromName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return BANNER_COLORS[Math.abs(hash) % BANNER_COLORS.length];
}

// Concentric corners for the delete dialog: radius.xl with spacing(3) padding.
const MODAL_INNER_RADIUS = theme.nestedRadius(theme.radius.xl, theme.spacing(3));

export default function ManagerCommonLocations() {
  const { width } = useWindowDimensions();
  const { t } = useTranslation();
  const { assignments } = useContext(AssignmentsContext)!;

  const [locations, setLocations] = useState<CommonLocation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalVisible, setModalVisible] = useState(false);
  const [editingLocation, setEditingLocation] = useState<CommonLocation | null>(null);
  const [locationToDelete, setLocationToDelete] = useState<CommonLocation | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [gridWidth, setGridWidth] = useState(0);

  const loadLocations = async () => {
    setIsLoading(true);
    try {
      const data = await fetchCommonLocations();
      setLocations(data || []);
    } catch (error) {
      console.error('Error loading common locations:', error);
      Toast.show({ type: 'error', text1: t('manager.locations.errorTitle'), text2: t('manager.locations.failedToLoad') });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadLocations();
  }, []);

  const numColumns = siteGridColumns(width);
  const gridStyle = siteGridStyle(numColumns);
  const cardWidth = siteCardWidth(gridWidth, numColumns);

  const workerCountByLocation = useMemo(() => {
    const map = new Map<string, Set<string>>();
    assignments.forEach(a => {
      if (a.ref_type !== 'common_location' || !a.ref_id) return;
      if (!map.has(a.ref_id)) map.set(a.ref_id, new Set());
      map.get(a.ref_id)!.add(a.worker_id);
    });
    return map;
  }, [assignments]);

  const filteredLocations = useMemo(() => {
    const term = searchTerm.toLowerCase();
    return locations
      .filter(loc => loc.name.toLowerCase().includes(term) || (loc.address || '').toLowerCase().includes(term))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [locations, searchTerm]);

  const openCreate = () => {
    setEditingLocation(null);
    setModalVisible(true);
  };

  const openEdit = (location: CommonLocation) => {
    setEditingLocation(location);
    setModalVisible(true);
  };

  // A confirm dialog instead of Alert.alert, which does nothing on web.
  const confirmDelete = async () => {
    if (!locationToDelete) return;
    setIsDeleting(true);
    try {
      await deleteCommonLocation(locationToDelete.id);
      Toast.show({ type: 'success', text1: t('manager.locations.locationDeleted') });
      setLocationToDelete(null);
      loadLocations();
    } catch {
      Toast.show({ type: 'error', text1: t('manager.locations.errorTitle'), text2: t('manager.locations.failedToDelete') });
    } finally {
      setIsDeleting(false);
    }
  };

  const renderLocationCard = (item: CommonLocation) => {
    const workerCount = workerCountByLocation.get(item.id)?.size ?? 0;
    const coordinates = item.latitude != null && item.longitude != null
      ? `${item.latitude.toFixed(4)}, ${item.longitude.toFixed(4)}`
      : null;
    return (
      <SiteCard
        key={item.id}
        width={cardWidth}
        name={item.name}
        color={colorFromName(item.name)}
        address={item.address || coordinates}
        footerLeft={`${workerCount} ${workerCount === 1 ? t('manager.locations.workerToday') : t('manager.locations.workersToday')}`}
        footerRight={t('manager.locations.added', { date: moment(item.created_at).format('D MMM YYYY') })}
        actionsLabel={t('manager.employees.moreActions')}
        actions={[
          { key: 'edit', label: t('manager.employees.actionEdit'), icon: 'pencil-outline', onPress: () => openEdit(item) },
          { key: 'delete', label: t('manager.locations.delete'), icon: 'trash-outline', tone: 'danger', onPress: () => setLocationToDelete(item) },
        ]}
        onPress={() => openEdit(item)}
      />
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <SubNavBar items={[
        { label: t('manager.navigation.projects'), href: '/(manager)/projects' },
        { label: t('manager.navigation.commonLocations'), href: '/(manager)/common-locations' },
        { label: t('manager.navigation.liveMap'), href: '/(manager)/map-overview' },
        { label: t('manager.navigation.locationReplay'), href: '/(manager)/location-replay' },
      ]} />
      <AnimatedScreen>
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle} fontType="bold">{t('manager.locations.title')}</Text>
          <Text style={styles.pageSubtitle} fontType="regular">{t('manager.locations.subtitle')}</Text>
        </View>

        {/* Same layout as the projects list: toolbar and cards directly on the gray page. */}
        <View style={styles.page}>
          <View style={styles.toolbar}>
            <View style={styles.searchBox}>
              <Ionicons name="search-outline" size={16} color={theme.colors.bodyText} />
              <TextInput
                style={styles.searchInput}
                placeholder={t('manager.locations.searchPlaceholder') as string}
                value={searchTerm}
                onChangeText={setSearchTerm}
                placeholderTextColor={theme.colors.disabledText}
              />
            </View>
            <Button
              title={t('manager.locations.addLocation') as string}
              onPress={openCreate}
              icon={<Ionicons name="add" size={18} color={theme.colors.pageBackground} />}
            />
          </View>

          <View style={styles.contentArea} onLayout={e => setGridWidth(e.nativeEvent.layout.width)}>
            {isLoading && locations.length === 0 ? (
              <SkeletonGroup>
                <View style={[styles.grid, gridStyle]}>
                  {Array.from({ length: numColumns * 2 }).map((_, i) => <SiteCardSkeleton key={i} width={cardWidth} />)}
                </View>
              </SkeletonGroup>
            ) : filteredLocations.length === 0 ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyText} fontType="regular">{t('manager.locations.noLocations')}</Text>
              </View>
            ) : (
              <ScrollView style={styles.flex} contentContainerStyle={styles.scrollContent}>
                <View style={[styles.grid, gridStyle]}>
                  {filteredLocations.map(renderLocationCard)}
                </View>
              </ScrollView>
            )}
          </View>
        </View>

        <CreateCommonLocationModal
          visible={isModalVisible}
          onClose={() => {
            setModalVisible(false);
            setEditingLocation(null);
          }}
          onCreated={loadLocations}
          location={editingLocation}
        />

        <Modal
          animationType="fade"
          transparent
          visible={locationToDelete !== null}
          onRequestClose={() => setLocationToDelete(null)}
        >
          <View style={styles.overlay}>
            <View style={styles.deleteContainer}>
              <Card style={styles.modalCard}>
                <View style={styles.modalHeader}>
                  <View style={styles.flex}>
                    <Text style={styles.modalTitle} fontType="bold">{t('manager.locations.deleteTitle')}</Text>
                    {locationToDelete && <Text style={styles.modalSubtitle} numberOfLines={1}>{locationToDelete.name}</Text>}
                  </View>
                  <TouchableOpacity style={styles.closeButton} onPress={() => setLocationToDelete(null)} disabled={isDeleting}>
                    <Ionicons name="close" size={24} color={theme.colors.bodyText} />
                  </TouchableOpacity>
                </View>
                <View style={styles.modalBody}>
                  <Text style={styles.modalText}>
                    {t('manager.locations.deleteConfirm', { name: locationToDelete?.name ?? '' })}
                  </Text>
                </View>
                <View style={styles.modalFooter}>
                  <Button
                    type="outline"
                    title={t('common.cancel')}
                    onPress={() => setLocationToDelete(null)}
                    disabled={isDeleting}
                    radius={MODAL_INNER_RADIUS}
                    style={styles.flex}
                  />
                  <Button
                    type="danger"
                    title={t('manager.locations.delete')}
                    onPress={confirmDelete}
                    loading={isDeleting}
                    disabled={isDeleting}
                    radius={MODAL_INNER_RADIUS}
                    style={styles.flex}
                  />
                </View>
              </Card>
            </View>
          </View>
        </Modal>
      </AnimatedScreen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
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
  page: {
    flex: 1,
    marginHorizontal: theme.spacing(2),
    marginBottom: theme.spacing(2),
  },
  toolbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
  },
  // On the gray page, controls are white with the light outline (same as the projects list).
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
  searchInput: {
    flex: 1,
    height: '100%',
    fontSize: theme.fontSizes.sm,
    color: theme.colors.headingText,
    ...Platform.select({ web: { outlineWidth: 0 } as any }),
  },
  contentArea: { flex: 1, minHeight: 0 },
  scrollContent: { paddingBottom: theme.spacing(1) },
  grid: {
    width: '100%',
    ...Platform.select({
      native: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: theme.spacing(2),
        alignContent: 'flex-start',
      },
    }),
  },
  emptyState: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: theme.spacing(6),
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  emptyText: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText, textAlign: 'center' },
  // Delete dialog, same as the other confirm dialogs.
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  deleteContainer: { width: '90%', maxWidth: 400 },
  modalCard: {
    padding: 0,
    borderRadius: theme.radius.xl,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(2),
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
  modalBody: { padding: theme.spacing(3) },
  modalText: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText, lineHeight: 22 },
  modalFooter: {
    flexDirection: 'row',
    gap: theme.spacing(1.5),
    padding: theme.spacing(3),
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
  },
});
