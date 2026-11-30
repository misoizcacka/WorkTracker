# Koordinate launch tracker

Status: ✅ done · 🟡 in progress · ⬜ to do · 👤 needs you (outside the code)

"Verified" says how the change was checked. Nothing below has been tested on a phone yet.
Android = `gradlew :background-location:compileDebugKotlin`. JS = `npx tsc --noEmit`.
iOS Swift can't be compiled on the dev Windows machine, so iOS changes are unverified until an Xcode build.

---

## 1. Blocks any launch

| # | Item | Status | Notes |
|---|------|--------|-------|
| B1 | Build both apps and field-test on real phones | 👤 | Xcode build for iOS. Test: check in on site, stay indoors, leave, reboot the phone, swipe the app away, location off and on, offline for a while, manager ends a shift while the app is closed. |
| B2 | Google Play background-location declaration and video | ✅ | Done by you. Play closed alpha running, production release next. |
| B3 | Privacy labels (App Store) and Data safety form (Play) | 👤 | Must match what the app collects (location, name, email, device ID). |
| B4 | In-app account deletion | ⏸️ | **Deferred past the first launch (your decision).** Today only a "Your Data Rights" `mailto:` row exists on the worker account screen. Apple guideline 5.1.1(v) says an app with account creation must let people start deletion in the app and should not require sending an email. Managers link out to the web for signup, and workers' accounts are created by `accept-worker-invite`; both count under Apple's FAQ. Risk: App Review may reject the iOS build. If so, build: worker "Request account deletion" button (request goes to the manager), manager "Delete account" option, and a deletion-requests table. Overlaps with G4. Mention in the review notes that accounts are provisioned by the employer. |
| B5 | iOS 27 scene-lifecycle workaround (`plugins/with-ios-scene-delegate.js`) | 🟡 | Added so the app launches on the iOS 27 simulator (Xcode 27 aborts apps without UIScene). It changes native startup and also ships in production builds. **Before App Store submission:** test the production/TestFlight build on a real iPhone (launch, `/join` deep link, cold start, background location). If anything breaks, remove the plugin line in `app.config.js`. Remove it for good once Expo ships scene support (later SDK 57 patch or SDK 58, upstream expo/expo#46664). |

---

## 2. Tracking module

### Done

| Item | Commit | Verified |
|------|--------|----------|
| Failed uploads are retried instead of deleted; permanent rejects kept locally (`synced = 2`) | 2ddb1b3 | Android, iOS by reading |
| iOS Keychain readable while the phone is locked; credentials kept until the queue is empty | 2ddb1b3 | iOS by reading |
| Server: no HMAC/token in errors, 30-day age window (applied to dev and prod) | root 9610701 | applied with `supabase db push` |
| First mode switch actually starts location updates (both platforms) | 3e9f471 | Android, iOS by reading |
| iOS resumes in the saved mode after a relaunch; CoreLocation set up on the main thread | 3e9f471 | iOS by reading |
| Stale native tracking is stopped when the server confirms no active shift | d21e4d3, fe5efbd | JS |
| New check-in never inherits the previous session's state (work session ID passed to native) | dc66714 | Android, JS, iOS by reading |
| Check-in race in the stale-tracking stop closed | dc66714 | JS |
| iOS: GPS (≤ 50 m) required to cancel EXIT_PENDING; OS exits verified with a fresh fix | 6586a31 | iOS by reading |
| iOS: background task identifier fixed, safe to register twice | 6586a31 | iOS by reading |
| Android: inside/outside state survives restarts; mode follows confirmed state; stale flags cleared | cc57925 | Android |
| Android: geofence receiver not exported; restart after app update; geofences re-registered when location comes back; `startForeground` guarded | 6fe4189 | Android |
| Android: battery prompt opens the optimization list (no restricted permission) | 6fe4189 | Android, JS |
| T1: EXIT_PENDING time limit. After 10 min without a GPS decision, back to PASSIVE (force-checks continue) | 680c9ff | Android, iOS by reading |
| T2: coordinates in log files rounded to 2 decimals (~1 km); Android logger made thread-safe | 680c9ff | Android, iOS by reading |
| T3: events stamped with the time of the reading (falls back to now if older than 1 h or ahead by over 1 min) | 680c9ff | Android, iOS by reading |
| T4: mock-location detection. Readings from a fake GPS app are tagged `[MOCK_LOCATION]` in the event notes (Android `isMock`, iOS `isSimulatedBySoftware`, Android check-in via expo-location `mocked`). Managers see a warning banner on the worker's daily details. Flag only, nothing is blocked. A rooted phone can hide the flag | 1d568cd | Android, JS, iOS by reading |
| T8: `exit_pending_tracking` events no longer stored (decision: they add rows and uploads but nothing uses them). The 30 s GPS checking that verifies an exit is unchanged | 1d568cd | Android, iOS by reading |
| G5: sub-processor list corrected. Supabase region fixed (Ireland, not Frankfurt), Resend, Geoapify, map providers and jsDelivr added, "no transfers outside the EEA" statement replaced. Expo/Apple/Google push are NOT used (no push token is ever created) so they are not listed | 881e271 | `tsc` |
| G10: flag images bundled in the app (8 PNGs, new `CountryFlag` component). The old package loaded every flag from `flagcdn.com`, so worker IP addresses went to a third party from the language picker. Package removed; no CDN references left in the web bundle. My earlier note about jsDelivr was wrong: those URLs in `countries.ts` were never used and are deleted | 3557c63 | `tsc`, web bundle scan |
| G11: provider details checked against their own DPAs and corrected in the privacy policy and DPA. Vercel Inc. (SCCs), Stripe Payments Europe + Stripe, Inc. (Data Privacy Framework + SCCs), Resend (processing mainly in the USA, SCCs), Supabase Pte. Ltd. (EU Ireland), Geoapify (EU) | 3557c63 | provider DPA pages |

### Before public launch

| # | Item | Status | Effort | Notes |
|---|------|--------|--------|-------|
| T5 | Tell the worker when tracking degrades | ⬜ | M | Location off, permission reduced to "While using", approximate location. |
| T6 | Battery: overlapping wake-ups (Android), 1 Hz GPS with no distance filter (iOS) | ⬜ | M–L | Needs device measurements before and after. |
| T7 | Native background retry of the upload queue | ⬜ | M | Today the queue uploads when the app opens or at transitions. |
| T9 | Android receiver and service apply different exit rules | ⬜ | M | One shared rule set. |

---

## 3. GDPR and legal

| # | Item | Status | Effort | Notes |
|---|------|--------|--------|-------|
| G1 | German versions of Privacy, Terms, DPA, Impressum | 🟡 | M | **German drafts are in, waiting for lawyer review (G7).** `Impressum`, privacy policy, terms and DPA (with the model worker notice, Annex A) in `src/components/legal/*De.tsx`, shown when the app language is German (`i18n.language` starts with `de`), dated 30 November 2026. The English pages are the base; I also changed them so both match. **Changes to the English text that need the lawyer:** terms section 10 is no longer "as is" (German courts treat that as invalid for a service you pay for) and section 11 now keeps liability for intent, gross negligence, injury to life, body or health and the Product Liability Act; new section "Language" says the German version prevails; the DPA no longer says "no personal data is transferred outside the EEA" (it contradicted the sub-processor table); the privacy policy map sentence was fixed. **Open questions for the lawyer:** the liability cap in section 11 for business customers; whether the German terms should be called AGB; the legal basis wording in Annex A; the DPA audit and sub-processor clauses; that the Impressum is complete. The other languages (fr, es, nl, pl, sv) have no legal pages and show the English version. |
| G2 | Rework the worker notice | 🟡 | M | Built. Migration applied to dev and prod (with `db push --include-all`, because the remotes have newer `9999...` migrations and a plain push refuses). Still needs a test on a phone. Notice names the employer, says "notice, not consent", lists purpose, data, retention, rights, processor role. Stored in `consent_logs` as `worker_tracking_notice` with `company_id`, `company_name`, version `worker-notice-v2-2026-12-01` (`src/services/workerNotice.ts`). The server is the source of truth; the device keeps a per-user, per-version copy so offline workers are not blocked, and a failed upload is retried on the next launch. Insert policy now requires the signed-in user and a company they belong to. Old `location_tracking` rows are left as they are. Everyone sees the new notice once. Text is for G7 lawyer review. Bump `WORKER_NOTICE_VERSION` to ask workers again. Open: the "90 days" retention claim needs G3 to verify the cleanup job really runs. |
| G3 | Deletion schedules for data without one | 🟡 | M | **Rules:** GPS 90 days (prod job verified). Hours 6 years after year end, then anonymise. Company data deleted when the owner asks (at the end of the paid period, or immediately) or 90 days after the subscription ends. Expired invites 30 days. **Deployed to prod on 30 Nov (migration, `delete-company`, `process-company-deletions`; `CRON_SECRET` and `COMPANY_DELETION_ENABLED` are NOT set there, so the daily job rejects every call and the UI flag is off).** **Built and tested on dev (migration `20261202100000`, functions `delete-company` and `process-company-deletions`, owner-only "Danger zone" card in `(manager)/account.tsx`, owner link on the lock screen, `DeleteCompanyModal`, 7 languages):** 18 unit tests on the decision logic (`_shared/companyDeletionLogic.test.ts`) and an end-to-end test on dev (wrong role, wrong name, wrong password, owner cannot set the date through the API, delete now removes company, employees, projects, photos, messages, files in 3 buckets and logins, daily job is a dry run by default, skips when Stripe cannot confirm, leaves not-due and never-paid companies alone, cancel works). **Immediate deletion is not offered for a paid-up company** (no link in the modal, and the server rejects it with USE_END_OF_PERIOD); it exists only for companies with no subscription, an ended one, or one that is not paid up (the lock screen). **Safety:** Stripe is asked live before every deletion and anything not clearly ended is skipped; the job needs `COMPANY_DELETION_ENABLED=true` (off) and the `x-cron-secret`; max 3 per run; `company_deletion_log` keeps ids and counts only. **NOT tested:** the Stripe calls that change a subscription (cancel at period end, cancel now, undo), because no Stripe test subscription was available. Test on dev with a Stripe test-mode subscription before prod. **UI is behind a flag:** `EXPO_PUBLIC_ENABLE_COMPANY_DELETION=true` (see `src/utils/featureFlags.ts`; local value in the uncommitted `.env.local`). Off by default, so pushing to `main` does not show the button on prod before the prod backend exists. Turn it on in Vercel and the app build only after step (1) below. **Not done yet:** (1) test the Stripe paths on dev with a test-mode subscription, then set `EXPO_PUBLIC_ENABLE_COMPANY_DELETION=true` for prod web and app builds; (2) schedule the daily job (pg_cron plus `CRON_SECRET`, run it in dry-run mode for a few weeks and read `company_deletion_log` first); (3) reminder and confirmation emails; (4) anonymise-hours job (first records reach 6 years in 2032); (5) never-paid companies are not auto-deleted, decide a rule; (6) public photo buckets (new item S8). |
| G4 | Data export and deletion tools | ⬜ | L | Promised in the privacy policy. Covers B4. |
| G5 | Full sub-processor list in the privacy policy | ✅ | – | Done in 881e271, see the tracking table above. Follow-ups G9 to G11. |
| G9 | Web map tiles: attribution missing, and an unnamed middleman | ✅ | - | Done. (1) Removed `attributionControl={false}` from the three web maps, so the OpenFreeMap / OpenMapTiles / OpenStreetMap credit shows. It is open on load and folds into an "i" button after the first drag on maps under 640 px wide. (2) Style URL switched to `https://tiles.openfreemap.org/styles/bright` in the three web maps. DPA row and privacy section 6 now name OpenFreeMap (Hyperknot Software Kft., Hungary). Remaining for you: none. |
| G10 | Flag images loaded from a CDN | ✅ | – | Done in 3557c63, see the tracking table above. |
| G11 | Verify provider details | 👤 | S | Done from the providers' own DPA pages. Still needs you: (a) **Vercel plan.** Vercel's DPA covers Pro and Enterprise plans only, check yours (as far as I know the free Hobby plan is also limited to non-commercial use). (b) **Resend.** I could not confirm Resend is configured for production; check Supabase dashboard > Authentication > SMTP on the prod project. (c) Google/Apple map locations are listed as "Global infrastructure" because I could not verify more. |
| G6 | Record of processing, security measures (TOMs), breach process | 🟡 | M | Drafts written in `docs/compliance/` in the root repo (no remote, local only): record of processing (controller and processor parts), security measures with known gaps, breach plan with templates and an incident log. Search for **[confirm]**, **[decide]** and **[set date]**: the owner has to fill these in (two-factor login, who has admin access, backup plan and retention, email provider, Vercel plan, contact retention). Lawyer review is G7. |
| G7 | Data-protection lawyer review | 👤 | – | DPA, Terms, privacy policy, works-council question (§87 BetrVG). |
| G8 | Impressum | ✅ | – | DDG/MStV references, ODR link removed, VAT ID, link in worker app. |

---

## 4. Security

| # | Item | Status | Notes |
|---|------|--------|-------|
| S1 | Google Maps API key | 👤 | The key ships inside the app no matter what, so the fix is to restrict it in Google Cloud Console: Android apps (package `app.koordinate` + signing SHA-1) and iOS apps (bundle `app.koordinate`), Maps SDK APIs only. A hard-coded fallback key is also in `app.config.js`. |
| S2 | Server `insert_location_event` doesn't check company/assignment, no `search_path` | ✅ | Migration `20261202210000_harden_location_event_rpcs.sql` (root repo `ea7e32f`). `insert_location_event` now also checks: worker exists and is not disabled, company in the payload is the worker's company, the assignment belongs to that worker and company, event type is known, latitude/longitude ranges, not more than a day in the future, notes at most 2000 characters, pinned `search_path`. `insert_location_events_from_app` now checks that the worker belongs to the caller's company and that the assignment belongs to that worker, and ignores out-of-range coordinates. **Applied and tested on dev (25 checks). Applied to prod on 30 Nov; both functions show the pinned `search_path` there.** It is the live upload path: a rejected event is dead-lettered by the phone, so watch the first phone uploads on prod (B1). Note: a worker whose assignment was moved to someone else while offline would now have those queued events rejected. |
| S3 | `.env` is committed to git | 👤 | Only `EXPO_PUBLIC_*` values (they end up in the app anyway), so not a leak today. Keep server secrets out of it; consider untracking it and keeping `.env.example`. |
| S4 | Geoapify API key in the app | 👤 | Restrict it to your domains/app IDs in the Geoapify dashboard. |
| S5 | **`create-worker-invite` is stale on both projects** | ✅ | Deployed `create-worker-invite` (version 7) to dev and prod on 25 Nov, including the seat-limit logic (pending invites, scheduled downgrade). Server and app now enforce the same limit. Not yet tested end to end with a real invite. |
| S6 | `create-worker-invite` counts disabled workers as used seats | ✅ | Added `.eq('status', 'active')` to the worker count; committed in the root repo as `52e9fe4` and deployed with S5. |
| S7 | Two functions exist on dev with no source in the repo | ⬜ | `send-invite-email` and `create-employee-from-invite` are deployed on dev only and the app never calls them. Recover the source into git or delete them from dev. Prod has `update-employee-email`; dev does not. |
| S8 | Project photos and message images are in public storage buckets | ⬜ | M | `project-images` and `project-message-images` are read with `getPublicUrl`, so anyone with a photo link can open it without logging in. The links are hard to guess but not protected, and construction photos can show workers and site layouts. Fix: make both buckets private, load photos with short-lived signed URLs, and migrate the stored URLs (`project_photos.url`, `project_messages.image_url`). Every screen that shows a photo needs updating. |
