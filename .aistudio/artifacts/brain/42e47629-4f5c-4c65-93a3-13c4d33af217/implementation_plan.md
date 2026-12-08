# Case Audit Trail — View & Change Accountability System

An immutable, role-restricted audit trail that records every staff member who opens, inspects evidence on, messages, or modifies a school safety case—capturing structured before-and-after field changes and surfacing them both inside individual cases and in a centralized Audit Trail console with auditable CSV export.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> The following scope and access decisions were confirmed in your Phase 1 answers and govern this design. Please review the plan and confirm to begin implementation.

- **Access Control (Confirmed)**: Strictly restricted to **Super Admins and Admins** (`super_admin` and `admin`). Non-admin staff roles (`safety_officer`, `mental_health_professional`, `intake_staff`) still generate audit entries when they view or modify cases, but cannot view or export the audit trail.
- **Dashboard Placement (Confirmed)**: Available in **both** locations:
  1. An embedded **Case Audit Trail** timeline inside each case detail view (for admins inspecting a single case).
  2. A dedicated **Audit Trail** tab in the Admin Dashboard (for cross-case accountability, search, filtering, and export).
- **Captured Events & Detail Level (Confirmed)**: Records **case views**, **evidence file previews/downloads**, **case messages & resolution requests**, **audit exports**, and **all case field mutations** with exact **before → after diffs** (status, severity, assigned officer, referral authority, triage notes, immediate safety assessment, evidence uploads).
- **Export Capability (Confirmed)**: Filterable **CSV export** with spreadsheet formula neutralization; every export action is itself logged as an audit event (`audit_exported`) so reviewers know who exported audit history and with which filters.
- **Recommended Default — View Deduplication Window**: Rapid repeated clicks on the same case by the same user within a short 60-second window are coalesced into a single `case_viewed` event so the log stays clean and signal-rich without losing distinct access sessions.

---

## 1. Overview & Core Concept

- **What It Does**: Establishes a tamper-resistant, chronological chain of custody for every confidential incident report in CampuSaya. Whenever any authenticated staff member opens a case, views or downloads an attached evidence file, sends a case message, requests resolution, or changes any triage/assignment field, the system automatically appends an immutable audit record containing the actor's identity, role, timestamp, action type, summary, and structured field-level diffs.
- **Target Audience / Persona**: School Safety Super Administrators and Administrators responsible for data privacy compliance, internal oversight, and incident-handling accountability.
- **Key Value**: Answers *"Who accessed this confidential student case, when did they view the evidence, and what exactly did they change?"* in seconds—both at the individual case level and across the entire institution.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Automatic Background Recording (Zero Friction for Staff)**
   - When any staff member selects a case in the Case Queue, opens/downloads an evidence file, posts a message, uploads officer evidence, requests resolution, or saves changes to status/severity/assignment/triage notes, an immutable audit record is silently recorded on the backend and persisted to Firestore.
   - No extra forms or manual logging steps are required from case workers.

2. **Per-Case Audit Trail (Inside Case Details Panel)**
   - Visible strictly to Super Admins and Admins within the selected case view.
   - Displays a compact, chronological activity stream showing who viewed the case, who opened specific evidence files (by filename), who sent messages, and what fields changed—with inline `Old Value → New Value` diff rows.
   - Includes a quick action filter (`All`, `Views`, `Changes`, `Evidence`, `Messages`), a live refresh button, and a direct `"Export Case CSV"` action.

3. **Global Audit Trail Tab (Admin Dashboard)**
   - Accessible from the main Admin navigation bar exclusively for Super Admins and Admins.
   - **Summary Strip**: Quiet, single-elevation horizontal metric bar showing real live counts derived from the loaded trail (Total Events, Case Views, Field Changes, Evidence Accesses, Unique Actors) in tabular numerals.
   - **Filter & Search Bar**:
     - Free-text search by tracking code (e.g., `CS-8079-88B2`), actor name/username, evidence filename, or change summary.
     - Action category segmented filter (`All`, `Viewed`, `Changed`, `Evidence`, `Messages`, `Exports`).
     - Actor dropdown filter and date-range picker (`From` / `To`).
     - Primary action button: `"Export Filtered CSV"` (respects active filters and logs an `audit_exported` entry).
   - **High-Density Audit Table**: Compact scannable rows (`40px–44px` base height) with vertical scroll and pagination (`10`, `25`, `50` per page). Each row displays:
     - Monospace tabular timestamp (`YYYY-MM-DD HH:mm:ss`)
     - Action type with semantic text indicator (never hue-only; paired with clear verb label)
     - Actor full name, username, and role as clean unboxed metadata (`Name · @username · Role`)
     - Case Tracking Code (clickable link that jumps directly to that case in the Cases tab)
     - Summary & expandable inline **Before → After** diff breakdown when a case field was modified.
   - **Complete States**:
     - *Loading*: Matching skeleton table rows.
     - *Empty / No Matches*: Clear explanation with a `"Reset Filters"` button.
     - *Error*: Inline recoverable alert banner with `"Retry"` control.

### Visual Identity & Theme

- **Aesthetic Direction**: High-trust institutional security ledger seamlessly integrated with CampuSaya's existing dark slate operations console (`slate-950` canvas, `slate-900` structural surfaces, `slate-800` hairline 1px borders).
- **Color Palette & 60-30-10 Discipline**:
  - *60% Neutral Canvas*: Deep slate (`slate-950`).
  - *30% Structural Surfaces*: Flat `slate-900` panels separated by 1px hairline `slate-800` dividers (single-elevation depth; no nested card sandwiches or thick left accent bars).
  - *10% Semantic & Action Accents*: Emerald (`emerald-400`) for primary export/confirm actions, Sky (`sky-400`) for view events, Amber (`amber-400`) for field mutations, Rose (`rose-400`) for sensitive evidence accesses/exports—always paired with explicit text labels.
- **Typography & Metadata Discipline**:
  - Preserves the application's existing geometric sans hierarchy (`Plus Jakarta Sans` / project sans) paired with monospace tabular figures (`font-mono tabular-nums`) for all timestamps, tracking codes, counters, and diff values.
  - Zero-pill static metadata: timestamps, roles, and usernames render as clean unboxed inline text separated by typographic middots (`·`), reserving button/segmented styling strictly for interactive filter controls.
- **Interactive Feedback**: Row expansion and filter transitions settle within `≤ 200ms` using opacity/transform only, with an unobtrusive toast confirmation when CSV exports complete.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Dedicated Append-Only Audit Collection vs. Embedded Array on Incident Documents**
  - *Chosen Approach*: Store all view and change events in a dedicated Firestore collection (`case_audit_logs`) indexed by `incidentId`, `trackingCode`, `actorId`, `actionType`, and `timestamp`, while continuing to maintain the compact workflow milestones on the incident record.
  - *Why*: Embedding every view and evidence-open event inside the incident document would rapidly bloat the 1 MB Firestore document limit and make cross-case global filtering slow. A dedicated collection scales cleanly, enforces append-only immutability in Firestore rules (`allow update, delete: if false`), and enables fast cross-case queries.
  - *Alternatives Considered*: Appending view logs to the incident's existing `auditLog` array — rejected due to document size limits and inability to efficiently query global activity across all cases.

- **Decision 2: Structured Field-Level Diffs Captured Server-Side**
  - *Chosen Approach*: Compute field-level before/after diffs (`{ field, label, before, after }[]`) on the server immediately before applying updates to an incident, using the authenticated session user as the authoritative actor.
  - *Why*: Prevents clients from spoofing actor names, timestamps, or omitting changed fields, while giving admins an exact, human-readable side-by-side record of every modification.
  - *Alternatives Considered*: Free-text log strings only — rejected because admins need structured visibility into exact previous vs. new values for compliance reviews.

- **Decision 3: 60-Second View Event Deduplication**
  - *Chosen Approach*: Deduplicate repeated `case_viewed` logs for the same `(actorId, incidentId)` pair within 60 seconds, while always recording every distinct evidence preview/download and every field change immediately.
  - *Why*: Prevents noisy duplicate rows when a user toggles tabs or refreshes a case rapidly, while preserving complete accuracy for actual access sessions and every evidence access.
  - *Alternatives Considered*: Logging every re-render or polling fetch — rejected because background polling would flood the audit ledger with thousands of false views.

- **Decision 4: Hybrid Full-Stack + Direct Firestore Resilience**
  - *Chosen Approach*: Route audit logging, querying, and CSV export through authenticated Express API endpoints (`super_admin` / `admin` enforced server-side), with seamless Direct Firestore fallback when running in static-only deployment mode.
  - *Why*: Guarantees full accountability both on the Express server environment and on static deployments without losing audit continuity.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram

```text
┌───────────────────────────────────────────────────────────────────────────┐
│                         CampuSaya Admin Portal                            │
│                                                                           │
│  ┌───────────────────────────────┐    ┌────────────────────────────────┐  │
│  │   Case Queue & Case Details   │    │    Global Audit Trail Tab      │  │
│  │  • On case select -> log view │    │   (Super Admin & Admin Only)   │  │
│  │  • On evidence open -> log    │    │  • Live metric summary strip   │  │
│  │  • On save/message -> server  │    │  • Search, action, actor, date │  │
│  │  • Embedded Case Audit Panel  │───▶│  • Paginated ledger + diffs    │  │
│  │    (Super Admin & Admin only) │    │  • Filterable CSV export       │  │
│  └──────────────┬────────────────┘    └───────────────┬────────────────┘  │
└─────────────────┼─────────────────────────────────────┼───────────────────┘
                  │ Authenticated Bearer Token          │
                  ▼                                     ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                      Express API & Audit Engine                           │
│                                                                           │
│  POST /api/audit/case-view        -> Any staff (logs view / evidence)     │
│  PATCH /api/case-manager/incidents/:id -> Computes before/after diffs     │
│  POST /api/incidents/:code/messages    -> Logs message & attachments      │
│  POST /api/incidents/:code/request-resolution -> Logs resolution request  │
│  POST /api/case-manager/incidents/:id/evidence -> Logs officer upload     │
│  GET  /api/admin/audit-trail      -> Super Admin & Admin only (filtered)  │
│  GET  /api/admin/audit-trail/export -> Super Admin & Admin CSV + meta-log │
└─────────────────────────────────┬─────────────────────────────────────────┘
                                  │ Append-Only Sync + Blueprint Schema
                                  ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                      Firebase Firestore Database                          │
│                                                                           │
│  Collection: /case_audit_logs/{entryId}                                   │
│  • Append-only rules (create validated, update/delete strictly denied)    │
│  • Indexed by incidentId, trackingCode, actorId, actionType, timestamp    │
└───────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State

- **`CaseAuditEvent` Entity** (stored in Firestore `/case_audit_logs/{entryId}` and synchronized in `firebase-blueprint.json`):
  - `id`: Unique immutable identifier (`aud_<timestamp>_<hex>`)
  - `incidentId` & `trackingCode`: Case references (or `GLOBAL` for cross-case export events)
  - `actionType`: One of `case_viewed`, `case_changed`, `evidence_viewed`, `evidence_downloaded`, `evidence_uploaded`, `message_sent`, `resolution_requested`, `audit_exported`
  - `actorId`, `actorUsername`, `actorFullName`, `actorRole`: Authoritative identity of the staff member performing the action
  - `summary`: Plain-English one-line description of the event
  - `changes`: Optional bounded list of structured field diffs (`{ field, label, before, after }`)
  - `metadata`: Optional bounded context (e.g., evidence filename, message attachment count, applied export filter summary)
  - `ipAddress` & `userAgent`: Request origin context (sanitized and bounded)
  - `timestamp`: ISO-8601 server-generated timestamp

### Interactive Component & State Mapping

- **Case Selection & Evidence View Triggers**: Selecting a case in the queue fires a single deduplicated `POST /api/audit/case-view` (`case_viewed`); clicking preview or download on any evidence file fires `evidence_viewed` / `evidence_downloaded` with the file's name and type. Background polling refreshes never trigger view logs.
- **Case Mutation Hooks**: Saving status, severity, officer assignment, referral authority, triage notes, immediate safety assessment, officer evidence uploads, staff replies, or resolution requests automatically records a `case_changed` / `message_sent` / `evidence_uploaded` / `resolution_requested` entry with exact field diffs and broadcasts a real-time SSE update so open Audit Trail views stay fresh.
- **Per-Case Audit Panel**: Fetches `/api/admin/audit-trail?incidentId=...` (only when `currentUser.role` is `super_admin` or `admin`), supports category filtering (`All`, `Views`, `Changes`, `Evidence`, `Messages`), expandable diff rows, manual refresh, and one-click per-case CSV export.
- **Global Audit Trail Tab**: Maintains filter state (`search`, `actionType`, `actorId`, `dateFrom`, `dateTo`, `page`, `pageSize`), fetches filtered entries from `/api/admin/audit-trail`, lets admins click any tracking code to jump straight to that case, and triggers `/api/admin/audit-trail/export` to download a sanitized CSV while immediately recording the export event in the ledger.

### Security & Privacy Safeguards

- **Strict Role Enforcement**: All audit-trail read and export endpoints enforce server-side authentication and restrict access exclusively to `super_admin` and `admin`; unauthorized roles receive `403 Forbidden`, and the UI hides all audit views from non-admin staff.
- **Tamper-Proof Append-Only Storage**: Firestore security rules validate every audit entry's schema and field length bounds on creation and explicitly block all `update` and `delete` operations so audit history cannot be altered or erased.
- **Safe CSV Export**: Every exported CSV cell neutralizes spreadsheet formula prefixes (`=`, `+`, `-`, `@`, tabs) and logs who ran the export along with the active filter criteria.
- **Confidential Narrative Protection**: Field diffs summarize sensitive note updates safely without exposing encrypted raw evidence binaries or student PIN hashes.
