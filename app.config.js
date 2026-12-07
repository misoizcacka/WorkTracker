const appDomain = process.env.EXPO_PUBLIC_APP_DOMAIN || 'koordinate.app';
const appStoreUrl = process.env.EXPO_PUBLIC_APP_STORE_URL || 'https://apps.apple.com/app/id0000000000';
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
        NSLocationWhenInUseUsageDescription: 'Koordinate verifies your work location during active job sessions to coordinate field service activities and ensure accurate payroll.',
        NSLocationAlwaysAndWhenInUseUsageDescription: 'Koordinate verifies your work location during active job sessions to coordinate field service activities and ensure accurate payroll. Location is only recorded when you are checked in to a work session.',
        NSLocationAlwaysUsageDescription: 'Koordinate verifies your work location during active job sessions to coordinate field service activities and ensure accurate payroll.',
        UIBackgroundModes: ['location', 'fetch'],
        ITSAppUsesNonExemptEncryption: false,
        BGTaskSchedulerPermittedIdentifiers: ['app.koordinate.location.refresh'],
      },
      bundleIdentifier: 'app.koordinate',
      associatedDomains: [`applinks:${appDomain}`],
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
      // The app only plays short beeps. No recording, so no microphone permission on either platform.
      ['expo-audio', { microphonePermission: false }],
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


