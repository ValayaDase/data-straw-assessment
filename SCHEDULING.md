# Scheduling and Conflict Detection

## Coverage requirements

The planner expands each active brand's calendar and working rules into daily needs. A need is one date, one brand, one process, and a minimum employee count. A process-specific working rule overrides the brand-level working days or minimum staffing for that process. Public holidays are considered according to the brand calendar.

Staffing counts are per process. For example, a brand that requires two Operations employees and two Customer Support employees needs four assignments on a working day. One employee with both skills can cover one of those assignments on that date, not both. Setting a brand's required processes does not set the number of employees; the working rule sets that number.

## Candidate eligibility

An employee can be considered for a need only when all relevant conditions hold:

- The employee is active and has the required process skill.
- The employee is linked to the brand directly or belongs to a pod linked to that brand.
- The employee is not on approved leave, marked unavailable, or on their weekly off for that date.
- The employee has no other roster assignment on that date.
- The assignment will not exceed the employee's maximum work days in the week.
- The brand and process are active and scheduled to work that date.

Preferred days off affect ranking but are soft preferences; they do not make an otherwise eligible employee unavailable.

## Draft generation

The scheduler is deterministic and independent of the AI layer. It orders daily needs by how many candidates are available, so more constrained needs are considered first. It assigns eligible employees while tracking daily bookings, weekly workload, and weekend workload. Among eligible candidates, it favors lower workload and tries to honor preferred days off.

This approach is straightforward to explain and validate. It is greedy rather than a global optimization algorithm, so a difficult multi-brand, multi-skill scenario may have a better overall allocation than the one found. If it cannot meet a target, it leaves a coverage gap instead of breaking another constraint.

## Validation and severity

The validator runs on generated drafts and again on the server before publishing. It checks:

- Coverage gaps for every required date, brand, and process.
- Employee, brand, process, skill, and assignment eligibility.
- Double bookings, defined in the current day-based model as more than one assignment for one employee on one date.
- Approved leave, comp-off, temporary unavailability, and weekly-off conflicts.
- Maximum work days per week.
- Brand and process calendars, missing requirements, and missing Pod Leads.
- Preferred-day-off violations as soft warnings.

Hard-constraint conflicts block publishing. Soft-constraint warnings do not. Informational records, such as manual changes, are recorded for review and do not by themselves block publishing.

Coverage gap descriptions include the required and scheduled count, then diagnose missing skills, lack of brand/pod linkage, daily assignments already using candidates, weekly off, leave, unavailability, or weekly capacity. A hard conflict is not marked resolved merely because an AI assistant described it.

## Replanning and changes

The Operations Manager's full-month replan creates a new draft using the selected month's current workforce and rules. It may change assignments across the month. It does not create employees, change skills, lower brand staffing targets, or ignore leave and workload limits. Any remaining gap stays visible with its reason.

Some individual data changes trigger an automatic refresh of affected dates or brands. For example, approved leave updates the affected dates, while a weekly-off or availability change causes the related roster portion to be regenerated. A published roster is not silently overwritten; changes to it become a draft for review and publishing.

## Leave and replacement

Before a leave request can proceed, the system removes the employee's affected roster entries in a planning copy and checks each shift for an eligible replacement. Temporary replacement entries are considered while checking later shifts, preventing the same replacement from being booked twice on the same date or beyond weekly capacity.

If any affected shift has no safe replacement, the request is rejected with the first uncovered brand/process/date. If all shifts can be covered, the request waits for Super Admin approval. Coverage is checked again at approval time. After approval, the replacement assignment is saved and the affected roster dates are regenerated as a draft.

## Manual resolution and audit

The Operations Manager can approve a suggested replacement or choose another eligible employee. The server checks skills, brand/process linkage, availability, leave, weekly offs, same-day booking, and workload before saving. It validates the complete resulting roster and rejects a change that introduces a new hard conflict or worsens another coverage gap. A reason, actor, and timestamp are written to the audit history.

## Current limits

- Roster entries represent a date-level assignment; shift start/end times and partial-day overlap are not modeled.
- A person can take at most one assignment per date, even if two assignments would be at different times.
- Greedy allocation is deterministic but does not guarantee a globally optimal solution for every complex staffing pattern.
- Replanning cannot resolve structural shortages. If too few eligible people are linked or available, managers must change staffing, skills, links, or a genuinely incorrect staffing target before a complete roster is possible.

## Verification

Run the scheduler tests with `npm test`. They cover generation, deterministic distribution, working calendars, leave and weekly offs, hard conflicts, coverage gaps, partial regeneration, replacement suggestions, and leave-coverage decisions.
