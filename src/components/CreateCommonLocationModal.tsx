import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Modal, View, StyleSheet, TouchableOpacity, ScrollView, Animated, Platform, Dimensions, Easing, ActivityIndicator, Pressable } from 'react-native';
import { TextInput } from './Input';
import { addCommonLocation, updateCommonLocation } from '../services/commonLocations';
import { Button } from './Button';
import { theme } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import ThemedInput from './ThemedInput';
import { debounce, fetchGeoapifySuggestions, GeoapifyFeature } from '~/utils/geocoding';
// OpenFreeMap tiles, so the dialog does not load a Google Maps iframe.
import { MapPreview } from './MapPreview';
import { Text } from './Themed';
import { CommonLocation } from '~/types';
import { useTranslation } from 'react-i18next';

interface CreateCommonLocationModalProps {
  visible: boolean;
  onClose: () => void;
  onCreated: () => void;
  /** When set, the dialog edits this location instead of creating a new one. */
  location?: CommonLocation | null;
}

const MAX_MODAL_WIDTH = 500;
const MOBILE_MAX_WIDTH = 420;

export const CreateCommonLocationModal: React.FC<CreateCommonLocationModalProps> = ({ visible, onClose, onCreated, location = null }) => {
  const { width } = Dimensions.get('window');
  const isMobile = width < MOBILE_MAX_WIDTH;
  const { t } = useTranslation();
  const isEditMode = !!location;

  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [addressSearchTerm, setAddressSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [formError, setFormError] = useState('');
  // Same two ways to set a location as in the project dialog.
  const [locationMode, setLocationMode] = useState<'address' | 'coordinates'>('address');
  const [coordLat, setCoordLat] = useState('');
  const [coordLng, setCoordLng] = useState('');

  const [suggestions, setSuggestions] = useState<GeoapifyFeature[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedAddressLocation, setSelectedAddressLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);

  const addressInputRef = useRef<TextInput>(null);
  const modalAnimatedValue = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible && location) {
      setName(location.name);
      setAddress(location.address || '');
      setAddressSearchTerm(location.address || '');
      setSelectedAddressLocation(
        location.latitude != null && location.longitude != null
          ? { latitude: location.latitude, longitude: location.longitude }
          : null
      );
      setCoordLat(location.latitude?.toString() ?? '');
      setCoordLng(location.longitude?.toString() ?? '');
      // A location saved from coordinates has no real address, so reopen it in coordinates mode.
      const addressIsCoordinates = !!location.address && /^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(location.address.trim());
      setLocationMode(location.address && !addressIsCoordinates ? 'address' : 'coordinates');
      setFormError('');
      return;
    }
    if (!visible) {
      setTimeout(() => {
        setName('');
        setAddress('');
        setAddressSearchTerm('');
        setSelectedAddressLocation(null);
        setFormError('');
        setLocationMode('address');
        setCoordLat('');
        setCoordLng('');
      }, 300);
    }
  }, [visible, location]);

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

  const parsedLat = parseFloat(coordLat.trim().replace(',', '.'));
  const parsedLng = parseFloat(coordLng.trim().replace(',', '.'));
  const coordsValid = coordLat.trim() !== '' && coordLng.trim() !== '' &&
    !isNaN(parsedLat) && !isNaN(parsedLng) &&
    parsedLat >= -90 && parsedLat <= 90 && parsedLng >= -180 && parsedLng <= 180;

  const handleSave = async () => {
    if (!name.trim()) {
      setFormError(t('manager.commonLocationModal.requiredFields'));
      return;
    }

    let values: { name: string; address: string; latitude: number; longitude: number };
    if (locationMode === 'coordinates') {
      if (!coordLat.trim() || !coordLng.trim()) {
        setFormError(t('manager.projectModal.coordsRequired'));
        return;
      }
      if (isNaN(parsedLat) || isNaN(parsedLng)) {
        setFormError(t('manager.projectModal.coordsInvalid'));
        return;
      }
      if (parsedLat < -90 || parsedLat > 90) {
        setFormError(t('manager.projectModal.latitudeRange'));
        return;
      }
      if (parsedLng < -180 || parsedLng > 180) {
        setFormError(t('manager.projectModal.longitudeRange'));
        return;
      }
      // Same as projects: the coordinates double as the address label.
      values = {
        name: name.trim(),
        address: `${parsedLat.toFixed(6)}, ${parsedLng.toFixed(6)}`,
        latitude: parsedLat,
        longitude: parsedLng,
      };
    } else {
      if (!address.trim() || !selectedAddressLocation) {
        setFormError(t('manager.commonLocationModal.requiredFields'));
        return;
      }
      values = {
        name: name.trim(),
        address: address.trim(),
        latitude: selectedAddressLocation.latitude,
        longitude: selectedAddressLocation.longitude,
      };
    }

    setFormError('');
    setIsLoading(true);
    try {
      const saved = location
        ? await updateCommonLocation(location.id, values)
        : await addCommonLocation(values);
      if (saved) {
        onCreated();
        onClose();
      }
    } catch (err: any) {
      setFormError(err.message || (location ? t('manager.commonLocationModal.updateFailed') : t('manager.commonLocationModal.createFailed')));
    } finally {
      setIsLoading(false);
    }
  };

  const isSaveDisabled = isLoading || !name.trim() ||
    (locationMode === 'address' ? (!address.trim() || !selectedAddressLocation) : !coordsValid);
  const previewLocation = locationMode === 'address'
    ? selectedAddressLocation
    : coordsValid ? { latitude: parsedLat, longitude: parsedLng } : null;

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
                {isEditMode ? t('manager.commonLocationModal.editTitle') : t('manager.commonLocationModal.title')}
              </Text>
              {isEditMode && location?.name ? <Text style={styles.subtitle} numberOfLines={1}>{location.name}</Text> : null}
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
            {formError ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={16} color={theme.colors.errorText} />
                <Text style={styles.errorText}>{formError}</Text>
              </View>
            ) : null}

            <Text style={styles.sectionLabel} fontType="bold">{t('manager.commonLocationModal.nameLabel')}</Text>
            <ThemedInput
              style={styles.input}
              radius={INNER_RADIUS}
              placeholder={t('manager.commonLocationModal.namePlaceholder')}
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

            {locationMode === 'coordinates' ? (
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
            ) : (
            <View style={styles.addressInputContainer}>
              <ThemedInput
                ref={addressInputRef}
                style={[styles.input, styles.addressInput]}
                radius={INNER_RADIUS}
                placeholder={t('manager.commonLocationModal.addressPlaceholder')}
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
            )}

            {previewLocation && (
              <View style={styles.mapPreview}>
                <MapPreview
                  latitude={previewLocation.latitude}
                  longitude={previewLocation.longitude}
                  height={220}
                  cornerRadius={INNER_RADIUS}
                />
              </View>
            )}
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
              onPress={handleSave}
              disabled={isSaveDisabled}
              loading={isLoading}
              title={isEditMode ? t('manager.account.saveChanges') : t('manager.locations.addLocation')}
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
  input: {
    backgroundColor: theme.colors.pageBackground,
    borderColor: theme.colors.cardBorder,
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
  fieldLabel: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginBottom: 4 },
  // Two options where one is chosen: white with an outline, chosen one primaryMuted (same as the project dialog).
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
  coordsRow: { flexDirection: 'row', gap: theme.spacing(1.5) },
  coordField: { flex: 1 },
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
  mapPreview: { marginTop: theme.spacing(2) },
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
