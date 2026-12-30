# CampusSync Design System (`DESIGN.md`)

**Thesis:** CampusSync is an institutional event-clearance and academic governance workspace for Asia Pacific College (APC) Student Activities Office, built on Metis v1.0.0 (Bootstrap 5.3) with high-density tabular discipline and zero marketing or AI-template ornament.

---

## 1. Non-Negotiable Visual Rules (De-AI Guardrails)

- **No gradients, no glassmorphism, no glowing shadows:** Every static panel uses a solid surface (`#FFFFFF`) over a restrained neutral canvas (`#F6F7F9`) with `1px solid #DFE3EA` hairline borders and `box-shadow: none`. Shadows are reserved strictly for floating layers (dropdowns, modals, mobile drawer).
- **One deliberate institutional accent:** **APC Navy (`#1B3B6F`)** replaces generic Tailwind `#2563eb`. Accent marks primary buttons, active nav rail (`2px`), links, and focus rings—never decorative icon squares or pastel background washes.
- **No overused default fonts:** Use **IBM Plex Sans** (UI/body) paired with **IBM Plex Mono** (RA 8792 SHA-256 hashes, proposal IDs, timestamps, numeric figures). Enable `font-variant-numeric: tabular-nums` on every counter, score, date, and table column.
- **Break the uniform 4-card icon-tile skeleton:** Use a unified **1px Hairline Metric Strip (`.cs-metric-strip`)** for KPI summaries and proposal logistics metadata instead of repeating four boxed-icon cards on every view.
- **Unified iconography:** Use **Bootstrap Icons (`bi-*`)** exclusively at consistent weight and size. Zero emojis in UI controls. Omit decorative icons next to static `card-title` section headers.
- **Direct institutional copy:** Name workspaces by function (`Facilitator Workspace`, `Admin Coordinator Workspace`, `Department Head Workspace`) instead of brochure greetings (`"Welcome back, ..."`). No invented statistics, marketing slogans, or filler kicker labels.

---

## 2. Design Tokens

| Token | Value | Usage |
| :--- | :--- | :--- |
| `$primary` | `#1B3B6F` | Primary CTA, active nav rail, focus ring, primary chart series |
| `--bs-primary-text-emphasis` | `#142D57` | High-contrast primary text on light ground |
| `--surface-app` | `#F6F7F9` | Page canvas |
| `--surface-panel` | `#FFFFFF` | Cards, tables, forms, top navbar, sidebar |
| `--surface-sunken` | `#EFF1F5` | Subtle inset panels, table headers, login aside |
| `--bs-border-color` | `#DFE3EA` | 1px structural hairlines |
| `--ink-primary` | `#12161F` | Headings, table values, primary labels |
| `--ink-secondary` | `#4B5565` | Body copy, form labels |
| `--ink-muted` | `#6B7280` | Metadata, timestamps, helper text |
| `$success` | `#15803D` | Approved / Complete status pills |
| `$warning` | `#B45309` | Needs Revision / P2 status pills |
| `$danger` | `#B91C1C` | Rejected / P1 Urgent / Defect alerts |
| `$font-family-sans-serif` | `"IBM Plex Sans", system-ui, sans-serif` | All UI copy & headings |
| `$font-family-monospace` | `"IBM Plex Mono", ui-monospace, monospace` | SHA-256 hashes, IDs, logs |

---

## 3. Component Primitives (Layered on Metis v1.0.0)

- **`.cs-metric-strip`:** Flat white panel (`1px` border, `8px` radius) divided into equal-width hairline columns (`2×2` on mobile, `4×1` on desktop). Label (`11px`, uppercase, `0.06em` tracking, muted ink), figure (`24px`, semibold, `tabular-nums`), concise 1-line descriptor. Zero decorative icon boxes.
- **`.cs-notice-featured`:** Flat white announcement item with a `3px solid var(--bs-primary)` left accent bar—no pastel blue card fills.
- **Dense Data Tables (`.table`):** Crisp `1px` borders, `table-light` sticky-feel headers (`11px` uppercase muted labels), `tabular-nums`, inline action controls, full-row click or explicit inspect button.
- **Mobile Shell (`< 992px`):** Fixed light `.admin-header` (`56px`, `z-index: 1042`) stays crisp white above `.sidebar-backdrop` (`top: 56px`, `z-index: 1040`) and offcanvas `.admin-sidebar` (`top: 56px`, `z-index: 1041`).

---

## 4. Strict 1:1 Use Case Schematic (`UC-01` – `UC-08`)

| UC | Scope | Portals | Key UI Zones & Rules |
| :--- | :--- | :--- | :--- |
| **UC-01** | Login User | All 3 | School-issued email + password + Show Password + Remember Me. **Zero Create Account.** |
| **UC-02** | Multi-Tenant Governance | Admin | Facilitator Registry (search/filter) + Institutional Mailing List CRUD (`institutional_recipients`). |
| **UC-03** | Manage Event Proposals | Facilitator | Announcements first + Official APC School Calendar on Home; Attachments-first Submit Proposal with automatic APF auto-fill + Edit & Resubmit + silent background compliance pre-check. Routing flag (`With-Budget` / `No-Budget`) only—zero budget auditing. |
| **UC-04** | Manage Proposal Approvals | Admin, Dept Head | P1–P3 Priority Queue (days remaining, crowd size, venue, external guests), inline PDF view, Document Verification Summary, human-only Approve (RA 8792 SHA-256), Request Revision, Reject. |
| **UC-05** | Manage Event Surveys | Admin, Dept Head | Generate 5–8 questions, custom questions, Publish/Close, public unauthenticated `/survey/:token` route. |
| **UC-06** | Manage Announcements | Admin, Dept Head → Facilitator | Publish notices (`published_at DESC`); Facilitator sees latest notice first at top of Home. |
| **UC-07** | Manage Event Reports | All 3 | Live turnout & feedback diagnostics; CSV export on Admin/Dept Head; org-scoped read-only on Facilitator. |
| **UC-08** | Push Approved Events via Email | Admin | Automated BCC dispatch upon survey publication, Email Preview Modal, Dispatch Log with Retry. |
