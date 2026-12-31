# Sino Naija Gadgets — Sales & Receipts

A Next.js + Supabase business application for Sino Naija Gadgets covering secure staff login, receipt creation, sequential receipt numbering, a sales dashboard, download history and PDF receipts. The roadmap extends it into product inventory, customer management, expenses, profitability reports and user administration.

**Repository:** https://github.com/Ridwanlekan/sinonaija-gadgets-sales-receipts

## Included
- Branded landing page and login screen
- Authenticated dashboard with recent receipts
- Receipt form with multiple product lines
- Database-generated receipt IDs in the format `SNG-YYYY-00001`
- Professional black-and-gold PDF receipt design with logo and amount-in-words
- Receipt history with search, filters, date ranges and historical PDF downloads
- Supabase Row Level Security policies and starter role model (`admin`, `business_manager`, `sales`)
- CI (typecheck + build), secret scanning, CodeQL, dependency review and Dependabot

See [`DEVELOPMENT_STATUS.md`](./DEVELOPMENT_STATUS.md) for completed work and the pending roadmap.

## Requirements
- Node.js 20.9 or newer
- A Supabase account/project
- A Vercel account. Important: Vercel Hobby is restricted to personal/non-commercial use. Because this is an internal business application for Sino Naija Gadgets, Vercel requires Pro or Enterprise for production commercial use. The `*.vercel.app` address itself does not require buying a custom domain.

## 1. Create Supabase project
1. Create a project at https://supabase.com.
2. Open **SQL Editor** and run the complete contents of `supabase/schema.sql`.
3. Open **Project Settings → API** and copy the Project URL and anon/public key.
4. In **Authentication → Providers**, ensure Email is enabled. For initial setup, create users from the Supabase dashboard rather than enabling public sign-up.

## 2. Configure local environment
Copy `.env.example` to `.env.local` and fill in:

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

Never put a Supabase service-role key in a `NEXT_PUBLIC_` variable or commit secrets to Git.

## 3. Create the first administrator
1. In Supabase **Authentication → Users**, invite/create your own account.
2. After the account is created, run this SQL (replace the email):

```sql
update public.profiles p
set role = 'admin'
from auth.users u
where p.id = u.id and u.email = 'YOUR_EMAIL@example.com';
```

3. Invite Kenny from Authentication → Users. His profile defaults to `sales`. To make him Business Manager:

```sql
update public.profiles p
set role = 'business_manager'
from auth.users u
where p.id = u.id and u.email = 'KENNY_EMAIL@example.com';
```

## 4. Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000.

Useful scripts:

```bash
npm run lint   # TypeScript typecheck
npm run build  # production build
```

## 5. Deploy to Vercel
1. Push this project to the GitHub repository.
2. In Vercel, choose **Add New → Project**, import the repository.
3. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` under Environment Variables.
4. Select a plan that permits commercial use (Vercel Pro is currently listed at $20/month, subject to current pricing/usage). Deploy. Vercel assigns a `*.vercel.app` URL; choose an available project name such as `sinonaija-gadgets`.
5. In Supabase **Authentication → URL Configuration**, set the Site URL to the deployed Vercel URL and add the same URL (and `http://localhost:3000/**` for local development) to Redirect URLs.

## Current MVP limitations / next build items
- Receipt form and dashboard are implemented; product catalogue management, customer management, profitability, expenses and reporting are next (see `DEVELOPMENT_STATUS.md`).
- Dashboard currently displays the latest eight receipts; its paid-value card sums only those eight.
- PDF is generated in the user's browser after database save.
- The app uses the public/anon Supabase key with Row Level Security. Review policies and test with separate admin and staff accounts before using with live customer data.
- Add a proper staff invitation/admin screen and stricter role-specific permissions before wider rollout.
- The logo is at `public/images/sinonaija-logo.jpg` and the receipt font at `public/fonts/`. Replace these files to update branding.
