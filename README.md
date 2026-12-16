# DataStraw Smart Roster

A workforce roster application built with the Next.js App Router, JavaScript, MongoDB Atlas, and Google Gemini. Local development and production use the same authenticated application and database-backed services. The application does not include demo accounts, fixture records, or browser-side data persistence.

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local`.
3. Set `MONGODB_URI` to your MongoDB Atlas connection string. Add your local IP to the Atlas network access list and make sure the database user has read/write access.
4. Generate an authentication secret in PowerShell:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

5. Put that value in `AUTH_SECRET`. Keep `NEXTAUTH_URL=http://localhost:3000` for local development.
6. Create the first Super Admin in the connected database:

   ```powershell
   npm run admin:create
   ```

   The command prompts for the account name, email, and a hidden password. It refuses to create another first admin if a Super Admin already exists.

7. Start the application with `npm run dev` and sign in at `http://localhost:3000/login`.

The first workspace starts empty. As Super Admin, add pods, processes, brands, employees, assignments, and working rules through the application. Nothing inserts sample records automatically.

If this Atlas database was used by an older version that inserted sample records, run `npm run data:remove-legacy-sample` in an interactive terminal. It prints counts for records matching the old sample identifiers and requires you to type `REMOVE LEGACY SAMPLE DATA` before deleting them. Other records are kept.

## Environment variables

- `MONGODB_URI`, `AUTH_SECRET`, and `NEXTAUTH_URL` are required for the application and authentication.
- `GEMINI_API_KEY` is required to use the AI assistant. The assistant reports a configuration error if it is missing. The key is read only by the server.
- `GEMINI_MODEL` selects the Gemini model. The default is `gemini-3.8-flash`.
- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` enable shared rate limits in serverless deployments.

Keep all secrets in server environment variables. Do not prefix them with `NEXT_PUBLIC_`.

## Database and account management

MongoDB stores users, employees, brands, processes, pods, assignments, working rules, availability, leave, holidays, rosters, roster entries, conflicts, notifications, audit events, AI conversations, and automation jobs in separate collections.

The first Super Admin is created with `npm run admin:create`. After signing in, Super Admins can create Operations Manager, Pod Lead, Employee, and additional Super Admin accounts in **Settings → User access**. Employee accounts must use the email address on their employee record. Pod Lead accounts must be assigned to an existing pod.

Credentials are verified against active MongoDB User records with bcrypt password hashes. There is no environment credential fallback.

## Scheduling and AI

The roster planner reads its employees, assignments, availability, leave, brand calendars, working rules, and holidays from MongoDB. Generated drafts and roster entries are saved to MongoDB. Publishing is validated on the server before the status changes.

The AI assistant reads the signed-in user's scoped workspace from MongoDB, calls Gemini from the server, and stores conversations in MongoDB. Its tools provide read-only roster summaries, coverage gaps, and eligible resource recommendations.

## Project structure

- `src/app`: pages, layouts, and API handlers.
- `src/components`: reusable UI and the database-backed client provider.
- `src/models`: MongoDB collections.
- `src/services`: workspace persistence and roster services.
- `src/scheduler`: roster generation and validation.
- `src/ai`: Gemini agent profiles and orchestration.
- `scripts/create-admin.mjs`: secure first-admin initialization.

## Commands

- `npm run dev` starts local development.
- `npm run admin:create` creates the first Super Admin account.
- `npm run data:remove-legacy-sample` removes explicitly confirmed legacy sample records.
- `npm run lint` runs ESLint.
- `npm run build` creates a production build.
- `npm start` serves a production build.

Local development and production use the same code. Configure each environment with its own MongoDB Atlas URI, authentication secret, and Gemini key.
