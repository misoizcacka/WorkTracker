# Store submission sheet (tracker B3)

Answers for the App Store Connect privacy labels, the Google Play Data safety form, and the App Review notes.
Written from what the app really does (code and config checked on 1 Dec 2026). Check every answer against the
final build before you submit. Placeholders in [square brackets] are for you.

## 0. Do these before you submit

| # | What | Why |
|---|---|---|
| 1 | Build a new native app (the permission changes below only take effect in a new build) | |
| 2 | **Fix the dead "Forgot password" link** (tracker B6) or remove it from the login page | A reviewer will tap it. The screen `/(guest)/forgot-password` does not exist |
| 3 | Create a demo owner, a demo worker, and one demo project (see section 4) | Apple and Google both want working test access |
| 4 | Support URL: https://koordinate.app/support. Privacy Policy URL: https://koordinate.app/privacy | Both live. Support page exists in 7 languages |
| 5 | Replace the placeholder App Store link in `app.config.js` (`EXPO_PUBLIC_APP_STORE_URL`) once the app has an id | Placeholder today: id0000000000 |
| 6 | Decide on in-app account deletion (tracker B4, deferred). Apple guideline 5.1.1(v) | Biggest rejection risk, see section 3 |

**Permission clean-up already done in `app.config.js` (needs a new build):**
- Removed the microphone: `expo-audio` is set to no microphone permission, and `RECORD_AUDIO` is gone. The app only plays beeps.
- Photo library: added the plain-language purpose text. The camera permission is turned off, because the app only picks photos from the library.
- Removed the unused `expo-local-authentication` package (it would have needed a Face ID purpose string).
- The merged Android manifest now explicitly removes `CAMERA` and `RECORD_AUDIO`.
- Still declared on purpose: precise, coarse and background location, `MODIFY_AUDIO_SETTINGS` (beeps).

## 1. Apple: App Store Connect > App Privacy

**Do you or your third-party partners collect data from this app?** Yes.
**Does any data get used to track you?** No. (No advertising, no analytics SDK, no data broker, no cross-app tracking.)

| Data type (Apple's name) | Collected | Linked to the user | Used for tracking | Purpose |
|---|---|---|---|---|
| Contact Info: Name | Yes | Yes | No | App Functionality |
| Contact Info: Email Address | Yes | Yes | No | App Functionality |
| Contact Info: Phone Number (optional field) | Yes | Yes | No | App Functionality |
| Location: Precise Location | Yes | Yes | No | App Functionality |
| User Content: Photos or Videos (project photos, profile photo, all optional) | Yes | Yes | No | App Functionality |
| User Content: Other User Content (project chat messages) | Yes | Yes | No | App Functionality |
| Identifiers: User ID | Yes | Yes | No | App Functionality |
| Identifiers: Device ID (the device token used to sign check-ins) | Yes | Yes | No | App Functionality |

Everything else: **not collected**. That includes Financial Info (card data is handled only by Stripe in the browser
billing portal), Health, Contacts, Browsing History, Search History, Purchases, Usage Data, Diagnostics, Sensitive Info, Other Data.
Diagnostics: log files stay on the phone and are only shared if the user shares them.

Notes for the form:
- Precise location is collected in the background only while a worker is checked in to a shift.
- Supabase, Resend and Geoapify act as processors for us. Apple counts them as part of "your app", so they do not change the answers above.
- Google Maps (Android) and Apple Maps (iOS) are shown with the platform SDKs. Worker location events are not sent to them.

**Other App Store Connect fields**
- Age rating: 4+ (answer "None" to every content question). Not made for kids.
- Export compliance: `ITSAppUsesNonExemptEncryption = false` is already set (only standard HTTPS).
- Category: Business (or Productivity).
- Support URL and Privacy Policy URL as above. Marketing URL (optional): https://koordinate.app

## 2. Google Play: Data safety

**Does your app collect or share any of the required user data types?** Yes (collects). **Shares:** No.
(Google does not count sending data to service providers that process it for you as "sharing".)
**Is all of the user data collected by your app encrypted in transit?** Yes.
**Do you provide a way for users to request that their data is deleted?** Yes.
**Data deletion URL:** https://koordinate.app/support

| Google category | Data type | Collected | Shared | Optional | Purpose |
|---|---|---|---|---|---|
| Location | Approximate location | Yes | No | No (workers) | App functionality |
| Location | Precise location | Yes | No | No (workers) | App functionality |
| Personal info | Name | Yes | No | No | App functionality, Account management |
| Personal info | Email address | Yes | No | No | App functionality, Account management |
| Personal info | Phone number | Yes | No | Yes | App functionality |
| Personal info | User IDs | Yes | No | No | App functionality, Account management |
| Photos and videos | Photos | Yes | No | Yes | App functionality |
| Messages | Other in-app messages | Yes | No | Yes | App functionality |
| App activity | Other user-generated content (work session start and end times, corrections) | Yes | No | No | App functionality |
| Device or other IDs | Device or other IDs (device token) | Yes | No | No | App functionality, Fraud prevention and security |

Not collected: Financial info, Health and fitness, Contacts, Calendar, Audio, Files and docs, Web browsing, App info and performance (no crash or analytics SDK), Advertising ID.
Data is not used for advertising or marketing and is not sold.

**Other Play Console declarations**
- App access: give the demo logins (section 4).
- Target audience: 18 and over. No ads. Not a news, government or financial app.
- Content rating questionnaire: utility / productivity, no violence, no user-to-user public content.
- Background location: already approved (B2). Keep the video and the text in step with the final build.
- Account creation: yes. Owners register on the website, workers join with an invite code, managers get an email invite.

## 3. Review risks, with ready answers

**a) Account deletion (Apple 5.1.1(v)).** Today there is no worker-initiated deletion button (B4 is deferred), and the owner
"Delete company" screen is built but switched off. The notes below explain it. If Apple still rejects, the fix is in tracker
B4. Cheapest safe step before submission: turn on `EXPO_PUBLIC_ENABLE_COMPANY_DELETION` in the iOS build, after the Stripe test (G3).
Workers' accounts are created by the employer's invite, not by self-registration, which is the argument for the notes.

**b) Payments (Apple 3.1.1).** The app sells nothing. The subscription is a business service sold to companies on the
website. The only link is "Update billing information" on the expired-subscription screen, which opens Stripe's billing portal in
the browser, visible only to owners and managers. Argument: guideline 3.1.3(c), Enterprise Services sold to organisations. Mention it in the notes.
If a reviewer objects, hiding that one button on iOS is a small change.

**c) Background location (Apple 5.1.1, UIBackgroundModes).** The notes explain why. The in-app notice and the iOS permission texts match.

**d) Sign-in.** There is no "sign up" in the app. Say so, so the reviewer does not look for one.

## 4. Demo access (create these before submitting)

Do not store real passwords in git. Put them straight into the store forms.

1. On the website, register a **demo owner**: demo-owner@[your domain], strong password. Use a company named "Koordinate Demo".
   Set the subscription up so the account is not locked (a subscription that is active for the whole review period).
2. Add a **demo project** with an address near where reviewers test (Cupertino for Apple, for example Apple Park,
   10600 N Tantau Ave) and the **largest check-in radius the app allows (1,000 m)**, so a simulated location is accepted. Tell reviewers to set the custom location exactly at the project address.
3. Invite a **demo worker** from the owner account. Workers have no password: the review team joins with the **invite code**.
   The code is valid for 7 days. **Create it right before you press "Submit for review"**, and say in the notes that
   they can write to info@koordinate.app for a fresh one. Assign the worker to the demo project for today's date.
4. Give the reviewers both: the owner email and password, and the worker invite code.

## 5. Text for the "App Review Information > Notes" box (copy, then fill the brackets)

> Koordinate is a work-time tool for construction and field companies. It is sold to businesses, not to consumers.
>
> HOW TO TEST
> 1. Worker flow: open the app, enter the 6-character invite code [CODE] and tap "Continue with Code". There is no self-registration:
>    the employer invites workers. Allow location "While Using", then "Always" when asked.
> 2. Go to the Home tab and check in to today's assignment "[Demo project]". In Xcode or on the device set a custom
>    location (Features > Location > Custom Location) near [address]. The project accepts check-ins within 1 km of its address.
> 3. Manager flow: log in with [owner email] and [password] (use "Log in", not sign-up). The dashboard shows the worker online,
>    the live map and the reports.
>
> WHY BACKGROUND LOCATION
> A worker's position is recorded only while the worker is checked in to a shift, so the employer can document working hours and presence
> on the site (for example, to see that a worker has arrived and left). It continues when the app is in the background or closed, because
> workers keep the phone in a pocket on site. Tracking stops when the worker checks out. The app shows a notice before asking for the
> permission, and tracking is visible on the phone while it runs (Android: a notification from the foreground service; iOS: the blue location indicator).
>
> ACCOUNTS AND DELETION
> Accounts are created by the employer (owner registers the company on our website; workers and managers join by invitation).
> Workers can request access, correction or deletion from their employer or from us (https://koordinate.app/support). Owners can
> request deletion of the whole company and all data. We delete company data 90 days after a subscription ends.
>
> PAYMENTS
> The app does not sell anything. The subscription is a business service sold to companies on our website. Owners can open the
> payment provider's billing page in the browser.
>
> Contact for questions during review: Milos Bugaric, info@koordinate.app, +49 176 41700099.

## 6. Play Console: "App access" text

> The app needs a login. Owner (web and phone): [email] / [password]. Worker: enter the 6-character code [CODE] (valid 7 days) and tap "Continue with Code".
> Location features need a real or simulated location at [address] (check-in radius 1 km).
