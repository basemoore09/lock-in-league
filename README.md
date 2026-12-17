# Lock In League

A fantasy-football-style league where friends earn points for locking in: training, sleep, studying and discipline. Weekly head-to-head matchups, standings, playoffs, photo proof and "call cap".

- **Stack:** static web app (HTML, CSS, vanilla JS, no build step) on Vercel, with Supabase for sign-in, data and private photo storage.
- **Works on any phone:** it's a website. Add it to the home screen to use it like an app.
- **Scoring:** `scoring.js` (tested in `tests/scoring.test.mjs`, run with `node tests/scoring.test.mjs`).

## Friend test (simplest path, no email setup)

Test mode is on (`testMode: true` in `config.js`): friends tap Start, pick a name and join with the invite code. No email codes, so no SMTP setup. Each account lives on that phone's browser.

1. Create a free Supabase project at supabase.com (Free plan, region US East).
2. SQL Editor → New query → paste all of `supabase/schema.sql` → Run.
3. Authentication → Sign In / Providers → turn on **Allow anonymous sign-ins**.
4. Copy the project's anon (public) key and run `python3 scripts/set-project.py <anon key>`. It refuses the service_role key.
5. Deploy to Vercel and send friends the invite link from the More tab.

To switch to email codes later: `python3 scripts/set-project.py <anon key> --live`, then do the email steps below.

## Real launch setup (email codes)

1. **Database:** in your Supabase project, open SQL Editor → New query, paste all of `supabase/schema.sql`, and run it.
2. **Emails to friends:** Authentication → Emails → SMTP Settings must use your own sender (for example Gmail with an app password). Supabase's built-in sender won't deliver codes to friends' emails.
3. **Code in the email:** Authentication → Email Templates → Magic Link must include `{{ .Token }}` so friends get a 6-digit code.
4. **Sign-ups on:** Authentication → Sign In / Providers → "Allow new users to sign up" must be on, with Email enabled.
5. **Deploy:** import the GitHub repo in Vercel (no build command, output directory `.`).

## Privacy and security

- Friends only see display names, never emails. Every table uses row level security: only league members can read a league's logs, and you can only add or delete your own logs.
- Proof photos are private (signed links that expire after an hour), shrunk to 1280 px and re-encoded, which strips location data. Photos are deleted after 14 days; points stay.
- `config.js` holds only the public anon key. Never put the service_role key in this repo.
- Security headers, including a strict Content-Security-Policy, are in `vercel.json`.

## Known limits

- Old photos are deleted when their owner next opens the app, so a friend who stops using the app keeps old photos until they return.
- No push notifications yet.
