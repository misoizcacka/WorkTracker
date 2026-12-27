# iOS Native Module: Setup Checklist

Most of the setup lives in `frontend/app.config.js` (`ios.infoPlist`) and is applied by
`expo prebuild` / EAS. Check these points before a production build.

## 1. Background modes and BGTask identifier (in app.config.js)

- `UIBackgroundModes: ['location', 'fetch']`: continuous location updates in the background and
  the `BGAppRefreshTask` that flushes queued events about every 15 minutes.
- `BGTaskSchedulerPermittedIdentifiers: ['app.koordinate.location.refresh']`: without it
  `BGTaskScheduler.submit` fails and queued events only upload while the app runs.

## 2. Location usage descriptions (in app.config.js)

`NSLocationWhenInUseUsageDescription`, `NSLocationAlwaysAndWhenInUseUsageDescription` and
`NSLocationAlwaysUsageDescription`.

Session tracking works with "While Using" (started in the foreground, it continues in the
background with the blue location indicator). Region monitoring (site geofences) and automatic
check-in need "Always".

## 3. App Group (optional)

`TrackingStateStore`, `AutoCheckInStore` and `AutoCheckOutStore` use the UserDefaults suite
`group.app.koord.tracking`. Without the App Group capability they fall back to standard
UserDefaults, which also persists across process kills in the main app.

## 4. Where data is stored

| Data | Location |
|------|----------|
| Native location queue, auto check-ins/outs | `Library/Application Support/BackgroundLocation/native.db` (excluded from backup; never the App Group container or expo-sqlite's file) |
| Log files (`location_tracking.log`, `.log.1`) | `Library/Application Support/BackgroundLocation/` (excluded from backup, removed after about 7 days) |
| Device token and secret | Keychain, `AfterFirstUnlockThisDeviceOnly` |
| Tracking state, auto check-in/out settings | UserDefaults (App Group suite if available); no access token or device credentials |

Sent location events are deleted after 7 days. `signOutCleanup()` deletes all of the above.

## 5. Notifications

There is no persistent "tracking active" notification on iOS; the blue location indicator shows
that tracking runs. Local notifications are only posted for automatic check-in and check-out
(and when automatic check-in is switched off for a missing permission), which needs notification
permission.
