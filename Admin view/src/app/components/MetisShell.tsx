import React, { useEffect, useRef, useState } from "react";

export interface MetisNavChildItem {
  id: string;
  label: string;
  badge?: string | number;
  badgeVariant?: "primary" | "danger" | "warning" | "secondary" | "success";
}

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
  /** Optional nested dropdown items (Twitch-style sidebar accordion) */
  children?: MetisNavChildItem[];
}

export interface MetisBreadcrumbItem {
  label: string;
  onClick?: () => void;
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
  pageTitle: string;
  pageSubtitle?: string;
  breadcrumbs?: MetisBreadcrumbItem[];
  pageActions?: React.ReactNode;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}

const BADGE_CLASSES: Record<NonNullable<MetisNavItem["badgeVariant"]>, string> = {
  primary: "bg-label-primary",
  danger: "bg-label-danger",
  warning: "bg-label-warning",
  secondary: "bg-label-secondary",
  success: "bg-label-success",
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
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    navItems.forEach((item) => {
      if (item.children?.some((c) => c.id === activeNavId)) {
        initial[item.id] = true;
      }
    });
    return initial;
  });
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    navItems.forEach((item) => {
      if (item.children?.some((c) => c.id === activeNavId)) {
        setOpenGroups((prev) => (prev[item.id] ? prev : { ...prev, [item.id]: true }));
      }
    });
  }, [activeNavId, navItems]);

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
        {/* Full-Height Vertical Sidebar */}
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
                width={30}
                height={30}
                className="flex-shrink-0"
              />
              <span className="app-brand-text">CampusSync</span>
            </button>

            <button
              type="button"
              className="btn btn-sm btn-link text-secondary p-1 d-xl-none"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
            >
              <i className="bx bx-x fs-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            className="layout-menu-toggle-btn d-none d-xl-flex"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <i className="bx bx-chevron-left" style={{ fontSize: "1rem" }} aria-hidden="true" />
          </button>

          <ul className="menu-inner">
            {navItems.map((item) => {
              const hasChildren = Boolean(item.children && item.children.length > 0);
              const hasActiveChild = Boolean(
                item.children?.some((child) => child.id === activeNavId)
              );
              const isActive = !hasChildren && item.id === activeNavId;
              const isOpen = hasChildren && Boolean(openGroups[item.id]);
              const badgeClass = BADGE_CLASSES[item.badgeVariant ?? "secondary"];

              return (
                <React.Fragment key={item.id}>
                  {item.section && (
                    <li className="menu-header">
                      <span>{item.section}</span>
                    </li>
                  )}
                  <li
                    className={`menu-item${isActive ? " active" : ""}${
                      hasChildren ? " has-sub" : ""
                    }${isOpen ? " open" : ""}${hasActiveChild ? " has-active-child" : ""}`}
                  >
                    <button
                      type="button"
                      className="menu-link"
                      aria-current={isActive ? "page" : undefined}
                      aria-expanded={hasChildren ? isOpen : undefined}
                      title={sidebarCollapsed ? item.label : undefined}
                      onClick={() => {
                        if (hasChildren) {
                          if (sidebarCollapsed) {
                            setSidebarCollapsed(false);
                            setOpenGroups((prev) => ({ ...prev, [item.id]: true }));
                          } else {
                            setOpenGroups((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
                          }
                        } else {
                          handleSelectNavItem(item.id);
                        }
                      }}
                    >
                      <i
                        className={`menu-icon ${resolveMenuIconClass(item.icon)}`}
                        aria-hidden="true"
                      />
                      <span className="menu-label text-truncate">{item.label}</span>
                      {!hasChildren &&
                        item.badge !== undefined &&
                        item.badge !== "" &&
                        item.badge !== 0 && (
                          <span
                            className={`badge rounded-1 ms-auto menu-badge tabular-nums ${badgeClass}`}
                          >
                            {item.badge}
                          </span>
                        )}
                      {hasChildren && (
                        <i className="bx bx-chevron-down menu-caret" aria-hidden="true" />
                      )}
                    </button>

                    {hasChildren && isOpen && (
                      <ul className="menu-sub">
                        {item.children!.map((child) => {
                          const childActive = child.id === activeNavId;
                          const childBadgeClass =
                            BADGE_CLASSES[child.badgeVariant ?? "secondary"];
                          return (
                            <li
                              key={child.id}
                              className={`menu-sub-item${childActive ? " active" : ""}`}
                            >
                              <button
                                type="button"
                                className="menu-sub-link"
                                aria-current={childActive ? "page" : undefined}
                                onClick={() => handleSelectNavItem(child.id)}
                              >
                                <span className="text-truncate">{child.label}</span>
                                {child.badge !== undefined &&
                                  child.badge !== "" &&
                                  child.badge !== 0 && (
                                    <span
                                      className={`badge rounded-1 ms-auto tabular-nums ${childBadgeClass}`}
                                    >
                                      {child.badge}
                                    </span>
                                  )}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                </React.Fragment>
              );
            })}
          </ul>

          <div className="menu-footer">
            <button
              type="button"
              className="menu-link text-danger w-100 mx-0"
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
          {/* Detached Floating Top Navbar */}
          <nav id="layout-navbar" className="layout-navbar" aria-label="Top navigation">
            <button
              type="button"
              className="btn btn-sm btn-link text-secondary p-1 d-xl-none"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
            >
              <i className="bx bx-menu fs-3" aria-hidden="true" />
            </button>

            {onSearchChange ? (
              <div className="layout-navbar-search">
                <i className="bx bx-search fs-5 text-muted" aria-hidden="true" />
                <input
                  type="search"
                  className="form-control"
                  placeholder={searchPlaceholder}
                  value={searchValue ?? ""}
                  onChange={(e) => onSearchChange(e.target.value)}
                  aria-label={searchPlaceholder}
                />
              </div>
            ) : (
              <div className="d-flex align-items-center gap-2 text-muted small min-w-0">
                <img
                  src="/assets/img/campussync-mark.svg"
                  alt=""
                  width={24}
                  height={24}
                  className="d-xl-none flex-shrink-0"
                />
                <span className="fw-semibold text-heading text-truncate">{portalLabel}</span>
              </div>
            )}

            {/* Right slot: Portal badge + clean text-only account menu (zero human profile icons) */}
            <div className="d-flex align-items-center gap-2 ms-auto flex-shrink-0">
              <span className="badge bg-label-primary d-none d-md-inline-flex align-items-center py-2 px-2">
                {portalBadge}
              </span>

              {headerActions}

              <div className="dropdown" ref={userMenuRef}>
                <button
                  type="button"
                  className="btn btn-sm btn-light border d-flex align-items-center gap-2 px-2 px-sm-3 py-1"
                  onClick={() => setUserMenuOpen((prev) => !prev)}
                  aria-expanded={userMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Account menu"
                >
                  <span
                    className="small fw-medium text-heading text-truncate"
                    style={{ maxWidth: 160 }}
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
                        <span className="badge bg-label-secondary">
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
                  <ol className="breadcrumb mb-0 small">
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
                              className="btn btn-link p-0 align-baseline small text-decoration-none"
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

              <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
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
                <span>&copy; 2026 CampusSync &middot; {portalLabel}</span>
                <span>Student Activities Event Clearance</span>
              </div>
            </footer>
          </div>
        </div>
      </div>
    </div>
  );
}

export default MetisShell;
