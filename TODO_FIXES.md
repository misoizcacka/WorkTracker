# Open fixes and follow-ups

Last updated: 26 December 2026. Items are ordered by priority within each section.

## Done on 28 December 2026 (not yet ticked off below)

- On prod: migrations `20261228100000_location_access_controls` and `20261229100000_worker_session_guard_and_consent_insert`; functions `update-subscription-seats` and `cancel-subscription`; reset-password redirect URL and the password/email-changed emails. Backup of the replaced prod definitions: `supabase/prod_backup_before_20261229.json`.
- Workers can no longer change their own working time (guard trigger on `work_sessions`); consent records only for yourself.
- Corrections page shows the break-button total next to the entered break time.
- Sign-out sends queued data first, refuses while anything is unsent, then deletes everything on the phone (native `getUnsentCount` / `signOutCleanup`).
- iOS: manual check-in works with "While using"; "Always" only for automatic check-in.
- Native module fixes from the Android/iOS reviews (logs, local retention, threading, duplicate points, exit verification, battery). iOS is still uncompiled: the next EAS build is its first check.
- Legal texts: Privacy Policy, DPA and Terms (EN/DE) match the app; business-only clause; worker notice v4. Business-only confirmation in the signup line.

## Before the next app release (build 18)

- [ ] **Apply `20261228100000_location_access_controls.sql` to prod** before pushing the frontend that uses it (route replay switch, access log). It is on dev only.

- [ ] **Manager screens for breaks.** Show each session's breaks (start, end, total) on the manager daily details and replay. Flag "changed by worker" when `work_sessions.total_break_minutes` differs from the sum of `work_session_breaks`. The worker check-out dialog already says "your manager can see both values", so this must ship with the break button (or soften that text).
- [ ] **Live map: "On break".** Show workers with an open break as "On break" instead of their last position.
- [ ] **Workers can edit their own work sessions freely.** The RLS policy "Workers can update their own work sessions" allows any column, including `start_time`, `end_time` and `correction_minutes`. Limit workers to the fields the app needs (end time at check-out, break minutes, assignment) with a guard trigger like the one on `employees`.
- [ ] **Test on real phones (iOS and Android).** Break start/end, app closed during a break, app reopened, phone rebooted, leaving the site during a break, check-out during a break, manager ending the session during a break, offline break then sync. iOS native code has not been compiled yet (only Android); the EAS build is its first check.
- [ ] **Test sign-out cleanup.** Sign-out stops tracking and deletes sent location points; unsent points must upload after the same worker signs in again.
- [ ] **New store build** with: break button, phone-side location cleanup (7 days / sign-out), corrected iOS permission texts, worker notice v3, 6–8 character invite codes, 10-character passwords, info@ data-request address.
- [ ] **Raise invite code length to 8** after build 18 is live: set the secret `INVITE_CODE_LENGTH=8` on both Supabase projects and redeploy `create-worker-invite`.

## Legal documents (English and German)

- [ ] **Privacy Policy accuracy.** It lists "trust score, satellite count, payroll verification flags" (`privacy.tsx` line 85), but the app does not fill those columns. Describe what is really stored: accuracy class, trust % and fake-GPS flag in a note (Android); fake-GPS flag only (iOS); low-accuracy points dropped on the phone.
- [ ] **Data controller section:** full address, email, "no data protection officer appointed or required".
- [ ] **Legal basis table:** separate Koordinate's own processing (accounts, billing, security) from processing for the customer (work sessions, GPS, auto check-in). Employee GPS basis is set by the employer, not Koordinate's "legitimate interest". Mention § 26 BDSG only as an example (uncertain after CJEU C-34/21).
- [ ] **Location section:** manual check-in, auto check-in arrival detection, background recording (about every minute off site, every 2–5 minutes on site), break button pause, live map, replay with distance, retention. Write "the Service does not calculate performance scores" — do not promise "not used for performance evaluation".
- [ ] **Automated processing (Art. 22):** auto check-in/out set times automatically but managers can correct them; the fake-GPS flag is only a hint. No solely automated decisions with legal effect.
- [ ] **Retention:** distinguish raw GPS points (90 days) from derived records (hours per project). Use "pseudonymised" instead of "anonymised" unless records are really deleted. Six years is a default matching German tax rules and is configurable; Swedish accounting records need 7 years (Bokföringslagen). Mention phones keep sent points 7 days at most.
- [ ] **Rights:** replace "30 days" with "one month, extendable by two months for complex requests" (Art. 12(3) GDPR).
- [ ] **Full Art. 13/14 information:** whether data is required, data source (employer), the right to object. Most of it is already in DPA Annex A.
- [ ] **Swedish legal basis wording:** the Privacy Policy cites only German laws for keeping hour records; add Swedish rules (e.g. Arbetstidslagen).
- [ ] **Live map and replay in Privacy Policy and DPA Annex A**, the same way the worker notice v3 describes them.
- [ ] **Breaks in Privacy Policy and DPA**, matching the worker notice.
- [ ] **Per-provider transfer research:** for each sub-processor, the legal entity, country, DPF certification or SCCs, and support access from outside the EU. Then update the transfer text.
- [ ] **Security section:** only list what exists (encryption in transit and at rest, RLS between companies, roles, signed device uploads, owners and managers only see location points from work sessions, access log of route views kept 12 months).
- [ ] **Route replay setting and access log in Privacy Policy, DPA and worker notice.** Replay is now off by default per company; the owner turns it on. Route views and setting changes are logged (`audit_log`, 12 months). The worker notice v3 says managers "can replay your route"; change to "if your employer turns it on" in the next notice version.
- [ ] **Optional:** public sub-processor page (koordinate.app/subprocessors).
- [ ] **Lawyer review of Terms Section 11** (liability cap) when there is budget; align the EUR 25,000 cap with the insurance sum.

## Privacy and security in the app

- [x] **Google Maps iframe loads automatically.** Done: the project page and the location dialog now use `MapPreview` (OpenFreeMap tiles), so no Google iframe loads. `EmbedMapView.web.tsx` is no longer used. "Open in Maps" still opens Google Maps, but only when the manager clicks it.
- [ ] **Sick leave free text.** Done in the app: sick leave has no reason field, `create_time_off_group` drops any reason for sick leave, and the notes field says "do not enter diagnoses". Still open: a special-category data section in the Privacy Policy and DPA.
- [ ] **Fake consent records are possible.** The `consent_logs` insert policy lets anyone insert most consent types for any user. Restrict inserts to `user_id = auth.uid()` (check the signup flow first).
- [ ] **Replay: site visits by default.** Show arrived/left/time on site by default; open the full trail only on purpose, and log that view. Optional company setting for shorter trail retention (e.g. 30 days).
- [ ] **Forgotten check-out.** Recording continues on the way home until someone ends the session. Add a reminder, or end tracking after a set number of hours.
- [ ] **"Always" location is required even for manual check-in.** Technically needed for background tracking; decide whether to keep it.
- [ ] **German break-rule hint (optional).** At check-out, show a hint when breaks are below 30 min for more than 6 hours or 45 min for more than 9 hours (§ 4 ArbZG). Hint only, never a block.
- [ ] **CAPTCHA on owner signup (optional).** Cloudflare Turnstile (free). Add Cloudflare to the Privacy Policy and DPA when added.
- [ ] **Old migrations `99999…`** re-create `get_worker_daily_details` without the access guard. Production and dev are protected; a database rebuilt from scratch would not be.
- [ ] **Low-priority hardening from the security review:** generic error messages instead of raw ones in edge functions, CORS limited to the app origin, Stripe webhook event dedupe and ordering.

## Manual tasks (only you can do these)

- [ ] **Supabase dashboard (both projects):** turn on leaked password protection (paid plans).
- [ ] **Password reset on prod:** add `https://koordinate.app/auth/reset-password` to the prod Redirect URLs and turn on the "password changed" and "email changed" notification emails (done on dev 2026-12-28). Without the URL, prod reset links fall back to the site URL and the page never opens.
- [ ] **Require the current password for password changes** (Auth setting `security_update_password_require_current_password`). Today any logged-in session can change the password through the API; the account page only checks it in the browser. Turning it on needs `account.tsx` to send `current_password` with `updateUser`; test that reset links still work.
- [ ] **Vercel:** check `EXPO_PUBLIC_APP_STORE_URL` (should be `https://apps.apple.com/app/id6839290748`), then redeploy the web app so the new legal pages, links and fixes go live.
- [ ] **Stripe:** one test checkout on dev (Stripe Tax in test mode) and one real live purchase; check that prices have a tax behavior.
- [ ] **privacy@koordinate.app:** forward to your inbox until all workers have the build that uses info@.
- [ ] **Insurance:** IT liability plus cyber, covering worker claims, customers in Sweden, a move abroad, and claims after closing the business.
- [ ] **Existing customers:** email them about the Terms changes at least 14 days before they take effect (Terms Section 15).
- [ ] **Before moving abroad:** talk to a Steuerberater (exit tax) and plan data transfer safeguards for working from Serbia or the US.
- [ ] **Sales to Swedish customers:** mention the union negotiation requirement (MBL §§ 11–14) before they use the live map and replay.
- [ ] **Root repo:** create the separate remote repo for the Supabase code and commit the migrations and edge functions.
