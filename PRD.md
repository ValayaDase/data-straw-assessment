# Product Requirements Document

## Product

**DataStraw Smart Roster** is a workforce planning application for assigning employees to brand processes, generating monthly rosters, checking coverage, and reviewing leave and scheduling conflicts.

## Problem and product goal

Operations teams need a dependable way to plan daily work across brands while respecting employee skills, pod membership, weekly offs, leave, availability, and workload limits. A roster that looks complete but breaks these rules is not useful. DataStraw therefore prioritizes accurate coverage, explainable conflicts, and accountable approvals over automatic decisions that hide staffing shortages.

## Users and responsibilities

- **Super Admin:** initializes the workspace; creates and manages brands, processes, pods, and Operations Manager accounts; configures workspace rules; makes final leave decisions; reviews organization-wide reporting and audit history.
- **Operations Manager:** manages employees, skills, brand/process assignments, pod membership and Pod Leads; manages availability and working rules; generates and replans rosters; resolves conflicts; and publishes valid rosters.
- **Pod Lead:** manages and reviews their own team's employees and schedules, reviews pod availability, and reports scheduling concerns. Pod Leads cannot change other pods or workspace-wide brand and process setup.
- **Employee:** views their own published schedule and linked work, requests leave, and updates permitted availability preferences.

## Product goals

1. Keep the employee, brand, process, pod, leave, availability, assignment, and roster records in MongoDB.
2. Generate a useful roster draft from explicit staffing requirements and eligible employees.
3. Detect coverage gaps and hard scheduling violations with a clear reason and affected date.
4. Prevent hard-conflict rosters from being published.
5. Make schedule changes reviewable, with authorization and audit records for manual overrides.
6. Keep the AI assistant advisory. Deterministic scheduling rules and authorized people make scheduling decisions.

## Main workflows

### Workspace setup

The Super Admin creates processes and pods, then creates brands and links them to processes and one or more pods. Employees can be added manually or imported from CSV. The Operations Manager supplies or updates employee skills and assigns employees to pods. An employee's matching skills and pod-to-brand links determine which brand/process assignments can be created.

### Roster planning

The Operations Manager generates a monthly draft. The planner fills each brand/process/day staffing need with eligible employees, then a validator checks the draft. The Operations Manager reviews coverage and conflicts, replans when needed, and publishes only after hard constraints are cleared.

### Leave and absence

An employee submits a leave request. The system checks whether their scheduled work can be covered by eligible employees. A request with no safe replacement is declined with a reason. A covered request remains pending for the Super Admin's decision. On approval, the system rechecks coverage, records the covering assignment, and refreshes affected roster dates.

### Conflict resolution

The Operations Manager reviews conflicts and available replacement suggestions. A manual assignment requires an eligible employee and a reason. The server validates the full roster impact before saving and records the override in the audit log. Pod Leads can review and report conflicts for their own pod.

## Scheduling requirements

- Required staff counts are defined per brand and process, with process-specific rules able to override brand defaults.
- An eligible employee must be active, have the required skill, and be linked to the brand directly or through a linked pod.
- Approved leave, temporary unavailability, weekly offs, one-assignment-per-day, and maximum work days per week are hard constraints.
- Preferred days off are soft preferences. A preference warning does not block publishing.
- A coverage gap is a hard constraint. The system must explain the required count, scheduled count, and why otherwise qualified people are unavailable or unlinked.
- Replanning creates a new draft from current data. It must not bypass constraints or lower staffing targets to make a roster appear complete.
- Gemini may explain a conflict or suggest from server-provided eligible candidates. It cannot change assignments, approve leave, or publish.

## Quality and security requirements

- Local development and deployment use the same application and real integrations; there is no demo authentication or sample-data fallback.
- MongoDB, authentication, and Gemini secrets remain server-side.
- API routes validate input, enforce role permissions, return clear errors, and use rate limits for sensitive or AI operations.
- The UI supports the four role-specific workspaces and responsive layouts.
- A missing database, authentication secret, or AI key is reported as a configuration error rather than hidden with mock data.

## Acceptance criteria

- Employees, brands, processes, pods, assignments, availability, leave, roster entries, conflicts, and audit events persist in MongoDB.
- A roster entry is not generated for an employee who fails a hard eligibility or availability rule.
- A draft with a hard conflict cannot be published.
- If eligible capacity is insufficient, the roster remains incomplete and the UI explains the gap.
- Leave approval is rechecked at decision time and triggers a refresh of affected dates.
- Manual overrides are revalidated and include an actor, timestamp, and reason in the audit trail.
- AI responses use the signed-in user's scoped workspace and remain read-only.

## Current trade-offs and limits

The planner is deterministic and greedy: it orders constrained daily needs first, then prefers employees with lighter workload and honors preferences when possible. It is explainable and small enough to maintain, but it is not a global optimizer and may miss a better allocation in complex cases. The current roster is day-based and permits at most one assignment per employee per date; shift start and end times are not modeled. The planner never lowers a target to conceal a staffing shortage.

## Next priority

Improve planner quality and the replan review experience before adding more features: test near-capacity and cross-brand cases, improve allocation under competing needs, and show managers a before-and-after replacement preview with remaining-gap explanations.
