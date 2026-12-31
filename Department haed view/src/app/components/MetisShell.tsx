import React, { useEffect, useMemo, useRef, useState } from "react";

export interface MetisNavChildItem {
  id: string;
  label: string;
  badge?: string | number;
  badgeVariant?: "primary" | "danger" | "warning" | "secondary" | "success";
}

export interface MetisNavItem {
  id: string;
  label: string;
  icon: string;
  badge?: string | number;
  badgeVariant?: "primary" | "danger" | "warning" | "secondary" | "success";
  section?: string;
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

type MobileDrawerMode = "closed" | "icons" | "expanded";

const THEME_STORAGE_KEY = "campussync_theme";

function readStoredTheme(): "light" | "dark" {
  if (typeof window === "undefined") return "light";
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

function readIsMobileViewport(): boolean {
  if (typeof window === "undefined") return false;
  return window.innerWidth < 1200;
}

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
  onLogout,
  searchValue,
  onSearchChange,
  searchPlaceholder = "Dashboard Search (Ctrl + /)",
  pageTitle,
  pageSubtitle,
  pageActions,
  headerActions,
  children,
}: MetisShellProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(readIsMobileViewport);
  const [mobileDrawerMode, setMobileDrawerMode] = useState<MobileDrawerMode>("closed");
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(readStoredTheme);
  const [quickQuery, setQuickQuery] = useState("");
  const [quickFocused, setQuickFocused] = useState(false);
  const [railFlyout, setRailFlyout] = useState<{
    itemId: string;
    top: number;
    left: number;
    pinned?: boolean;
  } | null>(null);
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
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const flyoutRef = useRef<HTMLDivElement>(null);
  const flyoutCloseTimerRef = useRef<number | null>(null);

  const flatNavTargets = useMemo(() => {
    const targets: Array<{ id: string; label: string; group?: string }> = [];
    navItems.forEach((item) => {
      if (item.children && item.children.length > 0) {
        item.children.forEach((child) => {
          targets.push({ id: child.id, label: child.label, group: item.label });
        });
      } else {
        targets.push({ id: item.id, label: item.label });
      }
    });
    return targets;
  }, [navItems]);

  const activeTabTitle = useMemo(() => {
    if (pageTitle && pageTitle.startsWith("Revise ")) {
      return pageTitle;
    }
    const match = flatNavTargets.find((t) => t.id === activeNavId);
    return match?.label || pageTitle;
  }, [flatNavTargets, activeNavId, pageTitle]);

  const quickMatches = useMemo(() => {
    if (onSearchChange) return [];
    const q = quickQuery.trim().toLowerCase();
    if (!q) return [];
    return flatNavTargets.filter(
      (t) =>
        t.label.toLowerCase().includes(q) ||
        (t.group && t.group.toLowerCase().includes(q))
    );
  }, [onSearchChange, quickQuery, flatNavTargets]);

  useEffect(() => {
    document.documentElement.setAttribute("data-bs-theme", theme);
    document.documentElement.classList.toggle("dark-style", theme === "dark");
    document.documentElement.classList.toggle("light-style", theme !== "dark");
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1199.98px)");
    const syncViewport = (matches: boolean) => {
      setIsMobileViewport(matches);
      setMobileDrawerMode("closed");
    };
    syncViewport(mq.matches);
    const onChange = (e: MediaQueryListEvent) => syncViewport(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    navItems.forEach((item) => {
      if (item.children?.some((c) => c.id === activeNavId)) {
        setOpenGroups((prev) => (prev[item.id] ? prev : { ...prev, [item.id]: true }));
      }
    });
  }, [activeNavId, navItems]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "/") {
        event.preventDefault();
        if (window.innerWidth < 768) {
          setMobileSearchOpen(true);
          window.setTimeout(() => mobileSearchInputRef.current?.focus(), 20);
        } else {
          searchInputRef.current?.focus();
        }
      }
    };
    document.addEventListener("keydown", handleShortcut);
    return () => document.removeEventListener("keydown", handleShortcut);
  }, []);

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
    if (!quickFocused) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(event.target as Node)) {
        setQuickFocused(false);
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [quickFocused]);

  useEffect(() => {
    if (mobileDrawerMode === "closed") return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileDrawerMode("closed");
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [mobileDrawerMode]);

  useEffect(() => {
    if (!railFlyout) return;
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        flyoutRef.current?.contains(target) ||
        target?.closest(`[data-rail-group="${railFlyout.itemId}"]`)
      ) {
        return;
      }
      setRailFlyout(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setRailFlyout(null);
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [railFlyout]);

  const isMobileMenuOpen = isMobileViewport && mobileDrawerMode !== "closed";
  const isShowingIconsOnly = isMobileViewport
    ? mobileDrawerMode === "icons"
    : sidebarCollapsed;

  useEffect(() => {
    if (!isShowingIconsOnly) {
      setRailFlyout(null);
    }
  }, [isShowingIconsOnly]);

  const clearFlyoutTimer = () => {
    if (flyoutCloseTimerRef.current !== null) {
      window.clearTimeout(flyoutCloseTimerRef.current);
      flyoutCloseTimerRef.current = null;
    }
  };

  const scheduleFlyoutClose = () => {
    clearFlyoutTimer();
    flyoutCloseTimerRef.current = window.setTimeout(() => {
      setRailFlyout((prev) => (prev?.pinned ? prev : null));
    }, 150);
  };

  const openFlyoutForButton = (itemId: string, buttonEl: HTMLElement, pinned = false) => {
    clearFlyoutTimer();
    const rect = buttonEl.getBoundingClientRect();
    const maxTop = Math.max(60, window.innerHeight - 200);
    setRailFlyout((prev) => ({
      itemId,
      top: Math.min(rect.top, maxTop),
      left: rect.right + 8,
      pinned: pinned || (prev?.itemId === itemId ? prev.pinned : false),
    }));
  };

  const handleSelectNavItem = (id: string) => {
    onSelectNav(id);
    setRailFlyout(null);
    setQuickQuery("");
    setQuickFocused(false);
    setMobileSearchOpen(false);
  };

  const handleBurgerClick = () => {
    setRailFlyout(null);
    const mobile =
      typeof window !== "undefined" && window.matchMedia("(max-width: 1199.98px)").matches;
    if (mobile !== isMobileViewport) setIsMobileViewport(mobile);
    if (mobile) {
      setMobileDrawerMode((prev) => (prev === "closed" ? "icons" : "closed"));
    } else {
      setSidebarCollapsed((prev) => !prev);
    }
  };

  const handleSidebarExpandToggle = () => {
    setRailFlyout(null);
    const mobile =
      typeof window !== "undefined" && window.matchMedia("(max-width: 1199.98px)").matches;
    if (mobile !== isMobileViewport) setIsMobileViewport(mobile);
    if (mobile) {
      setMobileDrawerMode((prev) => (prev === "icons" ? "expanded" : "icons"));
    } else {
      setSidebarCollapsed((prev) => !prev);
    }
  };

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!onSearchChange && quickMatches.length > 0) {
      handleSelectNavItem(quickMatches[0].id);
    } else {
      searchInputRef.current?.focus();
    }
  };

  const effectiveSearchValue = onSearchChange ? (searchValue ?? "") : quickQuery;
  const effectivePlaceholder = onSearchChange
    ? searchPlaceholder
    : "Dashboard Search (Ctrl + /)";

  const handleSearchInput = (val: string) => {
    if (onSearchChange) {
      onSearchChange(val);
    } else {
      setQuickQuery(val);
      setQuickFocused(true);
    }
  };

  const homeId = navItems[0]?.id;

  const asideClass = [
    "layout-menu",
    "menu-vertical",
    mobileDrawerMode === "icons" ? "mobile-icons" : "",
    mobileDrawerMode === "expanded" ? "mobile-expanded" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={`layout-wrapper layout-content-navbar${
        !isMobileViewport && sidebarCollapsed ? " layout-menu-collapsed" : ""
      }${isMobileViewport && mobileDrawerMode === "icons" ? " mobile-rail-open" : ""}${
        isMobileViewport && mobileDrawerMode === "expanded" ? " mobile-expanded-open" : ""
      }`}
    >
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Solid Full-Width Top Bar (Metis solid bar + Twitch left burger/title & center combo search) */}
      <header id="layout-navbar" className="layout-navbar" aria-label="Top navigation">
        <div className="twitch-topbar-left">
          <button
            type="button"
            className={`twitch-burger-btn${isMobileMenuOpen ? " is-active" : ""}`}
            onClick={handleBurgerClick}
            aria-label={isMobileMenuOpen ? "Close navigation menu" : "Toggle navigation menu"}
            aria-expanded={isMobileViewport ? isMobileMenuOpen : !sidebarCollapsed}
            title="Toggle navigation"
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M2.5 5a.75.75 0 0 1 .75-.75h13.5a.75.75 0 0 1 0 1.5H3.25A.75.75 0 0 1 2.5 5Zm0 5a.75.75 0 0 1 .75-.75h13.5a.75.75 0 0 1 0 1.5H3.25A.75.75 0 0 1 2.5 10Zm0 5a.75.75 0 0 1 .75-.75h13.5a.75.75 0 0 1 0 1.5H3.25A.75.75 0 0 1 2.5 15Z"
              />
            </svg>
          </button>

          <h1 className="twitch-topbar-title">{activeTabTitle}</h1>
        </div>

        <div className="twitch-topbar-center" ref={searchWrapRef}>
          <form className="twitch-combo-search" role="search" onSubmit={handleSearchSubmit}>
            <input
              ref={searchInputRef}
              type="search"
              className="twitch-combo-input"
              placeholder={effectivePlaceholder}
              value={effectiveSearchValue}
              onFocus={() => !onSearchChange && setQuickFocused(true)}
              onChange={(e) => handleSearchInput(e.target.value)}
              aria-label={effectivePlaceholder}
            />
            <button type="submit" className="twitch-combo-btn" aria-label="Search">
              <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                <path
                  fillRule="evenodd"
                  clipRule="evenodd"
                  d="M13.192 14.606a7 7 0 1 1 1.414-1.414l3.101 3.1-1.414 1.415-3.1-3.1ZM14 9A5 5 0 1 1 4 9a5 5 0 0 1 10 0Z"
                />
              </svg>
            </button>
          </form>

          {!onSearchChange && quickFocused && quickMatches.length > 0 && (
            <ul className="twitch-search-results" role="listbox" aria-label="Quick navigation results">
              {quickMatches.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="twitch-search-result-btn"
                    onClick={() => handleSelectNavItem(item.id)}
                  >
                    <span className="fw-medium">{item.label}</span>
                    {item.group && <span className="text-muted small">{item.group}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="twitch-topbar-right">
          {headerActions}

          <button
            type="button"
            className="metis-header-btn d-md-none"
            onClick={() => {
              setMobileSearchOpen((prev) => {
                const next = !prev;
                if (next) window.setTimeout(() => mobileSearchInputRef.current?.focus(), 20);
                return next;
              });
            }}
            aria-label="Toggle search"
            title="Search"
          >
            <i className="bi bi-search fs-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            className="metis-header-btn"
            onClick={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          >
            <i
              className={`bi ${theme === "dark" ? "bi-sun" : "bi-moon"} fs-5`}
              aria-hidden="true"
            />
          </button>

          <div className="dropdown" ref={userMenuRef}>
            <button
              type="button"
              className="metis-header-btn"
              onClick={() => setUserMenuOpen((prev) => !prev)}
              aria-expanded={userMenuOpen}
              aria-haspopup="menu"
              aria-label="Account menu"
            >
              <img
                src="/assets/images/avatar-placeholder.svg"
                alt={userName}
                width={28}
                height={28}
                className="rounded-circle flex-shrink-0"
              />
              <span className="d-none d-sm-flex flex-column text-start lh-sm">
                <span
                  className="small fw-medium text-heading text-truncate"
                  style={{ maxWidth: 150 }}
                >
                  {userName}
                </span>
                <span
                  className="text-muted text-truncate"
                  style={{ fontSize: "0.72rem", maxWidth: 150 }}
                >
                  {portalBadge}
                </span>
              </span>
              <i className="bi bi-chevron-down small text-muted" aria-hidden="true" />
            </button>

            {userMenuOpen && (
              <ul
                className="dropdown-menu dropdown-menu-end show"
                role="menu"
                style={{ right: 0, left: "auto", minWidth: "15.5rem" }}
              >
                <li className="px-3 py-2">
                  <div className="d-flex align-items-center gap-2">
                    <img
                      src="/assets/images/avatar-placeholder.svg"
                      alt={userName}
                      width={34}
                      height={34}
                      className="rounded-circle flex-shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="fw-semibold small text-heading text-truncate">
                        {userName}
                      </div>
                      <div className="text-muted text-truncate" style={{ fontSize: "0.74rem" }}>
                        {portalBadge}
                      </div>
                    </div>
                  </div>
                  {userEmail && (
                    <div
                      className="text-muted text-truncate mt-2 pt-2 border-top"
                      style={{ fontSize: "0.75rem" }}
                    >
                      {userEmail}
                    </div>
                  )}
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
                    <span>Logout</span>
                  </button>
                </li>
              </ul>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Search Bar Dropdown (only visible when toggled on < 768px) */}
      {mobileSearchOpen && (
        <div className="twitch-mobile-search-bar d-md-none">
          <form className="twitch-combo-search" role="search" onSubmit={handleSearchSubmit}>
            <input
              ref={mobileSearchInputRef}
              type="search"
              className="twitch-combo-input"
              placeholder={effectivePlaceholder}
              value={effectiveSearchValue}
              onChange={(e) => handleSearchInput(e.target.value)}
              aria-label={effectivePlaceholder}
            />
            <button type="submit" className="twitch-combo-btn" aria-label="Search">
              <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                <path
                  fillRule="evenodd"
                  clipRule="evenodd"
                  d="M13.192 14.606a7 7 0 1 1 1.414-1.414l3.101 3.1-1.414 1.415-3.1-3.1ZM14 9A5 5 0 1 1 4 9a5 5 0 0 1 10 0Z"
                />
              </svg>
            </button>
          </form>
          {!onSearchChange && quickMatches.length > 0 && (
            <ul className="list-unstyled mb-0 mt-2 border-top pt-2">
              {quickMatches.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="twitch-search-result-btn"
                    onClick={() => handleSelectNavItem(item.id)}
                  >
                    <span className="fw-medium">{item.label}</span>
                    {item.group && <span className="text-muted small">{item.group}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="layout-container">
        <aside id="layout-menu" className={asideClass} aria-label={portalLabel}>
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
                width={26}
                height={26}
                className="flex-shrink-0"
              />
              <span className="app-brand-text">CampusSync</span>
            </button>

            <button
              type="button"
              className="sidebar-collapse-btn"
              onClick={handleSidebarExpandToggle}
              aria-label={isShowingIconsOnly ? "Expand sidebar" : "Collapse sidebar to icons"}
              title={isShowingIconsOnly ? "Expand" : "Collapse"}
            >
              <i
                className={`bx ${
                  isShowingIconsOnly ? "bx-arrow-to-right" : "bx-arrow-to-left"
                } fs-5`}
                aria-hidden="true"
              />
            </button>
          </div>

          <ul className="menu-inner">
            {navItems.map((item) => {
              const hasChildren = Boolean(item.children && item.children.length > 0);
              const hasActiveChild = Boolean(
                item.children?.some((child) => child.id === activeNavId)
              );
              const isActive = !hasChildren && item.id === activeNavId;
              const isOpen = hasChildren && Boolean(openGroups[item.id]);
              const hasBadge =
                !hasChildren &&
                item.badge !== undefined &&
                item.badge !== "" &&
                item.badge !== 0;

              return (
                <React.Fragment key={item.id}>
                  <li
                    className={`menu-item${isActive ? " active" : ""}${
                      hasChildren ? " has-sub" : ""
                    }${isOpen ? " open" : ""}${hasActiveChild ? " has-active-child" : ""}${
                      railFlyout?.itemId === item.id ? " flyout-open" : ""
                    }`}
                  >
                    <button
                      type="button"
                      className="menu-link"
                      data-rail-group={hasChildren ? item.id : undefined}
                      aria-current={isActive ? "page" : undefined}
                      aria-expanded={
                        hasChildren
                          ? isShowingIconsOnly
                            ? railFlyout?.itemId === item.id
                            : isOpen
                          : undefined
                      }
                      aria-haspopup={hasChildren && isShowingIconsOnly ? "menu" : undefined}
                      title={isShowingIconsOnly ? item.label : undefined}
                      onMouseEnter={(e) => {
                        if (hasChildren && isShowingIconsOnly) {
                          openFlyoutForButton(item.id, e.currentTarget, false);
                        }
                      }}
                      onMouseLeave={() => {
                        if (hasChildren && isShowingIconsOnly) {
                          scheduleFlyoutClose();
                        }
                      }}
                      onClick={(e) => {
                        if (hasChildren) {
                          if (isShowingIconsOnly) {
                            if (railFlyout?.itemId === item.id && railFlyout.pinned) {
                              setRailFlyout(null);
                            } else {
                              openFlyoutForButton(item.id, e.currentTarget, true);
                            }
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
                      {hasChildren && isShowingIconsOnly && (
                        <i className="bx bx-chevron-right menu-rail-chevron" aria-hidden="true" />
                      )}
                      <span className="menu-label text-truncate">{item.label}</span>
                      {hasBadge && (
                        <>
                          <span className="metis-notif-badge ms-auto menu-badge">
                            {item.badge}
                          </span>
                          <span className="metis-notif-badge menu-badge-rail" aria-hidden="true">
                            {item.badge}
                          </span>
                        </>
                      )}
                      {hasChildren && (
                        <i className="bx bx-chevron-down menu-caret" aria-hidden="true" />
                      )}
                    </button>

                    {hasChildren && isOpen && (
                      <ul className="menu-sub">
                        {item.children!.map((child) => {
                          const childActive = child.id === activeNavId;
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
                                    <span className="metis-notif-badge ms-auto">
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
        </aside>

        {/* Twitch-style Pop-Out Flyout Menu for sidebar dropdown groups in icon-only rail mode */}
        {isShowingIconsOnly &&
          railFlyout &&
          (() => {
            const groupItem = navItems.find((n) => n.id === railFlyout.itemId);
            if (!groupItem?.children?.length) return null;
            return (
              <div
                ref={flyoutRef}
                className="twitch-rail-flyout"
                role="menu"
                aria-label={groupItem.label}
                style={{ top: railFlyout.top, left: railFlyout.left }}
                onMouseEnter={clearFlyoutTimer}
                onMouseLeave={scheduleFlyoutClose}
              >
                {groupItem.children.map((child) => {
                  const childActive = child.id === activeNavId;
                  return (
                    <button
                      key={child.id}
                      type="button"
                      role="menuitem"
                      className={`twitch-rail-flyout-btn${childActive ? " active" : ""}`}
                      aria-current={childActive ? "page" : undefined}
                      onClick={() => handleSelectNavItem(child.id)}
                    >
                      <span>{child.label}</span>
                      {child.badge !== undefined &&
                        child.badge !== "" &&
                        child.badge !== 0 && (
                          <span className="metis-notif-badge ms-auto">{child.badge}</span>
                        )}
                    </button>
                  );
                })}
              </div>
            );
          })()}

        <div className="layout-page">
          <div className="content-wrapper">
            <main id="main-content" className="container-xxl flex-grow-1 container-p-y">
              {(pageSubtitle || pageActions) && (
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                  {pageSubtitle ? (
                    <p className="text-muted small mb-0">{pageSubtitle}</p>
                  ) : (
                    <span />
                  )}
                  {pageActions && (
                    <div className="d-flex flex-wrap align-items-center gap-2 ms-auto">
                      {pageActions}
                    </div>
                  )}
                </div>
              )}

              {children}
            </main>

            <footer className="content-footer">
              <div className="container-xxl d-flex flex-wrap justify-content-between align-items-center gap-2">
                <span>
                  &copy; {new Date().getFullYear()} CampusSync &middot; Asia Pacific College
                </span>
                <span>{portalLabel}</span>
              </div>
            </footer>
          </div>
        </div>
      </div>
    </div>
  );
}

export default MetisShell;
