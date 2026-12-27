Pod::Spec.new do |s|
  s.name           = 'BackgroundLocation'
  s.version        = '1.0.0'
  s.summary        = 'Native work-session location tracking for Koordinate'
  s.description    = 'Expo module that records location during an active work session (not during breaks), ' \
                     'monitors site geofences and checks in and out automatically, and uploads queued events ' \
                     'with device-signed requests, also while the app is in the background.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = ['CoreLocation', 'Security']
  s.libraries = 'sqlite3'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
