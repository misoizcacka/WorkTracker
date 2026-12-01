# App Store Review Information – Koordinate

**Copy this into the "Notes" field in App Store Connect before resubmitting.**

---

## 1. Screen Recording

[ATTACH VIDEO FILE or LINK]

The video demonstrates:
- Worker login flow: joining with a 6-character invite code (no password, employer-managed account)
- Location permission prompts: "While Using" → "Always" (required for background tracking)
- Home tab: checking in to today's assignment at [PROJECT ADDRESS]
- Background tracking: the blue location indicator shows tracking is active while the phone is locked
- Hours tab: viewing today's shift and tracked location updates
- Account screen: accessing the data deletion request option (privacy@koordinate.app)
- Worker checking out: tracking stops

Owner/manager login flow (web + app):
- Owner logs in with email/password on web and app
- Dashboard: live worker map showing the checked-in worker's location
- Reports: viewing hours and location history for payroll verification
- Billing: opening the Stripe billing portal (web only, not in-app purchase)

## 2. App Purpose and Target Audience

**What it solves:**
Koordinate is a time-tracking and location-verification tool for construction, field service, and mobile-workforce companies. It replaces paper timesheets and manual site-verification by automatically recording when workers arrive at job sites, how long they stay, and when they leave. This prevents time fraud (e.g., clocking in from home), simplifies payroll, and provides proof of on-site presence for client billing and compliance.

**Target audience:**
- Small to mid-sized construction, landscaping, cleaning, delivery, and field-service companies (Germany, Austria, Switzerland initially)
- Company owners and managers use the web dashboard and mobile app to create projects, invite workers, and view reports
- Workers use only the mobile app (no web access) to check in, check out, and view their own hours

**Value provided:**
- **Employers:** Automated attendance, GPS-verified work hours, reduced payroll disputes, audit trails for client billing
- **Workers:** No manual timesheets, transparent hours, automatic location tracking only while checked in (not 24/7)

**How it works:**
1. The employer registers the company on koordinate.app (web) and sets up a subscription (Stripe, see #4)
2. The employer creates projects (job sites) with addresses and check-in radius (50–1,000 m)
3. The employer invites workers by email (managers) or generates a 6-character invite code (workers, valid 7 days)
4. Workers download the app, enter the code, and join the company (no self-registration, employer-controlled)
5. Workers check in to their assigned project each day (location verified within the project's radius)
6. The app tracks location in the background while checked in, switching between high-accuracy (traveling) and low-power (on-site) modes
7. Workers check out at the end of the shift (or the app auto-checks-out at midnight)
8. Employers view live location, hours worked, and generate reports for payroll

## 3. Demo Account Credentials

**IMPORTANT:** The invite code is valid for 7 days. If it expires during review, email info@koordinate.app or call +49 176 41700099 for a fresh code.

### Worker Account (Test on iPhone)
- **No email or password** (workers join with an invite code from their manager)
- **Invite code:** [INSERT 6-CHARACTER CODE HERE, e.g., ABC123]
- **How to log in:**
  1. Open the app
  2. Tap "Continue with Code"
  3. Enter the invite code [ABC123]
  4. Allow location permissions: "While Using the App" → "Change to Always Allow"
  5. Tap "Home" → Check in to "[Demo Project Name]"

**Location for testing:**
The demo project "[Demo Project Name]" is located at [INSERT ADDRESS, e.g., Apple Park, 10600 N Tantau Ave, Cupertino, CA].
The check-in radius is set to **1,000 meters** (the maximum the app allows) to make testing easier.
**Set a custom location in Xcode or on the device at exactly this address to check in successfully.**

### Owner Account (Test on iPhone + Web)
- **Email:** [INSERT demo-owner@yourdomain.com]
- **Password:** [INSERT PASSWORD]
- **How to log in:**
  1. Open the app
  2. Tap "Log in" (not "Join with code")
  3. Enter the email and password above
  4. The dashboard shows the live worker map, the checked-in demo worker, and the hours report

**Web access:** Log in at https://koordinate.app/login with the same credentials to view the full dashboard and billing portal.

## 4. External Services

| Service | Purpose | Used For |
|---|---|---|
| **Supabase** (supabase.io) | Backend-as-a-service (Postgres database, authentication, storage) | User accounts, work sessions, location events, assignments, real-time sync |
| **Stripe** (stripe.com) | Payment processor (not in-app purchase) | Company subscription billing, managed by owners on the website (not in the app). The app only shows "Update billing information" for expired subscriptions, which opens the Stripe billing portal in Safari. |
| **Resend** (resend.com) | Transactional email service | Sending manager invitation emails (workers join with a code, no email required) |
| **Geoapify** (geoapify.com) | Geocoding API | Converting addresses to coordinates when creating projects (not used during tracking) |
| **Apple Maps / Google Maps** | Native map SDKs | Displaying worker location on the live map (iOS: Apple Maps, Android: Google Maps). **Worker location is not sent to Apple or Google.** |

**No AI services are used.** All location processing is done on-device or on our Supabase backend.

## 5. Regional Differences

**The app functions consistently across all regions.** No features are region-locked.

Language support:
- UI: English, German, Spanish, French, Dutch, Polish, Swedish (auto-detected from device language)
- Support page (koordinate.app/support): same 7 languages

**Current markets:** Germany, Austria, Switzerland (target market is German-speaking Europe, but the app works worldwide).

## 6. Regulated Industry Documentation

**Industry:** Workforce management and time tracking (not highly regulated like healthcare or finance)

**Data protection:** We comply with GDPR (EU/EEA). Our privacy policy is at https://koordinate.app/privacy and our data processing agreement (DPA) is at https://koordinate.app/dpa.

**Employer authorization:** Workers do not self-register. The employer invites them and assigns them to projects. This is an employer-managed tool, not a consumer app. Workers can request data deletion from their employer or from us (privacy@koordinate.app, also shown in the app).

**Location tracking justification:**
- Tracking only occurs while the worker is checked in to a shift (not 24/7)
- Workers see a prominent in-app notice before the first permission request explaining why "Always Allow" is needed
- iOS shows the blue location indicator while tracking is active
- The purpose is documented working hours and site presence verification for payroll and billing, not surveillance

---

## Why Background Location Is Required

**From the App Review notes in STORE_SUBMISSION.md (also include this verbatim):**

> A worker's position is recorded only while the worker is checked in to a shift, so the employer can document working hours and presence on the site (for example, to see that a worker has arrived and left). It continues when the app is in the background or closed, because workers keep the phone in a pocket on site. Tracking stops when the worker checks out. The app shows a notice before asking for the permission, and tracking is visible on the phone while it runs (iOS: the blue location indicator).

**Guideline 3.1.1 (In-App Purchase):**
The app does not sell anything. The subscription is sold to companies on the website (koordinate.app). Owners can open the Stripe billing portal in Safari from the app, but this is an external business service under guideline 3.1.3(c) (Enterprise Services sold to organizations). No digital goods, features, or content are unlocked with the subscription—the app is fully functional for the company's employees regardless of subscription status. The subscription determines how many workers the company can invite.

**Guideline 5.1.1(v) (Account Deletion):**
Workers' accounts are created by the employer (via invite), not by self-registration. Workers can request access, correction, or deletion from their employer or from us via the support page (https://koordinate.app/support or privacy@koordinate.app, both linked in the app). Owners can request deletion of the entire company and all data via the same channels. We delete company data 90 days after a subscription ends.

---

## Contact for Questions During Review

Milos Bugaric  
Email: info@koordinate.app  
Phone: +49 176 41700099  

If the demo invite code expires or you need a fresh one, please contact me directly.
