const appDomain = process.env.EXPO_PUBLIC_APP_DOMAIN || 'koordinate.app';
const appStoreUrl = process.env.EXPO_PUBLIC_APP_STORE_URL || 'https://apps.apple.com/app/id6839290748';
const playStoreUrl = process.env.EXPO_PUBLIC_PLAY_STORE_URL || 'https://play.google.com/store/apps/details?id=app.koordinate';
const googleMapsKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_KEY || '';

module.exports = () => {
  return {
    expo: {
    name: 'Koordinate',
    slug: 'Koord',
    owner: 'misoizcacka',
    scheme: 'koordinate',
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/koordinateappicon.png',
    userInterfaceStyle: 'light',
    newArchEnabled: true,
    ios: {
      supportsTablet: false,
      infoPlist: {
        UIViewControllerBasedStatusBarAppearance: true,
        NSLocationWhenInUseUsageDescription: 'Koordinate uses your location to check you in at your work site and to record where you are during a work session, for your employer\'s working-time and payroll records.',
        NSLocationAlwaysAndWhenInUseUsageDescription: 'Koordinate records your location in the background only while you are checked in to a work session, until you check out. If you turn on automatic check-in, the app also notices when you arrive at a scheduled work site and reads your position once to check you in. Nothing else is recorded before you are checked in.',
        NSLocationAlwaysUsageDescription: 'Koordinate records your location in the background only while you are checked in to a work session, until you check out. If you turn on automatic check-in, the app also notices when you arrive at a scheduled work site and reads your position once to check you in. Nothing else is recorded before you are checked in.',
        UIBackgroundModes: ['location', 'fetch'],
        ITSAppUsesNonExemptEncryption: false,
        BGTaskSchedulerPermittedIdentifiers: ['app.koordinate.location.refresh'],
      },
      bundleIdentifier: 'app.koordinate',
      associatedDomains: [`applinks:${appDomain}`],
      privacyManifests: {
        NSPrivacyTracking: false,
        NSPrivacyAccessedAPITypes: [
          // UserDefaults: settings and tracking state of this app only.
          { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'] },
          // File size and dates of the app's own log files.
          { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1'] },
        ],
        NSPrivacyCollectedDataTypes: [
          'NSPrivacyCollectedDataTypePreciseLocation',
          'NSPrivacyCollectedDataTypeName',
          'NSPrivacyCollectedDataTypeEmailAddress',
          'NSPrivacyCollectedDataTypePhotosorVideos',
          'NSPrivacyCollectedDataTypeOtherUserContent',
        ].map((type) => ({
          NSPrivacyCollectedDataType: type,
          NSPrivacyCollectedDataTypeLinked: true,
          NSPrivacyCollectedDataTypeTracking: false,
          NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
        })),
      },
    },
    android: {
      adaptiveIcon: {
        foregroundImage: './assets/koordinateappicon.png',
        backgroundColor: '#f3f2f2',
      },
      softwareKeyboardLayoutMode: 'pan',
      predictiveBackGestureEnabled: false,
      permissions: [
        'android.permission.MODIFY_AUDIO_SETTINGS',
        'android.permission.ACCESS_COARSE_LOCATION',
        'android.permission.ACCESS_FINE_LOCATION',
        'android.permission.ACCESS_BACKGROUND_LOCATION',
      ],
      // Not used by the app (left over in the generated manifest). Play Console would ask you to
      // justify a media-playback foreground service. (SYSTEM_ALERT_WINDOW comes only from React
      // Native's debug manifest, so release builds don't have it.)
      blockedPermissions: [
        'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
      ],
      package: 'app.koordinate',
      intentFilters: [
        {
          action: 'VIEW',
          autoVerify: true,
          data: [{ scheme: 'https', host: appDomain, pathPrefix: '/join' }],
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ],
      config: {
        googleMaps: { apiKey: googleMapsKey },
      },
    },
    web: {
      favicon: './assets/favicon.png',
      bundler: 'metro',
    },
    plugins: [
      'expo-router',
      // Photos are picked from the library only. No camera, no microphone, no video.
      ['expo-image-picker', {
        photosPermission: 'Koordinate needs access to your photos so you can add pictures to projects, messages and your profile.',
        cameraPermission: false,
        microphonePermission: false,
      }],
      'expo-font',
      'expo-asset',
      '@react-native-community/datetimepicker',
      'expo-localization',
      'expo-secure-store',
      'expo-sharing',
      'expo-sqlite',
      'expo-status-bar',
      ['react-native-maps', { androidGoogleMapsApiKey: googleMapsKey || 'AIzaSyDE81zzchDXalQuGapH-E8tBBjnN9fT304' }],
      './plugins/with-background-location.js',
      './plugins/with-optional-hardware-features.js',
      // TODO(before App Store release): iOS 27 simulator workaround, see plugins/with-ios-scene-delegate.js and LAUNCH_TRACKER.md B5
      './plugins/with-ios-scene-delegate.js',
    ],
    extra: {
      router: {},
      eas: { projectId: 'f0925d88-bdef-40da-b492-7c0f4f18a55d' },
      appDomain,
      appStoreUrl,
      playStoreUrl,
    },
    },
  };
};


