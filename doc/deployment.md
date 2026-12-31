# Deployment

## Environment variables
Copy `.env.example` to `.env.local` for local development, and set these in your hosting provider for production:

| Variable | Scope | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Anon key; protected by RLS, never put the service-role key here |

## Database
Apply `supabase/migrations/` via `supabase db push`, or paste `supabase/schema.sql` in the Supabase SQL Editor. See `doc/migrations.md`.

## Vercel
1. Import the GitHub repository.
2. Set the two environment variables above.
3. Deploy; Next.js builds with `npm run build`.
4. Verify `/login`, `/dashboard`, `/inventory/import` and `/receipts/new`.

## Docker (self-hosted / local production build)
```bash
docker compose up --build -d
```
The app listens on `http://localhost:3000`. `NEXT_PUBLIC_*` values are inlined at build time, so pass them as Docker build args (see `compose.yaml`); use `--env-file .env.local` or your orchestrator's secret store.

## CI
`.github/workflows/ci.yml` runs workflow linting, ESLint, TypeScript typechecking, Vitest unit tests and a production build on pushes and pull requests. Required checks should be enabled in branch protection before merging to `main`.
