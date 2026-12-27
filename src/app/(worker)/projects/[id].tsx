// THIS FILE IS USING LIVE DATABASE DATA FOR THE DISCUSSION FEATURE.
import React, { useState, useEffect } from 'react';
import { StyleSheet, View, FlatList, TouchableOpacity, KeyboardAvoidingView, Platform, Linking, ActivityIndicator } from 'react-native';
import { Image } from '../../../components/SecureImage';
import { TextInput } from '../../../components/Input';
import { Text } from '../../../components/Themed';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Card } from '../../../components/Card';
import { theme } from '../../../theme';
import AnimatedScreen from '../../../components/AnimatedScreen';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { MapView, Marker } from '../../../components/MapView';
import ImageCarouselModal from '../../../components/ImageCarouselModal';
import { useProjects, ProjectMessage } from '../../../context/ProjectsContext';
import { compressImageAsync } from '../../../utils/imageCompression';
import moment from 'moment';
import { useEmployeeProfile } from '../../../hooks/useEmployeeProfile';
import { useSession } from '../../../context/AuthContext';
import { useTranslation } from 'react-i18next';

export default function ProjectDetailsScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const { projects, isLoading, getProjectMessages, sendTextMessage, sendImageMessage } = useProjects();
  const { profile } = useEmployeeProfile();
  const { user } = useSession()!;
  const { t } = useTranslation();
  const project = projects.find((p) => p.id === id as string);
  const isDisabled = profile?.status === 'disabled';

  const MESSAGES_PER_PAGE = 20;

  const [allMessages, setAllMessages] = useState<ProjectMessage[]>([]);
  const [initialMessagesLoading, setInitialMessagesLoading] = useState(true);
  const [hasMoreMessages, setHasMoreMessages] = useState(true);
  const [isFetchingMoreMessages, setIsFetchingMoreMessages] = useState(false);
  
  const [newMessage, setNewMessage] = useState('');
  const [selectedImages, setSelectedImages] = useState<string[]>([]);
  const [isModalVisible, setModalVisible] = useState(false);
  const [modalImages, setModalImages] = useState<string[]>([]);
  const [initialModalIndex, setInitialModalIndex] = useState(0);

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
        project.id,
        MESSAGES_PER_PAGE,
        oldestMessageTimestamp
      );
      
      setAllMessages(prevMessages => isInitialLoad
        ? fetchedMessages.reverse()
        : [...fetchedMessages.reverse(), ...prevMessages]
      );
      setHasMoreMessages(newHasMore);
    } catch (error) {
      console.error("Failed to load messages:", error);
    } finally {
      if (isInitialLoad) {
        setInitialMessagesLoading(false);
      } else {
        setIsFetchingMoreMessages(false);
      }
    }
  };

  const loadMoreMessages = async () => {
    if (!project || !hasMoreMessages || isFetchingMoreMessages || initialMessagesLoading) {
      return;
    }
    await loadMessages(false);
  };

  useEffect(() => {
    if (project?.id) {
      loadMessages();
    }
  }, [project?.id]);

  const openImageModal = (images: string[], index: number) => {
    setModalImages(images);
    setInitialModalIndex(index);
    setModalVisible(true);
  };

  const handleSendMessage = async () => {
    if (!project || (newMessage.trim() === '' && selectedImages.length === 0)) return;

    try {
      if (newMessage.trim() !== '') {
        await sendTextMessage(project.id, newMessage.trim());
      }
      if (selectedImages.length > 0) {
        for (const imageUri of selectedImages) {
          const compressed = await compressImageAsync(imageUri);
          await sendImageMessage(project.id, compressed);
        }
      }
    } catch (error) {
      console.error("Failed to send message:", error);
    } finally {
      setNewMessage('');
      setSelectedImages([]);
      await loadMessages(true);
    }
  };

  const handlePickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 1,
      allowsMultipleSelection: true,
      selectionLimit: 5,
    });

    if (!result.canceled) {
      const uris = result.assets.map(a => a.uri);
      setSelectedImages(prev => [...prev, ...uris].slice(0, 5));
    }
  };

  const removeSelectedImage = (uri: string) => {
    setSelectedImages(prev => prev.filter(imageUri => imageUri !== uri));
  };

  const handleMapPress = () => {
    if (!project) return;
    const { latitude, longitude } = project.location;
    const label = project.name;
    const url = Platform.select({
      ios: `maps:0,0?q=${latitude},${longitude}(${label})`,
      android: `geo:0,0?q=${latitude},${longitude}(${label})`,
    });
    if (url) Linking.openURL(url);
  };

  if (isLoading && !project) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
      </View>
    );
  }

  if (!project) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <Text style={styles.emptyDiscussionText}>{t('worker.projectDetail.notFound')}</Text>
      </View>
    );
  }

  const PageHeader = () => (
    <View style={styles.pageHeader}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={theme.colors.headingText} />
        </TouchableOpacity>
        <View style={styles.headerTextContainer}>
            <View style={styles.headerTitleRow}>
              <View style={[styles.colorIndicator, { backgroundColor: project.color || theme.colors.primary }]} />
              <Text style={styles.headerTitle} numberOfLines={1} fontType='bold'>{project.name || ''}</Text>
            </View>
            <View style={styles.headerAddressRow}>
              <Ionicons name="location-outline" size={14} color={theme.colors.bodyText} />
              <Text style={styles.headerAddress} numberOfLines={1} fontType='regular'> {project.address || ''}</Text>
            </View>
        </View>
    </View>
  );

  // Chat bubbles, the same as the project discussion on the manager side.
  const renderMessage = ({ item }: { item: ProjectMessage }) => {
    const isMe = item.sender_id === user?.id;
    return (
      <View style={[styles.messageWrapper, isMe ? styles.myMessageWrapper : styles.otherMessageWrapper]}>
        {!isMe && (
          <Text style={styles.senderText} fontType="medium">{item.employees?.full_name || t('worker.projectDetail.unknownSender')}</Text>
        )}
        <View style={[styles.messageBubble, isMe ? styles.myBubble : styles.otherBubble]}>
          {item.type === 'text' && <Text fontType='regular' style={isMe ? styles.myMessageText : styles.messageText}>{item.text}</Text>}
          {item.type === 'image' && item.image_url && (
            <TouchableOpacity onPress={() => openImageModal([item.image_url!], 0)}>
              <Image source={{ uri: item.image_url }} style={styles.messageImage} />
            </TouchableOpacity>
          )}
        </View>
        <Text style={[styles.timestampText, isMe && styles.myTimestamp]}>{moment(item.created_at).format('D MMM, HH:mm')}</Text>
      </View>
    );
  };

  const renderProjectImage = ({ item, index }: { item: string, index: number }) => (
    <TouchableOpacity onPress={() => openImageModal(project.photos, index)}>
      <Image source={{ uri: item }} style={styles.projectImage} />
    </TouchableOpacity>
  );

  const renderSelectedImagePreview = ({ item }: { item: string }) => (
    <View style={styles.previewImageContainer}>
      <Image source={{ uri: item }} style={styles.previewImage} />
      <TouchableOpacity onPress={() => removeSelectedImage(item)} style={styles.removeImageButton}>
        <Ionicons name="close" size={14} color="white" />
      </TouchableOpacity>
    </View>
  );

  return (
    <AnimatedScreen>
      <PageHeader />
      {isDisabled && (
        <View style={styles.disabledBanner}>
          <Ionicons name="lock-closed-outline" size={16} color={theme.statusColors.pendingText} />
          <Text style={styles.disabledBannerText} fontType="medium">{t('worker.projectDetail.readOnly')}</Text>
        </View>
      )}
      <KeyboardAvoidingView
        style={styles.container}
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === "ios" ? 100 : 90}
      >
        <FlatList
          ListHeaderComponent={
            <View style={styles.headerSections}>
              <View style={styles.section}>
                <Text style={styles.sectionTitle} fontType='medium'>{t('worker.projectDetail.description')}</Text>
                <Card style={styles.overviewCard}>
                  <Text style={[styles.explanationText, !project.explanation && styles.mutedText]} fontType='regular'>{project.explanation || t('worker.projectDetail.noDescription')}</Text>
                </Card>
              </View>

              {project.photos && project.photos.length > 0 && (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle} fontType='medium'>{t('worker.projectDetail.photos')}</Text>
                  <FlatList
                    data={project.photos}
                    renderItem={renderProjectImage}
                    keyExtractor={(item, index) => index.toString()}
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.projectImageList}
                  />
                </View>
              )}

              <View style={styles.section}>
                <Text style={styles.sectionTitle} fontType='medium'>{t('worker.projectDetail.location')}</Text>
                <TouchableOpacity onPress={handleMapPress} style={styles.mapContainer}>
                  <MapView
                    style={styles.map}
                    initialRegion={{
                      latitude: project.location.latitude,
                      longitude: project.location.longitude,
                      latitudeDelta: 0.01,
                      longitudeDelta: 0.01,
                    }}
                    scrollEnabled={false}
                    pitchEnabled={false}
                    rotateEnabled={false}
                  >
                    <Marker
                      coordinate={project.location}
                      title={project.name}
                    />
                  </MapView>
                  <View style={styles.mapOverlay}>
                    <Ionicons name="navigate-outline" size={14} color={theme.colors.headingText} />
                    <Text style={styles.mapOverlayText} fontType="medium">{t('worker.projectDetail.openInMaps')}</Text>
                  </View>
                </TouchableOpacity>
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle} fontType='medium'>{t('worker.projectDetail.discussion')}</Text>
              </View>
            </View>
          }
          data={allMessages}
          renderItem={renderMessage}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContainer}
          onEndReached={loadMoreMessages}
          onEndReachedThreshold={0.5}
          ListFooterComponent={() => (
              isFetchingMoreMessages ? (
                  <ActivityIndicator size="small" color={theme.colors.primary} style={{ marginVertical: 10 }} />
              ) : null
          )}
          ListEmptyComponent={() => (
            initialMessagesLoading ? (
              <ActivityIndicator style={{ marginVertical: 20 }} size="large" color={theme.colors.primary} />
            ) : (
              <Text style={styles.emptyDiscussionText} fontType='regular'>{t('worker.projectDetail.noMessages')}</Text>
            )
          )}
        />

        <View style={styles.inputContainer}>
          {selectedImages.length > 0 && (
            <FlatList
              data={selectedImages}
              renderItem={renderSelectedImagePreview}
              keyExtractor={(item) => item}
              horizontal
              style={styles.previewList}
              showsHorizontalScrollIndicator={false}
            />
          )}
          <View style={styles.textInputRow}>
            <TouchableOpacity onPress={handlePickImage} style={styles.iconButton} disabled={isDisabled}>
              <Ionicons name="image-outline" size={24} color={isDisabled ? theme.colors.disabledText : theme.colors.bodyText} />
            </TouchableOpacity>
            <TextInput
              style={[styles.input, { fontSize: theme.fontSizes.md, fontFamily: theme.font.regular }, isDisabled && styles.inputDisabled]}
              radius={22}
              value={newMessage}
              onChangeText={setNewMessage}
              placeholder={isDisabled ? t('worker.projectDetail.readOnlyShort') : t('worker.projectDetail.messagePlaceholder')}
              placeholderTextColor={theme.colors.disabledText}
              multiline
              editable={!isDisabled}
            />
            <TouchableOpacity onPress={handleSendMessage} style={[styles.sendButton, isDisabled && styles.sendButtonDisabled]} disabled={isDisabled}>
              <Ionicons name="arrow-up" size={20} color="white" />
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
      <ImageCarouselModal
        visible={isModalVisible}
        images={modalImages}
        initialIndex={initialModalIndex}
        onClose={() => setModalVisible(false)}
      />
    </AnimatedScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.pageBackground,
  },
  pageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing(1.5),
    paddingHorizontal: theme.spacing(2),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
    backgroundColor: theme.colors.cardBackground,
  },
  backButton: {
    marginRight: theme.spacing(1),
    padding: theme.spacing(1),
  },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing(1) },
  colorIndicator: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  headerTextContainer: {
    flex: 1,
  },
  headerTitle: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
    flexShrink: 1,
  },
  headerAddressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  headerAddress: {
    color: theme.colors.bodyText,
    fontSize: theme.fontSizes.sm,
    flexShrink: 1,
  },
  headerSections: {
    paddingHorizontal: theme.spacing(2),
  },
  section: {
    marginTop: theme.spacing(3),
  },
  // Small section labels, the same as in the app's dialogs.
  sectionTitle: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginBottom: theme.spacing(1),
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  overviewCard: {
    padding: theme.spacing(2),
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  explanationText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    lineHeight: 22,
  },
  mutedText: { color: theme.colors.disabledText },
  projectImageList: {
    paddingVertical: theme.spacing(0.5),
  },
  projectImage: {
    width: 240,
    height: 160,
    borderRadius: theme.radius.lg,
    marginRight: theme.spacing(1.5),
    backgroundColor: theme.colors.cardBorder,
  },
  mapContainer: {
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    height: 200,
    overflow: 'hidden',
  },
  map: {
    width: '100%',
    height: 200,
  },
  // A white pill on the map, like the other outline buttons.
  mapOverlay: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.colors.cardBackground,
    paddingHorizontal: theme.spacing(1.5),
    paddingVertical: theme.spacing(0.75),
    borderRadius: theme.radius.pill,
    ...theme.shadow.soft,
  },
  mapOverlayText: {
    color: theme.colors.headingText,
    fontSize: theme.fontSizes.sm,
  },
  listContainer: {
    paddingHorizontal: theme.spacing(2),
    paddingBottom: theme.spacing(3),
  },
  // Chat bubbles
  messageWrapper: { marginVertical: 4, maxWidth: '82%' },
  myMessageWrapper: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  otherMessageWrapper: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  senderText: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginBottom: 4,
    marginLeft: 4,
  },
  messageBubble: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 18 },
  myBubble: { backgroundColor: theme.colors.primary, borderBottomRightRadius: 6 },
  otherBubble: {
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderBottomLeftRadius: 6,
  },
  timestampText: {
    color: theme.colors.disabledText,
    fontSize: theme.fontSizes.xs,
    marginTop: 4,
    marginHorizontal: 4,
  },
  myTimestamp: { textAlign: 'right' },
  messageText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  myMessageText: {
    fontSize: theme.fontSizes.md,
    color: 'white',
  },
  messageImage: {
    width: 220,
    height: 220,
    borderRadius: 12,
  },
  inputContainer: {
    paddingHorizontal: theme.spacing(2),
    paddingTop: theme.spacing(1.5),
    paddingBottom: Platform.OS === 'ios' ? theme.spacing(4) : theme.spacing(1.5),
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
    backgroundColor: theme.colors.cardBackground,
  },
  textInputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 100,
    backgroundColor: theme.colors.pageBackground,
    paddingHorizontal: theme.spacing(2),
    paddingVertical: 10,
    color: theme.colors.headingText,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendButtonDisabled: {
    backgroundColor: theme.colors.disabledText,
    opacity: 0.5,
  },
  inputDisabled: {
    opacity: 0.6,
  },
  // Soft rounded notice, like on the home screen.
  disabledBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.warningMuted,
    borderRadius: theme.radius.md,
    marginHorizontal: theme.spacing(2),
    marginTop: theme.spacing(1.5),
    paddingHorizontal: theme.spacing(1.5),
    paddingVertical: 10,
    gap: 8,
  },
  disabledBannerText: {
    fontSize: theme.fontSizes.sm,
    color: theme.statusColors.pendingText,
    flex: 1,
  },
  previewList: {
    marginBottom: theme.spacing(1),
  },
  previewImageContainer: {
    position: 'relative',
    marginRight: theme.spacing(1),
  },
  previewImage: {
    width: 60,
    height: 60,
    borderRadius: theme.radius.sm,
  },
  removeImageButton: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  emptyDiscussionText: {
    textAlign: 'center',
    color: theme.colors.disabledText,
    marginTop: theme.spacing(3),
    marginBottom: theme.spacing(3),
    fontSize: theme.fontSizes.md,
  },
});
