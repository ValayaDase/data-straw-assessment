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

## Scheduling design and trade-offs

1. **How are employees, brands, processes, and pods related?**

   Employees store their skills, weekly off, preferred days off, maximum work days per week, pod, and linked brands. A process is a skill such as Operations or Customer Support. A brand lists its required processes and the pods that serve it. An assignment links one employee to one brand and the processes that employee can perform there. Pods group employees and have a lead. Linking a pod to a brand makes qualified members eligible for that brand; the system creates or updates their matching process assignments.

2. **How is a roster generated and checked?**

   The deterministic scheduler turns each active brand's calendar and working rules into daily staffing needs for each required process. It selects active, skilled, linked employees who are not on approved leave, unavailable, on their weekly off, already assigned that day, or over their weekly work limit. It considers the least-covered needs first and spreads work by current workload. A separate validator checks the resulting draft and the server checks it again before publishing. Gemini does not assign employees or decide whether a roster is valid.

3. **How do single-resource and multi-employee brands work?**

   Each process has a minimum number of employees required per working day. A target of one means one eligible employee is needed for that process; a higher target requires that many different employees. A brand with Operations and Customer Support therefore has two separate staffing needs. Listing both processes does not mean one employee is needed in total. An employee can receive at most one assignment per date, even if they have both skills.

4. **What if an employee who covers every process for a brand is unavailable?**

   The planner looks for another linked employee with the required skill and enough schedule capacity. If a safe replacement exists, the schedule can use that employee. For a leave request, coverage is checked before approval; the Super Admin approves a covered request, after which the affected roster dates are refreshed. If no safe replacement exists, the request is declined or the roster keeps a coverage gap with its reason. The system does not assign someone who lacks the skill or is unavailable just to make the gap disappear.

5. **How are conflicts and insufficient staffing handled?**

   The validator reports coverage gaps, double bookings, leave and availability conflicts, weekly-off conflicts, eligibility errors, workload-limit violations, and preference warnings. Hard constraints block publishing; soft preference warnings do not. Coverage-gap descriptions identify the missing skill or linked workforce, the number of people needed, and schedule restrictions that prevent candidates from covering. A replan creates a new draft; it cannot invent employees or lower staffing targets. In the current day-based model, a double booking means more than one assignment for an employee on the same date; shift start and end times are not modeled yet.

6. **What is automated, and what remains under human control?**

   The application generates roster drafts, checks coverage, syncs pod-linked brand/process assignments, checks leave coverage, refreshes affected dates after relevant changes, and validates again before publishing. People remain responsible for workforce and brand setup, assigning pod leads, reviewing gaps, approving leave, and approving or publishing schedule changes. Manual roster overrides require a reason and are recorded in the audit log. Gemini can explain data and offer advice, but it cannot change assignments or override scheduling rules. This keeps deterministic rules and accountable approvals in control of staffing decisions.

7. **What would change if the team and brand count doubled?**

   I would first measure generation time and database query patterns, then group eligible employees by brand and process, cache date-specific availability checks during generation, and paginate large tables. Roster generation could move to a background job with progress and failure details. I would keep the same validation rules and add load tests before considering more complex infrastructure such as database sharding.

8. **What would I improve with one more week?**

   I would focus on schedule quality before adding features: strengthen the planner for near-capacity and multi-skill cases, add tests for leave, availability, weekly limits, and cross-brand competition, and show managers a before-and-after replacement preview with a clear reason for every unfilled shift. The current greedy planner is simple and explainable, but it may not find the best overall allocation in every complex case. A preview and stronger edge-case tests would make replans easier to trust and review.

## Project structure

- `src/app`: pages, layouts, and API handlers.
- `src/components`: reusable UI and the database-backed client provider.
- `src/models`: MongoDB collections.
- `src/services`: workspace persistence and roster services.
- `src/scheduler`: roster generation and validation.
- `src/ai`: Gemini agent profiles and orchestration.
- `scripts/create-admin.mjs`: secure first-admin initialization.

## Product and engineering documents

- [PRD.md](PRD.md): product goals, user roles, requirements, acceptance criteria, and current trade-offs.
- [ARCHITECTURE.md](ARCHITECTURE.md): application layers, persistence model, authorization, and request flows.
- [SCHEDULING.md](SCHEDULING.md): coverage rules, eligibility, conflict validation, leave replacement, replanning, and known limits.

## Commands

- `npm run dev` starts local development.
- `npm run admin:create` creates the first Super Admin account.
- `npm run data:remove-legacy-sample` removes explicitly confirmed legacy sample records.
- `npm run lint` runs ESLint.
- `npm run build` creates a production build.
- `npm start` serves a production build.

Local development and production use the same code. Configure each environment with its own MongoDB Atlas URI, authentication secret, and Gemini key.
