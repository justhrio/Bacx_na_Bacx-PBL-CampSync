# CampusSync Design System (`DESIGN.md`)

**Architecture:** Hand-coded **Sneat Bootstrap 5** admin dashboard architecture (`themeselection/sneat-bootstrap-html-laravel-admin-template-free`) tailored for **Asia Pacific College (APC) Student Activities Office**, with 100% real template/official assets (zero AI-generated SVGs) and strict 1:1 `UC-01`–`UC-08` functional fidelity.

## 1. Real Assets (Zero AI-Generated Graphics)

- **Brand Emblem & Favicon:** Official Asia Pacific College Seal (`public/assets/img/apc-seal.webp`, `public/assets/img/apc-icon.png`) sourced from `apc.edu.ph`.
- **User Avatars:** Real photographic avatars (`public/assets/img/avatars/1.png`, `5.png`, `6.png`, `7.png`) from `themeselection/sneat-bootstrap-html-laravel-admin-template-free`.
- **Dashboard Illustration & Icons:** `public/assets/img/illustrations/man-with-laptop.png` and `public/assets/img/icons/unicons/*.png` from Sneat.
- **Official APC School Calendar:** AY 2026–2027 Collegiate Calendar and 2nd Trimester College Calendar PNGs sourced from `apc.edu.ph` (Office of the Registrar).
- **Icons & Typography:** `Public Sans` (UI/body) + `IBM Plex Mono` (RA 8792 SHA-256 hashes, IDs, dates) + `Boxicons` (`bx bx-*`) primary navigation icons.

## 2. Hand-Coded Sneat Layout & Palette Standards

- **Canvas & Surfaces:** Warm light gray `#f5f5f9` canvas, crisp `#ffffff` paper surfaces with Sneat elevation `0 0.125rem 0.375rem 0 rgba(34, 48, 62, 0.08)`, `#384551` headings, `#566a7f` body ink, `#e4e6e8` hairlines.
- **Brand Primary:** Asia Pacific College Navy (`#1b3b6f`) — avoiding purple/neon AI tropes while matching APC's institutional identity.
- **Shell Structure:**
  - Full-height vertical `.layout-menu` sidebar (`260px` wide, `top: 0` to `bottom: 0`) with official APC seal header, right-edge collapse chevron on desktop, and clean full-height mobile drawer (`< 1200px`).
  - Detached floating `.layout-navbar` (`container-xxl`, `#ffffff`, soft shadow) with live search/breadcrumb on the left and photographic `.sneat-avatar.avatar-online` dropdown on the right.
- **Authentication (`UC-01`):** Centered Sneat `auth-login-basic` card on `#f5f5f9` with subtle corner geometric accents, official APC seal, email/password + eye toggle + Remember Me, zero `Create Account`, zero spec-doc jargon.
- **Semantic Status Pills:** Sneat `.bg-label-primary`, `.bg-label-success`, `.bg-label-warning`, `.bg-label-danger`, `.bg-label-info`, `.bg-label-secondary`.

## 3. Strict 1:1 Use Case Mapping (`UC-01` – `UC-08`)

- **UC-01:** Role-based Sign In across all 3 portals (`email`, `password`, show password, Remember Me; no Create Account).
- **UC-02:** Facilitator Registry (with Sneat avatars) + Institutional Mailing List CRUD (Admin).
- **UC-03:** Facilitator Home (Announcements first + official APC School Calendar) + Attachments-first Submit Proposal with automatic APF auto-fill + Edit & Resubmit + silent background compliance check.
- **UC-04:** P1–P3 Priority Queue + inline PDF viewer + Document Verification Summary + human-only Approve (RA 8792 SHA-256), Request Revision, Reject (Admin & Dept Head).
- **UC-05:** Post-Event Surveys (5–8 questions, custom questions, Publish/Close, public `/survey/:token`).
- **UC-06:** Institutional Announcements (Admin/Dept Head publish → Facilitator sees first at top of Home).
- **UC-07:** Live Event Reports & Engagement Analytics + CSV export (Admin/Dept Head) + read-only org reports (Facilitator).
- **UC-08:** Automated BCC Email Syndication + Preview Modal + Dispatch Log & Retry (Admin).
