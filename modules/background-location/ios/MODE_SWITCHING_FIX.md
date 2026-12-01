# iOS Mode Switching Fix (Dec 3, 2026)

## Problem

After real-world testing on Dec 1, 2026, the iOS location service showed these bugs:

1. **Geofence ENTER didn't switch to PASSIVE mode**
   - Worker entered work site at 09:22, iOS geofence triggered correctly
   - But the service stayed in ACTIVE mode (60-second updates) for the entire 4.5-hour shift
   - Should have switched to PASSIVE mode (120-second updates) to save battery

2. **Process kills always resumed in ACTIVE mode**
   - iOS killed the process multiple times during the shift (normal iOS behavior)
   - Every resume went to ACTIVE mode, even though the worker was stationary at the work site
   - Should have checked inside/outside state and resumed in the correct mode

3. **Mode switching logic had an early-exit bug**
   - `switchToMode()` returned early if `currentMode == newMode`, skipping timer/config refresh
   - This meant legitimate mode changes (enter geofence while already in PASSIVE) were ignored

## Root Causes

### 1. Early exit in `switchToMode()`
```swift
private func switchToMode(_ newMode: TrackingMode) {
  if currentMode == newMode { return }  // 🔴 Exits too early
```
If the saved mode was already PASSIVE, calling `switchToMode(.passive)` did nothing, so the timer
and location configuration were never updated after a process kill.

### 2. `initialMode()` priority was backwards
```swift
private func initialMode() -> TrackingMode {
  if let saved = stateStore.savedTrackingMode {
    return saved  // 🔴 Trusted the saved mode over reality
  }
  let isInsideCurrent = currentAssignment()
    .flatMap { stateStore.insideState(for: $0.id) } ?? true  // 🔴 Defaulted to true
  return isInsideCurrent ? .passive : .active
}
```
It checked the saved mode first, then fell back to guessing based on `insideState`. If the saved
mode was ACTIVE from before the kill, it stayed ACTIVE even if the worker was inside a geofence.
The `?? true` default meant "unknown = assume inside = PASSIVE", which was wrong.

### 3. OS geofence delegate used deprecated `startLocationUpdates()`
The `handleRegionTransition()` function called the old `startLocationUpdates(active:)` helper
instead of the proper `switchToMode()`, so mode changes from OS geofence events didn't persist.

## Fixes

### 1. Allow forced refresh in `switchToMode()`
```swift
private func switchToMode(_ newMode: TrackingMode) {
  // Allow forced refresh even if already in that mode (e.g. resume from kill wants to reapply config)
  let forcedRefresh = (currentMode == nil)
  if currentMode == newMode && !forcedRefresh { return }
```
Now when resuming from a kill, `switchToMode()` will always reconfigure the timer and location
manager, even if the mode hasn't changed.

### 2. Fix `initialMode()` priority and default
```swift
private func initialMode() -> TrackingMode {
  // Prefer the inside/outside state over the saved mode
  if let assignment = currentAssignment(),
     let isInside = stateStore.insideState(for: assignment.id) {
    return isInside ? .passive : .active
  }
  
  // No inside/outside state: use the saved mode if we have one
  if let saved = stateStore.savedTrackingMode {
    return saved
  }
  
  // Complete unknown: start in ACTIVE so we don't miss movement
  return .active
}
```
Now it checks inside/outside state first (the ground truth), then falls back to the saved mode,
and defaults to ACTIVE if both are unknown (better to burn a bit more battery than miss an exit).

### 3. Use `switchToMode()` in OS geofence delegate
```swift
if assignment.id == stateStore.assignmentId {
  let newMode: TrackingMode = isInside ? .passive : .active
  switchToMode(newMode)
}
```
Replaced the deprecated `startLocationUpdates()` call with the proper mode switch.

## Expected Behavior After Fix

**Scenario:** Worker checks in at home, travels to work site, stays 4 hours, travels back
- 08:52 - Enters home geofence → **PASSIVE mode** (120s updates)
- 08:58 - Exits home geofence → **ACTIVE mode** (60s updates)
- 09:22 - Enters work geofence → **PASSIVE mode** (120s updates)
- 10:23 - iOS kills process (normal), resumes → **PASSIVE mode** (checks insideState)
- 13:50 - Exits work geofence → **ACTIVE mode** (60s updates)
- 14:35 - Enters home geofence → **PASSIVE mode** (120s updates)

**Battery impact:** PASSIVE mode uses ~50% less battery than ACTIVE (longer intervals, less GPS).
Before this fix, the worker's phone was running ACTIVE mode (60s GPS) for 4.5 hours while stationary.
After this fix, it will run PASSIVE mode (120s, coarse location) while on-site.

## Testing

1. Build and deploy a new iOS native build with this fix
2. Worker checks in, travels between two geofences, stays at the second one for 2+ hours
3. Force-kill the app while at the work site (swipe from recents)
4. Wait 5 minutes, open the app
5. Check the logs: should show "Mode switched: NONE → PASSIVE" (not ACTIVE)
6. Exit the work site: should show "Mode switched: PASSIVE → ACTIVE"

## See Also

- `EXIT_PENDING_STATE_IOS.md` - The 3-state system (PASSIVE → EXIT_PENDING → ACTIVE)
- Android implementation: `modules/background-location/android/.../BackgroundLocationService.kt`
