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
  const [activeTab, setActiveTab] = useState<"aliases" | "log">("aliases");
  const [showAddModal, setShowAddModal] = useState(false);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<RecipientRole>("student");
  const [department, setDepartment] = useState("All Departments");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [bannerNotice, setBannerNotice] = useState("");

  const [roleFilter, setRoleFilter] = useState<"all" | RecipientRole>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [aliasSortCol, setAliasSortCol] = useState<"email" | "role" | "department" | "status">("email");
  const [aliasSortDir, setAliasSortDir] = useState<"asc" | "desc">("asc");

  const toggleAliasSort = (col: "email" | "role" | "department" | "status") => {
    if (aliasSortCol === col) {
      setAliasSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setAliasSortCol(col);
      setAliasSortDir("asc");
    }
  };

  const activeStudents = recipients.filter((r) => r.is_active && r.role === "student").length;
  const activeFaculty = recipients.filter((r) => r.is_active && r.role === "faculty").length;
  const activeOther = recipients.filter(
    (r) => r.is_active && (r.role === "staff" || r.role === "all_campus")
  ).length;
  const sentDispatchesCount = dispatches.filter((d) => d.status === "SENT").length;

  const query = globalSearch.trim().toLowerCase();
  const filteredRecipients = recipients
    .filter((r) => {
      if (roleFilter !== "all" && r.role !== roleFilter) return false;
      if (statusFilter === "active" && !r.is_active) return false;
      if (statusFilter === "inactive" && r.is_active) return false;
      if (!query) return true;
      return (
        r.email.toLowerCase().includes(query) ||
        r.department.toLowerCase().includes(query) ||
        formatRoleLabel(r.role).toLowerCase().includes(query)
      );
    })
    .sort((a, b) => {
      let cmp = 0;
      if (aliasSortCol === "email") cmp = a.email.localeCompare(b.email);
      else if (aliasSortCol === "role") cmp = formatRoleLabel(a.role).localeCompare(formatRoleLabel(b.role));
      else if (aliasSortCol === "department") cmp = a.department.localeCompare(b.department);
      else cmp = Number(b.is_active) - Number(a.is_active);
      return aliasSortDir === "asc" ? cmp : -cmp;
    });

  const filteredDispatches = dispatches.filter((d) => {
    if (!query) return true;
    const evTitle = (eventTitleMap[d.proposal_id] || "").toLowerCase();
    return (
      evTitle.includes(query) ||
      (d.email_subject || "").toLowerCase().includes(query) ||
      formatTargetGroupLabel(d.target_groups).toLowerCase().includes(query)
    );
  });

  const openAddModal = () => {
    setFormError("");
    setEmail("");
    setRole("student");
    setDepartment("All Departments");
    setShowAddModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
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
      setShowAddModal(false);
      setActiveTab("aliases");
      setBannerNotice(`Added ${normalizedEmail} to the institutional mailing list.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not add distribution list.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="d-flex flex-column gap-4">
      {/* Compact 4-Cell Summary Strip (Clean, Zero Clutter) */}
      <div className="cs-metric-strip" aria-label="Mailing list summary">
        <div className="cs-metric-cell">
          <div className="cs-metric-label">Student Lists</div>
          <div className="cs-metric-value">{activeStudents}</div>
          <div className="cs-metric-sub">Active aliases</div>
        </div>
        <div className="cs-metric-cell">
          <div className="cs-metric-label">Faculty Lists</div>
          <div className="cs-metric-value">{activeFaculty}</div>
          <div className="cs-metric-sub">Active aliases</div>
        </div>
        <div className="cs-metric-cell">
          <div className="cs-metric-label">Staff &amp; Campus</div>
          <div className="cs-metric-value">{activeOther}</div>
          <div className="cs-metric-sub">Active aliases</div>
        </div>
        <div className="cs-metric-cell">
          <div className="cs-metric-label">Dispatched</div>
          <div className="cs-metric-value text-success">{sentDispatchesCount}</div>
          <div className="cs-metric-sub">BCC announcements sent</div>
        </div>
      </div>

      {bannerNotice && (
        <div className="alert alert-success py-2 px-3 small d-flex align-items-center justify-content-between mb-0">
          <span>{bannerNotice}</span>
          <button
            type="button"
            className="btn-close btn-sm"
            onClick={() => setBannerNotice("")}
            aria-label="Dismiss"
          />
        </div>
      )}

      {/* Single Clean Full-Width Workspace Card (Resend / Postmark Pattern) */}
      <div className="card">
        {/* Top Tab & Action Bar */}
        <div className="card-header d-flex flex-wrap align-items-center justify-content-between gap-3">
          <ul className="nav nav-pills nav-fill flex-grow-0 gap-1" role="tablist">
            <li className="nav-item" role="presentation">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "aliases"}
                onClick={() => setActiveTab("aliases")}
                className={`nav-link py-1 px-3 small fw-medium ${
                  activeTab === "aliases" ? "active" : "text-secondary"
                }`}
              >
                Distribution Lists
                <span
                  className={`badge rounded-pill ms-2 tabular-nums ${
                    activeTab === "aliases" ? "bg-white text-primary" : "bg-label-secondary"
                  }`}
                >
                  {recipients.length}
                </span>
              </button>
            </li>
            <li className="nav-item" role="presentation">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "log"}
                onClick={() => setActiveTab("log")}
                className={`nav-link py-1 px-3 small fw-medium ${
                  activeTab === "log" ? "active" : "text-secondary"
                }`}
              >
                Dispatch Log
                <span
                  className={`badge rounded-pill ms-2 tabular-nums ${
                    activeTab === "log" ? "bg-white text-primary" : "bg-label-secondary"
                  }`}
                >
                  {dispatches.length}
                </span>
              </button>
            </li>
          </ul>

          <div className="d-flex flex-wrap align-items-center gap-2">
            {emailProvider && (
              <span
                title={emailProvider.detail}
                className="d-inline-flex align-items-center gap-2 small text-muted px-2 py-1 rounded bg-light border"
              >
                <span
                  className={`cs-status-dot ${
                    emailProvider.configured ? "bg-success" : "bg-warning"
                  }`}
                />
                <span>
                  {emailProvider.configured
                    ? `Live ${emailProvider.provider.toUpperCase()}`
                    : "Sandbox Relay"}
                </span>
              </span>
            )}

            <button
              type="button"
              onClick={() => void onRefresh()}
              className="btn btn-sm btn-outline-secondary"
              aria-label="Refresh mailing lists"
              title="Refresh"
            >
              <i
                className={`bx bx-refresh fs-6 ${loading ? "icon-spin" : ""}`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={openAddModal}
              className="btn btn-sm btn-primary d-inline-flex align-items-center gap-1"
            >
              <i className="bx bx-plus fs-6" aria-hidden="true" />
              <span>Add Alias</span>
            </button>
          </div>
        </div>

        {/* TAB A: DISTRIBUTION LISTS (Full-Width Clean Table) */}
        {activeTab === "aliases" && (
          <>
            {/* Minimal Filter Bar */}
            <div className="px-4 py-3 border-bottom bg-light d-flex flex-wrap align-items-center justify-content-between gap-2">
              <div className="d-flex flex-wrap align-items-center gap-2">
                <select
                  aria-label="Filter by audience role"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as "all" | RecipientRole)}
                  className="form-select form-select-sm"
                  style={{ width: "auto", minWidth: 150 }}
                >
                  <option value="all">All Audiences</option>
                  <option value="student">Students</option>
                  <option value="faculty">Faculty</option>
                  <option value="staff">Staff</option>
                  <option value="all_campus">All Campus</option>
                </select>

                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as "all" | "active" | "inactive")
                  }
                  className="form-select form-select-sm"
                  style={{ width: "auto", minWidth: 130 }}
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active Only</option>
                  <option value="inactive">Paused Only</option>
                </select>
              </div>

              <span className="small text-muted tabular-nums">
                Showing {filteredRecipients.length} of {recipients.length} aliases
              </span>
            </div>

            <div className="card-body p-0">
              {filteredRecipients.length === 0 ? (
                <div className="py-5 px-3 text-center">
                  <div className="fw-semibold text-heading mb-1">
                    {recipients.length === 0
                      ? "No mailing list aliases configured"
                      : "No aliases match your current filters"}
                  </div>
                  <p className="small text-muted mb-3">
                    {recipients.length === 0
                      ? "Add institutional group emails (such as allstudents@apc.edu.ph) to receive approved event notices via BCC."
                      : "Clear the search bar or audience filter to view all aliases."}
                  </p>
                  {recipients.length === 0 && (
                    <button type="button" onClick={openAddModal} className="btn btn-sm btn-primary">
                      Add First Alias
                    </button>
                  )}
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="table table-striped table-hover align-middle mb-0">
                    <thead>
                      <tr>
                        <th className="ps-4">
                          <button
                            type="button"
                            className="cs-sort-btn"
                            onClick={() => toggleAliasSort("email")}
                          >
                            <span>Distribution Email</span>
                            <span className="cs-sort-arrows" aria-hidden="true">
                              <span className={aliasSortCol === "email" && aliasSortDir === "asc" ? "active" : ""}>▲</span>
                              <span className={aliasSortCol === "email" && aliasSortDir === "desc" ? "active" : ""}>▼</span>
                            </span>
                          </button>
                        </th>
                        <th>
                          <button
                            type="button"
                            className="cs-sort-btn"
                            onClick={() => toggleAliasSort("role")}
                          >
                            <span>Audience</span>
                            <span className="cs-sort-arrows" aria-hidden="true">
                              <span className={aliasSortCol === "role" && aliasSortDir === "asc" ? "active" : ""}>▲</span>
                              <span className={aliasSortCol === "role" && aliasSortDir === "desc" ? "active" : ""}>▼</span>
                            </span>
                          </button>
                        </th>
                        <th>
                          <button
                            type="button"
                            className="cs-sort-btn"
                            onClick={() => toggleAliasSort("department")}
                          >
                            <span>Department</span>
                            <span className="cs-sort-arrows" aria-hidden="true">
                              <span className={aliasSortCol === "department" && aliasSortDir === "asc" ? "active" : ""}>▲</span>
                              <span className={aliasSortCol === "department" && aliasSortDir === "desc" ? "active" : ""}>▼</span>
                            </span>
                          </button>
                        </th>
                        <th>
                          <button
                            type="button"
                            className="cs-sort-btn"
                            onClick={() => toggleAliasSort("status")}
                          >
                            <span>Status</span>
                            <span className="cs-sort-arrows" aria-hidden="true">
                              <span className={aliasSortCol === "status" && aliasSortDir === "asc" ? "active" : ""}>▲</span>
                              <span className={aliasSortCol === "status" && aliasSortDir === "desc" ? "active" : ""}>▼</span>
                            </span>
                          </button>
                        </th>
                        <th className="text-end pe-4">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRecipients.map((rec) => (
                        <tr key={rec.id}>
                          <td className="ps-4 font-monospace small fw-medium text-heading">
                            {rec.email}
                          </td>
                          <td>
                            <span className="badge bg-label-primary">
                              {formatRoleLabel(rec.role)}
                            </span>
                          </td>
                          <td className="small text-muted">{rec.department}</td>
                          <td>
                            <span
                              className={`badge d-inline-flex align-items-center gap-1 ${
                                rec.is_active ? "bg-label-success" : "bg-label-secondary"
                              }`}
                            >
                              <span
                                className={`cs-status-dot ${
                                  rec.is_active ? "bg-success" : "bg-secondary"
                                }`}
                              />
                              {rec.is_active ? "Active" : "Paused"}
                            </span>
                          </td>
                          <td className="text-end pe-4">
                            <div className="d-inline-flex align-items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void onToggleRecipient(rec)}
                                className="btn btn-sm btn-outline-secondary py-0 px-2"
                                style={{ fontSize: "0.78rem", height: 28 }}
                              >
                                {rec.is_active ? "Pause" : "Enable"}
                              </button>
                              <button
                                type="button"
                                title="Remove alias"
                                aria-label={`Remove ${rec.email}`}
                                onClick={() => void onDeleteRecipient(rec.id)}
                                className="btn btn-sm btn-outline-danger py-0 px-2"
                                style={{ height: 28 }}
                              >
                                <i className="bx bx-trash" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {/* TAB B: EMAIL DISPATCH LOG (Full-Width Clean Delivery History) */}
        {activeTab === "log" && (
          <div className="card-body p-0">
            {filteredDispatches.length === 0 ? (
              <div className="py-5 px-3 text-center text-muted small">
                <div className="fw-semibold text-heading mb-1">No email dispatches recorded yet</div>
                <p className="mb-0">
                  Announcements are dispatched automatically when an approved event&apos;s
                  post-event survey is published.
                </p>
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table table-striped table-hover align-middle mb-0">
                  <thead>
                    <tr>
                      <th className="ps-4">Event &amp; Subject</th>
                      <th>Audience</th>
                      <th>Status</th>
                      <th>Timestamp</th>
                      <th className="text-end pe-4">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDispatches.map((d) => {
                      const isSandbox =
                        d.delivery_provider === "sandbox" || Boolean(d.preview_url);
                      return (
                        <tr key={d.id}>
                          <td className="ps-4">
                            <div className="fw-semibold small text-heading">
                              {eventTitleMap[d.proposal_id] || `Event #${d.proposal_id}`}
                            </div>
                            <div
                              className="text-muted text-truncate"
                              style={{ maxWidth: 340, fontSize: "0.78rem" }}
                            >
                              {d.email_subject || d.error_message || "Preparing email digest..."}
                            </div>
                          </td>
                          <td className="small">
                            <div className="text-heading">
                              {formatTargetGroupLabel(d.target_groups)}
                            </div>
                            <div className="text-muted tabular-nums" style={{ fontSize: "0.75rem" }}>
                              {d.recipient_count} list{d.recipient_count === 1 ? "" : "s"} &middot;
                              BCC
                            </div>
                          </td>
                          <td>
                            <span
                              className={`badge d-inline-flex align-items-center gap-1 ${
                                d.status === "SENT"
                                  ? isSandbox
                                    ? "bg-label-warning"
                                    : "bg-label-success"
                                  : d.status === "FAILED"
                                  ? "bg-label-danger"
                                  : "bg-label-primary"
                              }`}
                            >
                              <span
                                className={`cs-status-dot ${
                                  d.status === "SENT"
                                    ? isSandbox
                                      ? "bg-warning"
                                      : "bg-success"
                                    : d.status === "FAILED"
                                    ? "bg-danger"
                                    : "bg-primary"
                                }`}
                              />
                              {d.status === "SENT" && isSandbox ? "Sandbox" : d.status}
                            </span>
                          </td>
                          <td className="small text-muted text-nowrap tabular-nums">
                            {new Date(d.sent_at || d.updated_at || d.created_at).toLocaleString()}
                          </td>
                          <td className="text-end pe-4">
                            <div className="d-inline-flex align-items-center gap-2">
                              {d.preview_url && (
                                <a
                                  href={d.preview_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="btn btn-sm btn-outline-secondary py-0 px-2"
                                  style={{ fontSize: "0.78rem", height: 28, lineHeight: "26px" }}
                                >
                                  Inbox
                                </a>
                              )}
                              {d.email_html_preview && (
                                <button
                                  type="button"
                                  onClick={() => onPreviewDispatch(d)}
                                  className="btn btn-sm btn-outline-primary py-0 px-2"
                                  style={{ fontSize: "0.78rem", height: 28 }}
                                >
                                  Preview
                                </button>
                              )}
                              {d.status === "FAILED" && (
                                <button
                                  type="button"
                                  disabled={retryingProposalId === d.proposal_id}
                                  onClick={() => void onRetryDispatch(d)}
                                  className="btn btn-sm btn-danger py-0 px-2"
                                  style={{ fontSize: "0.78rem", height: 28 }}
                                >
                                  {retryingProposalId === d.proposal_id ? "Retrying..." : "Retry"}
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
        )}
      </div>

      {/* Focused Add Alias Modal (keeps the main table clean and full-width) */}
      {showAddModal && (
        <div
          className="metis-react-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Add Mailing List Alias"
          onClick={() => !saving && setShowAddModal(false)}
        >
          <div
            className="modal-dialog modal-dialog-centered"
            style={{ maxWidth: 460 }}
            onClick={(e) => e.stopPropagation()}
          >
            <form onSubmit={handleSubmit} noValidate className="modal-content">
              <div className="modal-header">
                <h3 className="h6 modal-title fw-semibold mb-0">Add Mailing List Alias</h3>
                <button
                  type="button"
                  className="btn-close"
                  disabled={saving}
                  onClick={() => setShowAddModal(false)}
                  aria-label="Close"
                />
              </div>
              <div className="modal-body d-flex flex-column gap-3">
                <div>
                  <label htmlFor="mailing-email" className="form-label">
                    Distribution Email <span className="text-danger">*</span>
                  </label>
                  <input
                    id="mailing-email"
                    type="email"
                    required
                    autoFocus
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
                    Audience Role <span className="text-danger">*</span>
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
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setShowAddModal(false)}
                  className="btn btn-outline-secondary btn-sm"
                >
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="btn btn-primary btn-sm">
                  {saving ? "Saving..." : "Add Alias"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
