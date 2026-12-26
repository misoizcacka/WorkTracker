import React, { useState, useContext, useEffect, useRef, useCallback } from 'react';
import { Modal, View, StyleSheet, TouchableOpacity, ScrollView, Animated, Platform, Dimensions, Easing, ActivityIndicator, Pressable } from 'react-native';
import { Image } from './SecureImage';
import { TextInput } from './Input';
import Slider from '@react-native-community/slider';
import { ProjectsContext, ProjectsContextType, Project } from '../context/ProjectsContext';
import { Button } from './Button';
import { theme } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import ThemedInput from './ThemedInput';
import { debounce, fetchGeoapifySuggestions, GeoapifyFeature } from '~/utils/geocoding';
import * as ImagePicker from 'expo-image-picker';
import { MediaType } from 'expo-image-picker';
import { MapPreview } from './MapPreview';
import Toast from 'react-native-toast-message';
import { Text } from './Themed';
import { useTranslation } from 'react-i18next';

interface CreateProjectModalProps {
  visible: boolean;
  onClose: () => void;
  mode?: 'create' | 'edit';
  project?: Project | null;
}

const PREDEFINED_COLORS = ['#FF6347', '#4682B4', '#32CD32', '#DAA520', '#6A5ACD', '#FF69B4', '#FFD700', '#ADFF2F', '#87CEEB', '#FF69B4'];
const MAX_MODAL_WIDTH = 500;
const MOBILE_MAX_WIDTH = 420;

export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({ visible, onClose, mode = 'create', project = null }) => {
  const { width } = Dimensions.get('window');
  const isMobile = width < MOBILE_MAX_WIDTH;
  const { t } = useTranslation();

  const { createProject, updateProject, isLoading, error: contextError } = useContext(ProjectsContext) as ProjectsContextType;

  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [addressSearchTerm, setAddressSearchTerm] = useState('');
  const [explanation, setExplanation] = useState('');
  const [status, setStatus] = useState<'active' | 'closed'>('active');
  const [formError, setFormError] = useState('');
  const [locationMode, setLocationMode] = useState<'address' | 'coordinates'>('address');
  const [coordLat, setCoordLat] = useState('');
  const [coordLng, setCoordLng] = useState('');
  const [checkInRadius, setCheckInRadius] = useState(150);

  const [suggestions, setSuggestions] = useState<GeoapifyFeature[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedAddressLocation, setSelectedAddressLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [selectedImages, setSelectedImages] = useState<ImagePicker.ImagePickerAsset[]>([]);

  const addressInputRef = useRef<TextInput>(null);
  const modalAnimatedValue = useRef(new Animated.Value(0)).current;

  const isEditMode = mode === 'edit' && !!project;

  useEffect(() => {
    if (visible && isEditMode && project) {
      setName(project.name);
      setAddress(project.address);
      setAddressSearchTerm(project.address);
      setExplanation(project.explanation || '');
      setStatus(project.status || 'active');
      setSelectedAddressLocation(project.location);
      setSelectedImages(project.photos.map((uri) => ({ uri } as ImagePicker.ImagePickerAsset)));
      setFormError('');
      setCoordLat(project.location?.latitude?.toString() ?? '');
      setCoordLng(project.location?.longitude?.toString() ?? '');
      setLocationMode('address');
      setCheckInRadius(project.check_in_radius ?? 150);
      return;
    }

    if (!visible) {
      setTimeout(() => {
        setName('');
        setAddress('');
        setAddressSearchTerm('');
        setExplanation('');
        setStatus('active');
        setSelectedAddressLocation(null);
        setSelectedImages([]);
        setFormError('');
        setLocationMode('address');
        setCoordLat('');
        setCoordLng('');
        setCheckInRadius(150);
      }, 300);
    }
  }, [visible, isEditMode, project]);

  useEffect(() => {
    Animated.timing(modalAnimatedValue, {
      toValue: visible ? 1 : 0,
      duration: visible ? 300 : 200,
      easing: visible ? Easing.out(Easing.ease) : Easing.in(Easing.ease),
      useNativeDriver: true,
    }).start();
  }, [visible, modalAnimatedValue]);

  const modalTranslateY = modalAnimatedValue.interpolate({
    inputRange: [0, 1],
    outputRange: [300, 0],
  });

  const modalOpacity = modalAnimatedValue.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });

  const debouncedSearch = useCallback(
    debounce(async (term: string) => {
      if (term.length < 3) {
        setSuggestions([]);
        setSuggestionsLoading(false);
        return;
      }
      setSuggestionsLoading(true);
      const result = await fetchGeoapifySuggestions(term);
      if ('error' in result) {
        setSuggestions([]);
        setFormError(result.error);
      } else {
        setSuggestions(result.features);
        setFormError('');
      }
      setSuggestionsLoading(false);
    }, 400),
    []
  );

  useEffect(() => {
    if (addressSearchTerm) {
      debouncedSearch(addressSearchTerm);
      setShowSuggestions(addressSearchTerm !== address);
    } else {
      setSuggestions([]);
      setSelectedAddressLocation(null);
      setAddress('');
    }
  }, [addressSearchTerm, debouncedSearch, address]);

  const handleSelectSuggestion = (feature: GeoapifyFeature) => {
    const { formatted, lat, lon } = feature.properties;
    setAddress(formatted);
    setSelectedAddressLocation({ latitude: lat, longitude: lon });
    setAddressSearchTerm(formatted);
    setShowSuggestions(false);
    setSuggestions([]);
    addressInputRef.current?.blur();
  };

  const handlePickImage = async () => {
    const remainingSlots = 10 - selectedImages.length;
    if (remainingSlots <= 0) {
      setFormError(t('manager.projectModal.maxPhotos'));
      return;
    }
    let result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      allowsMultipleSelection: true,
      quality: 1,
      selectionLimit: remainingSlots,
    });
    if (!result.canceled) {
      setSelectedImages(prev => [...prev, ...result.assets]);
    }
  };

  const handleRemoveImage = (uri: string) => {
    setSelectedImages(prev => prev.filter(image => image.uri !== uri));
  };

  const handleSubmit = async () => {
    if (!name.trim()) {
      setFormError(t('manager.projectModal.nameRequired'));
      return;
    }

    let resolvedLocation = selectedAddressLocation;
    let resolvedAddress = address.trim();

    if (locationMode === 'coordinates') {
      const lat = parseFloat(coordLat.trim());
      const lng = parseFloat(coordLng.trim());
      
      // Validate coordinates
      if (!coordLat.trim() || !coordLng.trim()) {
        setFormError(t('manager.projectModal.coordsRequired'));
        return;
      }
      
      if (isNaN(lat) || isNaN(lng)) {
        setFormError(t('manager.projectModal.coordsInvalid'));
        return;
      }
      
      if (lat < -90 || lat > 90) {
        setFormError(t('manager.projectModal.latitudeRange'));
        return;
      }
      
      if (lng < -180 || lng > 180) {
        setFormError(t('manager.projectModal.longitudeRange'));
        return;
      }
      
      resolvedLocation = { latitude: lat, longitude: lng };
      // Use coordinates as address label if no address text entered
      if (!resolvedAddress) {
        resolvedAddress = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
      }
    } else {
      if (!resolvedAddress || !resolvedLocation) {
        setFormError(t('manager.projectModal.addressRequired'));
        return;
      }
    }

    setFormError('');
    const projectColor = project?.color || PREDEFINED_COLORS[Math.floor(Math.random() * PREDEFINED_COLORS.length)];
    const savedProject = await (isEditMode && project ? updateProject(project.id, {
      name: name.trim(),
      address: resolvedAddress,
      explanation: explanation.trim(),
      status,
      color: projectColor,
      location: resolvedLocation!,
      photos: selectedImages.map(img => img.uri),
      check_in_radius: checkInRadius,
    }) : createProject({
      name: name.trim(),
      address: resolvedAddress,
      explanation: explanation.trim(),
      status,
      color: projectColor,
      location: resolvedLocation!,
      photos: selectedImages.map(img => img.uri),
      check_in_radius: checkInRadius,
    }));
    
    if (savedProject) {
      onClose();
    } else if (contextError) {
      // Show generic toast for backend errors (hide technical details like RLS violations)
      Toast.show({
        type: 'error',
        text1: isEditMode ? t('manager.projectModal.updateFailed') : t('manager.projectModal.createFailed'),
        text2: t('manager.projectModal.tryAgainLater'),
      });
    }
  };

  const coordsValid = locationMode === 'coordinates' &&
    coordLat.trim() !== '' && coordLng.trim() !== '' &&
    !isNaN(parseFloat(coordLat.trim())) && !isNaN(parseFloat(coordLng.trim())) &&
    parseFloat(coordLat.trim()) >= -90 && parseFloat(coordLat.trim()) <= 90 &&
    parseFloat(coordLng.trim()) >= -180 && parseFloat(coordLng.trim()) <= 180;
  const isCreateButtonDisabled = isLoading || !name.trim() ||
    (locationMode === 'address' ? (!address.trim() || !selectedAddressLocation) : !coordsValid);
  // Only show form validation errors inline, not backend errors
  const displayError = formError;

  const previewLocation = locationMode === 'address'
    ? selectedAddressLocation
    : coordsValid
      ? { latitude: parseFloat(coordLat.trim()), longitude: parseFloat(coordLng.trim()) }
      : null;

  return (
    <Modal
      animationType="none"
      transparent={true}
      visible={visible}
      onRequestClose={onClose}
    >
      <Animated.View style={[styles.overlay, { opacity: modalAnimatedValue }]}>
        <Animated.View style={[
          styles.modalCard,
          isMobile ? styles.modalViewMobile : styles.modalViewDesktop,
          { transform: [{ translateY: modalTranslateY }], opacity: modalOpacity }
        ]}>
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.title} fontType="bold">
                {isEditMode ? t('manager.projectModal.editTitle') : t('manager.projectModal.createTitle')}
              </Text>
              {isEditMode && project?.name ? <Text style={styles.subtitle} numberOfLines={1}>{project.name}</Text> : null}
            </View>
            <TouchableOpacity style={styles.closeButton} onPress={onClose}>
              <Ionicons name="close" size={24} color={theme.colors.bodyText} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scrollContainer}
            contentContainerStyle={styles.scrollContentContainer}
            keyboardShouldPersistTaps="handled"
          >
            {!!displayError && (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={16} color={theme.colors.errorText} />
                <Text style={styles.errorText}>{displayError}</Text>
              </View>
            )}

            <Text style={styles.sectionLabel} fontType="bold">{t('manager.projectModal.nameLabel')}</Text>
            <ThemedInput
              style={styles.input}
              radius={INNER_RADIUS}
              placeholder={t('manager.projectModal.namePlaceholder')}
              value={name}
              onChangeText={setName}
            />

            <Text style={styles.sectionLabel} fontType="bold">{t('manager.projectModal.locationLabel')}</Text>
            <View style={styles.segmented}>
              {(['address', 'coordinates'] as const).map(m => {
                const isActive = locationMode === m;
                return (
                  <Pressable
                    key={m}
                    style={(state: any) => [styles.segment, state.hovered && !isActive && styles.segmentHovered, isActive && styles.segmentActive]}
                    onPress={() => setLocationMode(m)}
                  >
                    <Ionicons
                      name={m === 'address' ? 'search-outline' : 'locate-outline'}
                      size={14}
                      color={isActive ? theme.colors.primary : theme.colors.bodyText}
                    />
                    <Text style={[styles.segmentText, isActive && styles.segmentTextActive]} fontType="medium">
                      {m === 'address' ? t('manager.projectModal.modeAddress') : t('manager.projectModal.modeCoordinates')}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {locationMode === 'address' ? (
              <View style={styles.addressInputContainer}>
                <ThemedInput
                  ref={addressInputRef}
                  style={[styles.input, styles.addressInput]}
                  radius={INNER_RADIUS}
                  placeholder={t('manager.projectModal.addressPlaceholder')}
                  value={addressSearchTerm}
                  onChangeText={(text) => {
                    setAddressSearchTerm(text);
                    if (text !== address) setSelectedAddressLocation(null);
                  }}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                />
                {selectedAddressLocation && (
                  <Ionicons name="checkmark-circle" size={20} color={theme.colors.success} style={styles.addressCheckmarkIcon} />
                )}
                {showSuggestions && suggestions.length > 0 && (
                  <Animated.View style={[styles.suggestionsDropdown, { opacity: modalOpacity }]}>
                    <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
                      {suggestions.map((feature, index) => (
                        <Pressable
                          key={feature.properties.formatted + index}
                          style={(state: any) => [
                            styles.suggestionItem,
                            index === suggestions.length - 1 && styles.suggestionItemLast,
                            state.hovered && styles.suggestionItemHovered,
                          ]}
                          onPress={() => handleSelectSuggestion(feature)}
                        >
                          <Ionicons name="location-outline" size={16} color={theme.colors.bodyText} />
                          <Text style={styles.suggestionText} numberOfLines={2}>{feature.properties.formatted}</Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                    {suggestionsLoading && (
                      <View style={styles.suggestionsLoadingOverlay}>
                        <ActivityIndicator size="small" color={theme.colors.primary} />
                      </View>
                    )}
                  </Animated.View>
                )}
              </View>
            ) : (
              <View style={styles.coordsRow}>
                <View style={styles.coordField}>
                  <Text style={styles.fieldLabel}>{t('manager.projectModal.latitude')}</Text>
                  <ThemedInput
                    style={styles.input}
                    radius={INNER_RADIUS}
                    placeholder={t('manager.projectModal.latitudePlaceholder')}
                    value={coordLat}
                    onChangeText={setCoordLat}
                    keyboardType="numbers-and-punctuation"
                  />
                </View>
                <View style={styles.coordField}>
                  <Text style={styles.fieldLabel}>{t('manager.projectModal.longitude')}</Text>
                  <ThemedInput
                    style={styles.input}
                    radius={INNER_RADIUS}
                    placeholder={t('manager.projectModal.longitudePlaceholder')}
                    value={coordLng}
                    onChangeText={setCoordLng}
                    keyboardType="numbers-and-punctuation"
                  />
                </View>
              </View>
            )}

            {previewLocation && (
              <View style={styles.mapPreview}>
                <MapPreview
                  latitude={previewLocation.latitude}
                  longitude={previewLocation.longitude}
                  radius={checkInRadius}
                  height={160}
                />
              </View>
            )}

            <View style={styles.radiusTitleRow}>
              <Text style={[styles.sectionLabel, styles.sectionLabelInline]} fontType="bold">{t('manager.projectModal.checkInRadius')}</Text>
              <View style={styles.radiusBadge}>
                <Text style={styles.radiusBadgeText} fontType="medium">{checkInRadius} m</Text>
              </View>
            </View>
            <Slider
              style={styles.slider}
              minimumValue={50}
              maximumValue={1000}
              step={25}
              value={checkInRadius}
              onValueChange={(v) => setCheckInRadius(Math.round(v))}
              minimumTrackTintColor={theme.colors.primary}
              maximumTrackTintColor={theme.colors.cardBorder}
              thumbTintColor={theme.colors.primary}
            />
            <View style={styles.radiusHints}>
              <Text style={styles.hint} fontType="regular">50 m</Text>
              <Text style={styles.hint} fontType="regular">1000 m</Text>
            </View>
            <Text style={styles.hint} fontType="regular">{t('manager.projectModal.checkInRadiusHint')}</Text>

            <Text style={styles.sectionLabel} fontType="bold">{t('manager.projectModal.descriptionLabel')}</Text>
            <ThemedInput
              style={[styles.input, styles.multilineInput]}
              radius={INNER_RADIUS}
              placeholder={t('manager.projectModal.descriptionPlaceholder')}
              value={explanation}
              onChangeText={setExplanation}
              multiline
            />

            {/* A new project is always active; closing only makes sense for an existing one. */}
            {isEditMode && (
              <>
                <Text style={styles.sectionLabel} fontType="bold">{t('manager.projectModal.status')}</Text>
                <View style={styles.segmented}>
                  {(['active', 'closed'] as const).map(s => {
                    const isActive = status === s;
                    return (
                      <Pressable
                        key={s}
                        style={(state: any) => [styles.segment, state.hovered && !isActive && styles.segmentHovered, isActive && styles.segmentActive]}
                        onPress={() => setStatus(s)}
                      >
                        <Text style={[styles.segmentText, isActive && styles.segmentTextActive]} fontType="medium">
                          {s === 'active' ? t('manager.projects.statusActive') : t('manager.projects.statusClosed')}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            )}

            <Text style={styles.sectionLabel} fontType="bold">{t('manager.projectModal.photosLabel')}</Text>
            <View style={styles.photoRow}>
              {selectedImages.map((image) => (
                <View key={image.uri} style={styles.photoThumb}>
                  <Image source={{ uri: image.uri }} style={styles.photoImage} />
                  <TouchableOpacity onPress={() => handleRemoveImage(image.uri)} style={styles.removePhotoButton} hitSlop={6}>
                    <Ionicons name="close" size={14} color="white" />
                  </TouchableOpacity>
                </View>
              ))}
              {selectedImages.length < 10 && (
                <Pressable
                  style={(state: any) => [styles.addPhoto, state.hovered && styles.addPhotoHovered]}
                  onPress={handlePickImage}
                >
                  <Ionicons name="add" size={22} color={theme.colors.bodyText} />
                </Pressable>
              )}
            </View>
            <Text style={styles.hint} fontType="regular">{t('manager.projectModal.photosHint')}</Text>
          </ScrollView>

          <View style={styles.footer}>
            <Button
              type="outline"
              title={t('common.cancel')}
              onPress={onClose}
              radius={INNER_RADIUS}
              style={styles.footerButton}
            />
            <Button
              onPress={handleSubmit}
              disabled={isCreateButtonDisabled}
              loading={isLoading}
              title={isEditMode ? t('manager.account.saveChanges') : t('manager.projects.createProject')}
              radius={INNER_RADIUS}
              style={styles.footerButtonPrimary}
            />
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
};

// Concentric corners: the dialog is radius.xl with spacing(3) padding, so inner elements get 40 - 24 = 16.
const INNER_RADIUS = theme.nestedRadius(theme.radius.xl, theme.spacing(3));

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  modalCard: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    overflow: 'hidden',
    maxHeight: '90%',
  },
  modalViewMobile: { width: '90%' },
  modalViewDesktop: { width: MAX_MODAL_WIDTH },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: theme.spacing(3),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  headerText: { flex: 1, marginRight: theme.spacing(2) },
  title: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText },
  subtitle: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText, marginTop: 2 },
  closeButton: {
    backgroundColor: theme.colors.pageBackground,
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollContainer: { flexGrow: 0 },
  scrollContentContainer: {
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
  sectionLabelInline: { paddingBottom: 0 },
  fieldLabel: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginBottom: 4 },
  hint: { fontSize: theme.fontSizes.xs, color: theme.colors.disabledText, lineHeight: 16, marginTop: 4 },
  input: {
    backgroundColor: theme.colors.pageBackground,
    borderColor: theme.colors.cardBorder,
  },
  multilineInput: {
    height: 96,
    textAlignVertical: 'top',
    paddingTop: theme.spacing(1.5),
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
    marginTop: theme.spacing(2),
    padding: theme.spacing(1.5),
    borderRadius: INNER_RADIUS,
    backgroundColor: theme.colors.errorBackground,
  },
  errorText: { flex: 1, color: theme.colors.errorText, fontSize: theme.fontSizes.sm },
  // Two options where one is chosen: white with an outline, chosen one primaryMuted.
  segmented: {
    flexDirection: 'row',
    padding: 3,
    gap: 2,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: INNER_RADIUS,
    marginBottom: theme.spacing(1.5),
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: theme.spacing(1),
    borderRadius: theme.nestedRadius(INNER_RADIUS, 3),
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  segmentHovered: { backgroundColor: theme.colors.pageBackground },
  segmentActive: { backgroundColor: theme.colors.primaryMuted },
  segmentText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  segmentTextActive: { color: theme.colors.primary },
  addressInputContainer: {
    width: '100%',
    position: 'relative',
    justifyContent: 'center',
    zIndex: 20,
  },
  addressInput: { paddingRight: theme.spacing(5) },
  addressCheckmarkIcon: {
    position: 'absolute',
    right: theme.spacing(1.5),
    zIndex: 1,
  },
  suggestionsDropdown: {
    position: 'absolute',
    top: '100%',
    marginTop: theme.spacing(0.5),
    width: '100%',
    maxHeight: 220,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: INNER_RADIUS,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    ...theme.shadow.soft,
    zIndex: 1000,
    overflow: 'hidden',
  },
  suggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
    paddingVertical: theme.spacing(1.5),
    paddingHorizontal: theme.spacing(2),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  suggestionItemLast: { borderBottomWidth: 0 },
  suggestionItemHovered: { backgroundColor: theme.colors.pageBackground },
  suggestionText: { flex: 1, fontSize: theme.fontSizes.sm, color: theme.colors.headingText },
  suggestionsLoadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.7)',
    zIndex: 1001,
  },
  coordsRow: {
    flexDirection: 'row',
    gap: theme.spacing(1.5),
  },
  coordField: { flex: 1 },
  mapPreview: {
    marginTop: theme.spacing(1.5),
    borderRadius: INNER_RADIUS,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  radiusTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: theme.spacing(2),
  },
  radiusBadge: {
    backgroundColor: theme.colors.primaryMuted,
    paddingHorizontal: theme.spacing(1.5),
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
  },
  radiusBadgeText: { color: theme.colors.primary, fontSize: theme.fontSizes.sm },
  slider: { width: '100%', height: 40 },
  radiusHints: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: -theme.spacing(1),
  },
  photoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing(1),
  },
  photoThumb: {
    width: 72,
    height: 72,
    borderRadius: INNER_RADIUS,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: theme.colors.pageBackground,
  },
  photoImage: { width: '100%', height: '100%', resizeMode: 'cover' },
  removePhotoButton: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPhoto: {
    width: 72,
    height: 72,
    borderRadius: INNER_RADIUS,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.borderColor,
    backgroundColor: theme.colors.cardBackground,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  addPhotoHovered: { backgroundColor: theme.colors.pageBackground },
  footer: {
    flexDirection: 'row',
    gap: theme.spacing(1.5),
    padding: theme.spacing(3),
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
  },
  footerButton: { flex: 1 },
  footerButtonPrimary: { flex: 2 },
});
