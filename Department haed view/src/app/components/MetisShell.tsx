import React, { useEffect, useRef, useState } from "react";

export interface MetisNavItem {
  id: string;
  label: string;
  /** Icon name (supports Boxicons bx-* or Bootstrap Icons bi-* mapped cleanly to Boxicons) */
  icon: string;
  /** Optional count badge */
  badge?: string | number;
  /** Optional badge color variant */
  badgeVariant?: "primary" | "danger" | "warning" | "secondary" | "success";
  /** Optional section heading rendered above this nav item */
  section?: string;
}

export interface MetisBreadcrumbItem {
  label: string;
  onClick?: () => void;
}

export interface MetisHeaderStat {
  label: string;
  value: string | number;
  tone?: "default" | "danger" | "warning" | "success" | "primary";
  onClick?: () => void;
  title?: string;
}

export interface MetisShellProps {
  portalLabel: string;
  portalBadge: string;
  navItems: MetisNavItem[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  userName: string;
  userEmail: string;
  userRoleLabel?: string;
  onLogout: () => void;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  headerStats?: MetisHeaderStat[];
  pageTitle: string;
  pageSubtitle?: string;
  breadcrumbs?: MetisBreadcrumbItem[];
  pageActions?: React.ReactNode;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}

const BADGE_CLASSES: Record<NonNullable<MetisNavItem["badgeVariant"]>, string> = {
  primary: "bg-primary text-white",
  danger: "bg-danger text-white",
  warning: "bg-warning text-dark",
  secondary: "bg-secondary text-white",
  success: "bg-success text-white",
};

const BI_TO_BX_MAP: Record<string, string> = {
  "bi-speedometer2": "bx bx-home-circle",
  "bi-file-earmark-plus": "bx bx-file-blank",
  "bi-folder2-open": "bx bx-folder-open",
  "bi-bar-chart-line": "bx bx-bar-chart-alt-2",
  "bi-clipboard-check": "bx bx-task",
  "bi-ui-checks": "bx bx-list-check",
  "bi-envelope-at": "bx bx-envelope",
  "bi-people": "bx bx-group",
  "bi-graph-up": "bx bx-line-chart",
};

function resolveMenuIconClass(icon: string): string {
  if (icon.startsWith("bx ")) return icon;
  if (icon.startsWith("bx-")) return `bx ${icon}`;
  return BI_TO_BX_MAP[icon] || `bi ${icon}`;
}

export function MetisShell({
  portalLabel,
  portalBadge,
  navItems,
  activeNavId,
  onSelectNav,
  userName,
  userEmail,
  userRoleLabel,
  onLogout,
  searchValue,
  onSearchChange,
  searchPlaceholder = "Search...",
  headerStats,
  pageTitle,
  pageSubtitle,
  breadcrumbs,
  pageActions,
  headerActions,
  children,
}: MetisShellProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Twitch-style global keyboard shortcut (Ctrl + /) to focus top search input
  useEffect(() => {
    if (!onSearchChange) return;
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "/") {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [onSearchChange]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [userMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileMenuOpen(false);
    };
    const handleResize = () => {
      if (window.innerWidth >= 1200) setMobileMenuOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
    };
  }, [mobileMenuOpen]);

  const handleSelectNavItem = (id: string) => {
    onSelectNav(id);
    setMobileMenuOpen(false);
  };

  const homeId = navItems[0]?.id;

  return (
    <div
      className={`layout-wrapper layout-content-navbar${
        sidebarCollapsed ? " layout-menu-collapsed" : ""
      }`}
    >
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div className="layout-container">
        {/* Dark Charcoal Docked Sidebar (APC RAMS #343a40 + Twitch Collapsible Rail) */}
        <aside
          id="layout-menu"
          className={`layout-menu menu-vertical${mobileMenuOpen ? " show" : ""}`}
          aria-label={portalLabel}
        >
          <div className="app-brand">
            <button
              type="button"
              className="app-brand-link"
              onClick={() => homeId && handleSelectNavItem(homeId)}
              aria-label={`CampusSync ${portalLabel}`}
            >
              <img
                src="/assets/img/campussync-mark.svg"
                alt="CampusSync"
                width={28}
                height={28}
                className="flex-shrink-0"
              />
              <span className="app-brand-text">CampusSync</span>
            </button>

            {/* Twitch-style inline collapse toggle on desktop */}
            <button
              type="button"
              className="cs-rail-toggle-btn d-none d-xl-inline-flex"
              onClick={() => setSidebarCollapsed((prev) => !prev)}
              aria-label={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
              title={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
            >
              <i
                className={`bx ${
                  sidebarCollapsed ? "bx-arrow-from-left" : "bx-arrow-from-right"
                } fs-5`}
                aria-hidden="true"
              />
            </button>

            {/* Mobile close button */}
            <button
              type="button"
              className="cs-rail-toggle-btn d-xl-none"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
            >
              <i className="bx bx-x fs-4" aria-hidden="true" />
            </button>
          </div>

          <ul className="menu-inner">
            {navItems.map((item) => {
              const isActive = item.id === activeNavId;
              const badgeClass = BADGE_CLASSES[item.badgeVariant ?? "secondary"];
              return (
                <React.Fragment key={item.id}>
                  {item.section && (
                    <li className="menu-header">
                      <span>{item.section}</span>
                    </li>
                  )}
                  <li className={`menu-item${isActive ? " active" : ""}`}>
                    <button
                      type="button"
                      className="menu-link"
                      aria-current={isActive ? "page" : undefined}
                      title={sidebarCollapsed ? item.label : undefined}
                      onClick={() => handleSelectNavItem(item.id)}
                    >
                      <i
                        className={`menu-icon ${resolveMenuIconClass(item.icon)}`}
                        aria-hidden="true"
                      />
                      <span className="menu-label text-truncate">{item.label}</span>
                      {item.badge !== undefined &&
                        item.badge !== "" &&
                        item.badge !== 0 && (
                          <span
                            className={`badge rounded-pill ms-auto menu-badge tabular-nums ${badgeClass}`}
                            style={{ fontSize: "0.7rem" }}
                          >
                            {item.badge}
                          </span>
                        )}
                    </button>
                  </li>
                </React.Fragment>
              );
            })}
          </ul>

          <div className="menu-footer">
            <button
              type="button"
              className="menu-link"
              onClick={onLogout}
              title="Log Out"
            >
              <i className="menu-icon bx bx-power-off" aria-hidden="true" />
              <span className="menu-footer-text">Log Out</span>
            </button>
          </div>
        </aside>

        {/* Mobile Overlay */}
        <div
          className={`layout-overlay${mobileMenuOpen ? " show" : ""}`}
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />

        {/* Right Layout Page */}
        <div className="layout-page">
          {/* Flush White Top Utility Bar with APC Gold 4px Bottom Stripe */}
          <nav id="layout-navbar" className="layout-navbar" aria-label="Top navigation">
            <button
              type="button"
              className="btn btn-sm btn-link text-secondary p-1 d-xl-none"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
            >
              <i className="bx bx-menu fs-4" aria-hidden="true" />
            </button>

            <div className="d-flex align-items-center gap-2 min-w-0">
              <img
                src="/assets/img/campussync-mark.svg"
                alt=""
                width={24}
                height={24}
                className="d-xl-none flex-shrink-0"
              />
              <span className="fw-semibold text-heading small text-truncate d-none d-sm-inline">
                {portalLabel}
              </span>
            </div>

            {/* Twitch-style compact live top stat tiles */}
            {headerStats && headerStats.length > 0 && (
              <div className="cs-topbar-stats ms-2" aria-label="Live workspace counters">
                {headerStats.map((stat) => {
                  const toneClass =
                    stat.tone === "danger"
                      ? "text-danger"
                      : stat.tone === "warning"
                      ? "text-warning-emphasis"
                      : stat.tone === "success"
                      ? "text-success"
                      : stat.tone === "primary"
                      ? "text-primary"
                      : "";
                  return (
                    <button
                      key={stat.label}
                      type="button"
                      className="cs-topbar-stat-tile"
                      onClick={stat.onClick}
                      title={stat.title || stat.label}
                    >
                      <span className={`cs-topbar-stat-val ${toneClass}`}>{stat.value}</span>
                      <span className="cs-topbar-stat-lbl">{stat.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Twitch-style compact global search with Ctrl + / shortcut */}
            {onSearchChange && (
              <div className="cs-topbar-search ms-auto ms-lg-3">
                <input
                  ref={searchInputRef}
                  type="search"
                  className="form-control"
                  placeholder={`${searchPlaceholder.replace(/\.\.\.$/, "")} (Ctrl + /)`}
                  value={searchValue ?? ""}
                  onChange={(e) => onSearchChange(e.target.value)}
                  aria-label={searchPlaceholder}
                />
                {searchValue ? (
                  <button
                    type="button"
                    className="cs-topbar-search-btn"
                    onClick={() => onSearchChange("")}
                    aria-label="Clear search"
                    title="Clear search"
                  >
                    <i className="bx bx-x fs-6" aria-hidden="true" />
                  </button>
                ) : (
                  <span className="cs-topbar-search-btn" aria-hidden="true">
                    <i className="bx bx-search fs-6" />
                  </span>
                )}
              </div>
            )}

            {/* Right slot: Clean RAMS-style text-only account dropdown (zero human profile icons) */}
            <div
              className={`d-flex align-items-center gap-2 flex-shrink-0${
                onSearchChange ? " ms-lg-auto" : " ms-auto"
              }`}
            >
              {headerActions}

              <div className="dropdown" ref={userMenuRef}>
                <button
                  type="button"
                  className="btn btn-sm btn-link text-decoration-none text-heading d-flex align-items-center gap-1 px-2 py-1"
                  onClick={() => setUserMenuOpen((prev) => !prev)}
                  aria-expanded={userMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Account menu"
                >
                  <span
                    className="small fw-semibold text-truncate"
                    style={{ maxWidth: 180 }}
                  >
                    {userName}
                  </span>
                  <i className="bx bx-chevron-down text-muted" aria-hidden="true" />
                </button>

                {userMenuOpen && (
                  <ul
                    className="dropdown-menu dropdown-menu-end show"
                    role="menu"
                    style={{ right: 0, left: "auto", minWidth: "14.5rem" }}
                  >
                    <li className="px-3 py-2">
                      <div className="fw-semibold small text-heading text-truncate">
                        {userName}
                      </div>
                      {userEmail && (
                        <div
                          className="text-muted text-truncate"
                          style={{ fontSize: "0.75rem" }}
                        >
                          {userEmail}
                        </div>
                      )}
                      <div className="mt-1">
                        <span className="badge bg-label-primary">
                          {userRoleLabel || portalBadge}
                        </span>
                      </div>
                    </li>
                    <li>
                      <hr className="dropdown-divider my-1" />
                    </li>
                    <li>
                      <button
                        type="button"
                        role="menuitem"
                        className="dropdown-item text-danger d-flex align-items-center gap-2"
                        onClick={() => {
                          setUserMenuOpen(false);
                          onLogout();
                        }}
                      >
                        <i className="bx bx-power-off" aria-hidden="true" />
                        <span>Log Out</span>
                      </button>
                    </li>
                  </ul>
                )}
              </div>
            </div>
          </nav>

          {/* Main Content Wrapper */}
          <div className="content-wrapper">
            <main id="main-content" className="container-xxl flex-grow-1 container-p-y">
              {breadcrumbs && breadcrumbs.length > 0 && (
                <nav aria-label="breadcrumb" className="mb-1">
                  <ol className="breadcrumb mb-0" style={{ fontSize: "0.78rem" }}>
                    {breadcrumbs.map((crumb, idx) => {
                      const isLast = idx === breadcrumbs.length - 1;
                      return (
                        <li
                          key={`${crumb.label}-${idx}`}
                          className={`breadcrumb-item${isLast ? " active" : ""}`}
                          aria-current={isLast ? "page" : undefined}
                        >
                          {!isLast && crumb.onClick ? (
                            <button
                              type="button"
                              className="btn btn-link p-0 align-baseline text-decoration-none"
                              style={{ fontSize: "0.78rem" }}
                              onClick={crumb.onClick}
                            >
                              {crumb.label}
                            </button>
                          ) : (
                            crumb.label
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </nav>
              )}

              <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3 pb-2 border-bottom">
                <div className="min-w-0">
                  <h1 className="h4 mb-0 fw-bold text-heading">{pageTitle}</h1>
                  {pageSubtitle && (
                    <p className="text-muted small mb-0 mt-1">{pageSubtitle}</p>
                  )}
                </div>
                {pageActions && (
                  <div className="d-flex flex-wrap align-items-center gap-2">
                    {pageActions}
                  </div>
                )}
              </div>

              {children}
            </main>

            <footer className="content-footer">
              <div className="container-xxl d-flex flex-wrap justify-content-between align-items-center gap-2 px-0">
                <span>
                  &copy; 2026 <strong>CampusSync</strong> &middot; {portalLabel}
                </span>
                <span>Student Activities Event Clearance &middot; AY 2026–2027</span>
              </div>
            </footer>
          </div>
        </div>
      </div>
    </div>
  );
}

export default MetisShell;
