# CampusSync Design System (`DESIGN.md`)

**Architecture:** Hand-coded institutional web application synthesizing real production patterns inspected directly from **APC RAMS (`rams.apc.edu.ph`)** and **Twitch Creator Dashboard (`dashboard.twitch.tv`)**, built on Bootstrap 5 + Boxicons + ApexCharts with strict 1:1 `UC-01`–`UC-08` functional fidelity.

## 1. Real-World Patterns Adopted from Live Dashboards

### From APC RAMS (`rams.apc.edu.ph` — AdminLTE 3 / Institutional ERP)
- **Flush Institutional Top Bar:** `56px` solid `#ffffff` navbar anchored by a `4px solid #e7ae41` (APC Gold) bottom border stripe and clean text-only user account menu on the right (zero human profile avatars).
- **Dark Charcoal Docked Sidebar (`#343a40`, `248px`):** Uppercase APC Gold (`#e7ae41`) domain headers, muted `#c2c7d0` nav links, and solid APC Gold (`#e7ae41`) active item fill with `#1f2d3d` ink.
- **Institutional Footer Bar:** Compact `#293a82` (APC Navy) bottom bar with crisp white/gold institutional labels.
- **Sharp ERP Surfaces & Striped Sortable Tables:** `#f4f6f9` canvas, `#ffffff` cards with `4px` radius and crisp `1px solid #dee2e6` borders, `.card-header` tint `rgba(0,0,0,0.025)`, striped data tables with interactive sortable column chevrons (`▲▼`), and top contextual status banner on Home.

### From Twitch Creator Dashboard (`dashboard.twitch.tv` — Interactive Creator Workspace)
- **Collapsible Icon Rail (`248px` → `56px`):** Inline collapse toggle docked inside the sidebar header (`←|`) rather than a floating overlap button.
- **Global Keyboard-Accessible Search (`Ctrl + /`):** Centered compact `32px` search bar in the top utility bar with keyboard shortcut focus and clear button.
- **Clickable Live Stat Tiles:** Flush `1px`-divided operational metric strips (clickable to filter/navigate immediately, tabular numbers).
- **Docked Multi-Pane Split Workspace (`UC-04` Pending Approvals):** Side-by-side collapsible P1–P3 queue rail (`340px`) + live inspection pane with instant switching, `Split View / Table View` toggle, and sticky human decision bar.

## 2. Brand & Asset Rules (User Requirements)

- **Logo:** Metis-styled geometric letter `C` mark (`public/assets/img/campussync-mark.svg`). Official Asia Pacific College seals/logos are intentionally omitted pending institutional permission.
- **Zero Human Profile Icons:** Text-only user dropdowns and clean data tables with zero photographic or silhouette avatars.
- **Login (`UC-01`):** Split-screen sign-in form on the left (`Welcome to CampusSync — Admin Coordinator` / `Activity Facilitator` / `Department Heads`, Remember Me, show/hide password, zero `Create Account`) and clean workspace art showcase (`public/assets/img/illustrations/man-with-laptop.png`) on the right.
- **Official APC School Calendar:** AY 2026–2027 Collegiate & 2nd Trimester PNGs (`apc.edu.ph`) on Facilitator Home, placed below Institutional Announcements, with zero Proposal Clearance Pipeline graph.

## 3. Strict 1:1 Use Case Mapping (`UC-01` – `UC-08`)

- **UC-01:** Role-based Sign In across all 3 portals (no Create Account).
- **UC-02:** Sortable Facilitator Registry (zero avatars) + tabbed Institutional Mailing List CRUD (`Distribution Lists` | `Dispatch Log` + `+ Add Alias` modal).
- **UC-03:** Facilitator Home (Announcements FIRST + APC School Calendar + Action Required Revisions) + Attachments-first Submit Proposal with automatic APF auto-fill + sortable Submitted Proposals with slide-over detail drawer.
- **UC-04:** Interactive Split-Pane / Table-View P1–P3 Priority Queue + inline PDF viewer + Document Verification Summary + human-only Approve (RA 8792 SHA-256), Request Revision, Reject.
- **UC-05:** Post-Event Surveys (customizable questions, Publish/Close, public `/survey/:token`).
- **UC-06:** Institutional Announcements (Admin/Dept Head broadcast → Facilitator sees first at top of Home).
- **UC-07:** Live Event Reports & Engagement Analytics + sortable ledger + CSV export (Admin/Dept Head) + read-only org reports (Facilitator).
- **UC-08:** Automated BCC Email Syndication + Preview Modal + Dispatch Log & Retry (Admin).
