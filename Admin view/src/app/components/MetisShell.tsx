import React, { useEffect, useRef, useState } from "react";

export interface MetisNavItem {
  id: string;
  label: string;
  /** Bootstrap Icon class name (e.g. "bi-speedometer2", "bi-clipboard-check") */
  icon: string;
  /** Optional subtle count badge */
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
  /** Optional live global search binding — omit on pages without search to avoid dead inputs */
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  /** Page header metadata */
  pageTitle: string;
  pageSubtitle?: string;
  breadcrumbs?: MetisBreadcrumbItem[];
  pageActions?: React.ReactNode;
  /** Optional right-side header slot (e.g. Sync button) */
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}

const BADGE_CLASSES: Record<NonNullable<MetisNavItem["badgeVariant"]>, string> = {
  primary: "bg-primary text-white",
  danger: "bg-danger text-white",
  warning: "bg-warning text-dark",
  secondary: "bg-secondary-subtle text-secondary-emphasis border",
  success: "bg-success text-white",
};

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
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  // Close user dropdown on outside click or Escape key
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

  // Close mobile sidebar on Escape or resize to desktop
  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileSidebarOpen(false);
    };
    const handleResize = () => {
      if (window.innerWidth >= 992) setMobileSidebarOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
    };
  }, [mobileSidebarOpen]);

  const handleToggleSidebar = () => {
    if (typeof window !== "undefined" && window.innerWidth < 992) {
      setMobileSidebarOpen((prev) => !prev);
    } else {
      setSidebarCollapsed((prev) => !prev);
    }
  };

  const handleSelectNavItem = (id: string) => {
    onSelectNav(id);
    setMobileSidebarOpen(false);
  };

  const homeId = navItems[0]?.id;

  return (
    <div className="admin-app">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div
        className={`admin-wrapper d-flex flex-column min-vh-100${
          sidebarCollapsed ? " sidebar-collapsed" : ""
        }`}
        id="admin-wrapper"
      >
        {/* Top Sticky Metis Navbar */}
        <header className="admin-header">
          <nav className="navbar navbar-expand-lg navbar-light bg-white border-bottom">
            <div className="container-fluid">
              {/* Brand */}
              <button
                type="button"
                className="navbar-brand d-flex align-items-center bg-transparent border-0 p-0"
                onClick={() => homeId && handleSelectNavItem(homeId)}
                aria-label={`CampusSync ${portalLabel}`}
              >
                <img
                  src="/assets/images/campussync-logo.svg"
                  alt=""
                  width={28}
                  height={28}
                  className="d-inline-block align-text-top me-2"
                />
                <span className="h4 mb-0 fw-bold text-primary-emphasis">CampusSync</span>
              </button>

              {/* Metis Hamburger / Collapse Toggle */}
              <button
                className={`hamburger-menu${sidebarCollapsed ? " is-active" : ""}`}
                type="button"
                onClick={handleToggleSidebar}
                aria-label="Toggle sidebar navigation"
                aria-expanded={mobileSidebarOpen || !sidebarCollapsed}
              >
                <i className="bi bi-list" aria-hidden="true" />
              </button>

              {/* Live Global Search (rendered only when wired by active portal) */}
              {onSearchChange && (
                <div className="search-container flex-grow-1 mx-4">
                  <div className="position-relative">
                    <input
                      type="search"
                      className="form-control"
                      placeholder={searchPlaceholder}
                      value={searchValue ?? ""}
                      onChange={(e) => onSearchChange(e.target.value)}
                      aria-label={searchPlaceholder}
                    />
                    <i
                      className="bi bi-search position-absolute top-50 end-0 translate-middle-y me-3"
                      aria-hidden="true"
                    />
                  </div>
                </div>
              )}

              {/* Right-Side Navbar Actions & User Profile Dropdown */}
              <div className="navbar-nav flex-row ms-auto align-items-center">
                <span className="navbar-portal-badge d-none d-lg-inline-flex align-items-center me-2">
                  {portalBadge}
                </span>

                {headerActions}

                <div className="dropdown" ref={userMenuRef}>
                  <button
                    className="btn btn-outline-secondary d-flex align-items-center"
                    type="button"
                    onClick={() => setUserMenuOpen((prev) => !prev)}
                    aria-expanded={userMenuOpen}
                    aria-haspopup="menu"
                    aria-label="Account menu"
                  >
                    <img
                      src="/assets/images/avatar-placeholder.svg"
                      alt=""
                      width={24}
                      height={24}
                      className="rounded-circle"
                    />
                    <span className="d-none d-md-inline text-truncate" style={{ maxWidth: 140 }}>
                      {userName}
                    </span>
                    <i className="bi bi-chevron-down small" aria-hidden="true" />
                  </button>

                  {userMenuOpen && (
                    <ul
                      className="dropdown-menu dropdown-menu-end show"
                      role="menu"
                      style={{ right: 0, left: "auto", minWidth: "14rem" }}
                    >
                      <li className="px-3 py-2">
                        <div className="fw-semibold small text-body text-truncate">
                          {userName}
                        </div>
                        <div
                          className="text-muted text-truncate"
                          style={{ fontSize: "0.75rem" }}
                        >
                          {userEmail}
                        </div>
                        <span className="badge bg-light text-secondary border mt-1 fw-medium">
                          {userRoleLabel || portalBadge}
                        </span>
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
                          <i className="bi bi-box-arrow-right" aria-hidden="true" />
                          <span>Exit to Login</span>
                        </button>
                      </li>
                    </ul>
                  )}
                </div>
              </div>
            </div>
          </nav>
        </header>

        {/* Mobile Sidebar Backdrop */}
        <div
          className={`sidebar-backdrop${mobileSidebarOpen ? " show" : ""}`}
          onClick={() => setMobileSidebarOpen(false)}
          aria-hidden="true"
        />

        {/* Authentic Metis Collapsible Sidebar */}
        <aside
          className={`admin-sidebar${mobileSidebarOpen ? " show" : ""}`}
          id="admin-sidebar"
          aria-label={portalLabel}
        >
          <div className="sidebar-content d-flex flex-column h-100">
            {/* Mobile Drawer Portal Identity */}
            <div className="d-lg-none d-flex align-items-center justify-content-between px-3 pb-3 mb-2 border-bottom">
              <div className="min-w-0">
                <div className="fw-semibold small text-body text-truncate">{portalLabel}</div>
                <div className="text-muted text-truncate" style={{ fontSize: "0.75rem" }}>
                  {userEmail}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => setMobileSidebarOpen(false)}
                aria-label="Close navigation menu"
              >
                <i className="bi bi-x-lg" aria-hidden="true" />
              </button>
            </div>

            <nav className="sidebar-nav flex-grow-1">
              <ul className="nav flex-column">
                {navItems.map((item) => {
                  const isActive = item.id === activeNavId;
                  const badgeClass =
                    BADGE_CLASSES[item.badgeVariant ?? "secondary"];
                  return (
                    <React.Fragment key={item.id}>
                      {item.section && (
                        <li className="nav-item mt-2">
                          <small className="text-muted fw-semibold text-uppercase">
                            {item.section}
                          </small>
                        </li>
                      )}
                      <li className="nav-item">
                        <button
                          type="button"
                          className={`nav-link${isActive ? " active" : ""}`}
                          aria-current={isActive ? "page" : undefined}
                          title={sidebarCollapsed ? item.label : undefined}
                          onClick={() => handleSelectNavItem(item.id)}
                        >
                          <i className={`bi ${item.icon}`} aria-hidden="true" />
                          <span className="text-truncate">{item.label}</span>
                          {item.badge !== undefined &&
                            item.badge !== "" &&
                            item.badge !== 0 && (
                              <span className={`badge rounded-pill ms-auto ${badgeClass}`}>
                                {item.badge}
                              </span>
                            )}
                        </button>
                      </li>
                    </React.Fragment>
                  );
                })}
              </ul>
            </nav>

            <div className="border-top pt-3 mt-3 px-2">
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm w-100 d-flex align-items-center justify-content-center gap-2"
                onClick={onLogout}
                title="Exit to Login"
              >
                <i className="bi bi-box-arrow-right" aria-hidden="true" />
                <span className="sidebar-exit-label">Exit to Login</span>
              </button>
            </div>
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="admin-main flex-grow-1" id="main-content">
          <div className="container-fluid p-3 p-md-4">
            {/* Mobile Live Search Input (header search hides below 768px per Metis spec) */}
            {onSearchChange && (
              <div className="d-md-none mb-3">
                <div className="position-relative">
                  <input
                    type="search"
                    className="form-control pe-5"
                    placeholder={searchPlaceholder}
                    value={searchValue ?? ""}
                    onChange={(e) => onSearchChange(e.target.value)}
                    aria-label={searchPlaceholder}
                  />
                  <i
                    className="bi bi-search position-absolute top-50 end-0 translate-middle-y me-3 text-muted"
                    aria-hidden="true"
                  />
                </div>
              </div>
            )}

            {/* Breadcrumbs */}
            {breadcrumbs && breadcrumbs.length > 0 && (
              <nav aria-label="breadcrumb" className="mb-2">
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

            {/* Metis Page Header Bar */}
            <div className="d-flex justify-content-between align-items-center mb-4">
              <div className="min-w-0">
                <h1 className="h3 mb-0 fw-semibold">{pageTitle}</h1>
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
          </div>
        </main>

        {/* Clean Institutional Footer */}
        <footer className="admin-footer mt-auto">
          <div className="container-fluid px-3 px-md-4">
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 small text-muted">
              <span>
                CampusSync &middot; {portalLabel}
              </span>
              <span>Asia Pacific College &middot; RA 8792 &amp; RA 10173</span>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}

export default MetisShell;
