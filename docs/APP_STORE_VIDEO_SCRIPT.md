# Screen Recording Script for App Store Review

**Device:** iPhone running iOS 18 (or latest)  
**Duration:** 3–5 minutes  
**Format:** MP4 or MOV, 1080p or higher  
**Voice-over:** Optional but recommended (or on-screen text captions)

---

## Setup Before Recording

1. **Reset the app:** Delete it, reinstall, or clear all data so the recording shows a fresh first-run experience
2. **Set custom location:** In Xcode or on-device Settings → Developer → Set Location → Custom Location → Enter the demo project address (e.g., Apple Park)
3. **Prepare credentials:** Have the demo owner email/password and worker invite code ready
4. **Charge the phone:** Screen recording drains battery
5. **Turn off notifications** from other apps (Do Not Disturb)
6. **Portrait orientation** (don't rotate during recording)

---

## Recording: Part 1 – Worker Flow (2–3 minutes)

### Scene 1: Launch and Worker Login (30 sec)
- **Action:** Open the app (shows splash screen, then the worker join screen)
- **Narration/Caption:** "Koordinate is a time-tracking app for field workers. Workers join with a code from their manager—no password needed."
- **Action:** Tap "Continue with Code", enter the 6-character code, tap the button
- **Result:** Account created, redirected to the Home tab

### Scene 2: Location Permission (30 sec)
- **Action:** iOS shows "Allow Koordinate to use your location?" → Tap "While Using the App"
- **Action:** A second prompt appears: "Change to Always Allow" → Tap "Change to Always Allow"
- **Narration/Caption:** "Workers allow 'Always' location access so the app can track hours in the background while they work on-site."
- **Result:** Permission granted

### Scene 3: Check In (30 sec)
- **Action:** Tap the "Home" tab (if not already there)
- **Action:** Show today's assignment card (e.g., "Demo Project – Cupertino")
- **Action:** Tap "Check in"
- **Result:** "Checked in" screen shows, with the checkout button visible
- **Narration/Caption:** "The worker checks in at the job site. The app verifies the worker is within 1 km of the project location."

### Scene 4: Background Tracking Active (20 sec)
- **Action:** Lock the phone or press Home to send the app to the background
- **Action:** Show the status bar at the top—**the blue location indicator is visible** (or the pill on newer iOS)
- **Narration/Caption:** "While checked in, the app tracks location in the background. The blue indicator shows tracking is active. Workers keep the phone in their pocket while working."

### Scene 5: Hours Tab (20 sec)
- **Action:** Unlock, open the app again, tap the "Hours" tab
- **Action:** Show today's entry with start time, duration, and the project name
- **Narration/Caption:** "Workers can view their hours for the day and the week."

### Scene 6: Account & Data Deletion (20 sec)
- **Action:** Tap the "Account" tab
- **Action:** Scroll to "Your Data Rights" row, tap it
- **Action:** Shows the email link (privacy@koordinate.app) or opens the support page
- **Narration/Caption:** "Workers can request access, correction, or deletion of their data from their employer or from us."

### Scene 7: Check Out (20 sec)
- **Action:** Go back to the Home tab, tap "Check out"
- **Result:** Shows the checkout confirmation, then the "Check in" button returns
- **Narration/Caption:** "At the end of the shift, the worker checks out. Location tracking stops immediately."
- **Action:** Show the status bar again—**the blue location indicator is now gone**

---

## Recording: Part 2 – Owner/Manager Flow (1–2 minutes)

### Scene 8: Owner Login (20 sec)
- **Action:** From the login screen, tap "Log in" (not "Join with code")
- **Action:** Enter the demo owner email and password
- **Result:** Dashboard screen loads
- **Narration/Caption:** "Owners and managers log in with email and password. They can view live worker locations and generate reports."

### Scene 9: Live Map (30 sec)
- **Action:** Tap the "Map" tab (if separate) or show the map on the Dashboard
- **Action:** Zoom in to show the checked-in worker's location marker
- **Narration/Caption:** "The live map shows all checked-in workers. Employers can see who is on-site in real time."

### Scene 10: Hours Report (20 sec)
- **Action:** Tap the "Hours" or "Reports" tab
- **Action:** Show the report for today or this week, with the demo worker's entry
- **Narration/Caption:** "Reports show hours worked, project, and location history for payroll verification."

### Scene 11: Billing (Optional, 20 sec)
- **Action:** Tap "Account" or "Settings", then "Update billing information" (or similar)
- **Action:** Safari opens to the Stripe billing portal login
- **Narration/Caption:** "Subscriptions are managed on the website through Stripe. This is not an in-app purchase—it's a business service sold to companies."
- **Action:** Close Safari and return to the app

---

## Recording: Part 3 – Web Dashboard (Optional, 30 sec)

If you want to show the full web experience:
- **Action:** Open Safari, go to https://koordinate.app/login
- **Action:** Log in with the demo owner credentials
- **Action:** Show the dashboard: projects, live map, workers, hours
- **Narration/Caption:** "Owners can also manage everything from the web: projects, invitations, billing, and reports."

---

## Tips for a Good Recording

1. **Keep it smooth:** No pauses, no typos, no going back. Rehearse once before recording.
2. **Show the happy path:** Don't demonstrate error cases (wrong code, location denied, etc.)
3. **Narration or text:** Either speak over the video or add on-screen captions in iMovie/Final Cut/Premiere. Apple reviewers appreciate context.
4. **Length:** 3–4 minutes is ideal. Don't make it longer than 5 minutes.
5. **Quality:** 1080p minimum, 60 fps if possible (iOS screen recording is 60 fps by default)
6. **File size:** Keep it under 500 MB for easy upload to App Store Connect

---

## How to Record on iPhone

**Built-in screen recording:**
1. Settings → Control Center → Add "Screen Recording"
2. Open Control Center, long-press the record button, turn on Microphone (if you want narration)
3. Tap "Start Recording", wait 3 seconds, then start the script
4. When done, tap the red pill at the top or open Control Center and tap the record button again
5. The video saves to Photos

**Export:**
- AirDrop to Mac, or upload to iCloud and download
- If you need to trim or add captions, use iMovie (free on Mac)

---

## What Apple Wants to See

From their message, they specifically want:
- ✅ **Account registration, login, and account deletion flows** → Scenes 1, 6, 8
- ✅ **The typical user flow** → Scenes 1–7 (worker) and 8–10 (owner)
- ✅ **Paid content or features** → Scene 11 (billing portal, to show it's NOT in-app purchase)
- ✅ **Launching the app** → Scene 1 starts with launch

They also want to see it on a **physical device running the latest OS** (not simulator). The recording proves the app works in real-world conditions.
