# Manager dashboard: ideas (parked, not started)

Status today (`src/app/(manager)/dashboard.tsx`): 8 cards in two columns. Overview (3 numbers inside a card),
Today's schedule, Workers online, Financial snapshot, Not yet clocked in, Live activity feed,
Top workers (month), Quick actions. Realtime updates are already wired (Supabase channels).

## Ideas, most valuable first

1. **"Needs attention" strip at the top.** Only shows items that apply, each links to the page that fixes it:
   - workers not clocked in yet, past their start time
   - sessions open for a long time (probably forgot to check out)
   - workers with a `[MOCK_LOCATION]` flag (T4), or no location report for a while
   - seat usage at 80% or more, subscription about to lapse
   Most of the data exists already.
2. **One "Today's crew" list** instead of three cards (Workers online, Not yet clocked in, Unassigned).
   One row per worker with a status tag (On site, Not in yet, Left, Unassigned), project and time.
3. **Flat KPI row** instead of a card with cards inside: On site now (5 of 8), Hours today,
   Projects running today, Est. cost today. Small change versus yesterday or last week.
4. **Small live map** (reuse `MapPreview`) showing who is on site, linking to the full map.
5. **Replace "Top workers" with "Hours by project".** A leaderboard by worker hours is a performance ranking;
   in Germany that can need works-council involvement (§ 87(1) no. 6 BetrVG). Ask the lawyer (G7).
6. **First-run checklist** for new companies: add workers, create a project, assign someone, set hourly rates.
   Disappears once done.
7. **Smaller things**
   - Quick actions as compact buttons in the page header (Invite worker, New project, Assign).
   - "Live" dot and time of last update.
   - Loading placeholders instead of the full-screen spinner.
   - Activity feed capped at about 8 entries with "View all".
   - Today / Week / Month switch for the numbers.

## Suggested order
1, 2 and 3 together first (most change, least new data work). Then 4 and 6, then 5.
Check each step on localhost:8081 before the next.
