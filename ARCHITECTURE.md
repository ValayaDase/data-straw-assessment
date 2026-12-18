# Application Architecture

## Overview

DataStraw is a single Next.js App Router application. The browser renders role-specific pages and calls authenticated server routes. Server routes validate requests, check the signed-in user's role, read or write MongoDB through Mongoose models, and call deterministic domain services. The scheduler is separate from Gemini and makes all roster eligibility decisions.

```mermaid
flowchart LR
  Browser[Role-specific Next.js UI] --> Auth[NextAuth credentials]
  Browser --> Routes[Next.js API routes]
  Auth --> Mongo[(MongoDB Atlas)]
  Routes --> Auth
  Routes --> Services[Workspace and roster services]
  Services --> Mongo
  Services --> Scheduler[Deterministic scheduler and validator]
  Routes --> Gemini[Gemini API, server-side]
  Gemini --> Routes
```

Gemini is used only for advisory explanations and read-only roster questions. It does not sit in the scheduling decision path and cannot write roster data.

## Main code areas

- `src/app`: App Router pages, layouts, and API route handlers.
- `src/components`: role-aware shells, navigation, and interactive pages.
- `src/lib/auth.js`: NextAuth credentials configuration and role-aware session helper.
- `src/models/index.js`: Mongoose models and indexes.
- `src/services/workspace-service.js`: workspace reads, persistence, roster refresh, leave coverage updates, and pod-brand assignment synchronization.
- `src/scheduler/index.js`: deterministic roster generation, coverage validation, replacement lookup, and leave coverage checks.
- `src/ai`: Gemini agent profiles and read-only tool orchestration.

## Persistence model

All operational data is stored in MongoDB. The main relationships are IDs rather than embedded copies of entire records:

- `Employee` stores an employee's skills, pod, brand links, weekly off, preferred days off, and weekly work limit.
- `Process` is a named skill or type of work.
- `Brand` lists required process IDs, linked pod IDs, a working calendar, and a default daily coverage target.
- `Pod` groups employees and stores its assigned lead.
- `Assignment` links one employee to one brand and the processes that employee can perform there. Its source distinguishes manual relationships from pod-linked relationships.
- `WorkingRule` defines brand working days and optional process-specific days and staffing targets.
- `Availability`, `Leave`, and `PublicHoliday` contain date-specific planner inputs.
- `Roster` stores a monthly draft or published version; `RosterEntry` stores each employee/brand/process/date assignment.
- `SchedulingConflict`, `AuditLog`, `Notification`, `AutomationJob`, `AIConversation`, and `AIMessage` store review and operational history.

The employee-to-brand relationship can be explicit or inherited from membership in a pod linked to that brand. A matching employee skill is required before a pod-linked process assignment is synchronized.

## Authentication and authorization

Users sign in with email and password. The server looks up an active MongoDB user and compares the submitted password with its bcrypt hash. NextAuth stores the user ID, role, pod ID, and employee ID in a signed session token. API routes independently check roles; hiding a navigation item is not treated as authorization.

Workspace reads are scoped by role. Employees receive their own records and roster entries. Pod Leads receive their pod's employees, brands, assignments, leave, conflicts, and roster entries. Super Admin and Operations Manager routes have distinct permissions for workspace configuration, employee operations, leave decisions, and roster actions.

## Request and data flow

1. A client page reads the signed-in user's workspace through `/api/workspace`.
2. The route authenticates the session and scopes the returned records to that role.
3. Client mutations are sent to a route with structured JSON.
4. The route validates the payload, checks permissions and rate limits where applicable, then calls a persistence service or performs a focused database operation.
5. Schedule-affecting changes trigger deterministic revalidation or regeneration of the affected dates or brands. The result is persisted as a draft when a published roster must be changed.
6. Publishing is checked again on the server. A draft with hard constraints is rejected.

## Roster lifecycle

`POST /api/roster/generate` creates a draft for a selected month. Normal generation is available to Super Admin and Operations Manager. Full-month replan is restricted to Operations Manager and uses the current employee, brand, skill, pod, assignment, calendar, leave, and availability data. Replanning after a published version creates a new draft; it does not silently replace the published roster.

`POST /api/conflicts/recalculate` runs the deterministic validator and refreshes persisted conflict records without changing roster assignments. `POST /api/conflicts` applies an approved manual replacement only after checking eligibility and the impact on all affected hard rules. `POST /api/conflicts/explain` sends conflict facts and eligible candidates to Gemini for a read-only explanation.

## Leave flow

The workspace route checks for safe replacement coverage when a leave request is submitted. A request without safe replacement coverage is rejected with a reason. A covered request is saved as pending for Super Admin review. Approval performs the coverage check again, records qualified replacement assignments, and regenerates affected dates as a draft. The system never treats pending leave as approved leave.

## Failure handling and security

- Missing required server configuration returns a clear error instead of using local mock data.
- Database and AI errors are returned without exposing credentials or API keys.
- Sensitive account and roster routes apply authentication, role checks, payload validation, and rate limits.
- Manual conflict changes require a reason and create an audit event.
- Gemini keys and MongoDB credentials are read only by server code and are not exposed through public environment variables.

## Scaling direction

For a larger workforce, first profile roster generation and database reads. Candidate lists can be pre-grouped by brand/process and availability can be cached for one generation run. Large roster generation can move to a background job with status and failure details. Add pagination and indexes based on measured query patterns. Keep deterministic validation before considering more complex infrastructure such as sharding.
