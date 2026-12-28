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
  /**
   * Sign-in handler wired by the portal or auth lib (`signInPortalUser`).
   * Return `{ ok: false, error: "..." }` or throw an Error to show an inline error,
   * or manage errors externally via the `error` prop.
   */
  onSubmit: (
    credentials: MetisLoginCredentials
  ) => Promise<MetisLoginResult | void> | MetisLoginResult | void;
  /** Optional external error message controlled by the parent */
  error?: string | null;
  /** Optional external loading state controlled by the parent */
  loading?: boolean;
  /** Optional override for localStorage Remember Me email key */
  rememberEmailStorageKey?: string;
  /** Optional initial email value */
  initialEmail?: string;
  /** Called whenever the user edits email or password so parent can clear stale errors */
  onClearError?: () => void;
}

interface PortalLoginMeta {
  badge: string;
  heading: string;
  subtitle: string;
  placeholderEmail: string;
  defaultRememberKey: string;
  asideQuote: string;
  asidePoints: string[];
}

const PORTAL_META: Record<MetisPortalRole, PortalLoginMeta> = {
  admin: {
    badge: "Admin Coordinator",
    heading: "Sign in",
    subtitle: "Use your school-issued email to access the Admin Coordinator workspace.",
    placeholderEmail: "coordinator@apc.edu.ph",
    defaultRememberKey: "campussync_admin_remembered_email",
    asideQuote:
      "Institutional event clearance, survey distribution, and governance in one workspace.",
    asidePoints: [
      "Review prioritized event proposals and verify attached clearance documents.",
      "Issue human-verified approval seals, revision remarks, or formal rejections.",
      "Publish post-event evaluation links and dispatch approved notices to mailing groups.",
      "Manage facilitator accounts, mailing list aliases, and live turnout reports.",
    ],
  },
  department_head: {
    badge: "Department Head",
    heading: "Sign in",
    subtitle: "Use your school-issued email to access the Department Head workspace.",
    placeholderEmail: "depthead@apc.edu.ph",
    defaultRememberKey: "campussync_depthead_remembered_email",
    asideQuote:
      "Focused proposal endorsement, post-event surveys, and turnout reporting for your department.",
    asidePoints: [
      "Review pending event proposals organized by urgency and operational requirements.",
      "Inspect attached PDFs, compliance summaries, and adviser sign-off status inline.",
      "Endorse proposals, request revisions with remarks, or record formal decisions.",
      "Manage department evaluation forms, analyze attendee feedback, and export CSV reports.",
    ],
  },
  facilitator: {
    badge: "Activity Facilitator",
    heading: "Sign in",
    subtitle: "Use your school-issued organization email to access the Facilitator workspace.",
    placeholderEmail: "facilitator@apc.edu.ph",
    defaultRememberKey: "campussync_facilitator_remembered_email",
    asideQuote:
      "Submit complete event proposals, track clearance status, and review organization feedback.",
    asidePoints: [
      "Prepare guided event proposals with adviser-signed forms and required venue waivers.",
      "Track live approval progress, revision remarks, and signed clearance receipts.",
      "Edit and resubmit revised proposals with updated supporting documents.",
      "Monitor official announcements and read-only turnout reports for your organization.",
    ],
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

  const [localError, setLocalError] = useState<string>("");
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});

  // UC-01: Pre-fill remembered email from browser storage when available
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const remembered = window.localStorage.getItem(storageKey);
      if (remembered && !initialEmail) {
        setEmail(remembered);
        setRememberMe(true);
      }
    } catch {
      // Ignore storage access errors in restricted browser contexts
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

    // UC-01 Exception 1.1: Missing fields, invalid email format, password < 6 chars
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

      // Persist or clear remembered email in browser storage per UC-01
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
    <div className="auth-layout">
      <main className="auth-main">
        <div className="auth-topbar">
          <div className="auth-brand">
            <img
              src="/assets/images/campussync-logo.svg"
              alt=""
              width={28}
              height={28}
            />
            <span>CampusSync</span>
          </div>
          <span className="badge bg-light text-secondary border fw-medium">
            {meta.badge}
          </span>
        </div>

        <div className="auth-body">
          <div className="auth-heading">
            <h1>{meta.heading}</h1>
            <p>{meta.subtitle}</p>
          </div>

          {activeError && (
            <div
              className="alert alert-danger py-2 px-3 small d-flex align-items-start gap-2 mb-3"
              role="alert"
              aria-live="polite"
            >
              <i
                className="bi bi-exclamation-circle-fill flex-shrink-0 mt-1"
                aria-hidden="true"
              />
              <span>{activeError}</span>
            </div>
          )}

          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            <div className="mb-3">
              <label className="form-label" htmlFor="login-email">
                Email address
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
              <div className="auth-password">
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
                  placeholder="Enter your password"
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={
                    fieldErrors.password ? "login-password-error" : undefined
                  }
                  className={`form-control${fieldErrors.password ? " is-invalid" : ""}`}
                />
                <button
                  type="button"
                  className="auth-password-toggle"
                  disabled={isBusy}
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                >
                  <i
                    className={`bi ${showPassword ? "bi-eye-slash" : "bi-eye"}`}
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

            <div className="form-check mb-4">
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
                Remember me
              </label>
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
              <span>{isBusy ? "Signing in\u2026" : "Sign in"}</span>
            </button>
          </form>
        </div>

        <p className="auth-legal">
          School-issued institutional accounts only. General students do not need to sign in to
          submit public event surveys.
        </p>
      </main>

      <aside className="auth-aside" aria-label="Portal overview">
        <div className="auth-aside-inner">
          <p className="auth-quote">{meta.asideQuote}</p>
          <ul className="auth-points">
            {meta.asidePoints.map((point) => (
              <li key={point}>
                <i className="bi bi-check" aria-hidden="true" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
          <dl className="auth-stats">
            <div>
              <dt>RA 8792</dt>
              <dd>Approval Seals</dd>
            </div>
            <div>
              <dt>RA 10173</dt>
              <dd>Privacy Scoped</dd>
            </div>
            <div>
              <dt>APC</dt>
              <dd>CampusSync</dd>
            </div>
          </dl>
        </div>
      </aside>
    </div>
  );
}

export default MetisLogin;
