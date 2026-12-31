import React, { useEffect, useState } from "react";

export type MetisPortalRole = "admin" | "department_head" | "facilitator";

export interface MetisLoginCredentials {
  email: string;
  password: string;
  rememberMe: boolean;
}

export interface MetisLoginResult {
  ok: boolean;
  error?: string;
}

export interface MetisLoginProps {
  portal: MetisPortalRole;
  onSubmit: (
    credentials: MetisLoginCredentials
  ) => Promise<MetisLoginResult | void> | MetisLoginResult | void;
  error?: string | null;
  loading?: boolean;
  rememberEmailStorageKey?: string;
  initialEmail?: string;
  onClearError?: () => void;
}

interface PortalLoginMeta {
  badge: string;
  title: string;
  subtitle: string;
  placeholderEmail: string;
  defaultRememberKey: string;
  artSrc: string;
  artAlt: string;
  artCaption: string;
  artSubcaption: string;
}

const PORTAL_META: Record<MetisPortalRole, PortalLoginMeta> = {
  admin: {
    badge: "Admin Coordinator",
    title: "Welcome to CampusSync — Admin Coordinator",
    subtitle: "Sign in with your school-issued coordinator email to manage event clearances.",
    placeholderEmail: "enter email",
    defaultRememberKey: "campussync_admin_remembered_email",
    artSrc: "/assets/img/illustrations/login-admin-461433960.webp",
    artAlt: "Account administrator managing platform accounts and schedules",
    artCaption: "Event Clearance & Governance",
    artSubcaption: "Review proposals, publish surveys, and dispatch campus announcements.",
  },
  department_head: {
    badge: "Department Heads",
    title: "Welcome to CampusSync — Department Heads",
    subtitle: "Sign in with your school-issued Department Head account to review proposals.",
    placeholderEmail: "enter email",
    defaultRememberKey: "campussync_depthead_remembered_email",
    artSrc: "/assets/img/illustrations/login-depthead-859836026.webp",
    artAlt: "Reviewer evaluating event proposal checklist and approvals",
    artCaption: "Department Review Workspace",
    artSubcaption: "Inspect submitted event packets, manage evaluations, and view turnout reports.",
  },
  facilitator: {
    badge: "Activity Facilitator",
    title: "Welcome to CampusSync — Activity Facilitator",
    subtitle: "Sign in with your student organization account to submit and track event proposals.",
    placeholderEmail: "enter email",
    defaultRememberKey: "campussync_facilitator_remembered_email",
    artSrc: "/assets/img/illustrations/login-facilitator-430460260.webp",
    artAlt: "Student organization officers preparing shared proposal documents",
    artCaption: "Student Organization Proposals",
    artSubcaption: "Attach clearance forms, monitor review status, and check school announcements.",
  },
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function MetisLogin({
  portal,
  onSubmit,
  error: externalError = null,
  loading: externalLoading = false,
  rememberEmailStorageKey,
  initialEmail,
  onClearError,
}: MetisLoginProps) {
  const meta = PORTAL_META[portal];
  const storageKey = rememberEmailStorageKey || meta.defaultRememberKey;

  const [email, setEmail] = useState<string>(initialEmail ?? "");
  const [password, setPassword] = useState<string>("");
  const [rememberMe, setRememberMe] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    if (typeof window === "undefined") return "light";
    try {
      return window.localStorage.getItem("campussync_theme") === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-bs-theme", theme);
    try {
      window.localStorage.setItem("campussync_theme", theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const [localError, setLocalError] = useState<string>("");
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const remembered = window.localStorage.getItem(storageKey);
      if (remembered && !initialEmail) {
        setEmail(remembered);
        setRememberMe(true);
      }
    } catch {
      // Ignore storage access errors
    }
  }, [storageKey, initialEmail]);

  const isBusy = externalLoading || submitting;
  const activeError = externalError || localError;

  const clearErrors = () => {
    if (localError) setLocalError("");
    if (fieldErrors.email || fieldErrors.password) setFieldErrors({});
    onClearError?.();
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearErrors();

    const trimmedEmail = email.trim().toLowerCase();
    const trimmedPassword = password.trim();
    const nextFieldErrors: { email?: string; password?: string } = {};

    if (!trimmedEmail) {
      nextFieldErrors.email = "Enter your school-issued email address.";
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextFieldErrors.email = "Enter a valid email address.";
    }

    if (!trimmedPassword) {
      nextFieldErrors.password = "Enter your password.";
    } else if (trimmedPassword.length < 6) {
      nextFieldErrors.password = "Password must be at least 6 characters.";
    }

    if (nextFieldErrors.email || nextFieldErrors.password) {
      setFieldErrors(nextFieldErrors);
      setLocalError(
        !trimmedEmail && !trimmedPassword
          ? "Please enter both your email address and password."
          : nextFieldErrors.email ||
              nextFieldErrors.password ||
              "Please check your sign-in details."
      );
      return;
    }

    setSubmitting(true);
    try {
      const result = await onSubmit({
        email: trimmedEmail,
        password: trimmedPassword,
        rememberMe,
      });

      if (result && result.ok === false) {
        setLocalError(result.error || "Unable to sign in with those credentials.");
        return;
      }

      if (typeof window !== "undefined") {
        try {
          if (rememberMe) {
            window.localStorage.setItem(storageKey, trimmedEmail);
          } else {
            window.localStorage.removeItem(storageKey);
          }
        } catch {
          // Ignore storage quota errors
        }
      }
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Unable to sign in right now. Please try again.";
      setLocalError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-split-wrapper">
      {/* Left Side: Sign-In Form */}
      <main className="auth-split-form-col">
        <div className="auth-split-topbar">
          <div className="d-inline-flex align-items-center gap-2">
            <img
              src="/assets/img/campussync-mark.svg"
              alt="CampusSync"
              width={30}
              height={30}
              className="flex-shrink-0"
            />
            <span className="fs-5 fw-bold text-heading" style={{ letterSpacing: "-0.02em" }}>
              CampusSync
            </span>
          </div>
          <div className="d-inline-flex align-items-center gap-2">
            <span className="badge rounded-pill bg-primary">{meta.badge}</span>
            <button
              type="button"
              className="metis-header-btn"
              onClick={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            >
              <i
                className={`bi ${theme === "dark" ? "bi-sun" : "bi-moon"} fs-6`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        <div className="auth-split-form-inner">
          <h1 className="h4 fw-bold text-heading mb-2">{meta.title}</h1>
          <p className="text-muted small mb-4">{meta.subtitle}</p>

          {activeError && (
            <div
              className="alert alert-danger py-2 px-3 small d-flex align-items-start gap-2 mb-3"
              role="alert"
              aria-live="polite"
            >
              <i className="bx bx-error-circle fs-5 flex-shrink-0" aria-hidden="true" />
              <span>{activeError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate>
            <div className="mb-3">
              <label className="form-label" htmlFor="login-email">
                Email
              </label>
              <input
                type="email"
                id="login-email"
                name="email"
                autoComplete="username"
                inputMode="email"
                required
                disabled={isBusy}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearErrors();
                }}
                placeholder={meta.placeholderEmail}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
                className={`form-control${fieldErrors.email ? " is-invalid" : ""}`}
              />
              {fieldErrors.email && (
                <div id="login-email-error" className="invalid-feedback d-block">
                  {fieldErrors.email}
                </div>
              )}
            </div>

            <div className="mb-3">
              <label className="form-label" htmlFor="login-password">
                Password
              </label>
              <div className="input-group">
                <input
                  type={showPassword ? "text" : "password"}
                  id="login-password"
                  name="password"
                  autoComplete="current-password"
                  required
                  disabled={isBusy}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    clearErrors();
                  }}
                  placeholder="&#xb7;&#xb7;&#xb7;&#xb7;&#xb7;&#xb7;&#xb7;&#xb7;&#xb7;&#xb7;&#xb7;&#xb7;"
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={
                    fieldErrors.password ? "login-password-error" : undefined
                  }
                  className={`form-control${fieldErrors.password ? " is-invalid" : ""}`}
                />
                <button
                  type="button"
                  className="input-group-text bg-white text-secondary"
                  disabled={isBusy}
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  style={{ cursor: "pointer" }}
                >
                  <i
                    className={`bx ${showPassword ? "bx-show" : "bx-hide"} fs-5`}
                    aria-hidden="true"
                  />
                </button>
              </div>
              {fieldErrors.password && (
                <div id="login-password-error" className="invalid-feedback d-block">
                  {fieldErrors.password}
                </div>
              )}
            </div>

            <div className="mb-4">
              <div className="form-check">
                <input
                  className="form-check-input"
                  type="checkbox"
                  id="login-remember"
                  name="rememberMe"
                  checked={rememberMe}
                  disabled={isBusy}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <label className="form-check-label small" htmlFor="login-remember">
                  Remember Me
                </label>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary w-100 d-inline-flex align-items-center justify-content-center"
              disabled={isBusy}
            >
              {isBusy && (
                <span
                  className="spinner-border spinner-border-sm me-2"
                  role="status"
                  aria-hidden="true"
                />
              )}
              <span>{isBusy ? "Signing in..." : "Sign in"}</span>
            </button>
          </form>
        </div>

        <p className="text-muted small text-center mb-0">
          School-issued institutional accounts only.
        </p>
      </main>

      <aside className="auth-split-art-col" aria-label="Workspace illustration">
        <div className="auth-art-stage">
          <img
            src={meta.artSrc}
            alt={meta.artAlt}
            className="auth-art-img"
          />
          <div className="auth-art-caption">
            <h2 className="h5 fw-semibold text-heading mb-1">{meta.artCaption}</h2>
            <p className="small text-muted mb-0">{meta.artSubcaption}</p>
          </div>
        </div>
      </aside>
    </div>
  );
}

export default MetisLogin;
