# PAZ Thriving Tribe Backend

Vercel API backend for the PAZ Thriving Tribe frontend. The `api/` directory contains Vercel function entry points, and `server-handlers/` contains the shared endpoint implementations.

## Local development

Use Node.js 20.12 or newer. The local API loads `backend/.env.local` when present, otherwise `backend/.env`.

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local` (or `.env`) and configure the required values.
3. Run `npm run dev` to start the API on `http://localhost:3001`.
4. After changing `.env`, restart the API server.

The frontend's Vite development server proxies `/api` requests to this local API server.

## Vercel deployment

Import this repository as a separate Vercel project with the project root set to the repository root. Vercel detects the functions in `api/`; no build command is required. Add the variables from `.env.example` to the Vercel project's Environment Variables. Keep `SUPABASE_SERVICE_ROLE_KEY`, payment secrets, webhook secrets, and email provider keys in the backend project only.

After deploying, configure the frontend to send its `/api` requests to this project's domain. Cross-origin API access is limited to the production site and local Vite origins by default. Set `CORS_ALLOWED_ORIGINS` to a comma-separated list of exact frontend origins if you use additional domains; do not use `*`.

The `/api/admin-auth` provisioning endpoint is disabled unless `ADMIN_PROVISIONING_SECRET` is configured with at least 32 random bytes, and the target account email is listed in `ADMIN_EMAILS`. Keep this secret in the backend environment only and send it as the `x-admin-provisioning-secret` request header. Do not configure it in a `VITE_` variable.

Use only `SUPABASE_SERVICE_ROLE_KEY` for server-side privileged access. Never name a service-role key with a `VITE_` or `EXPO_PUBLIC_` prefix. Supabase Auth owns password storage and hashing; application code must not store plaintext passwords or create a parallel password table.

Configure platform-level rate limits for public authentication and notification endpoints in Vercel Firewall (or an equivalent edge/WAF service). Do not rely on in-memory limits in serverless functions, because function instances do not share state. Supabase Auth rate limits should also remain enabled.

## Mentor Charles AI chat

Mentor Charles is available site-wide, including the planner. Groq's hosted open model is the default; set `GROQ_API_KEY` in the local backend environment and in each deployed project that serves `/api/mentor-chat`. `GROQ_MODEL` is optional and defaults to `llama-3.3-70b-versatile`. To deliberately use the paid OpenAI provider instead, set `MENTOR_CHAT_PROVIDER=openai` and configure `OPENAI_API_KEY`; OpenAI is never selected automatically. Keep provider keys on the server; do not add them to frontend environment variables. The public chat API should be protected with platform-level rate limits (for example, Vercel Firewall). Conversation history is kept only in the active browser session.

## Cloudflare R2 product files

Create a private R2 bucket and an R2 API token scoped to that bucket with object read/write permissions. Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET_NAME` in this backend's local `.env` and Vercel environment. Do not add these values to frontend environment variables.

Configure the bucket's CORS policy with this rule (include any additional custom frontend domains you use):

```json
[
	{
		"AllowedOrigins": [
			"http://localhost:5173",
			"https://pazthrivingtribe.org",
			"https://www.pazthrivingtribe.org"
		],
		"AllowedMethods": ["PUT"],
		"AllowedHeaders": ["Content-Type"],
		"ExposeHeaders": ["ETag"],
		"MaxAgeSeconds": 3600
	}
]
```

New admin and vendor PDF/ZIP uploads use R2; product references are stored as `r2://...` in Supabase. Existing Supabase Storage product files continue to work. R2 objects stay private and are delivered via short-lived signed URLs or server-side purchase email attachments.

## Planner device reminders

The planner supports opt-in Web Push reminders while the app is closed. To enable delivery:

1. Generate a VAPID key pair with `npx web-push generate-vapid-keys --json`. Add its public and private keys as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in the backend environment. Set `VAPID_SUBJECT` to a valid `mailto:` or HTTPS contact.
2. Configure `CRON_SECRET` as a random secret in the backend Vercel project. Keep the same value in local backend environments when testing scheduled requests. Never expose the private VAPID key or cron secret to the frontend.
3. Keep the existing private R2 bucket configured; opted-in device subscriptions are kept server-side there.
4. Deploy the backend. Its 24 daily Vercel Cron schedules check each time zone hourly and send goal or milestone reminders at 9:00 AM local time on the estimated date and weekly afterward until the item is marked Achieved. The existing weekly check-in is also sent on Mondays.
5. In PAZ Planner, sign in, open the bell menu, and choose **Enable on this device**. The browser asks for notification permission; users can turn reminders off from the same menu.

On iPhone and iPad, add the planner to the Home Screen before enabling Web Push. Notification delivery also depends on the device/browser allowing background notifications.

## Planner welcome emails and admin monitor

Planner account welcome emails are sent after a new account signs in. A separate welcome email is sent the first time a new annual plan is saved. Delivery uses `RESEND_API_KEY` and `RESEND_FROM_EMAIL`; the backend also needs Supabase service credentials and the private R2 bucket configured for email deduplication.

The admin dashboard's **Planner Monitor** requires the signed-in administrator to be listed in `ADMIN_EMAILS`, `ADMIN_USER_IDS`, or the Supabase `site_admins` table. Account lists include progress summaries only. Opening an individual account allows an authorized administrator or coach to review saved answers by planner section and year; credentials and notification subscriptions are never returned. Sending branded private messages also uses the configured Resend email settings.