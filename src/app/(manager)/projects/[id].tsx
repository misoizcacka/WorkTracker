import React, { useState, useContext, useEffect, useRef, useMemo } from 'react';
import moment from 'moment';
import { compressImageAsync } from '~/utils/imageCompression';
import { StyleSheet, View, FlatList, TouchableOpacity, KeyboardAvoidingView, Platform, ScrollView, useWindowDimensions, Linking, ActivityIndicator, Pressable } from 'react-native';
import { Image } from '../../../components/SecureImage';
import { Text } from '~/components/Themed';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { theme } from '../../../theme';
import AnimatedScreen from '../../../components/AnimatedScreen';
import SubNavBar from '../../../components/SubNavBar';
import { Ionicons } from '@expo/vector-icons';
// OpenFreeMap tiles, so opening a project does not load a Google Maps iframe.
import { MapPreview } from '../../../components/MapPreview';
import ImageCarouselModal from '../../../components/ImageCarouselModal';
import MessageInput from '../../../components/MessageInput';
import UserAvatar from '../../../components/UserAvatar';
import { Button } from '../../../components/Button';
import { CreateProjectModal } from '../../../components/CreateProjectModal';
import { SkeletonBlock, SkeletonGroup } from '../../../components/Skeleton';
import { ProjectsContext, ProjectMessage } from '~/context/ProjectsContext';
import { AssignmentsContext } from '~/context/AssignmentsContext';
import { EmployeesContext } from '~/context/EmployeesContext';
import { useSession } from '~/context/AuthContext';
import { useTranslation } from 'react-i18next';

type Tab = 'overview' | 'discussion';

// Concentric corners: cards are radius.lg with spacing(2) padding, so inner elements get 24 - 16 = 8.
const CARD_INNER_RADIUS = theme.nestedRadius(theme.radius.lg, theme.spacing(2));
const MESSAGES_PER_PAGE = 20;

export default function ProjectDetailsScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const { user } = useSession();
  const { t } = useTranslation();
  const { projects, isLoading: isProjectsLoading, getProjectMessages, sendTextMessage, sendImageMessage } = useContext(ProjectsContext)!;
  const { assignments } = useContext(AssignmentsContext)!;
  const { employees } = useContext(EmployeesContext)!;
  const project = projects.find((p) => p.id === id as string);
  const { width } = useWindowDimensions();
  const isLargeScreen = width > 900;

  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [isEditVisible, setEditVisible] = useState(false);

  const [allMessages, setAllMessages] = useState<ProjectMessage[]>([]);
  const [initialMessagesLoading, setInitialMessagesLoading] = useState(true);
  const [hasMoreMessages, setHasMoreMessages] = useState(true);
  const [isFetchingMoreMessages, setIsFetchingMoreMessages] = useState(false);

  const [isModalVisible, setModalVisible] = useState(false);
  const [modalImages, setModalImages] = useState<string[]>([]);
  const [initialModalIndex, setInitialModalIndex] = useState(0);

  const flatListRef = useRef<FlatList<ProjectMessage>>(null);

  const assignedWorkers = useMemo(() => {
    if (!project) return [];
    const ids = new Set(assignments.filter(a => a.ref_id === project.id).map(a => a.worker_id));
    return employees.filter(e => ids.has(e.id)).sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [assignments, employees, project]);

  const openImageModal = (images: string[], index: number) => {
    setModalImages(images);
    setInitialModalIndex(index);
    setModalVisible(true);
  };

  const loadMessages = async (isInitialLoad = true) => {
    if (!project) return;
    if (isInitialLoad) {
      setInitialMessagesLoading(true);
      setAllMessages([]);
      setHasMoreMessages(true);
    } else {
      setIsFetchingMoreMessages(true);
    }
    try {
      const oldestMessageTimestamp = !isInitialLoad && allMessages.length > 0
        ? allMessages[allMessages.length - 1].created_at
        : undefined;
      const { messages: fetchedMessages, hasMore: newHasMore } = await getProjectMessages(
        project.id, MESSAGES_PER_PAGE, oldestMessageTimestamp
      );
      setAllMessages(prev => isInitialLoad ? fetchedMessages : [...prev, ...fetchedMessages]);
      setHasMoreMessages(newHasMore);
      flatListRef.current?.scrollToEnd({ animated: false });
    } catch (error) {
      console.error('Failed to load messages:', error);
    } finally {
      isInitialLoad ? setInitialMessagesLoading(false) : setIsFetchingMoreMessages(false);
    }
  };

  useEffect(() => {
    if (project?.id) loadMessages();
  }, [project?.id]);

  const handleSendMessage = async (text: string, imageUris: string[]) => {
    if (!project || (text.trim() === '' && imageUris.length === 0)) return;
    try {
      if (text.trim() !== '') await sendTextMessage(project.id, text.trim());
      for (const uri of imageUris) {
        const compressed = await compressImageAsync(uri);
        await sendImageMessage(project.id, compressed);
      }
      await loadMessages();
    } catch (error) {
      console.error('Failed to send message:', error);
    }
  };

  const handleOpenInMaps = () => {
    if (!project) return;
    const { latitude, longitude } = project.location;
    const url = Platform.select({
      ios: `maps:0,0?q=${latitude},${longitude}(${project.name})`,
      android: `geo:0,0?q=${latitude},${longitude}(${project.name})`,
      web: `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`,
    });
    if (url) Linking.openURL(url);
  };

  const subNav = (
    <SubNavBar items={[
      { label: t('manager.navigation.projects'), href: '/(manager)/projects' },
      { label: t('manager.navigation.commonLocations'), href: '/(manager)/common-locations' },
      { label: t('manager.navigation.liveMap'), href: '/(manager)/map-overview' },
      { label: t('manager.navigation.locationReplay'), href: '/(manager)/location-replay' },
    ]} />
  );

  const backLink = (
    <Pressable onPress={() => router.push('/(manager)/projects')} style={(state: any) => [styles.backLink, state.hovered && styles.backLinkHovered]}>
      <Ionicons name="chevron-back" size={16} color={theme.colors.bodyText} />
      <Text style={styles.backLinkText} fontType="medium">{t('manager.navigation.projects')}</Text>
    </Pressable>
  );

  if (isProjectsLoading && !project) {
    return (
      <View style={styles.container}>
        {subNav}
        <View style={styles.pageHeader}>
          <SkeletonGroup>
            <SkeletonBlock width={90} height={12} />
            <SkeletonBlock width={260} height={22} style={{ marginTop: theme.spacing(2) }} />
            <SkeletonBlock width={200} height={14} style={{ marginTop: theme.spacing(1) }} />
          </SkeletonGroup>
        </View>
      </View>
    );
  }

  if (!project) {
    return (
      <View style={styles.container}>
        {subNav}
        <View style={styles.pageHeader}>{backLink}</View>
        <View style={[styles.card, styles.notFoundCard]}>
          <Text style={styles.notFoundText} fontType="medium">{t('manager.projects.projectNotFound')}</Text>
        </View>
      </View>
    );
  }

  const isClosed = project.status === 'closed';
  const photos = project.photos || [];
  const photoColumns = isLargeScreen ? 4 : 3;
  const initials = project.name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');

  return (
    <View style={styles.container}>
      {subNav}
      <AnimatedScreen>
        <KeyboardAvoidingView
          style={styles.container}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}
        >
          <View style={styles.pageHeader}>
            {/* Photo banner: the project's first photo, or its colour with initials. */}
            <View style={styles.hero}>
              {photos.length > 0 ? (
                <Image source={{ uri: photos[0] }} style={StyleSheet.absoluteFill} resizeMode="cover" />
              ) : (
                <View style={[StyleSheet.absoluteFill, styles.heroFallback, { backgroundColor: project.color || theme.colors.primary }]}>
                  <Text style={styles.heroInitials} fontType="bold">{initials}</Text>
                </View>
              )}
              <View style={[StyleSheet.absoluteFill, styles.heroScrim]} />

              <View style={styles.heroTopRow}>
                <Pressable
                  onPress={() => router.push('/(manager)/projects')}
                  style={(state: any) => [styles.heroButton, state.hovered && styles.heroButtonHovered]}
                  accessibilityLabel={t('manager.navigation.projects')}
                >
                  <Ionicons name="arrow-back" size={18} color="white" />
                </Pressable>
                <Pressable
                  onPress={() => setEditVisible(true)}
                  style={(state: any) => [styles.heroButton, styles.heroEditButton, state.hovered && styles.heroButtonHovered]}
                >
                  <Ionicons name="pencil-outline" size={16} color="white" />
                  <Text style={styles.heroButtonText} fontType="medium">{t('manager.employees.actionEdit')}</Text>
                </Pressable>
              </View>

              <View style={styles.heroMeta}>
                {/* Only the unusual state gets a badge. */}
                {isClosed && (
                  <View style={styles.closedBadge}>
                    <Text style={styles.closedBadgeText} fontType="medium">{t('manager.projects.statusClosed')}</Text>
                  </View>
                )}
                <Text style={styles.heroTitle} fontType="bold" numberOfLines={2}>{project.name}</Text>
                {project.address ? (
                  <Pressable onPress={handleOpenInMaps} style={styles.heroAddress}>
                    <Ionicons name="location-outline" size={14} color="rgba(255,255,255,0.85)" />
                    <Text style={styles.heroAddressText} numberOfLines={1}>{project.address}</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            <View style={styles.segmented}>
              {([
                { key: 'overview', label: t('manager.projects.overviewTab') },
                { key: 'discussion', label: t('manager.projects.discussion') },
              ] as { key: Tab; label: string }[]).map(tab => {
                const isActive = activeTab === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    onPress={() => setActiveTab(tab.key)}
                    style={(state: any) => [styles.segment, state.hovered && !isActive && styles.segmentHovered, isActive && styles.segmentActive]}
                  >
                    <Text style={[styles.segmentText, isActive && styles.segmentTextActive]} fontType="medium">{tab.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {activeTab === 'overview' && (
            <ScrollView style={styles.flex} contentContainerStyle={styles.overviewContent}>
              <View style={[styles.columns, isLargeScreen && styles.columnsLarge]}>
                <View style={[styles.column, isLargeScreen && styles.mainColumn]}>
                  <View style={styles.card}>
                    <Text style={styles.cardTitle} fontType="medium">{t('manager.projectModal.descriptionLabel')}</Text>
                    {project.explanation ? (
                      <Text style={styles.bodyText} fontType="regular">{project.explanation}</Text>
                    ) : (
                      <Text style={styles.emptyText} fontType="regular">{t('manager.projects.noDescription')}</Text>
                    )}
                  </View>

                  <View style={styles.card}>
                    <Text style={styles.cardTitle} fontType="medium">{t('manager.projectModal.photosLabel')}</Text>
                    {photos.length > 0 ? (
                      <View style={styles.photoGrid}>
                        {photos.map((uri, index) => (
                          <Pressable
                            key={uri}
                            onPress={() => openImageModal(photos, index)}
                            style={(state: any) => [
                              styles.photoCell,
                              { width: `${100 / photoColumns}%` as any },
                              state.hovered && styles.photoCellHovered,
                            ]}
                          >
                            <View style={styles.photoInner}>
                              <Image source={{ uri }} style={styles.photoImage} resizeMode="cover" />
                            </View>
                          </Pressable>
                        ))}
                      </View>
                    ) : (
                      <Text style={styles.emptyText} fontType="regular">{t('manager.projects.noPhotos')}</Text>
                    )}
                  </View>
                </View>

                <View style={[styles.column, isLargeScreen && styles.sideColumn]}>
                  <View style={styles.card}>
                    <View style={styles.cardTitleRow}>
                      <Text style={[styles.cardTitle, styles.cardTitleInline]} fontType="medium">{t('manager.projects.location')}</Text>
                      <Button
                        type="outline"
                        size="sm"
                        title={t('manager.projects.openInMaps')}
                        onPress={handleOpenInMaps}
                        radius={CARD_INNER_RADIUS}
                        icon={<Ionicons name="open-outline" size={14} color={theme.colors.headingText} />}
                      />
                    </View>
                    <View>
                      <MapPreview
                        latitude={project.location.latitude}
                        longitude={project.location.longitude}
                        radius={project.check_in_radius ?? 150}
                        height={240}
                        cornerRadius={CARD_INNER_RADIUS}
                      />
                    </View>
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>{t('manager.projectModal.checkInRadius')}</Text>
                      <Text style={styles.detailValue} fontType="medium">{project.check_in_radius ?? 150} m</Text>
                    </View>
                  </View>

                  <View style={styles.card}>
                    <View style={styles.cardTitleRow}>
                      <Text style={[styles.cardTitle, styles.cardTitleInline]} fontType="medium">{t('manager.projects.assignedWorkers')}</Text>
                      <Text style={styles.countText}>{assignedWorkers.length}</Text>
                    </View>
                    {assignedWorkers.length > 0 ? (
                      assignedWorkers.map((worker, i) => (
                        <View key={worker.id} style={[styles.workerRow, i === assignedWorkers.length - 1 && styles.workerRowLast]}>
                          <UserAvatar avatarUrl={worker.avatar_url} size={32} />
                          <View style={styles.flex}>
                            <Text style={styles.workerName} fontType="medium" numberOfLines={1}>{worker.full_name}</Text>
                            {worker.employee_number ? <Text style={styles.workerSub}>#{worker.employee_number}</Text> : null}
                          </View>
                        </View>
                      ))
                    ) : (
                      <Text style={styles.emptyText} fontType="regular">{t('manager.projects.noAssignedWorkers')}</Text>
                    )}
                  </View>
                </View>
              </View>
            </ScrollView>
          )}

          {activeTab === 'discussion' && (
            <View style={[styles.card, styles.discussionCard]}>
              {initialMessagesLoading ? (
                <ActivityIndicator style={styles.flex} size="large" color={theme.colors.primary} />
              ) : allMessages.length === 0 ? (
                <View style={styles.emptyDiscussion}>
                  <Text style={styles.emptyText} fontType="regular">{t('manager.projects.noMessages')}</Text>
                </View>
              ) : (
                <FlatList
                  ref={flatListRef}
                  data={allMessages}
                  renderItem={({ item }) => {
                    const isMe = item.sender_id === user?.id;
                    return (
                      <View style={[styles.messageWrapper, isMe ? styles.myMessageWrapper : styles.otherMessageWrapper]}>
                        {!isMe && (
                          <Text style={styles.senderName} fontType="medium">
                            {item.employees?.full_name || t('manager.projects.unknownSender')}
                          </Text>
                        )}
                        <View style={[styles.messageBubble, isMe ? styles.myBubble : styles.otherBubble]}>
                          {item.type === 'text' && (
                            <Text style={isMe ? styles.myMessageText : styles.otherMessageText} fontType="regular">
                              {item.text}
                            </Text>
                          )}
                          {item.type === 'image' && item.image_url && (
                            <TouchableOpacity onPress={() => openImageModal([item.image_url!], 0)}>
                              <Image source={{ uri: item.image_url }} style={styles.messageImage} />
                            </TouchableOpacity>
                          )}
                        </View>
                        <Text style={[styles.timestamp, isMe && styles.myTimestamp]}>
                          {moment(item.created_at).format('D MMM, HH:mm')}
                        </Text>
                      </View>
                    );
                  }}
                  keyExtractor={item => item.id}
                  contentContainerStyle={styles.messageList}
                  inverted
                  onEndReached={() => {
                    if (hasMoreMessages && !isFetchingMoreMessages) loadMessages(false);
                  }}
                  onEndReachedThreshold={0.5}
                  ListFooterComponent={
                    isFetchingMoreMessages
                      ? <ActivityIndicator size="small" color={theme.colors.primary} style={{ marginVertical: 10 }} />
                      : null
                  }
                />
              )}
              <MessageInput onSendMessage={handleSendMessage} placeholder={t('manager.projects.messagePlaceholder')} />
            </View>
          )}
        </KeyboardAvoidingView>
      </AnimatedScreen>

      <CreateProjectModal
        visible={isEditVisible}
        onClose={() => setEditVisible(false)}
        mode="edit"
        project={project}
      />
      <ImageCarouselModal
        visible={isModalVisible}
        images={modalImages}
        initialIndex={initialModalIndex}
        onClose={() => setModalVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.pageBackground },
  flex: { flex: 1 },

  // Header, same spacing as the other manager pages.
  pageHeader: {
    paddingTop: theme.spacing(2),
    paddingBottom: theme.spacing(2),
    paddingHorizontal: theme.spacing(2),
  },
  backLink: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 2,
    paddingVertical: 4,
    paddingRight: theme.spacing(1),
    borderRadius: theme.radius.sm,
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  backLinkHovered: { opacity: 0.7 },
  backLinkText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  // Photo banner, a rounded card like the rest of the page. Buttons sit spacing(2) from its corners.
  hero: {
    height: 220,
    borderRadius: theme.radius.lg,
    overflow: 'hidden',
    marginBottom: theme.spacing(2),
    backgroundColor: theme.colors.skeleton,
  },
  heroFallback: { alignItems: 'center', justifyContent: 'center' },
  heroInitials: { fontSize: 56, color: 'rgba(255,255,255,0.85)', letterSpacing: 4 },
  // Darker at the bottom, where the name sits.
  heroScrim: {
    backgroundColor: 'rgba(0,0,0,0.25)',
    ...Platform.select({
      web: { backgroundImage: 'linear-gradient(to bottom, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.05) 40%, rgba(0,0,0,0.6) 100%)', backgroundColor: 'transparent' } as any,
    }),
  },
  heroTopRow: {
    position: 'absolute',
    top: theme.spacing(2),
    left: theme.spacing(2),
    right: theme.spacing(2),
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  heroButton: {
    height: 36,
    minWidth: 36,
    borderRadius: 18,
    paddingHorizontal: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.35)',
    ...Platform.select({ web: { cursor: 'pointer', backdropFilter: 'blur(6px)' } as any }),
  },
  heroEditButton: { paddingHorizontal: 14 },
  heroButtonHovered: { backgroundColor: 'rgba(0,0,0,0.5)' },
  heroButtonText: { fontSize: theme.fontSizes.sm, color: 'white' },
  heroMeta: {
    position: 'absolute',
    left: theme.spacing(2.5),
    right: theme.spacing(2.5),
    bottom: theme.spacing(2.5),
    gap: 6,
  },
  heroTitle: { fontSize: 24, color: 'white' },
  heroAddress: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', ...Platform.select({ web: { cursor: 'pointer' } as any }) },
  heroAddressText: { fontSize: theme.fontSizes.sm, color: 'rgba(255,255,255,0.85)' },
  closedBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  closedBadgeText: { fontSize: theme.fontSizes.xs, color: 'white' },

  // Tabs, same segmented control as the filters on the projects list.
  segmented: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    height: 36,
    padding: 3,
    gap: 2,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: theme.radius.pill,
  },
  segment: {
    paddingHorizontal: theme.spacing(2),
    justifyContent: 'center',
    borderRadius: theme.radius.pill,
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  segmentHovered: { backgroundColor: theme.colors.pageBackground },
  segmentActive: { backgroundColor: theme.colors.primaryMuted },
  segmentText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  segmentTextActive: { color: theme.colors.primary },

  // Overview
  overviewContent: { paddingHorizontal: theme.spacing(2), paddingBottom: theme.spacing(3) },
  columns: { gap: theme.spacing(2) },
  columnsLarge: { flexDirection: 'row', alignItems: 'flex-start' },
  column: { gap: theme.spacing(2) },
  mainColumn: { flex: 3 },
  sideColumn: { flex: 2 },
  card: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: theme.spacing(2),
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: theme.spacing(1.5),
  },
  cardTitle: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText, marginBottom: theme.spacing(1.5) },
  cardTitleInline: { marginBottom: 0 },
  bodyText: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText, lineHeight: 22 },
  emptyText: { fontSize: theme.fontSizes.md, color: theme.colors.disabledText },
  countText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', margin: -4 },
  photoCell: { padding: 4, ...Platform.select({ web: { cursor: 'pointer' } as any }) },
  photoCellHovered: { opacity: 0.85 },
  photoInner: {
    aspectRatio: 1,
    borderRadius: CARD_INNER_RADIUS,
    overflow: 'hidden',
    backgroundColor: theme.colors.pageBackground,
  },
  photoImage: { width: '100%', height: '100%' },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: theme.spacing(1.5),
  },
  detailLabel: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  detailValue: { fontSize: theme.fontSizes.sm, color: theme.colors.headingText },
  workerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    paddingVertical: theme.spacing(1),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  workerRowLast: { borderBottomWidth: 0 },
  workerName: { fontSize: theme.fontSizes.md, color: theme.colors.headingText },
  workerSub: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginTop: 1 },

  // Discussion
  discussionCard: {
    flex: 1,
    minHeight: 420,
    marginHorizontal: theme.spacing(2),
    marginBottom: theme.spacing(2),
    padding: 0,
    overflow: 'hidden',
  },
  emptyDiscussion: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: theme.spacing(4) },
  messageList: {
    padding: theme.spacing(2),
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  messageWrapper: { marginVertical: 4, maxWidth: '78%' },
  myMessageWrapper: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  otherMessageWrapper: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  senderName: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginBottom: 4, marginLeft: 4 },
  messageBubble: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 18 },
  myBubble: { backgroundColor: theme.colors.primary, borderBottomRightRadius: 6 },
  otherBubble: { backgroundColor: theme.colors.pageBackground, borderWidth: 1, borderColor: theme.colors.cardBorder, borderBottomLeftRadius: 6 },
  myMessageText: { color: 'white', fontSize: theme.fontSizes.md },
  otherMessageText: { color: theme.colors.headingText, fontSize: theme.fontSizes.md },
  timestamp: { fontSize: theme.fontSizes.xs, color: theme.colors.disabledText, marginTop: 4, marginHorizontal: 4 },
  myTimestamp: { textAlign: 'right' },
  messageImage: { width: 200, height: 200, borderRadius: 12 },

  // Not found
  notFoundCard: { marginHorizontal: theme.spacing(2), alignItems: 'center', paddingVertical: theme.spacing(6) },
  notFoundText: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText },
});
