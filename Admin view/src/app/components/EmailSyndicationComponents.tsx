import { useState } from "react";
import type {
  EmailDispatchRecord,
  EmailProviderStatus,
  InstitutionalRecipientRecord,
  RecipientRole,
} from "../../lib/aiClient";

const DEPARTMENT_SUGGESTIONS = [
  "All Departments",
  "SoCIT",
  "SoE",
  "SoM",
  "SoA",
  "SHS",
  "SAO",
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function formatRoleLabel(role: RecipientRole | string): string {
  const lower = String(role).toLowerCase();
  if (lower === "student") return "Students";
  if (lower === "faculty") return "Faculty";
  if (lower === "staff") return "Staff";
  if (lower === "all_campus") return "All Campus";
  return role;
}

export function formatTargetGroupLabel(groups?: RecipientRole[] | string[]): string {
  if (!groups || groups.length === 0) return "Students & Faculty";
  const labels = groups.map((g) => formatRoleLabel(g));
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} & ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")} & ${labels[labels.length - 1]}`;
}

export function EmailPreviewModal({
  dispatch,
  eventTitle,
  onClose,
  onRetry,
  retrying = false,
}: {
  dispatch: EmailDispatchRecord;
  eventTitle?: string;
  onClose: () => void;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  const [viewMode, setViewMode] = useState<"html" | "text">("html");
  const isSandbox =
    dispatch.delivery_provider === "sandbox" || Boolean(dispatch.preview_url);

  return (
    <div
      className="metis-react-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Preview Dispatched Email"
    >
      <div className="modal-dialog modal-xl modal-dialog-scrollable">
        <div className="modal-content">
          <div className="modal-header">
            <div className="min-w-0 me-3">
              <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                <span className="small text-muted fw-medium">
                  <i className="bi bi-envelope-paper me-1 text-primary" aria-hidden="true" />
                  Dispatched Email Preview
                </span>
                {isSandbox && (
                  <span className="badge bg-warning bg-opacity-25 text-warning-emphasis border border-warning-subtle">
                    <i className="bi bi-flask me-1" aria-hidden="true" />
                    Sandbox Preview
                  </span>
                )}
              </div>
              <h5 className="modal-title text-truncate">
                {dispatch.email_subject || eventTitle || "Approved Event Announcement"}
              </h5>
            </div>
            <button
              type="button"
              className="btn-close"
              onClick={onClose}
              aria-label="Close preview"
            />
          </div>

          {/* Dispatch Metadata Bar */}
          <div className="px-4 py-2 bg-light border-bottom d-flex flex-wrap align-items-center justify-content-between gap-2 small">
            <div className="d-flex flex-wrap align-items-center gap-2">
              <span
                className={`badge ${
                  dispatch.status === "SENT"
                    ? isSandbox
                      ? "bg-warning text-dark"
                      : "bg-success"
                    : dispatch.status === "FAILED"
                    ? "bg-danger"
                    : "bg-primary"
                }`}
              >
                {dispatch.status === "SENT"
                  ? `${isSandbox ? "Sandbox Dispatched" : "Dispatched"} · ${dispatch.recipient_count} list${
                      dispatch.recipient_count === 1 ? "" : "s"
                    }`
                  : dispatch.status === "FAILED"
                  ? "Delivery Failed"
                  : "Sending..."}
              </span>
              <span className="text-muted">
                Audience:{" "}
                <strong className="text-body">
                  {formatTargetGroupLabel(dispatch.target_groups)}
                </strong>
              </span>
              <span className="badge bg-white text-secondary border">
                <i className="bi bi-lock me-1" aria-hidden="true" />
                BCC Private (RA 10173)
              </span>
              {dispatch.sent_at && (
                <span className="text-muted">
                  {new Date(dispatch.sent_at).toLocaleString()}
                </span>
              )}
            </div>

            <div className="btn-group btn-group-sm" role="group" aria-label="Email format">
              <button
                type="button"
                onClick={() => setViewMode("html")}
                className={`btn ${
                  viewMode === "html" ? "btn-primary" : "btn-outline-secondary"
                }`}
              >
                HTML Email
              </button>
              <button
                type="button"
                onClick={() => setViewMode("text")}
                className={`btn ${
                  viewMode === "text" ? "btn-primary" : "btn-outline-secondary"
                }`}
              >
                Plain Text
              </button>
            </div>
          </div>

          {/* Sandbox Notice */}
          {isSandbox && dispatch.status === "SENT" && (
            <div className="px-4 py-2 bg-warning bg-opacity-10 border-bottom d-flex flex-wrap align-items-center justify-content-between gap-2 small text-warning-emphasis">
              <span>
                <i className="bi bi-info-circle me-1" aria-hidden="true" />
                Sent via Nodemailer Ethereal Sandbox Relay. Configure SMTP or Resend credentials for live institutional inbox delivery.
              </span>
              {dispatch.preview_url && (
                <a
                  href={dispatch.preview_url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm btn-outline-secondary"
                >
                  Open Ethereal Inbox <i className="bi bi-box-arrow-up-right ms-1" />
                </a>
              )}
            </div>
          )}

          {/* Failed Error Banner */}
          {dispatch.status === "FAILED" && dispatch.error_message && (
            <div className="px-4 py-2 bg-danger bg-opacity-10 border-bottom d-flex flex-wrap align-items-center justify-content-between gap-2 small text-danger">
              <span>
                <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
                {dispatch.error_message}
              </span>
              {onRetry && (
                <button
                  type="button"
                  disabled={retrying}
                  onClick={onRetry}
                  className="btn btn-sm btn-danger"
                >
                  {retrying ? (
                    <span className="spinner-border spinner-border-sm me-1" />
                  ) : (
                    <i className="bi bi-arrow-clockwise me-1" />
                  )}
                  Retry Email Dispatch
                </button>
              )}
            </div>
          )}

          <div className="modal-body bg-body-tertiary p-3 p-sm-4">
            {viewMode === "html" ? (
              dispatch.email_html_preview ? (
                <iframe
                  title="Institutional Email Preview"
                  srcDoc={dispatch.email_html_preview}
                  sandbox="allow-popups allow-popups-to-escape-sandbox"
                  className="w-100 bg-white border rounded"
                  style={{ minHeight: 380, height: "52vh" }}
                />
              ) : (
                <div className="card">
                  <div className="card-body py-5 text-center text-muted small">
                    HTML email preview is not available for this dispatch record.
                  </div>
                </div>
              )
            ) : (
              <pre
                className="p-3 p-sm-4 bg-white border rounded small font-monospace mb-0"
                style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}
              >
                {dispatch.email_text_fallback || "No plain-text fallback captured."}
              </pre>
            )}
          </div>

          <div className="modal-footer justify-content-between">
            <div className="d-flex flex-wrap align-items-center gap-3 small">
              {dispatch.survey_url && (
                <a
                  href={dispatch.survey_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-decoration-none fw-medium"
                >
                  Open Public Survey Link <i className="bi bi-box-arrow-up-right ms-1" />
                </a>
              )}
              {dispatch.preview_url && (
                <a
                  href={dispatch.preview_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-decoration-none text-warning-emphasis fw-medium"
                >
                  Open Ethereal Inbox <i className="bi bi-box-arrow-up-right ms-1" />
                </a>
              )}
            </div>
            <button type="button" onClick={onClose} className="btn btn-primary btn-sm">
              Close Preview
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function EmailSyndicationStatusCard({
  dispatch,
  surveyUrl,
  isSending,
  compact = false,
  onPreview,
  onRetry,
  onOpenSurveyTab,
}: {
  dispatch?: EmailDispatchRecord | null;
  surveyUrl?: string | null;
  isSending?: boolean;
  compact?: boolean;
  onPreview?: (dispatch: EmailDispatchRecord) => void;
  onRetry?: () => void;
  onOpenSurveyTab?: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const effectiveStatus = isSending
    ? "SENDING"
    : dispatch?.status || "PENDING_SURVEY";
  const isSandbox =
    dispatch?.delivery_provider === "sandbox" || Boolean(dispatch?.preview_url);

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const borderClass =
    effectiveStatus === "SENT"
      ? isSandbox
        ? "border-warning-subtle"
        : "border-success-subtle"
      : effectiveStatus === "FAILED"
      ? "border-danger-subtle"
      : effectiveStatus === "SENDING"
      ? "border-primary-subtle"
      : "";

  return (
    <div className={`card ${borderClass}`}>
      <div className={`card-body ${compact ? "p-3" : "p-3 p-md-4"} d-flex flex-column gap-3`}>
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div className="d-flex align-items-center gap-2 fw-semibold small">
            {effectiveStatus === "SENDING" ? (
              <span className="spinner-border spinner-border-sm text-primary" role="status" />
            ) : effectiveStatus === "SENT" ? (
              isSandbox ? (
                <i className="bi bi-flask text-warning" aria-hidden="true" />
              ) : (
                <i className="bi bi-check-circle-fill text-success" aria-hidden="true" />
              )
            ) : effectiveStatus === "FAILED" ? (
              <i className="bi bi-exclamation-circle-fill text-danger" aria-hidden="true" />
            ) : (
              <i className="bi bi-clock text-muted" aria-hidden="true" />
            )}

            <span>
              {effectiveStatus === "SENDING"
                ? "Formatting and dispatching email to active mailing lists..."
                : effectiveStatus === "SENT"
                ? `Dispatched to ${dispatch?.recipient_count || 0} mailing list${
                    (dispatch?.recipient_count || 0) === 1 ? "" : "s"
                  } (${formatTargetGroupLabel(dispatch?.target_groups)})`
                : effectiveStatus === "FAILED"
                ? "Institutional Email Dispatch Failed"
                : "Waiting for Post-Event Survey"}
            </span>
          </div>

          <div className="d-flex flex-wrap align-items-center gap-1">
            {effectiveStatus === "SENT" && isSandbox && (
              <span className="badge bg-warning bg-opacity-25 text-warning-emphasis border border-warning-subtle">
                Sandbox Preview
              </span>
            )}
            <span
              className={`badge ${
                effectiveStatus === "SENT"
                  ? isSandbox
                    ? "bg-warning text-dark"
                    : "bg-success"
                  : effectiveStatus === "FAILED"
                  ? "bg-danger"
                  : effectiveStatus === "SENDING"
                  ? "bg-primary"
                  : "bg-secondary-subtle text-secondary-emphasis border"
              }`}
            >
              {effectiveStatus === "PENDING_SURVEY"
                ? "Pending Survey"
                : effectiveStatus === "SENDING"
                ? "Dispatching"
                : effectiveStatus === "SENT"
                ? isSandbox
                  ? "Ethereal Relay"
                  : "Dispatched"
                : "Failed"}
            </span>
          </div>
        </div>

        {/* Lifecycle Stepper */}
        <div className="d-flex flex-wrap align-items-center gap-2 small">
          <span className="badge bg-success bg-opacity-10 text-success border border-success-subtle">
            1. Approved (SHA-256)
          </span>
          <i className="bi bi-arrow-right text-muted" aria-hidden="true" />
          <span
            className={`badge ${
              surveyUrl || dispatch?.survey_url
                ? "bg-success bg-opacity-10 text-success border border-success-subtle"
                : "bg-light text-secondary border"
            }`}
          >
            2. Post-Event Survey
          </span>
          <i className="bi bi-arrow-right text-muted" aria-hidden="true" />
          <span
            className={`badge ${
              effectiveStatus === "SENT"
                ? isSandbox
                  ? "bg-warning bg-opacity-25 text-warning-emphasis border border-warning-subtle"
                  : "bg-success bg-opacity-10 text-success border border-success-subtle"
                : effectiveStatus === "SENDING"
                ? "bg-primary bg-opacity-10 text-primary border border-primary-subtle"
                : effectiveStatus === "FAILED"
                ? "bg-danger bg-opacity-10 text-danger border border-danger-subtle"
                : "bg-light text-secondary border"
            }`}
          >
            3. Institutional Email Push
          </span>
        </div>

        {effectiveStatus === "PENDING_SURVEY" && (
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 small text-muted">
            <span>
              Publish this approved event&apos;s post-event survey to automatically format and
              BCC-dispatch the announcement to active mailing lists.
            </span>
            {onOpenSurveyTab && (
              <button
                type="button"
                onClick={onOpenSurveyTab}
                className="btn btn-primary btn-sm flex-shrink-0"
              >
                <i className="bi bi-send me-1" aria-hidden="true" />
                Create Survey &amp; Push Email
              </button>
            )}
          </div>
        )}

        {effectiveStatus === "FAILED" && dispatch?.error_message && (
          <div className="alert alert-danger py-2 px-3 small mb-0">
            <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
            {dispatch.error_message}
          </div>
        )}

        {(surveyUrl || dispatch?.survey_url) && (
          <div className="p-2 px-3 bg-light border rounded d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2 small">
            <div className="min-w-0 flex-grow-1">
              <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                Public Post-Event Survey Link (No Login Required)
              </div>
              <a
                href={surveyUrl || dispatch?.survey_url || "#"}
                target="_blank"
                rel="noreferrer"
                className="text-decoration-none fw-medium text-truncate d-block"
              >
                {surveyUrl || dispatch?.survey_url}
              </a>
            </div>
            <div className="d-flex align-items-center gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={() => void copyLink(surveyUrl || dispatch?.survey_url || "")}
                className="btn btn-sm btn-outline-secondary"
              >
                <i className="bi bi-clipboard me-1" aria-hidden="true" />
                {copied ? "Copied" : "Copy"}
              </button>
              <a
                href={surveyUrl || dispatch?.survey_url || "#"}
                target="_blank"
                rel="noreferrer"
                className="btn btn-sm btn-outline-primary"
              >
                Open <i className="bi bi-box-arrow-up-right ms-1" aria-hidden="true" />
              </a>
            </div>
          </div>
        )}

        {(dispatch?.email_html_preview || dispatch?.preview_url || effectiveStatus === "FAILED") && (
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
            <span className="small text-muted">
              {dispatch?.sent_at
                ? `${isSandbox ? "Sandbox preview sent" : "Dispatched"} ${new Date(
                    dispatch.sent_at
                  ).toLocaleString()}`
                : dispatch?.email_subject
                ? `Subject: ${dispatch.email_subject}`
                : ""}
            </span>
            <div className="d-flex flex-wrap align-items-center gap-2 ms-auto">
              {dispatch?.preview_url && (
                <a
                  href={dispatch.preview_url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm btn-outline-secondary"
                >
                  <i className="bi bi-flask me-1" aria-hidden="true" />
                  Open Ethereal Inbox
                </a>
              )}
              {dispatch?.email_html_preview && onPreview && (
                <button
                  type="button"
                  onClick={() => onPreview(dispatch)}
                  className="btn btn-sm btn-outline-primary"
                >
                  <i className="bi bi-eye me-1" aria-hidden="true" />
                  Preview Dispatched Email
                </button>
              )}
              {effectiveStatus === "FAILED" && onRetry && (
                <button
                  type="button"
                  disabled={isSending}
                  onClick={onRetry}
                  className="btn btn-sm btn-danger"
                >
                  {isSending ? (
                    <span className="spinner-border spinner-border-sm me-1" />
                  ) : (
                    <i className="bi bi-arrow-clockwise me-1" aria-hidden="true" />
                  )}
                  Retry Email Dispatch
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function InstitutionalMailingListView({
  recipients,
  dispatches,
  emailProvider,
  eventTitleMap,
  loading,
  retryingProposalId,
  globalSearch = "",
  onAddRecipient,
  onToggleRecipient,
  onDeleteRecipient,
  onRefresh,
  onPreviewDispatch,
  onRetryDispatch,
}: {
  recipients: InstitutionalRecipientRecord[];
  dispatches: EmailDispatchRecord[];
  emailProvider: EmailProviderStatus | null;
  eventTitleMap: Record<number, string>;
  loading: boolean;
  retryingProposalId: number | null;
  globalSearch?: string;
  onAddRecipient: (input: {
    email: string;
    role: RecipientRole;
    department: string;
  }) => Promise<void>;
  onToggleRecipient: (recipient: InstitutionalRecipientRecord) => Promise<void>;
  onDeleteRecipient: (id: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onPreviewDispatch: (dispatch: EmailDispatchRecord) => void;
  onRetryDispatch: (dispatch: EmailDispatchRecord) => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<RecipientRole>("student");
  const [department, setDepartment] = useState("All Departments");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");

  const [localSearch, setLocalSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | RecipientRole>("all");

  const activeStudents = recipients.filter((r) => r.is_active && r.role === "student").length;
  const activeFaculty = recipients.filter((r) => r.is_active && r.role === "faculty").length;
  const activeOther = recipients.filter(
    (r) => r.is_active && (r.role === "staff" || r.role === "all_campus")
  ).length;
  const sentDispatchesCount = dispatches.filter((d) => d.status === "SENT").length;

  const combinedQuery = (localSearch || globalSearch).trim().toLowerCase();
  const filteredRecipients = recipients.filter((r) => {
    if (roleFilter !== "all" && r.role !== roleFilter) return false;
    if (!combinedQuery) return true;
    return (
      r.email.toLowerCase().includes(combinedQuery) ||
      r.department.toLowerCase().includes(combinedQuery) ||
      formatRoleLabel(r.role).toLowerCase().includes(combinedQuery)
    );
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setFormSuccess("");
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setFormError("Distribution email address is required.");
      return;
    }
    if (!EMAIL_RE.test(normalizedEmail)) {
      setFormError("Please enter a valid institutional email address.");
      return;
    }
    setSaving(true);
    try {
      await onAddRecipient({
        email: normalizedEmail,
        role,
        department: department.trim() || "All Departments",
      });
      setEmail("");
      setDepartment("All Departments");
      setFormSuccess("Mailing list alias added.");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not add distribution list.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="d-flex flex-column gap-4">
      {/* Transport Provider Status Row */}
      {emailProvider && (
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
          <span
            title={emailProvider.detail}
            className={`badge px-3 py-2 ${
              emailProvider.configured
                ? "bg-success bg-opacity-10 text-success border border-success-subtle"
                : "bg-warning bg-opacity-25 text-warning-emphasis border border-warning-subtle"
            }`}
          >
            <i
              className={`bi ${
                emailProvider.configured ? "bi-shield-check" : "bi-flask"
              } me-1`}
              aria-hidden="true"
            />
            {emailProvider.configured
              ? `Live Delivery Active (${emailProvider.provider.toUpperCase()})`
              : "Sandbox Preview Relay (Ethereal)"}
          </span>
          <button
            type="button"
            onClick={() => void onRefresh()}
            className="btn btn-sm btn-outline-secondary"
          >
            <i
              className={`bi bi-arrow-clockwise me-1 ${loading ? "icon-spin" : ""}`}
              aria-hidden="true"
            />
            Refresh Lists
          </button>
        </div>
      )}

      {/* Metis 4-Column KPI Row */}
      <div className="row g-3 g-lg-4">
        <div className="col-sm-6 col-xl-3">
          <div className="card stats-card">
            <div className="card-body">
              <div className="d-flex align-items-center">
                <div className="stats-icon bg-primary bg-opacity-10 text-primary flex-shrink-0">
                  <i className="bi bi-mortarboard" aria-hidden="true" />
                </div>
                <div className="ms-3">
                  <p className="h6 mb-0 text-muted">Student Lists</p>
                  <div className="h3 mb-0 tabular-nums">{activeStudents}</div>
                  <small className="text-muted">Active aliases</small>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="col-sm-6 col-xl-3">
          <div className="card stats-card">
            <div className="card-body">
              <div className="d-flex align-items-center">
                <div className="stats-icon bg-info bg-opacity-10 text-info flex-shrink-0">
                  <i className="bi bi-person-workspace" aria-hidden="true" />
                </div>
                <div className="ms-3">
                  <p className="h6 mb-0 text-muted">Faculty Lists</p>
                  <div className="h3 mb-0 tabular-nums">{activeFaculty}</div>
                  <small className="text-muted">Active aliases</small>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="col-sm-6 col-xl-3">
          <div className="card stats-card">
            <div className="card-body">
              <div className="d-flex align-items-center">
                <div className="stats-icon bg-warning bg-opacity-10 text-warning flex-shrink-0">
                  <i className="bi bi-building" aria-hidden="true" />
                </div>
                <div className="ms-3">
                  <p className="h6 mb-0 text-muted">Staff &amp; Campus</p>
                  <div className="h3 mb-0 tabular-nums">{activeOther}</div>
                  <small className="text-muted">Active aliases</small>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="col-sm-6 col-xl-3">
          <div className="card stats-card">
            <div className="card-body">
              <div className="d-flex align-items-center">
                <div className="stats-icon bg-success bg-opacity-10 text-success flex-shrink-0">
                  <i className="bi bi-send-check" aria-hidden="true" />
                </div>
                <div className="ms-3">
                  <p className="h6 mb-0 text-muted">Dispatched</p>
                  <div className="h3 mb-0 tabular-nums">{sentDispatchesCount}</div>
                  <small className="text-muted">BCC announcements</small>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Add Alias Card (col-lg-4) + Directory Table Card (col-lg-8) */}
      <div className="row g-4">
        <div className="col-lg-4">
          <div className="card h-100">
            <div className="card-header">
              <h2 className="h5 card-title mb-0">
                <i className="bi bi-plus-circle me-2 text-primary" aria-hidden="true" />
                Add Mailing List Alias
              </h2>
            </div>
            <div className="card-body">
              <form onSubmit={handleSubmit} noValidate className="d-flex flex-column gap-3">
                <div>
                  <label htmlFor="mailing-email" className="form-label">
                    Email Address <span className="text-danger">*</span>
                  </label>
                  <input
                    id="mailing-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (formError) setFormError("");
                    }}
                    placeholder="allstudents@apc.edu.ph"
                    className={`form-control font-monospace ${formError ? "is-invalid" : ""}`}
                  />
                </div>

                <div>
                  <label htmlFor="mailing-role" className="form-label">
                    Role / Audience <span className="text-danger">*</span>
                  </label>
                  <select
                    id="mailing-role"
                    value={role}
                    onChange={(e) => setRole(e.target.value as RecipientRole)}
                    className="form-select"
                  >
                    <option value="student">Students</option>
                    <option value="faculty">Faculty</option>
                    <option value="staff">Staff</option>
                    <option value="all_campus">All Campus</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="mailing-dept" className="form-label">
                    Department <span className="text-danger">*</span>
                  </label>
                  <input
                    id="mailing-dept"
                    list="campussync-departments"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="All Departments, SoCIT, SoE, SoM..."
                    className="form-control"
                  />
                  <datalist id="campussync-departments">
                    {DEPARTMENT_SUGGESTIONS.map((dept) => (
                      <option key={dept} value={dept} />
                    ))}
                  </datalist>
                </div>

                {formError && (
                  <div role="alert" className="alert alert-danger py-2 px-3 small mb-0">
                    {formError}
                  </div>
                )}
                {formSuccess && (
                  <div className="alert alert-success py-2 px-3 small mb-0">{formSuccess}</div>
                )}

                <button type="submit" disabled={saving} className="btn btn-primary w-100 mt-1">
                  {saving ? (
                    <span className="spinner-border spinner-border-sm me-2" />
                  ) : (
                    <i className="bi bi-envelope-plus me-2" aria-hidden="true" />
                  )}
                  Add Distribution List
                </button>
              </form>
            </div>
          </div>
        </div>

        <div className="col-lg-8">
          <div className="card h-100">
            <div className="card-header d-flex flex-wrap align-items-center justify-content-between gap-2">
              <div className="btn-group btn-group-sm flex-wrap" role="group" aria-label="Filter role">
                {(["all", "student", "faculty", "staff", "all_campus"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRoleFilter(r)}
                    className={`btn ${
                      roleFilter === r ? "btn-primary" : "btn-outline-secondary"
                    }`}
                  >
                    {r === "all" ? `All (${recipients.length})` : formatRoleLabel(r)}
                  </button>
                ))}
              </div>

              <div className="position-relative" style={{ minWidth: 200 }}>
                <input
                  type="search"
                  value={localSearch}
                  onChange={(e) => setLocalSearch(e.target.value)}
                  placeholder="Filter email or dept..."
                  className="form-control form-control-sm pe-4"
                />
                <i className="bi bi-search position-absolute top-50 end-0 translate-middle-y me-2 text-muted small" />
              </div>
            </div>

            <div className="card-body p-0">
              {filteredRecipients.length === 0 ? (
                <div className="p-5 text-center text-muted">
                  <i className="bi bi-people fs-2 d-block mb-2 opacity-50" />
                  <div className="fw-medium text-body">No matching mailing list aliases</div>
                  <div className="small">Add an institutional group alias using the form.</div>
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="table table-hover align-middle mb-0">
                    <thead className="table-light">
                      <tr>
                        <th>Email</th>
                        <th>Role</th>
                        <th>Department</th>
                        <th>Status</th>
                        <th className="text-end">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRecipients.map((rec) => (
                        <tr key={rec.id}>
                          <td className="font-monospace small fw-medium">{rec.email}</td>
                          <td>
                            <span className="badge bg-primary bg-opacity-10 text-primary border border-primary-subtle">
                              {formatRoleLabel(rec.role)}
                            </span>
                          </td>
                          <td className="small text-muted">{rec.department}</td>
                          <td>
                            <button
                              type="button"
                              onClick={() => void onToggleRecipient(rec)}
                              className={`btn btn-sm ${
                                rec.is_active ? "btn-outline-success" : "btn-outline-secondary"
                              }`}
                            >
                              {rec.is_active ? "Active" : "Inactive"}
                            </button>
                          </td>
                          <td className="text-end">
                            <button
                              type="button"
                              title="Remove alias"
                              aria-label={`Remove ${rec.email}`}
                              onClick={() => void onDeleteRecipient(rec.id)}
                              className="btn btn-sm btn-outline-danger"
                            >
                              <i className="bi bi-trash" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Institutional Email Dispatch Log */}
      <div className="card">
        <div className="card-header d-flex flex-wrap align-items-center justify-content-between gap-2">
          <h2 className="h5 card-title mb-0">
            <i className="bi bi-send me-2 text-primary" aria-hidden="true" />
            Institutional Email Dispatch Log ({dispatches.length})
          </h2>
          <span className="small text-muted">
            Populated automatically when approved event surveys are published
          </span>
        </div>

        <div className="card-body p-0">
          {dispatches.length === 0 ? (
            <div className="p-5 text-center text-muted small">
              No email dispatches recorded yet. Approve a proposal and publish its post-event survey
              to dispatch an announcement.
            </div>
          ) : (
            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0">
                <thead className="table-light">
                  <tr>
                    <th>Event / Subject</th>
                    <th>Target Groups</th>
                    <th>Status</th>
                    <th>Timestamp</th>
                    <th className="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {dispatches.map((d) => {
                    const isSandbox =
                      d.delivery_provider === "sandbox" || Boolean(d.preview_url);
                    return (
                      <tr key={d.id}>
                        <td>
                          <div className="fw-medium small">
                            {eventTitleMap[d.proposal_id] || `Event #${d.proposal_id}`}
                          </div>
                          <div
                            className="text-muted text-truncate"
                            style={{ maxWidth: 320, fontSize: "0.75rem" }}
                          >
                            {d.email_subject || d.error_message || "Preparing email digest..."}
                          </div>
                        </td>
                        <td className="small">
                          <div>{formatTargetGroupLabel(d.target_groups)}</div>
                          <div className="text-muted font-monospace" style={{ fontSize: "0.75rem" }}>
                            {d.recipient_count} list{d.recipient_count === 1 ? "" : "s"}
                          </div>
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              d.status === "SENT"
                                ? isSandbox
                                  ? "bg-warning text-dark"
                                  : "bg-success"
                                : d.status === "FAILED"
                                ? "bg-danger"
                                : "bg-primary"
                            }`}
                          >
                            {d.status === "SENT" && isSandbox ? "Sandbox Preview" : d.status}
                          </span>
                        </td>
                        <td className="small text-muted text-nowrap">
                          {new Date(d.sent_at || d.updated_at || d.created_at).toLocaleString()}
                        </td>
                        <td className="text-end">
                          <div className="d-inline-flex align-items-center gap-1">
                            {d.preview_url && (
                              <a
                                href={d.preview_url}
                                target="_blank"
                                rel="noreferrer"
                                className="btn btn-sm btn-outline-secondary"
                              >
                                Ethereal <i className="bi bi-box-arrow-up-right ms-1" />
                              </a>
                            )}
                            {d.email_html_preview && (
                              <button
                                type="button"
                                onClick={() => onPreviewDispatch(d)}
                                className="btn btn-sm btn-outline-primary"
                              >
                                <i className="bi bi-eye me-1" /> Preview
                              </button>
                            )}
                            {d.status === "FAILED" && (
                              <button
                                type="button"
                                disabled={retryingProposalId === d.proposal_id}
                                onClick={() => void onRetryDispatch(d)}
                                className="btn btn-sm btn-danger"
                              >
                                {retryingProposalId === d.proposal_id ? (
                                  <span className="spinner-border spinner-border-sm me-1" />
                                ) : (
                                  <i className="bi bi-arrow-clockwise me-1" />
                                )}
                                Retry
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
