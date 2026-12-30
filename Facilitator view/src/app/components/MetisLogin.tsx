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
    heading: "Admin Coordinator Sign In",
    subtitle: "Enter your Asia Pacific College coordinator account to open the clearance queue.",
    placeholderEmail: "coordinator@apc.edu.ph",
    defaultRememberKey: "campussync_admin_remembered_email",
    asideQuote: "Asia Pacific College · Student Activities Office",
    asidePoints: [
      "UC-02 · Facilitator Registry and institutional mailing list management.",
      "UC-04 · P1–P3 proposal clearance queue, document inspection, and RA 8792 endorsement seals.",
      "UC-05 & UC-08 · Post-event evaluation surveys and BCC campus email dispatch.",
      "UC-06 & UC-07 · Facilitator announcements and live turnout reporting with CSV export.",
    ],
  },
  department_head: {
    badge: "Department Head",
    heading: "Department Head Sign In",
    subtitle: "Enter your school-issued Department Head account to review pending proposals.",
    placeholderEmail: "depthead@apc.edu.ph",
    defaultRememberKey: "campussync_depthead_remembered_email",
    asideQuote: "Asia Pacific College · Department Review Portal",
    asidePoints: [
      "UC-04 · Priority-sorted proposal review, attached PDF inspection, and endorsement decisions.",
      "UC-05 · Post-event survey creation, publication, and active/closed management.",
      "UC-06 · Institutional announcements broadcast to student organization facilitators.",
      "UC-07 · Department turnout reports, feedback summaries, and CSV export.",
    ],
  },
  facilitator: {
    badge: "Activity Facilitator",
    heading: "Facilitator Sign In",
    subtitle: "Enter your school-issued student organization account to manage event proposals.",
    placeholderEmail: "facilitator@apc.edu.ph",
    defaultRememberKey: "campussync_facilitator_remembered_email",
    asideQuote: "Asia Pacific College · Student Organization Portal",
    asidePoints: [
      "UC-03 · Upload signed APF and venue waivers, review auto-filled details, and submit proposals.",
      "UC-03 · Track clearance status, respond to revision remarks, and download approval receipts.",
      "UC-06 · Read official notices and reference the Asia Pacific College academic calendar.",
      "UC-07 · View read-only turnout and attendee feedback summaries for your organization.",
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

      <aside className="auth-aside" aria-label="Portal scope">
        <div className="auth-aside-inner">
          <div
            className="text-uppercase fw-semibold text-muted mb-2"
            style={{ fontSize: "0.6875rem", letterSpacing: "0.06em" }}
          >
            CampusSync · {meta.badge}
          </div>
          <p className="auth-quote">{meta.asideQuote}</p>
          <ul className="auth-points border-top pt-3">
            {meta.asidePoints.map((point) => (
              <li key={point}>
                <i className="bi bi-dash" aria-hidden="true" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
          <div className="border-top pt-3 d-flex flex-column gap-1 small text-muted">
            <div>
              <span className="fw-semibold text-body">RA 8792</span> · SHA-256 digital approval
              verification
            </div>
            <div>
              <span className="fw-semibold text-body">RA 10173</span> · Role-scoped records and
              BCC campus distribution
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}

export default MetisLogin;
