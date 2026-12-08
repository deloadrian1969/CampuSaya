# CampuSaya SAFELine

Student Digital Safety & Incident Reporting Portal backed by Express + PostgreSQL with AES-256-GCM application-layer encryption and RFC 6238 TOTP MFA.

## Prerequisites

- **Node.js** 18+
- **PostgreSQL** 14+ (local or hosted such as Neon, Supabase, RDS, Cloud SQL)

## Setup & Run Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables:
   Copy `.env.example` to `.env` and set your PostgreSQL connection string:
   ```env
   DATABASE_URL="postgresql://postgres:postgres@localhost:5432/campusaya"
   DATABASE_SSL="false"
   ```
3. Create the PostgreSQL database (if running locally):
   ```bash
   createdb campusaya
   ```
4. Apply database schema migrations (also runs automatically on server startup):
   ```bash
   npm run db:migrate
   ```
5. Start the development server:
   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` — Starts the full-stack Express + Vite server (`server.ts`)
- `npm run db:migrate` — Runs pending SQL migrations in `db/migrations/`
- `npm run lint` — Runs TypeScript type checking (`tsc --noEmit`)
- `npm run build` — Builds the production frontend bundle (`vite build`)
- `npm start` — Runs the server (`tsx server.ts`)
