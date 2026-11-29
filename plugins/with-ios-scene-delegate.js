const { withAppDelegate, withInfoPlist } = require('@expo/config-plugins');

// TODO(before App Store release): decide whether to keep this plugin. See LAUNCH_TRACKER.md, item B5.
//   - It exists so the app launches on the iOS 27 simulator / Xcode 27. The iOS 27 SDK aborts at
//     launch (SIGTRAP in ___UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption) for any app
//     that has not adopted the UIScene lifecycle. Expo SDK 57 / RN 0.86.3 templates do not adopt it.
//   - It changes app startup natively, so it ships in production builds too. Before submitting:
//     test the production/TestFlight build on a real iPhone (launch, deep link /join, cold start,
//     background location). If that fails, remove './plugins/with-ios-scene-delegate.js' from
//     app.config.js and use real devices or an EAS build (Xcode 26 image) instead of the simulator.
//   - REMOVE this plugin once Expo ships scene support in its template (later SDK 57 patch or SDK 58).
//     Upstream issue: https://github.com/expo/expo/issues/46664
//
// How it works: the app's own AppDelegate stops creating the window. Expo's ExpoAppSceneDelegate
// (shipped in the `expo` package) creates the window from the UIWindowScene and starts React Native.
// For that, AppDelegate must conform to ExpoReactNativeFactoryProvider, and Info.plist must declare
// a scene manifest pointing at our SceneDelegate subclass.

const MARKER = '// with-ios-scene-delegate';

const SCENE_DELEGATE = `
${MARKER}
// Window creation and React Native startup happen in ExpoAppSceneDelegate (iOS 27 requires UIScene).
class SceneDelegate: ExpoAppSceneDelegate {}
`;

const WINDOW_RE = /^[ \t]*window = UIWindow\(frame: UIScreen\.main\.bounds\)\r?\n/m;
const START_RN_RE = /^[ \t]*factory\.startReactNative\(\r?\n[\s\S]*?launchOptions: launchOptions\)\r?\n/m;
const CLASS_RE = /^class AppDelegate: ExpoAppDelegate \{/m;

const withSceneAppDelegate = (config) =>
  withAppDelegate(config, (cfg) => {
    let contents = cfg.modResults.contents;
    if (contents.includes(MARKER)) {
      return cfg;
    }

    for (const [re, what] of [
      [WINDOW_RE, 'window creation'],
      [START_RN_RE, 'startReactNative call'],
      [CLASS_RE, 'AppDelegate class declaration'],
    ]) {
      if (!re.test(contents)) {
        throw new Error(
          `with-ios-scene-delegate: AppDelegate.swift does not contain the expected ${what}; ` +
            'the Expo template changed. Check whether Expo now supports UIScene and remove this plugin.'
        );
      }
    }

    contents = contents
      .replace(WINDOW_RE, '')
      .replace(START_RN_RE, '')
      .replace(CLASS_RE, 'class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {');

    cfg.modResults.contents = contents + SCENE_DELEGATE;
    return cfg;
  });

const withSceneManifest = (config) =>
  withInfoPlist(config, (cfg) => {
    cfg.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: 'Default Configuration',
            UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
          },
        ],
      },
    };
    return cfg;
  });

module.exports = (config) => withSceneManifest(withSceneAppDelegate(config));
