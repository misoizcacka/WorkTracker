import React, { useState, useEffect } from 'react';
import { View, StyleSheet, Platform, useWindowDimensions } from 'react-native';
import { Text } from '~/components/Themed';
import SubNavBar from '~/components/SubNavBar';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import moment from 'moment';

import AnimatedScreen from '~/components/AnimatedScreen';
import LocationReplayWorkerSelector from '~/app/(manager)/components/LocationReplayWorkerSelector';
import LocationReplayMapOnlyPanel from '~/app/(manager)/components/LocationReplayMapOnlyPanel';
import { theme } from '~/theme';

const LocationReplayPage = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= 900;
  const { worker_id, date } = useLocalSearchParams();

  const [selectedWorkerId, setSelectedWorkerId] = useState<string | undefined>(
    typeof worker_id === 'string' ? worker_id : undefined
  );
  const [selectedDate, setSelectedDate] = useState<Date>(
    typeof date === 'string' ? moment(date).toDate() : new Date()
  );

  useEffect(() => {
    // Update state if URL params change externally
    if (typeof worker_id === 'string' && worker_id !== selectedWorkerId) {
      setSelectedWorkerId(worker_id);
    }
    if (typeof date === 'string' && moment(date).toDate().getTime() !== selectedDate.getTime()) {
      setSelectedDate(moment(date).toDate());
    }
  }, [worker_id, date]);

  const handleSelectionChange = (newWorkerId: string | undefined, newDate: Date) => {
    setSelectedWorkerId(newWorkerId);
    setSelectedDate(newDate);

    // Update URL parameters to reflect the selection
    if (newWorkerId) {
        router.replace({
            pathname: `/location-replay`, // Keep on the same page
            params: { worker_id: newWorkerId, date: moment(newDate).format('YYYY-MM-DD') },
        });
    } else {
        // If no worker is selected, clear worker_id from URL
        router.replace({
            pathname: `/location-replay`,
            params: { date: moment(newDate).format('YYYY-MM-DD') },
        });
    }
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
        <Text style={styles.pageTitle} fontType="bold">{t('manager.locationReplay.title')}</Text>
        <Text style={styles.pageSubtitle}>{t('manager.locationReplay.subtitle')}</Text>
      </View>
      <View style={styles.mainContentCard}>
        <View style={[styles.mainLayout, !isLargeScreen && styles.mainLayoutStacked]}>
          <View style={[styles.panel, isLargeScreen ? styles.leftPanel : styles.topPanel]}>
            <LocationReplayWorkerSelector
              onSelectionChange={handleSelectionChange}
              initialDate={selectedDate}
              initialWorkerId={selectedWorkerId}
            />
          </View>
          <View style={[styles.panel, styles.rightPanel]}>
            <LocationReplayMapOnlyPanel workerId={selectedWorkerId} date={selectedDate} />
          </View>
        </View>
      </View>
      </AnimatedScreen>
    </View>
  );
};

const styles = StyleSheet.create({
  // Two separate cards on the gray page, like corrections.
  mainContentCard: {
    flex: 1,
    marginHorizontal: theme.spacing(2),
    marginBottom: theme.spacing(2),
  },
  mainLayout: {
    flex: 1,
    flexDirection: 'row',
    gap: theme.spacing(2),
  },
  mainLayoutStacked: {
    flexDirection: 'column',
  },
  panel: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    overflow: 'hidden',
  },
  leftPanel: { width: 280 },
  topPanel: { maxHeight: 300 },
  rightPanel: { flex: 1 },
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
});

export default LocationReplayPage;