# Automatic check-in (native)

Automatic check-in runs in native code so it works with the app closed, minimized, swiped away or
(iOS) force-quit. The app only feeds it the worker's upcoming sites and imports the result.

## Who owns which SQLite file

expo-sqlite ships its own SQLite library. Native code uses the system SQLite. Two SQLite libraries
must never open the same file in one process (closing one connection drops the other library's
POSIX locks, which can corrupt the database). So:

| File | Opened by | Contents |
|---|---|---|
| App file (expo-sqlite default dir, `SQLite/workhourstracker.db`) | JS only | `local_assignments`, `local_work_sessions`, JS `local_location_events`, `pending_auto_checkins` (JS mirror, see below) |
| Native file | native only | native `local_location_events` (tracking queue), `auto_checkins` |

Native file location:
- Android: `context.getDatabasePath("workhourstracker.db")` (= `databases/workhourstracker.db`), the file
  `LocationDbHelper.kt` already uses. **Never** `filesDir/SQLite/...`.
- iOS: `Library/Application Support/BackgroundLocation/native.db`. **Never** the App Group container or
  `Documents/SQLite` (that is expo-sqlite's file). Rows left in the old shared file are uploaded by
  the app's own sync, so there is nothing to migrate.

Every native connection sets a busy timeout of 5000 ms and writes use `BEGIN IMMEDIATE`.

## Native table `auto_checkins`

```sql
CREATE TABLE IF NOT EXISTS auto_checkins (
  id TEXT PRIMARY KEY NOT NULL,          -- work session id (lowercase uuid), generated on the phone
  payload TEXT NOT NULL,                 -- exact JSON text that is signed and sent
  worker_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  assignment_id TEXT NOT NULL,
  site_key TEXT NOT NULL,
  local_date TEXT NOT NULL,              -- yyyy-MM-dd, phone's local day
  start_time TEXT NOT NULL,              -- ISO-8601 UTC with millis, e.g. 2026-12-04T07:02:03.123Z
  assigned_date TEXT NOT NULL,
  sort_key TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  ref_type TEXT NOT NULL,
  status INTEGER NOT NULL DEFAULT 0,     -- see statuses
  ended INTEGER NOT NULL DEFAULT 0,      -- 1 once native tracking for this session was stopped
  app_seen_status INTEGER,               -- last status the app acknowledged (NULL = never)
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

Statuses: `0` queued, `1` on the server (`created`), `2` refused by the server (permanent 4xx),
`3` already checked in today (`already_checked_in`), `4` an open session from an earlier day exists
(`open_session_earlier`), `5` cancelled by the app before upload.

Native never touches the app's `local_work_sessions`. Native never deletes `auto_checkins` rows.

## Arming (geofences / regions)

Config from JS (`startGeofenceMonitoring(configJson)`), JSON:

```json
{
  "workerId": "...", "companyId": "...",
  "supabaseUrl": "...", "supabaseKey": "...",
  "deviceToken": "...", "deviceSecret": "...",
  "sites": [{ "key": "project:<uuid>", "latitude": 52.1, "longitude": 13.1, "radius": 150, "name": "Site A" }],
  "assignments": [{ "id": "<uuid>", "siteKey": "project:<uuid>", "assignedDate": "2026-12-04",
                    "sortKey": "a0", "refId": "<uuid>", "refType": "project" }],
  "today": "2026-12-04",
  "sitesWithSessionToday": ["project:<uuid>"]
}
```

- `deviceToken` / `deviceSecret` are only transported: native stores them with `DeviceAuthenticator`
  (Android EncryptedSharedPreferences, iOS Keychain) and saves the config **without** them
  (empty strings). They must never be written to SharedPreferences / UserDefaults.
- `sitesWithSessionToday` is only valid when `today` equals the phone's current local date.
- One geofence / region per upcoming site (assignments with `assignedDate >= today`, sorted by date,
  distinct sites, max 20). Request id / region identifier: `"auto:" + site.key`.
- Android: transition DWELL only, loitering delay 60 000 ms, `INITIAL_TRIGGER_DWELL`.
- iOS: `notifyOnEntry = true`, `notifyOnExit = false`, `requestState` in `didStartMonitoringFor`,
  handled only in `didDetermineState` with `.inside`.
- Not armed while a session is tracked. Session start removes them (existing code removes all
  geofences/regions). Session stop re-arms. Android: boot, app update, location provider turned
  back on re-arm. On app update / first arm, remove leftovers from the old passive-monitoring build
  (non-`auto:` geofences/regions while no session is tracked, and its stale prefs/defaults).

## Check-in flow (on arrival)

Android: the geofence receiver immediately calls `startForegroundService` on the existing
`PeriodicLocationTrackingService` with action `ACTION_AUTO_CHECKIN` and the triggering ids (geofence
events are an allowed exception for starting a foreground service from the background). The service
shows a foreground notification (`autoCheckInVerifying`, `{{name}}` = site name), runs the check
below in a coroutine, and then either becomes the session tracker (same service instance, same code
path as `geofence_data`, notification switches to "Working at …") or stops itself if no session is
tracked. That action returns `START_NOT_STICKY`. A null-intent restart without a tracked session
stops the service.

iOS: in `didDetermineState(.inside)` start a background task and run the check below.

The check (both platforms, serialized: one at a time):
1. Auto check-in enabled and config present; otherwise stop.
2. **Already checked in** → stop quietly. Checked in = a session is tracked natively, OR an
   `auto_checkins` row with `local_date = today`, `status IN (0,1)` and `ended = 0` exists.
3. Site skip: the site is in `sitesWithSessionToday` (when `today` matches), or any `auto_checkins`
   row exists for this `site_key` and `local_date = today` (any status) → stop quietly. This also
   stops a re-check-in after checking out on site, including into another assignment at the site.
4. Assignment: today's assignments at this site, by `sortKey`; take the first. None → stop.
5. Position: sample location updates at best accuracy for up to 60 s. Accept the first fix that is
   ≤ 2 min old, accuracy ≤ 100 m, not mock/simulated, and within `radius + min(accuracy, 50)` m of
   the site. No accepted fix within 60 s → stop (log it).
6. Check step 2 again (the worker may have tapped Check In meanwhile).
7. Insert the `auto_checkins` row (status 0) with `start_time` = now (confirmation time). Payload JSON:
   `{id, worker_id, company_id, assignment_id, start_time, local_date, latitude, longitude, accuracy}`.
8. Start session tracking for this session (all of today's assignments as geofences, chosen one
   `"active"`, others `"pending"`, location name = site name).
9. Notification `autoCheckedInTitle` / `autoCheckedInBody` (`{{name}}`, `{{time}}` = local short time).
10. Emit event `onAutoCheckIn` `{ sessionId, status: "checked_in" }`.
11. Try the upload now; on a retryable result schedule a background upload.

When native session tracking stops (`stop()`), set `ended = 1` for the row whose id is the tracked
session id.

Used sites (`used_sites`, per local day). A site counts as used today, so step 3 skips it, when:
- session tracking starts for an assignment at that site;
- the worker arrives at one of today's sites during a session (every `enter_geofence` event;
  one session covers the whole day, e.g. checked in at B, then drove to A);
- tracking stops (check-out of any kind) while tracking saw the worker inside that site, or the
  last known position (≤ 10 min old, accuracy ≤ 100 m, not mock) is within `radius + min(accuracy, 50)`
  of it. Recorded before auto check-in is armed again.

## Upload

`POST {supabaseUrl}/rest/v1/rpc/start_work_session_from_device` with body
`{"p_payload": <payload text>, "p_device_token": <token>, "p_hmac": <hex HMAC-SHA256(payload, secret)>}`
(same signing as `insert_location_event`). The response body on HTTP 2xx is a JSON string:

| Body | New status | Action |
|---|---|---|
| `"created"` | 1 | none |
| `"already_checked_in"` | 3 | none (the worker is checked in another way; keep tracking) |
| `"duplicate"` | 3 | the time is already covered by another session: stop tracking if it's this session |
| `"open_session_earlier"` | 4 | if tracking this session: stop tracking; notify `autoCheckInOpenSessionTitle/Body` |
| HTTP 400/409/422 | 2 | if tracking this session: stop tracking; notify `autoCheckInFailedTitle/Body` (`{{name}}`) unless already ended |
| other / network | stays 0 | retry later |

Emit `onAutoCheckIn` with the new status (`synced`, `already_checked_in`, `open_session_earlier`,
`rejected`). Uploads are serialized; a second caller waits instead of returning early.

Retries without the app:
- Android: unique WorkManager `OneTimeWorkRequest` ("auto_checkin_upload", `ExistingWorkPolicy.KEEP`,
  `NetworkType.CONNECTED`, exponential backoff 1 min) enqueued after every insert and every retryable
  result. The worker calls `SupabaseService.flushPendingEvents()` (which uploads auto check-ins first).
  Network calls made from the receiver/service use an OkHttp `callTimeout` of 20 s.
- iOS: the existing BGAppRefreshTask also flushes when queued auto check-ins exist (not only during
  a session). `IOSBackgroundLocationManager.start()` already flushes.
- `SupabaseService.flushPendingEvents()` uploads auto check-ins first on both platforms.

## Module API (both platforms)

- `startGeofenceMonitoring(configJson: String)`, `stopGeofenceMonitoring()`,
  `isGeofenceMonitoringActive(): Bool`, `setLocalizedStrings(stringsJson: String)` (existing).
- `getAutoCheckIns(): [Record]` — rows where `app_seen_status IS NULL OR app_seen_status != status`.
  Record: `{ id, status, workerId, companyId, assignmentId, siteKey, localDate, startTime,
  assignedDate, sortKey, refId, refType, ended }` (status/ended as numbers).
- `ackAutoCheckIns(json: String)` — JSON array `[{ "id": "...", "status": 1 }]`; sets
  `app_seen_status = status` for each id where `status` still matches.
- `cancelAutoCheckIn(id: String): Bool` — `status 0 → 5` only; returns whether it changed. Runs inside
  the upload lock so it can't race an upload. Returns false if it was already uploaded.
- Event `onAutoCheckIn` `{ sessionId: String, status: String }`.

## Localized strings (keys sent by the app)

`workingAt`, `sessionActive`, `trackingActive`, `autoCheckedInTitle`, `autoCheckedInBody`,
`autoCheckInFailedTitle`, `autoCheckInFailedBody`, `autoCheckInChannel`, `autoCheckInVerifying`,
`autoCheckInOpenSessionTitle`, `autoCheckInOpenSessionBody`, `autoCheckInDisabledTitle`,
`autoCheckInDisabledBody`. Templates use `{{name}}` and `{{time}}`.

## App side (JS)

The app imports `getAutoCheckIns()` at start, on `onAutoCheckIn`, on foreground and before its own
sync, mirrors each record into its `local_work_sessions` and `pending_auto_checkins (id, status)`,
then acks. Status 0 sessions are never uploaded by the app (the native upload runs the server
checks). Open sessions refused (2/4) or duplicated (3) are removed locally; ended ones refused with
2/4 are kept and uploaded by the app as normal sessions so worked hours aren't lost; 3 is removed.
If the worker checked in by hand while offline and an auto check-in is still queued, the app cancels
the auto one.

Check-out of a queued auto check-in: the app cancels the native upload (`cancelAutoCheckIn`), marks
its mirror `6` (app-only "taken over") and uploads the ended session itself as a normal session.
This loses the `auto` label but means the end time can never get stuck behind a native upload that
happens while the app is closed.

Other details:
- Diagnostics include `autoCheckInInProgress`; the app never stops native tracking while it's true.
- The Android geofence receiver runs the cheap checks (enabled, already checked in, site used,
  assignment today) before starting the service, so re-arming on a used site shows nothing.
- `stopGeofenceMonitoring()` only clears the enabled flag; the config (without credentials) stays so
  queued check-ins can still upload.
- Server: changing `start_time` with a user token relabels the session `manual`.

Known limitation: none for remote check-outs any more, see "Session state check" below.

## Permissions

Automatic check-in needs location all the time (Android: `ACCESS_FINE_LOCATION` and, API 29+,
`ACCESS_BACKGROUND_LOCATION`; iOS: `authorizedAlways`) **and** notifications (Android:
`NotificationManagerCompat.areNotificationsEnabled()` and, API 33+, `POST_NOTIFICATIONS`; iOS:
notification settings `authorized`, `provisional` or `ephemeral`). The consent text promises a
notification for every automatic check-in, so missing notifications count as missing permissions.

The app checks when the worker switches it on (asks for them, or opens settings) and every time it
refreshes the config (app start, foreground). Native code checks in `arm()`, before starting the
Android service, at the start of every check, and (iOS) in `locationManagerDidChangeAuthorization`.

When native finds a permission missing while auto check-in is enabled: `disableForPermissions(reason)`
with reason `"location"` or `"notifications"`:
- enabled = false; store `disabledReason` (its own key, kept until the app clears it);
- remove the auto geofences / regions;
- post notification `autoCheckInDisabledTitle` / `autoCheckInDisabledBody` if notifications still work;
- emit `onAutoCheckIn` `{ sessionId: "", status: "disabled_permissions" }`.

While `disabledReason` is set, `startGeofenceMonitoring(config)` saves the config but does **not**
enable auto check-in. Only the app clears the reason (`clearAutoCheckInDisabledReason()`), when the
worker switches auto check-in on again (with consent and the permission check).

Module: `getAutoCheckInDisabledReason(): String?` (null when none), `clearAutoCheckInDisabledReason()`.

The app, when it sees a reason or finds permissions missing itself: sets
`employees.auto_checkin_enabled = false` (retried later if offline), switches native off, shows a toast.

## Session state check (remote check-out)

While a session is tracked natively, ask the server every 15 minutes whether it is still open:
`get_work_session_state_from_device` (signed like the others), payload
`{ "session_id": ..., "worker_id": ..., "requested_at": <now, ISO UTC> }`, response a JSON string:

| Body | Action |
|---|---|
| `"open"`, `"missing"` | nothing (`missing` = not uploaded yet, e.g. an offline check-in) |
| `"ended"` | if the tracked session id is still the same: stop tracking exactly like `stop()` (which re-arms auto check-in), log it, emit `{ sessionId, status: "session_ended" }` |
| errors, no network | nothing; try again next time |

So offline nothing changes: tracking goes on until the phone gets an answer. A night shift is never
stopped, because the server says `open`.

- Android: unique `PeriodicWorkRequest` "session_state_check", every 15 min, `NetworkType.CONNECTED`,
  enqueued (KEEP) by `TrackingStarter.start`, cancelled by `TrackingStarter.stop`. URL/key from the
  tracking prefs, credentials from `DeviceAuthenticator`.
- iOS: throttled to once per 15 min (timestamp in the state store) from location-update processing
  while a session is tracked, and from the BGAppRefreshTask handler. URL/key from
  `stateStore.supabaseConfig`.

## Automatic check-out

A worker can switch it on separately from automatic check-in (`employees.auto_checkout_enabled`,
consent type `auto_checkout`). While native code tracks a session, it checks the worker out once
they have left the **last site of the day's assignment list** for 5 minutes. Leaving an earlier site
does nothing (the worker is driving to the next one). No break is recorded (0 minutes, or whatever
the session already has). It needs the same permissions as automatic check-in; the app checks them
and switches both off together when one is missing.

### Config from JS

`setAutoCheckOutConfig(configJson: String)`, called by the app whenever it refreshes auto check-in
(app start, foreground, after check-in/out, setting changed):

```json
{
  "enabled": true,
  "workerId": "...",
  "supabaseUrl": "...", "supabaseKey": "...",
  "deviceToken": "...", "deviceSecret": "...",
  "lastSites": [{ "assignedDate": "2026-12-10", "assignmentId": "<uuid>", "siteKey": "project:<uuid>",
                  "latitude": 48.2, "longitude": 16.3, "radius": 100, "name": "Site A" }]
}
```

or `{ "enabled": false }`. `lastSites` has at most one entry per day (today and the next 6 days);
a day whose last assignment has no location has no entry. Credentials are only transported, exactly
like the auto check-in config: store them with `DeviceAuthenticator`, save the config without them.
Disabling stops the evaluation and clears its state; queued check-outs still upload.

### Which site, which session

- When session tracking starts with a session id different from the last tracked one, store
  `sessionLocalDate` = the phone's local date (yyyy-MM-dd) and clear the check-out state. Resuming
  the same session id (app reopened, service restart, reboot) keeps both. This covers sessions the
  app starts (`start()`) and sessions auto check-in starts.
- Target = the `lastSites` entry whose `assignedDate == sessionLocalDate`. No entry → no automatic
  check-out for this session.
- Only when the config is enabled and its `workerId` is the tracked worker.

### Detecting "left the last site" (both platforms)

Run on **every** location fix the session tracker receives, before any throttling of uploads:

1. Usable fix: horizontal accuracy > 0 and ≤ 100 m, not mock/simulated, at most 2 min old.
   Otherwise ignore it.
2. `d` = distance from the fix to the target (same haversine as elsewhere).
3. `d ≤ radius` → inside: set `arrived = true`, clear any exit candidate.
4. `d > radius + min(accuracy, 50)` → clearly outside. Only if `arrived`: no candidate yet → start
   one with `leftAt` = this fix's time and `outsideFixes = 1`; otherwise `outsideFixes += 1`. Keep
   the latest outside fix (lat, lon, accuracy).
5. Anything in between: ignore (neither inside nor outside).
6. Confirm when `arrived`, a candidate exists, `outsideFixes ≥ 3` and `fixTime - leftAt ≥ 5 min`.

Never `arrived` (the worker didn't reach the last site) → never checked out automatically.
Persist `arrived`, the candidate and `sessionLocalDate` per session id, so a service restart or
app kill keeps them. Any other end of tracking (`stop()`, remote check-out, manual check-out)
clears them.

Fixes must keep coming while a candidate is open, also when the worker stands still just outside:
Android tracking is already in ACTIVE / EXIT_PENDING mode outside the geofences (1 min / 30 s).
iOS: while a candidate is open use best accuracy and no distance filter (throttle the evaluation to
one fix per 20 s), and restore the normal settings afterwards.

### On confirmation

1. Serialized with auto check-in work: check again that the same session id is still tracked and
   the config is still enabled.
2. Insert the `auto_checkouts` row (status 0). Payload JSON (exact text that is signed and sent):
   `{session_id, worker_id, assignment_id, end_time, latitude, longitude, accuracy}` with
   `end_time` = `leftAt` (ISO-8601 UTC with millis), `assignment_id` = the target's assignment,
   position = the latest outside fix.
3. Stop session tracking exactly like `stop()` (sets `ended = 1` on its `auto_checkins` row,
   re-arms auto check-in).
4. Notification `autoCheckedOutTitle` / `autoCheckedOutBody` (`{{name}}` = target name, `{{time}}`
   = local short time of `end_time`) on the auto check-in channel.
5. Emit `onAutoCheckIn` `{ sessionId, status: "checked_out" }`.
6. Try the upload now; on a retryable result schedule the background upload.

### Native table `auto_checkouts` (native file, next to `auto_checkins`)

```sql
CREATE TABLE IF NOT EXISTS auto_checkouts (
  session_id TEXT PRIMARY KEY NOT NULL,  -- lowercase uuid
  payload TEXT NOT NULL,
  worker_id TEXT NOT NULL,
  assignment_id TEXT NOT NULL,
  end_time TEXT NOT NULL,                -- ISO-8601 UTC with millis
  status INTEGER NOT NULL DEFAULT 0,     -- 0 queued, 1 ended on the server, 2 refused, 3 already ended
  app_seen_status INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

Native never deletes rows. A second confirmation for the same session id is ignored.

### Upload

`POST {supabaseUrl}/rest/v1/rpc/end_work_session_from_device`, body
`{"p_payload": <payload text>, "p_device_token": <token>, "p_hmac": <hex HMAC-SHA256(payload, secret)>}`.

| Body | New status | Action |
|---|---|---|
| `"ended"` | 1 | emit `checkout_synced` |
| `"already_ended"` | 3 | emit `checkout_already_ended` (checked out another way meanwhile) |
| `"missing"` | stays 0 | retry later: the session isn't on the server yet (offline check-in) |
| HTTP 400/409/422 | 2 | notify `autoCheckOutFailedTitle/Body` (`{{name}}`); emit `checkout_rejected` |
| other / network | stays 0 | retry later |

`SupabaseService.flushPendingEvents()` uploads auto check-ins first, then auto check-outs, then
location events. Uploads share the auto check-in upload lock. Retries without the app use the same
mechanism as auto check-ins (Android: the `auto_checkin_upload` WorkManager work, enqueued after the
insert and after every retryable result; iOS: the BGAppRefreshTask also flushes when queued
check-outs exist). URL/key come from the saved check-out config, credentials from
`DeviceAuthenticator`.

### Module API

- `setAutoCheckOutConfig(configJson: String)`.
- `getAutoCheckOuts(): [Record]` — rows where `app_seen_status IS NULL OR app_seen_status != status`.
  Record: `{ sessionId, status, workerId, assignmentId, endTime }` (status as a number).
- `ackAutoCheckOuts(json: String)` — `[{ "sessionId": "...", "status": 1 }]`; sets
  `app_seen_status = status` where `status` still matches.
- Diagnostics: `autoCheckOutPending: Bool` (a candidate is open).
- Localized strings: `autoCheckedOutTitle`, `autoCheckedOutBody`, `autoCheckOutFailedTitle`,
  `autoCheckOutFailedBody`.

### App side

The app imports `getAutoCheckOuts()` right after `getAutoCheckIns()` and mirrors each record into
`pending_auto_checkouts (id, end_time, status)`:
- 0 / 1: the local session gets the end time (its `synced` flag stays as it is: a synced session is
  ended on the server by native code; an unsynced one is uploaded ended by the app's sync). While
  a mirror row has status 0, the app treats that session as ended even if the server still says
  open.
- 2: if the local session still has that end time, it is reopened (the server kept it open), and
  the app tells the worker to check out by hand.
- 3: nothing; the next reload brings the server's state.

Server: `end_work_session_from_device` sets `check_out_method = 'auto'` together with the end
time. A user changing the end time relabels it `manual`. Corrections shows AUTO next to the end
time.

## Tests

- App side: `npm test` (Jest, `jest-expo` preset) in `frontend`.
  `src/utils/__tests__/autoCheckIn.test.ts` covers `importAutoCheckIns` for every status (including
  the app's check-out takeover, 6) and `refreshAutoCheckIn` (throttle, permission switch-off, the
  offline retry of the switch-off, cached sites, the sign-out/switch-off guard). The native module,
  the app database and Supabase are in-memory fakes there.
  `src/locales/__tests__/nativeNotifications.test.ts` checks every language keeps the `{{name}}` /
  `{{time}}` placeholders the native code fills in.
- Server side: `supabase/tests/run-tests.ps1` in the parent repo runs
  `supabase/tests/auto_checkin_device_rpcs.sql` against the dev project (never production). It
  covers `start_work_session_from_device`, `get_work_session_state_from_device` and the
  `check_in_method` trigger, all inside one transaction that is rolled back.
- Native code has no automated tests; test it on devices.
