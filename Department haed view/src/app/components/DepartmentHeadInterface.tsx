import React, { useEffect, useMemo, useState } from "react";
import type { ApexOptions } from "apexcharts";
import { supabase } from "../../lib/supabase";
import {
  clearPortalSession,
  getRememberEmailStorageKey,
  restorePortalSession,
  signInPortalUser,
  type PortalUser,
} from "../../lib/auth";
import {
  aiLocalCache,
  analyzeAiSurveyFeedback,
  deriveAuditStatus,
  extractDefectItems,
  fetchEventDocuments,
  formatDefectsForRevisionNote,
  generateAiSurvey,
  runBatchProposalTriage,
  type GeneratedQuestionType,
  type GeneratedSurveyQuestion,
  type GeneratedSurveyResult,
  type PreScreenResult,
  type StoredEventDocumentMeta,
  type SurveyDiagnosticsResult,
  type SurveyResponseEntry,
  type TriageResult,
} from "../../lib/aiClient";
import {
  carriedAttachmentToBlobUrl,
  decodeProposalDescription,
} from "../../lib/proposalAttachments";
import {
  approveEventProposal,
  buildPublicSurveyUrl,
  downloadEventReportsCsv,
  fetchAnnouncementsDesc,
  fetchLiveEventReports,
  fetchSubmittedResponsesForEvent,
  formatEventDateDisplay,
  getEffectivePriorityTier,
  getEventBudgetDeclaration,
  publishInstitutionalAnnouncement,
  rejectEventProposal,
  requestProposalRevision,
  resolveOrRunProposalDocumentCheck,
  saveAndPublishEventSurvey,
  sortProposalsByPriority,
  toggleEventSurveyActiveStatus,
  type AnnouncementItem,
  type EventRecord,
  type EventReportsBundle,
} from "../../lib/portalData";
import { MetisLogin, type MetisLoginCredentials } from "./MetisLogin";
import { MetisShell, type MetisNavItem } from "./MetisShell";
import { MetisApexChart } from "./MetisApexChart";

type DeptNavView = "Home" | "Proposal Approvals" | "Event Surveys" | "Event Reports";

interface SurveyRecordItem {
  id: string;
  surveyToken: string;
  surveyUrl: string;
  eventId: number;
  eventTitle: string;
  organization: string;
  status: "active" | "closed";
  surveyTitle: string;
  description: string;
  responsesCount: number;
  targetAudience: number;
  avgSatisfaction: number;
  responses: SurveyResponseEntry[];
  questions: GeneratedSurveyQuestion[];
  aiDiagnostics?: SurveyDiagnosticsResult;
}

function normalizedStatus(s?: string): string {
  return (s || "pending").toLowerCase().trim();
}

function StatusBadge({ status }: { status?: string }) {
  const s = normalizedStatus(status);
  const cls =
    s === "approved" || s === "completed"
      ? "bg-label-success"
      : s === "needs_revision" || s === "revision"
      ? "bg-label-warning"
      : s === "rejected"
      ? "bg-label-danger"
      : "bg-label-primary";
  const label = s === "needs_revision" || s === "revision" ? "Needs Revision" : s;
  return <span className={`badge text-capitalize ${cls}`}>{label}</span>;
}

function PriorityBadge({ tier, complexity }: { tier: "P1" | "P2" | "P3"; complexity?: number }) {
  const cls =
    tier === "P1"
      ? "bg-label-danger"
      : tier === "P2"
      ? "bg-label-warning"
      : "bg-label-secondary";
  return (
    <span className={`badge ${cls}`}>
      {tier}
      {complexity !== undefined ? ` · C${complexity}` : ""}
    </span>
  );
}

function leadTimeLabel(dateStr?: string): string {
  if (!dateStr) return "";
  const days = Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86_400_000);
  if (Number.isNaN(days)) return "";
  if (days < 0) return "Past";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

function FeedbackDiagnosticsPanel({ diagnostics }: { diagnostics: SurveyDiagnosticsResult }) {
  const badgeCls =
    diagnostics.overallSentiment === "Positive"
      ? "bg-success"
      : diagnostics.overallSentiment === "Mixed"
      ? "bg-warning text-dark"
      : "bg-danger";

  return (
    <div className="card">
      <div className="card-header d-flex flex-wrap align-items-center justify-content-between gap-2">
        <h3 className="h6 card-title mb-0 fw-semibold">
          <i className="bi bi-clipboard-data me-2 text-primary" aria-hidden="true" />
          Feedback Summary &amp; Diagnostics
        </h3>
        <span className={`badge ${badgeCls}`}>
          {diagnostics.overallSentiment} &middot; Score {diagnostics.sentimentScore}/100
        </span>
      </div>
      <div className="card-body d-flex flex-column gap-3">
        <div className="bg-light border rounded p-3">
          <div className="small fw-semibold text-muted mb-1">Executive Summary</div>
          <p className="small mb-0 text-body">{diagnostics.executiveSummary}</p>
        </div>
        <div className="row g-3 small">
          <div className="col-md-4">
            <div className="border rounded p-3 h-100 bg-white">
              <div className="fw-semibold text-success mb-2">Key Strengths</div>
              <ul className="ps-3 mb-0 text-muted">
                {diagnostics.keyStrengths.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
          <div className="col-md-4">
            <div className="border rounded p-3 h-100 bg-white">
              <div className="fw-semibold text-warning-emphasis mb-2">Areas for Improvement</div>
              <ul className="ps-3 mb-0 text-muted">
                {diagnostics.areasForImprovement.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
          <div className="col-md-4">
            <div className="border rounded p-3 h-100 bg-white">
              <div className="fw-semibold text-primary mb-2">Actionable Recommendations</div>
              <ul className="ps-3 mb-0 text-muted">
                {diagnostics.actionableRecommendations.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PORTAL ENTRY (UC-01 STRICT SIGN-IN)
// ============================================================================

export default function DepartmentHeadPortal() {
  const [currentUser, setCurrentUser] = useState<PortalUser | null>(() =>
    restorePortalSession("department_head")
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  useEffect(() => {
    const restored = restorePortalSession("department_head");
    if (restored) setCurrentUser(restored);
  }, []);

  const handleLogin = async (creds: MetisLoginCredentials) => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      const result = await signInPortalUser("department_head", creds);
      if (!result.ok || !result.user) {
        const msg = result.error || "Sign in failed. Please check your credentials.";
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      setCurrentUser(result.user);
      return { ok: true };
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    clearPortalSession("department_head");
    setCurrentUser(null);
    setAuthError(null);
  };

  if (!currentUser) {
    return (
      <MetisLogin
        portal="department_head"
        onSubmit={handleLogin}
        error={authError}
        loading={authLoading}
        rememberEmailStorageKey={getRememberEmailStorageKey("department_head")}
        onClearError={() => setAuthError(null)}
      />
    );
  }

  return <DepartmentHeadInterface currentUser={currentUser} onLogout={handleLogout} />;
}

// ============================================================================
// DEPARTMENT HEADS WORKSPACE (METIS BOOTSTRAP 5.3 + APEXCHARTS)
// ============================================================================

export function DepartmentHeadInterface({
  currentUser,
  onLogout,
}: {
  currentUser: PortalUser;
  onLogout?: () => void;
}) {
  const [activeView, setActiveView] = useState<DeptNavView>("Home");
  const [globalSearch, setGlobalSearch] = useState("");

  const [events, setEvents] = useState<EventRecord[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [surveys, setSurveys] = useState<SurveyRecordItem[]>([]);
  const [reportsBundle, setReportsBundle] = useState<EventReportsBundle | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchAllData = async () => {
    setLoading(true);
    try {
      const [eventsRes, anns, surveyRowsRes, reports] = await Promise.all([
        supabase.from("events").select("*").order("event_id", { ascending: false }),
        fetchAnnouncementsDesc(),
        supabase.from("event_surveys").select("*").order("created_at", { ascending: false }),
        fetchLiveEventReports(),
      ]);

      const loadedEvents =
        !eventsRes.error && Array.isArray(eventsRes.data)
          ? (eventsRes.data as EventRecord[])
          : [];
      setEvents(loadedEvents);
      setAnnouncements(anns);
      setReportsBundle(reports);

      const eventMap = new Map(loadedEvents.map((e) => [e.event_id, e]));
      const reportRowMap = new Map(reports.rows.map((r) => [r.eventId, r]));
      const dbSurveys =
        !surveyRowsRes.error && Array.isArray(surveyRowsRes.data)
          ? (surveyRowsRes.data as any[])
          : [];

      const cachedDiagnostics = aiLocalCache.getFeedbackAnalyses();

      const mappedSurveys: SurveyRecordItem[] = dbSurveys.map((row) => {
        const evId = Number(row.event_id);
        const ev = eventMap.get(evId);
        const reportRow = reportRowMap.get(evId);
        const rawQuestions = Array.isArray(row.questions) ? row.questions : [];
        const questions: GeneratedSurveyQuestion[] = rawQuestions.map((q: any, idx: number) => ({
          id: q.id || `q-${idx + 1}`,
          text: q.text || q.prompt || `Question ${idx + 1}`,
          type:
            q.type === "rating_1_to_5" || q.type === "rating"
              ? "rating_1_to_5"
              : q.type === "multiple_choice" || q.type === "yes_no"
              ? "multiple_choice"
              : "open_text",
          options: Array.isArray(q.options)
            ? q.options
            : q.type === "yes_no"
            ? ["Yes", "No"]
            : [],
          required: q.required !== false,
        }));

        const token = String(row.survey_token || row.id || `srv_${evId}`);
        const responses = reportRow?.responses || [];
        return {
          id: String(row.id || token),
          surveyToken: token,
          surveyUrl: buildPublicSurveyUrl(token),
          eventId: evId,
          eventTitle: ev?.title || row.survey_title || `Event #${evId}`,
          organization: ev?.organization || "Student Organization",
          status: row.is_active === false ? "closed" : "active",
          surveyTitle: row.survey_title || `${ev?.title || "Event"} — Post-Event Evaluation`,
          description: row.description || "",
          responsesCount: responses.length,
          targetAudience: ev?.accepted_attendees ?? ev?.proposed_attendees ?? 0,
          avgSatisfaction: reportRow?.meanRating ?? 0,
          responses,
          questions,
          aiDiagnostics: ev?.ai_feedback_analysis || cachedDiagnostics[String(evId)],
        };
      });

      setSurveys(mappedSurveys);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAllData();
    const channel = supabase
      .channel("depthead-portal-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "events" }, () => {
        void fetchAllData();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "event_surveys" }, () => {
        void fetchAllData();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "survey_responses" }, () => {
        void fetchAllData();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "announcements" }, () => {
        void fetchAllData();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const pendingCount = events.filter((e) => normalizedStatus(e.status) === "pending").length;
  const p1HeaderCount = events.filter(
    (e) => normalizedStatus(e.status) === "pending" && getEffectivePriorityTier(e).priorityTier === "P1"
  ).length;
  const approvedHeaderCount = events.filter((e) => {
    const s = normalizedStatus(e.status);
    return s === "approved" || s === "completed";
  }).length;

  const navItems: MetisNavItem[] = [
    {
      id: "Home",
      label: "Home",
      icon: "bi-speedometer2",
      section: "Workspace",
    },
    {
      id: "Proposal Approvals",
      label: "Proposal Approvals",
      icon: "bi-clipboard-check",
      badge: pendingCount || undefined,
      badgeVariant: "primary",
    },
    {
      id: "Event Surveys",
      label: "Event Surveys",
      icon: "bi-ui-checks",
      badge: surveys.length || undefined,
      badgeVariant: "secondary",
      section: "Evaluation & Reporting",
    },
    {
      id: "Event Reports",
      label: "Event Reports",
      icon: "bi-bar-chart-line",
    },
  ];

  const pageMeta: Record<DeptNavView, { title: string; subtitle: string }> = {
    Home: {
      title: "Department Head Workspace",
      subtitle: `${currentUser.department || currentUser.organization} · Clearance queue and facilitator notices`,
    },
    "Proposal Approvals": {
      title: "Proposal Approvals",
      subtitle: "P1–P3 proposal queue, document inspection, and human endorsement decisions",
    },
    "Event Surveys": {
      title: "Event Surveys",
      subtitle: "Post-event questionnaires, active links, and collected responses",
    },
    "Event Reports": {
      title: "Event Reports",
      subtitle: "Turnout metrics, evaluation summaries, and CSV export",
    },
  };

  const supportsSearch = activeView === "Proposal Approvals" || activeView === "Event Reports";

  return (
    <MetisShell
      portalLabel="Department Heads Portal"
      portalBadge="Department Head"
      navItems={navItems}
      activeNavId={activeView}
      onSelectNav={(id) => {
        setActiveView(id as DeptNavView);
        setGlobalSearch("");
      }}
      userName={currentUser.full_name}
      userEmail={currentUser.email}
      userRoleLabel={currentUser.department || currentUser.organization}
      onLogout={() => onLogout?.()}
      searchValue={supportsSearch ? globalSearch : undefined}
      onSearchChange={supportsSearch ? setGlobalSearch : undefined}
      searchPlaceholder={
        activeView === "Proposal Approvals" ? "Filter proposals" : "Filter reports"
      }
      headerStats={[
        {
          label: "Pending",
          value: pendingCount,
          tone: "primary",
          onClick: () => setActiveView("Proposal Approvals"),
          title: "Open Proposal Approvals",
        },
        {
          label: "P1 Urgent",
          value: p1HeaderCount,
          tone: p1HeaderCount > 0 ? "danger" : "default",
          onClick: () => setActiveView("Proposal Approvals"),
          title: "View P1 Urgent Proposals",
        },
        {
          label: "Approved",
          value: approvedHeaderCount,
          tone: "success",
          onClick: () => setActiveView("Event Reports"),
          title: "View Event Reports",
        },
        {
          label: "Surveys",
          value: surveys.filter((s) => s.status === "active").length,
          tone: "default",
          onClick: () => setActiveView("Event Surveys"),
          title: "Open Event Surveys",
        },
      ]}
      pageTitle={pageMeta[activeView].title}
      pageSubtitle={pageMeta[activeView].subtitle}
      breadcrumbs={
        activeView === "Home"
          ? [{ label: "Department Heads" }, { label: "Home" }]
          : [
              { label: "Home", onClick: () => setActiveView("Home") },
              { label: activeView },
            ]
      }
      pageActions={
        <div className="d-flex gap-2">
          {activeView === "Home" && (
            <button
              type="button"
              onClick={() => setActiveView("Proposal Approvals")}
              className="btn btn-primary"
            >
              <i className="bi bi-clipboard-check me-1" aria-hidden="true" />
              <span className="d-none d-sm-inline">Review Pending ({pendingCount})</span>
            </button>
          )}
          {activeView === "Event Reports" && (
            <button
              type="button"
              disabled={!reportsBundle || reportsBundle.rows.length === 0}
              onClick={() => reportsBundle && downloadEventReportsCsv(reportsBundle.rows)}
              className="btn btn-outline-primary"
            >
              <i className="bi bi-download me-1" aria-hidden="true" />
              Export CSV
            </button>
          )}
          <button
            type="button"
            onClick={() => void fetchAllData()}
            className="btn btn-outline-secondary"
            aria-label="Sync Queue"
            title="Sync Queue"
          >
            <i
              className={`bi bi-arrow-clockwise ${loading ? "icon-spin" : ""}`}
              aria-hidden="true"
            />
          </button>
        </div>
      }
    >
      {activeView === "Home" && (
        <DeptHomeView
          events={events}
          surveys={surveys}
          announcements={announcements}
          onAnnouncementsChange={setAnnouncements}
          onOpenApprovals={() => setActiveView("Proposal Approvals")}
        />
      )}

      {activeView === "Proposal Approvals" && (
        <ProposalApprovalsView
          events={events}
          loading={loading}
          reviewerEmail={currentUser.email}
          searchQuery={globalSearch}
          onRefresh={fetchAllData}
        />
      )}

      {activeView === "Event Surveys" && (
        <EventSurveysView surveys={surveys} events={events} onRefresh={fetchAllData} />
      )}

      {activeView === "Event Reports" && (
        <EventReportsView
          reportsBundle={reportsBundle}
          loading={loading}
          searchQuery={globalSearch}
          onRefresh={fetchAllData}
        />
      )}
    </MetisShell>
  );
}

// ============================================================================
// VIEW 1: HOME (METIS DASHBOARD + APEXCHARTS + UC-06 ANNOUNCEMENTS)
// ============================================================================

function DeptHomeView({
  events,
  surveys,
  announcements,
  onAnnouncementsChange,
  onOpenApprovals,
}: {
  events: EventRecord[];
  surveys: SurveyRecordItem[];
  announcements: AnnouncementItem[];
  onAnnouncementsChange: (next: AnnouncementItem[]) => void;
  onOpenApprovals: () => void;
}) {
  const [annTitle, setAnnTitle] = useState("");
  const [annContent, setAnnContent] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [annError, setAnnError] = useState("");
  const [annSuccess, setAnnSuccess] = useState("");

  const pendingEvents = events.filter((e) => normalizedStatus(e.status) === "pending");
  const p1Count = pendingEvents.filter(
    (e) => getEffectivePriorityTier(e).priorityTier === "P1"
  ).length;
  const p2Count = pendingEvents.filter(
    (e) => getEffectivePriorityTier(e).priorityTier === "P2"
  ).length;
  const p3Count = pendingEvents.filter(
    (e) => getEffectivePriorityTier(e).priorityTier === "P3"
  ).length;
  const approvedCount = events.filter((e) => {
    const s = normalizedStatus(e.status);
    return s === "approved" || s === "completed";
  }).length;
  const activeSurveysCount = surveys.filter((s) => s.status === "active").length;

  const queueChartOptions: ApexOptions = useMemo(
    () => ({
      chart: { type: "bar" },
      series: [
        {
          name: "Proposals",
          data: [p1Count, p2Count, p3Count, approvedCount],
        },
      ],
      xaxis: {
        categories: ["P1 Urgent", "P2 Standard", "P3 Advance", "Approved"],
      },
      colors: ["#b91c1c", "#b45309", "#64748b", "#15803d"],
      plotOptions: {
        bar: { borderRadius: 4, columnWidth: "42%", distributed: true },
      },
      legend: { show: false },
      dataLabels: { enabled: true },
      grid: { borderColor: "#dfe3ea", strokeDashArray: 4 },
      yaxis: { forceNiceScale: true, labels: { formatter: (v) => String(Math.round(v)) } },
    }),
    [p1Count, p2Count, p3Count, approvedCount]
  );

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setAnnError("");
    setAnnSuccess("");
    if (!annTitle.trim() || !annContent.trim()) {
      setAnnError("Both Announcement Title and Bulletin Message are required.");
      return;
    }
    setPublishing(true);
    try {
      const updated = await publishInstitutionalAnnouncement(annTitle, annContent);
      onAnnouncementsChange(updated);
      setAnnTitle("");
      setAnnContent("");
      setAnnSuccess("Announcement published to Facilitator portals.");
    } catch (err) {
      setAnnError(err instanceof Error ? err.message : "Could not publish announcement.");
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="d-flex flex-column gap-3">
      {/* RAMS-Style Contextual Status Banner */}
      <div
        className={`cs-status-banner ${
          p1Count > 0 ? "cs-status-banner-warning" : "cs-status-banner-navy"
        }`}
        role="status"
      >
        <div className="d-flex align-items-center gap-2">
          <i
            className={`bx ${p1Count > 0 ? "bx-time-five" : "bx-check-shield"} fs-5 flex-shrink-0`}
            aria-hidden="true"
          />
          <span>
            AY 2026–2027, Term 2 · <strong>{pendingEvents.length}</strong> proposal
            {pendingEvents.length === 1 ? "" : "s"} awaiting Department Head review
            {p1Count > 0 ? ` (${p1Count} P1 urgent within 96h)` : ""}.
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenApprovals}
          className={`btn btn-sm ${
            p1Count > 0 ? "btn-dark" : "btn-light text-dark fw-semibold"
          }`}
        >
          Open Proposal Approvals
        </button>
      </div>

      {/* Twitch-Style Clickable 4-Cell Metric Strip */}
      <div className="cs-metric-strip" aria-label="Department Head operational summary">
        <button type="button" className="cs-metric-cell" onClick={onOpenApprovals}>
          <div className="cs-metric-label">Pending Review</div>
          <div className="cs-metric-value text-primary">{pendingEvents.length}</div>
          <div className="cs-metric-sub">Open split review queue &rarr;</div>
        </button>
        <button type="button" className="cs-metric-cell" onClick={onOpenApprovals}>
          <div className="cs-metric-label">P1 Urgent (&le;96h)</div>
          <div className="cs-metric-value text-danger">{p1Count}</div>
          <div className="cs-metric-sub">Priority lead time</div>
        </button>
        <div className="cs-metric-cell">
          <div className="cs-metric-label">Approved Events</div>
          <div className="cs-metric-value text-success">{approvedCount}</div>
          <div className="cs-metric-sub">Endorsed this term</div>
        </div>
        <div className="cs-metric-cell">
          <div className="cs-metric-label">Active Surveys</div>
          <div className="cs-metric-value">{activeSurveysCount}</div>
          <div className="cs-metric-sub">Collecting evaluations</div>
        </div>
      </div>

      {/* 8/4 Metis Overview Row: Priority Queue Chart + Active Announcements */}
      <div className="row g-4">
        <div className="col-lg-8">
          <div className="card h-100">
            <div className="card-header d-flex justify-content-between align-items-center">
              <h2 className="h5 card-title mb-0">Clearance Queue Breakdown</h2>
              <button
                type="button"
                onClick={onOpenApprovals}
                className="btn btn-sm btn-outline-primary"
              >
                Open Approvals Queue
              </button>
            </div>
            <div className="card-body">
              <MetisApexChart options={queueChartOptions} height={280} />
            </div>
          </div>
        </div>

        <div className="col-lg-4">
          <div className="card card-fill-row h-100">
            <div className="card-header d-flex justify-content-between align-items-center">
              <h2 className="h5 card-title mb-0">Active Announcements</h2>
              <span className="badge bg-light text-secondary border">{announcements.length}</span>
            </div>
            <div className="card-body">
              {announcements.length === 0 ? (
                <div className="py-5 text-center text-muted small">
                  No institutional announcements published yet.
                </div>
              ) : (
                <div className="activity-feed">
                  {announcements.map((item) => (
                    <div className="activity-item" key={item.id}>
                      <div className="activity-icon">
                        <i className="bi bi-megaphone" aria-hidden="true" />
                      </div>
                      <div className="activity-content">
                        <p className="mb-1 fw-medium">{item.title}</p>
                        <p className="mb-1 small text-muted">{item.content}</p>
                        <small className="text-muted">{item.created_at}</small>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* UC-06 Broadcast Facilitator Announcement Composer */}
      <div className="card">
        <div className="card-header">
          <h2 className="h5 card-title mb-0">
            <i className="bi bi-megaphone me-2 text-primary" aria-hidden="true" />
            Broadcast Facilitator Announcement
          </h2>
        </div>
        <div className="card-body">
          <form onSubmit={handlePublish} noValidate className="row g-3">
            <div className="col-md-5">
              <label htmlFor="dept-ann-title" className="form-label">
                Announcement Title <span className="text-danger">*</span>
              </label>
              <input
                id="dept-ann-title"
                required
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="e.g., Department Clearance Schedule"
                className="form-control"
              />
            </div>
            <div className="col-md-7">
              <label htmlFor="dept-ann-body" className="form-label">
                Bulletin Message <span className="text-danger">*</span>
              </label>
              <textarea
                id="dept-ann-body"
                rows={2}
                required
                value={annContent}
                onChange={(e) => setAnnContent(e.target.value)}
                placeholder="Enter submission deadlines, venue guidelines, or compliance reminders..."
                className="form-control"
              />
            </div>

            {annError && (
              <div className="col-12">
                <div role="alert" className="alert alert-danger py-2 px-3 small mb-0">
                  {annError}
                </div>
              </div>
            )}
            {annSuccess && (
              <div className="col-12">
                <div className="alert alert-success py-2 px-3 small mb-0">{annSuccess}</div>
              </div>
            )}

            <div className="col-12 d-flex justify-content-end">
              <button type="submit" disabled={publishing} className="btn btn-primary">
                {publishing ? (
                  <span className="spinner-border spinner-border-sm me-2" />
                ) : (
                  <i className="bi bi-send me-2" aria-hidden="true" />
                )}
                Publish Announcement
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// VIEW 2: PROPOSAL APPROVALS (METIS ORDERS.HTML TABLE + FULL DETAIL VIEW)
// ============================================================================

function ProposalApprovalsView({
  events,
  loading,
  reviewerEmail,
  searchQuery,
  onRefresh,
}: {
  events: EventRecord[];
  loading: boolean;
  reviewerEmail: string;
  searchQuery: string;
  onRefresh: () => Promise<void>;
}) {
  const [statusFilter, setStatusFilter] = useState<"PENDING" | "ALL">("PENDING");
  const [tierFilter, setTierFilter] = useState<"ALL" | "P1" | "P2" | "P3">("ALL");
  const [layoutMode, setLayoutMode] = useState<"split" | "table">("split");
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [inspectingEventId, setInspectingEventId] = useState<number | null>(null);

  const [triageMap, setTriageMap] = useState<Record<string, TriageResult>>(() =>
    aiLocalCache.getTriages()
  );
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageError, setTriageError] = useState("");

  const [preScreenMap, setPreScreenMap] = useState<Record<string, PreScreenResult>>(() =>
    aiLocalCache.getPreScreens()
  );
  const [remoteDocsMap, setRemoteDocsMap] = useState<Record<number, StoredEventDocumentMeta[]>>({});
  const [docCheckState, setDocCheckState] = useState<
    "IDLE" | "PROCESSING" | "READY" | "NO_DOCUMENTS" | "ERROR"
  >("IDLE");
  const [docCheckError, setDocCheckError] = useState("");

  const [actionLoading, setActionLoading] = useState(false);
  const [actionFeedback, setActionFeedback] = useState("");
  const [showRevisionModal, setShowRevisionModal] = useState(false);
  const [revisionRemarks, setRevisionRemarks] = useState("");

  const pendingOnly = useMemo(
    () => events.filter((e) => normalizedStatus(e.status) === "pending"),
    [events]
  );

  const filteredQueue = useMemo(() => {
    const base = statusFilter === "PENDING" ? pendingOnly : events;
    const sorted = sortProposalsByPriority(base, triageMap);
    const q = searchQuery.trim().toLowerCase();
    return sorted.filter((ev) => {
      if (
        tierFilter !== "ALL" &&
        getEffectivePriorityTier(ev, triageMap).priorityTier !== tierFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        ev.title.toLowerCase().includes(q) ||
        (ev.organization || "").toLowerCase().includes(q) ||
        (ev.venue || "").toLowerCase().includes(q)
      );
    });
  }, [events, pendingOnly, statusFilter, tierFilter, triageMap, searchQuery]);

  const selected = useMemo(() => {
    if (inspectingEventId !== null) {
      return events.find((e) => e.event_id === inspectingEventId) ?? null;
    }
    if (layoutMode === "split" && filteredQueue.length > 0) {
      return filteredQueue[0];
    }
    return null;
  }, [events, inspectingEventId, layoutMode, filteredQueue]);

  // Auto-run priority queueing on load for unrecorded pending events
  useEffect(() => {
    if (pendingOnly.length === 0) return;
    const missing = pendingOnly.filter(
      (ev) => !triageMap[String(ev.event_id)] && !ev.ai_triage_result
    );
    if (missing.length === 0) return;

    let cancelled = false;
    void (async () => {
      try {
        const results = await runBatchProposalTriage(
          missing.map((ev) => ({
            eventId: ev.event_id,
            title: ev.title,
            organization: ev.organization,
            eventDate: ev.event_date,
            venue: ev.venue,
            description: decodeProposalDescription(ev.description).cleanDescription,
            expectedCrowdSize: ev.proposed_attendees,
            hasExternalGuests: ev.has_external_guests,
            tags: ev.tags,
          }))
        );
        if (!cancelled && results.length > 0) {
          const nextMap: Record<string, TriageResult> = {};
          results.forEach((r) => {
            if (r.eventId !== undefined) {
              aiLocalCache.saveTriage(r.eventId, r);
              nextMap[String(r.eventId)] = r;
            }
          });
          setTriageMap((prev) => ({ ...prev, ...nextMap }));
        }
      } catch {
        // Fallback sorting is already deterministic
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pendingOnly.length]);

  // Auto-run document check when opening a proposal (UC-04)
  useEffect(() => {
    if (!selected) {
      setDocCheckState("IDLE");
      return;
    }
    let cancelled = false;
    setDocCheckError("");
    setDocCheckState("PROCESSING");

    void (async () => {
      const [checkRes, docsRes] = await Promise.all([
        resolveOrRunProposalDocumentCheck(selected, preScreenMap[String(selected.event_id)]),
        fetchEventDocuments(selected.event_id),
      ]);
      if (cancelled) return;

      if (docsRes?.documents) {
        setRemoteDocsMap((prev) => ({ ...prev, [selected.event_id]: docsRes.documents }));
      }
      if (checkRes.status === "READY") {
        setPreScreenMap((prev) => ({ ...prev, [String(selected.event_id)]: checkRes.result }));
        setDocCheckState("READY");
      } else if (checkRes.status === "NO_DOCUMENTS") {
        setDocCheckState("NO_DOCUMENTS");
      } else if (checkRes.status === "PROCESSING") {
        setDocCheckState("PROCESSING");
      } else {
        setDocCheckError(checkRes.error);
        setDocCheckState("ERROR");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selected?.event_id, selected?.updated_at]);

  const handleRunBatchTriage = async () => {
    const targetList = statusFilter === "PENDING" ? pendingOnly : events;
    if (targetList.length === 0) return;
    setTriageLoading(true);
    setTriageError("");
    try {
      const results = await runBatchProposalTriage(
        targetList.map((ev) => ({
          eventId: ev.event_id,
          title: ev.title,
          organization: ev.organization,
          eventDate: ev.event_date,
          venue: ev.venue,
          description: decodeProposalDescription(ev.description).cleanDescription,
          expectedCrowdSize: ev.proposed_attendees,
          hasExternalGuests: ev.has_external_guests,
          tags: ev.tags,
        }))
      );
      const nextMap: Record<string, TriageResult> = {};
      results.forEach((r) => {
        if (r.eventId !== undefined) {
          aiLocalCache.saveTriage(r.eventId, r);
          nextMap[String(r.eventId)] = r;
        }
      });
      setTriageMap((prev) => ({ ...prev, ...nextMap }));
    } catch (err) {
      setTriageError(err instanceof Error ? err.message : "Priority queueing failed.");
    } finally {
      setTriageLoading(false);
    }
  };

  const handleDecision = async (action: "approved" | "needs_revision" | "rejected") => {
    if (!selected) return;
    setActionLoading(true);
    setActionFeedback("");
    try {
      if (action === "approved") {
        await approveEventProposal(selected, reviewerEmail);
      } else if (action === "needs_revision") {
        await requestProposalRevision(selected.event_id, revisionRemarks);
        setShowRevisionModal(false);
        setRevisionRemarks("");
      } else {
        await rejectEventProposal(selected.event_id);
      }
      await onRefresh();
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : "Decision failed.");
    } finally {
      setActionLoading(false);
    }
  };

  const decoded = selected ? decodeProposalDescription(selected.description) : null;
  const selectedTriage = selected ? getEffectivePriorityTier(selected, triageMap) : null;
  const preScreen = selected
    ? preScreenMap[String(selected.event_id)] ||
      selected.ai_prescreen_result ||
      decoded?.preScreen ||
      null
    : null;
  const auditStatus = preScreen ? deriveAuditStatus(preScreen) : null;
  const defects = preScreen ? extractDefectItems(preScreen) : [];
  const remoteDocs = selected ? remoteDocsMap[selected.event_id] || [] : [];
  const carriedFiles = decoded?.files || [];
  const routing = selected ? getEventBudgetDeclaration(selected) : "no_budget";

  return (
    <div className="d-flex flex-column gap-3">
      {/* Compact Workspace Toolbar */}
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
        <div className="d-flex flex-wrap align-items-center gap-2">
          <div className="btn-group btn-group-sm" role="group">
            <button
              type="button"
              onClick={() => setStatusFilter("PENDING")}
              className={`btn ${
                statusFilter === "PENDING" ? "btn-primary" : "btn-outline-secondary bg-white"
              }`}
            >
              Pending ({pendingOnly.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("ALL")}
              className={`btn ${
                statusFilter === "ALL" ? "btn-primary" : "btn-outline-secondary bg-white"
              }`}
            >
              All ({events.length})
            </button>
          </div>

          <div className="btn-group btn-group-sm" role="group" aria-label="Priority tier filter">
            {(["ALL", "P1", "P2", "P3"] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setTierFilter(tier)}
                className={`btn ${
                  tierFilter === tier ? "btn-primary" : "btn-outline-secondary bg-white"
                }`}
              >
                {tier}
              </button>
            ))}
          </div>
        </div>

        <div className="d-flex flex-wrap align-items-center gap-2">
          <button
            type="button"
            onClick={handleRunBatchTriage}
            disabled={triageLoading || events.length === 0}
            className="btn btn-sm btn-outline-primary bg-white"
          >
            {triageLoading ? (
              <>
                <span className="spinner-border spinner-border-sm me-1" />
                Sorting...
              </>
            ) : (
              <>
                <i className="bx bx-sort-down me-1" aria-hidden="true" />
                Sort Priority
              </>
            )}
          </button>

          <div className="btn-group btn-group-sm" role="group" aria-label="Workspace layout">
            <button
              type="button"
              onClick={() => setLayoutMode("split")}
              className={`btn ${
                layoutMode === "split" ? "btn-primary" : "btn-outline-secondary bg-white"
              }`}
            >
              <i className="bx bx-columns me-1" aria-hidden="true" />
              Split View
            </button>
            <button
              type="button"
              onClick={() => {
                setLayoutMode("table");
                setInspectingEventId(null);
              }}
              className={`btn ${
                layoutMode === "table" ? "btn-primary" : "btn-outline-secondary bg-white"
              }`}
            >
              <i className="bx bx-table me-1" aria-hidden="true" />
              Table View
            </button>
          </div>
        </div>
      </div>

      {triageError && (
        <div role="alert" className="alert alert-danger py-2 px-3 small mb-0">
          {triageError}
        </div>
      )}

      {layoutMode === "table" && !inspectingEventId ? (
        <div className="card">
          <div className="card-body p-0">
            {loading && events.length === 0 ? (
              <div className="p-5 text-center text-muted small">Loading proposals...</div>
            ) : filteredQueue.length === 0 ? (
              <div className="p-5 text-center text-muted">
                <i className="bx bx-inbox fs-2 d-block mb-2 opacity-50" />
                <div className="fw-medium text-heading">No proposals in this view</div>
                <div className="small">Adjust your status or priority filter above.</div>
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table table-striped table-hover align-middle mb-0">
                  <thead>
                    <tr>
                      <th className="ps-3">Event Proposal</th>
                      <th>Schedule &amp; Venue</th>
                      <th>Routing</th>
                      <th>Priority</th>
                      <th>Status</th>
                      <th className="text-end pe-3">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredQueue.map((item) => {
                      const itemTriage = getEffectivePriorityTier(item, triageMap);
                      const itemRouting = getEventBudgetDeclaration(item);
                      return (
                        <tr
                          key={item.event_id}
                          style={{ cursor: "pointer" }}
                          onClick={() => {
                            setInspectingEventId(item.event_id);
                            setLayoutMode("split");
                          }}
                        >
                          <td className="ps-3">
                            <div className="fw-semibold small text-heading">{item.title}</div>
                            <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                              {item.organization || "Student Organization"}
                            </div>
                          </td>
                          <td className="small">
                            <div className="tabular-nums">
                              {formatEventDateDisplay(item.event_date)}{" "}
                              <span className="text-muted">({leadTimeLabel(item.event_date)})</span>
                            </div>
                            <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                              {item.venue || "No venue"}
                              {item.proposed_attendees ? ` · ${item.proposed_attendees} attendees` : ""}
                            </div>
                          </td>
                          <td>
                            <span className="badge bg-label-secondary">
                              {itemRouting === "with_budget" ? "With-Budget" : "No-Budget"}
                            </span>
                          </td>
                          <td>
                            <PriorityBadge
                              tier={itemTriage.priorityTier}
                              complexity={itemTriage.complexityScore}
                            />
                          </td>
                          <td>
                            <StatusBadge status={item.status} />
                          </td>
                          <td className="text-end pe-3">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInspectingEventId(item.event_id);
                                setLayoutMode("split");
                              }}
                              className="btn btn-sm btn-primary"
                            >
                              Inspect
                            </button>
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
      ) : (
        <div className={`cs-split-workspace${railCollapsed ? " queue-collapsed" : ""}`}>
          {!railCollapsed && (
            <section className="cs-split-rail" aria-label="Department approval queue">
              <div className="cs-split-rail-header">
                <div className="d-flex align-items-center justify-content-between gap-2">
                  <span className="fw-semibold small text-heading">
                    Proposal Queue ({filteredQueue.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setRailCollapsed(true)}
                    className="btn btn-sm btn-link text-secondary p-0 d-none d-lg-inline-flex"
                    title="Collapse queue rail"
                    aria-label="Collapse queue rail"
                  >
                    <i className="bx bx-arrow-from-right fs-5" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="cs-split-rail-list">
                {loading && events.length === 0 ? (
                  <div className="p-4 text-center text-muted small">Loading proposals...</div>
                ) : filteredQueue.length === 0 ? (
                  <div className="p-4 text-center text-muted small">
                    No proposals match the current filter.
                  </div>
                ) : (
                  filteredQueue.map((item) => {
                    const itemTriage = getEffectivePriorityTier(item, triageMap);
                    const isActive = selected?.event_id === item.event_id;
                    return (
                      <button
                        key={item.event_id}
                        type="button"
                        className={`cs-queue-item${isActive ? " active" : ""}`}
                        onClick={() => {
                          setInspectingEventId(item.event_id);
                          setActionFeedback("");
                        }}
                      >
                        <div className="d-flex align-items-center justify-content-between gap-2 w-100">
                          <PriorityBadge
                            tier={itemTriage.priorityTier}
                            complexity={itemTriage.complexityScore}
                          />
                          <StatusBadge status={item.status} />
                        </div>
                        <div className="fw-semibold small text-heading text-truncate w-100 mt-1">
                          {item.title}
                        </div>
                        <div
                          className="text-muted d-flex justify-content-between align-items-center gap-2 w-100"
                          style={{ fontSize: "0.74rem" }}
                        >
                          <span className="text-truncate">{item.organization || "Student Org"}</span>
                          <span className="tabular-nums flex-shrink-0">
                            {leadTimeLabel(item.event_date) ||
                              formatEventDateDisplay(item.event_date)}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </section>
          )}

          <section className="cs-split-detail" aria-label="Proposal inspection pane">
            {!selected || !decoded || !selectedTriage ? (
              <div className="p-5 text-center text-muted my-auto">
                <i className="bx bx-task fs-1 d-block mb-2 opacity-50" />
                <div className="fw-semibold text-heading">No proposal selected</div>
                <div className="small">
                  Select an event proposal from the queue rail to inspect its documents and issue an
                  endorsement decision.
                </div>
              </div>
            ) : (
              <>
                <div className="cs-split-detail-header">
                  <div className="d-flex align-items-center gap-2 min-w-0">
                    {railCollapsed && (
                      <button
                        type="button"
                        onClick={() => setRailCollapsed(false)}
                        className="btn btn-sm btn-outline-secondary d-none d-lg-inline-flex align-items-center gap-1"
                        title="Show queue rail"
                      >
                        <i className="bx bx-arrow-from-left" aria-hidden="true" />
                        <span>Queue</span>
                      </button>
                    )}
                    <span className="font-monospace small text-muted">#{selected.event_id}</span>
                    <h2 className="h6 mb-0 fw-bold text-heading text-truncate">{selected.title}</h2>
                  </div>
                  <div className="d-flex flex-wrap align-items-center gap-1">
                    <StatusBadge status={selected.status} />
                    <PriorityBadge
                      tier={selectedTriage.priorityTier}
                      complexity={selectedTriage.complexityScore}
                    />
                    <span className="badge bg-label-secondary">
                      {routing === "with_budget" ? "With-Budget" : "No-Budget"}
                    </span>
                  </div>
                </div>

                <div className="cs-split-detail-body">
                  <div>
                    <div className="small text-muted mb-2">
                      Organization:{" "}
                      <strong className="text-heading">
                        {selected.organization || "Student Organization"}
                      </strong>
                    </div>
                    <div className="p-2 px-3 rounded bg-light border small">
                      <strong className="text-heading">Queue Priority Rationale:</strong>{" "}
                      {selectedTriage.rationale}
                    </div>
                  </div>

                  {/* Hairline Logistics Strip */}
                  <div className="cs-metric-strip" aria-label="Proposal logistics">
                    <div className="cs-metric-cell">
                      <div className="cs-metric-label">Date</div>
                      <div className="cs-metric-value-sm">
                        {formatEventDateDisplay(selected.event_date)}
                      </div>
                    </div>
                    <div className="cs-metric-cell">
                      <div className="cs-metric-label">Schedule</div>
                      <div className="cs-metric-value-sm">
                        {selected.start_time || "--"} – {selected.end_time || "--"}
                      </div>
                    </div>
                    <div className="cs-metric-cell">
                      <div className="cs-metric-label">Venue</div>
                      <div className="cs-metric-value-sm text-truncate">
                        {selected.venue || "No venue"}
                      </div>
                    </div>
                    <div className="cs-metric-cell">
                      <div className="cs-metric-label">Expected Crowd</div>
                      <div className="cs-metric-value-sm">
                        {selected.proposed_attendees
                          ? `${selected.proposed_attendees} attendees`
                          : "Unspecified"}
                        {selected.has_external_guests ? " · External Guests" : ""}
                      </div>
                    </div>
                  </div>

                  {/* Document Verification & Executive Summary Card */}
                  <div className="card">
                    <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
                      <h3 className="h6 card-title mb-0 fw-semibold">
                        Document Verification &amp; Executive Summary
                      </h3>
                      {docCheckState === "PROCESSING" ? (
                        <span className="badge bg-primary">
                          <span className="spinner-border spinner-border-sm me-1" /> Verifying...
                        </span>
                      ) : auditStatus === "COMPLETE" ? (
                        <span className="badge bg-success">Complete &amp; Verified</span>
                      ) : auditStatus === "DEFECTIVE" ? (
                        <span className="badge bg-danger">Defects Found</span>
                      ) : null}
                    </div>

                    <div className="card-body d-flex flex-column gap-3 small">
                      {(carriedFiles.length > 0 ||
                        remoteDocs.length > 0 ||
                        selected.document_path) && (
                        <div>
                          <div className="fw-semibold text-muted mb-2">
                            Attached Proposal Documents
                          </div>
                          <div className="list-group">
                            {carriedFiles.map((att, idx) => (
                              <div
                                key={`c-${idx}-${att.name}`}
                                className="list-group-item d-flex flex-wrap align-items-center justify-content-between gap-2"
                              >
                                <span className="text-truncate">
                                  <i className="bi bi-paperclip me-2 text-primary" />
                                  {att.name}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const url = carriedAttachmentToBlobUrl(att);
                                    if (url) window.open(url, "_blank", "noopener,noreferrer");
                                  }}
                                  className="btn btn-sm btn-outline-primary flex-shrink-0"
                                >
                                  View PDF <i className="bi bi-box-arrow-up-right ms-1" />
                                </button>
                              </div>
                            ))}
                            {carriedFiles.length === 0 &&
                              remoteDocs.map((doc) => (
                                <div
                                  key={`${doc.index}-${doc.filename}`}
                                  className="list-group-item d-flex flex-wrap align-items-center justify-content-between gap-2"
                                >
                                  <span className="text-truncate">
                                    <i className="bi bi-paperclip me-2 text-primary" />
                                    {doc.filename}
                                  </span>
                                  <a
                                    href={doc.downloadUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="btn btn-sm btn-outline-primary flex-shrink-0"
                                  >
                                    View PDF <i className="bi bi-box-arrow-up-right ms-1" />
                                  </a>
                                </div>
                              ))}
                          </div>
                        </div>
                      )}

                      {docCheckState === "NO_DOCUMENTS" && !preScreen && (
                        <div className="alert alert-warning mb-0">
                          <div className="fw-semibold">
                            <i className="bi bi-exclamation-triangle me-2" aria-hidden="true" />
                            No proposal documents were attached to this submission.
                          </div>
                          <div className="mt-1">
                            Request revisions from the facilitator to attach the signed Activity
                            Proposal Form and required venue waivers.
                          </div>
                        </div>
                      )}

                      {docCheckState === "ERROR" && docCheckError && (
                        <div role="alert" className="alert alert-danger mb-0">
                          {docCheckError}
                        </div>
                      )}

                      {docCheckState === "PROCESSING" && !preScreen && (
                        <div className="d-flex align-items-center gap-2 text-muted p-3 bg-light rounded border">
                          <span className="spinner-border spinner-border-sm text-primary" />
                          <span>
                            Verifying attached clearance forms, offline adviser signature, and
                            metadata...
                          </span>
                        </div>
                      )}

                      {preScreen && (
                        <div className="d-flex flex-column gap-3">
                          {preScreen.eventSummary && (
                            <div className="bg-light border rounded p-3">
                              <div className="fw-semibold mb-1">
                                {preScreen.eventSummary.headline}
                              </div>
                              <p className="text-muted mb-2">{preScreen.eventSummary.overview}</p>
                              {preScreen.eventSummary.keyHighlights?.length > 0 && (
                                <ul className="ps-3 mb-0 text-muted">
                                  {preScreen.eventSummary.keyHighlights.map((pt, i) => (
                                    <li key={i}>{pt}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}

                          <div
                            className={`alert ${
                              auditStatus === "COMPLETE" ? "alert-success" : "alert-danger"
                            } mb-0`}
                          >
                            <div className="d-flex flex-wrap justify-content-between gap-2 fw-semibold mb-1">
                              <span>
                                {auditStatus === "COMPLETE"
                                  ? "Complete & Verified — Ready for Human Endorsement"
                                  : "Defective Submission — Missing Items or Discrepancies"}
                              </span>
                              <span className="font-monospace">
                                Completeness: {preScreen.completenessScore}/100
                              </span>
                            </div>
                            <div>{preScreen.verdictMessage || preScreen.reviewerSummary}</div>
                          </div>

                          {defects.length > 0 && (
                            <ul className="list-group">
                              {defects.map((d, idx) => (
                                <li
                                  key={idx}
                                  className="list-group-item d-flex align-items-start gap-2"
                                >
                                  <span className="badge bg-danger flex-shrink-0">
                                    {d.category}
                                  </span>
                                  <span>{d.detail}</span>
                                </li>
                              ))}
                            </ul>
                          )}

                          <div className="border rounded p-3 bg-light">
                            <div className="d-flex justify-content-between align-items-center gap-2 mb-1">
                              <span className="fw-semibold">
                                <i className="bi bi-pen me-1 text-primary" /> Signature Verification
                              </span>
                              <span
                                className={`badge ${
                                  preScreen.signatureCheck.signaturesDetected &&
                                  preScreen.signatureCheck.missingSignatureLines.length === 0
                                    ? "bg-success"
                                    : "bg-danger"
                                }`}
                              >
                                {preScreen.signatureCheck.signaturesDetected
                                  ? preScreen.signatureCheck.missingSignatureLines.length > 0
                                    ? "Partially Signed"
                                    : "Signatures Detected"
                                  : "No Signatures Detected"}
                              </span>
                            </div>
                            {preScreen.signatureCheck.visualNotes && (
                              <div className="text-muted">
                                {preScreen.signatureCheck.visualNotes}
                              </div>
                            )}
                          </div>

                          {preScreen.checklistEvaluation.length > 0 && (
                            <div className="row g-2">
                              {preScreen.checklistEvaluation.map((row, idx) => (
                                <div className="col-md-6" key={idx}>
                                  <div className="border rounded p-3 bg-white h-100">
                                    <div className="d-flex justify-content-between align-items-center gap-2 mb-1">
                                      <span className="fw-medium">{row.requirement}</span>
                                      <span
                                        className={`badge ${row.met ? "bg-success" : "bg-danger"}`}
                                      >
                                        {row.met ? "Met" : "Missing"}
                                      </span>
                                    </div>
                                    <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                                      {row.evidence}
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Description & Registration Link */}
                  <div className="row g-3">
                    <div className="col-lg-7">
                      <div className="card h-100">
                        <div className="card-header">
                          <h3 className="h6 card-title mb-0">Proposal Description</h3>
                        </div>
                        <div className="card-body small text-body">
                          {decoded.cleanDescription || "No description provided."}
                        </div>
                      </div>
                    </div>
                    <div className="col-lg-5">
                      <div className="card h-100">
                        <div className="card-header">
                          <h3 className="h6 card-title mb-0">Registration Link</h3>
                        </div>
                        <div className="card-body d-flex align-items-center justify-content-between gap-2 small">
                          <span className="text-truncate text-muted">
                            {selected.external_registration_link ||
                              selected.registration_link ||
                              "No external registration link provided"}
                          </span>
                          {(selected.external_registration_link || selected.registration_link) && (
                            <a
                              href={
                                selected.external_registration_link || selected.registration_link
                              }
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-sm btn-outline-primary flex-shrink-0"
                            >
                              Open <i className="bi bi-box-arrow-up-right ms-1" />
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* RA 8792 Endorsement Seal when Approved */}
                  {(normalizedStatus(selected.status) === "approved" ||
                    normalizedStatus(selected.status) === "completed") && (
                    <div className="alert alert-success d-flex flex-column gap-2 mb-0 small">
                      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                        <span className="fw-semibold">
                          <i className="bi bi-shield-check me-1" /> Institutional Clearance
                          Endorsement
                        </span>
                        <span className="badge bg-success">RA 8792 Signed</span>
                      </div>
                      {selected.clearance_hash && (
                        <div className="font-monospace bg-white border border-success-subtle rounded p-2 text-break text-body">
                          SHA-256: {selected.clearance_hash}
                        </div>
                      )}
                    </div>
                  )}

                  {actionFeedback && (
                    <div role="alert" className="alert alert-danger mb-0 small">
                      {actionFeedback}
                    </div>
                  )}
                </div>

                {/* Docked Sticky Human Decision Bar */}
                {normalizedStatus(selected.status) === "pending" && (
                  <div className="cs-split-detail-footer">
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => void handleDecision("rejected")}
                      className="btn btn-sm btn-outline-danger"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => {
                        if (preScreen && auditStatus === "DEFECTIVE" && !revisionRemarks.trim()) {
                          setRevisionRemarks(formatDefectsForRevisionNote(preScreen));
                        }
                        setShowRevisionModal(true);
                      }}
                      className="btn btn-sm btn-outline-warning text-dark"
                    >
                      Request Revision
                    </button>
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => void handleDecision("approved")}
                      className="btn btn-sm btn-success"
                    >
                      <i className="bi bi-check-circle me-1" aria-hidden="true" />
                      Approve &amp; Endorse (SHA-256)
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {/* Revision Modal */}
      {showRevisionModal && selected && (
        <div className="metis-react-modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-dialog modal-dialog-centered">
            <div className="modal-content">
              <div className="modal-header">
                <h5 className="modal-title">Request Revision</h5>
                <button
                  type="button"
                  className="btn-close"
                  onClick={() => setShowRevisionModal(false)}
                  aria-label="Close"
                />
              </div>
              <div className="modal-body">
                <label htmlFor="dept-rev-notes" className="form-label small text-muted">
                  Specify missing signatures, documents, or details to correct:
                </label>
                <textarea
                  id="dept-rev-notes"
                  rows={4}
                  value={revisionRemarks}
                  onChange={(e) => setRevisionRemarks(e.target.value)}
                  placeholder="Enter revision remarks..."
                  className="form-control"
                />
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  onClick={() => setShowRevisionModal(false)}
                  className="btn btn-outline-secondary btn-sm"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!revisionRemarks.trim() || actionLoading}
                  onClick={() => void handleDecision("needs_revision")}
                  className="btn btn-primary btn-sm"
                >
                  Send Revision Request
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// VIEW 3: EVENT SURVEYS (UC-05 — AI DRAFT + MANUAL NEW + CLOSE/ACTIVATE + COPY)
// ============================================================================

function EventSurveysView({
  surveys,
  events,
  onRefresh,
}: {
  surveys: SurveyRecordItem[];
  events: EventRecord[];
  onRefresh: () => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState<string>(surveys[0]?.id ?? "");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [showNewModal, setShowNewModal] = useState(false);
  const [newEventId, setNewEventId] = useState<number>(events[0]?.event_id ?? 0);
  const [newSurveyTitle, setNewSurveyTitle] = useState("");
  const [newQText, setNewQText] = useState("");
  const [newQType, setNewQType] = useState<"rating_1_to_5" | "yes_no" | "open_text">("rating_1_to_5");
  const [newQuestions, setNewQuestions] = useState<GeneratedSurveyQuestion[]>([
    {
      id: "q-1",
      text: "How well did this event meet its stated objectives?",
      type: "rating_1_to_5",
      options: [],
      required: true,
    },
  ]);

  const [generating, setGenerating] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [editableDraft, setEditableDraft] = useState<GeneratedSurveyResult | null>(null);
  const [draftNotice, setDraftNotice] = useState("");

  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  const [localDiagnostics, setLocalDiagnostics] = useState<Record<string, SurveyDiagnosticsResult>>(
    () => aiLocalCache.getFeedbackAnalyses()
  );

  const active = surveys.find((s) => s.id === selectedId) ?? surveys[0] ?? null;
  const activeDiagnostics = active
    ? active.aiDiagnostics || localDiagnostics[String(active.eventId)]
    : undefined;

  useEffect(() => {
    if (active) {
      setEditableDraft({
        surveyTitle: active.surveyTitle,
        description: active.description,
        questions: active.questions,
      });
    } else {
      setEditableDraft(null);
    }
    setAnalysisError("");
    setDraftNotice("");
  }, [active?.id]);

  const handleCopyLink = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore
    }
  };

  const handleToggleStatus = async (s: SurveyRecordItem) => {
    await toggleEventSurveyActiveStatus(s.surveyToken || s.id, s.status !== "active");
    await onRefresh();
  };

  const handleGenerateSurveyForEvent = async (targetEv: EventRecord) => {
    setGenerating(true);
    setDraftNotice("");
    try {
      const draft = await generateAiSurvey({
        eventId: targetEv.event_id,
        eventTitle: targetEv.title,
        organization: targetEv.organization,
        venue: targetEv.venue,
        objectives:
          decodeProposalDescription(targetEv.description).cleanDescription ||
          `Evaluate attendee satisfaction and outcomes for ${targetEv.title}.`,
      });
      const published = await saveAndPublishEventSurvey({
        event: targetEv,
        survey: draft,
        isActive: true,
      });
      setDraftNotice(
        published.canAutoPushEmail
          ? "Survey generated and published."
          : "Draft saved cleanly. Email push is withheld until this event is approved."
      );
      await onRefresh();
    } catch (err) {
      setDraftNotice(err instanceof Error ? err.message : "Survey generation failed.");
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveEditedSurvey = async () => {
    if (!active || !editableDraft) return;
    const ev = events.find((e) => e.event_id === active.eventId);
    if (!ev) return;
    setSavingDraft(true);
    setDraftNotice("");
    try {
      await saveAndPublishEventSurvey({
        event: ev,
        survey: editableDraft,
        surveyToken: active.surveyToken,
        isActive: active.status === "active",
      });
      setDraftNotice("Survey questionnaire saved and live link updated.");
      await onRefresh();
    } catch (err) {
      setDraftNotice(err instanceof Error ? err.message : "Could not save survey.");
    } finally {
      setSavingDraft(false);
    }
  };

  const handleCreateManualSurvey = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = events.find((ev) => ev.event_id === newEventId) ?? events[0];
    if (!chosen || newQuestions.length === 0) return;
    setSavingDraft(true);
    try {
      const published = await saveAndPublishEventSurvey({
        event: chosen,
        survey: {
          surveyTitle: newSurveyTitle.trim() || `${chosen.title} — Post-Event Evaluation`,
          description: `Official post-event evaluation for ${chosen.title}.`,
          questions: newQuestions,
        },
        isActive: true,
      });
      setShowNewModal(false);
      setNewSurveyTitle("");
      setDraftNotice(
        published.canAutoPushEmail
          ? "Manual survey published."
          : "Draft saved. Email push is withheld until event approval."
      );
      await onRefresh();
    } finally {
      setSavingDraft(false);
    }
  };

  const handleAnalyzeActive = async () => {
    if (!active) return;
    setAnalysisError("");
    setAnalyzing(true);
    try {
      const liveResponses =
        active.responses.length > 0
          ? active.responses
          : await fetchSubmittedResponsesForEvent(active.eventId);

      if (liveResponses.length === 0) {
        setAnalysisError(
          "No attendee responses have been submitted yet. Share the public survey link first before running feedback analysis."
        );
        return;
      }

      const result = await analyzeAiSurveyFeedback({
        eventId: active.eventId,
        eventTitle: active.eventTitle,
        organization: active.organization,
        averageRating: active.avgSatisfaction || undefined,
        totalResponses: liveResponses.length,
        responses: liveResponses,
      });
      aiLocalCache.saveFeedbackAnalysis(active.eventId, result);
      setLocalDiagnostics((prev) => ({ ...prev, [String(active.eventId)]: result }));
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : "Feedback analysis failed.");
    } finally {
      setAnalyzing(false);
    }
  };

  const participationRate = (s: SurveyRecordItem) =>
    s.targetAudience > 0 ? `${Math.round((s.responsesCount / s.targetAudience) * 100)}%` : "–";

  return (
    <div className="row g-4">
      {/* Left 4 cols: Survey List & Creation */}
      <div className="col-lg-4">
        <div className="card h-100">
          <div className="card-header d-flex flex-wrap align-items-center justify-content-between gap-2">
            <h2 className="h6 card-title mb-0 fw-semibold">Surveys ({surveys.length})</h2>
            <button
              type="button"
              disabled={events.length === 0}
              onClick={() => {
                setNewEventId(events[0]?.event_id ?? 0);
                setShowNewModal(true);
              }}
              className="btn btn-primary btn-sm"
            >
              <i className="bi bi-plus-lg me-1" /> New survey
            </button>
          </div>
          <div className="card-body border-bottom py-2">
            {events.length > 0 && (
              <button
                type="button"
                disabled={generating}
                onClick={() => {
                  const target =
                    events.find((e) => normalizedStatus(e.status) === "approved") ?? events[0];
                  if (target) void handleGenerateSurveyForEvent(target);
                }}
                className="btn btn-outline-primary btn-sm w-100"
              >
                {generating ? (
                  <>
                    <span className="spinner-border spinner-border-sm me-1" />
                    Generating Survey...
                  </>
                ) : (
                  <>
                    <i className="bi bi-ui-checks me-1" />
                    Generate Survey Draft
                  </>
                )}
              </button>
            )}
          </div>

          <div className="list-group list-group-flush">
            {surveys.length === 0 && (
              <div className="p-4 text-center text-muted small">
                No surveys published yet. Create or generate a survey above.
              </div>
            )}
            {surveys.map((s) => {
              const isSel = active?.id === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedId(s.id)}
                  className={`list-group-item list-group-item-action text-start ${
                    isSel ? "active" : ""
                  }`}
                >
                  <div className="d-flex justify-content-between align-items-start gap-2">
                    <span className="fw-medium small">{s.eventTitle}</span>
                    <span
                      className={`badge ${
                        isSel
                          ? "bg-white text-primary"
                          : s.status === "active"
                          ? "bg-success"
                          : "bg-secondary"
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                  <div
                    className={`mt-1 ${isSel ? "text-white-50" : "text-muted"}`}
                    style={{ fontSize: "0.75rem" }}
                  >
                    {s.responsesCount} responses ({participationRate(s)})
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right 8 cols: Active Survey Details */}
      <div className="col-lg-8">
        {active ? (
          <div className="d-flex flex-column gap-4">
            <div className="card">
              <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
                <div>
                  <h2 className="h5 card-title mb-0">{active.eventTitle}</h2>
                  <small className="text-muted">{active.organization}</small>
                </div>
                <div className="d-flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={analyzing}
                    onClick={() => void handleAnalyzeActive()}
                    className="btn btn-primary btn-sm"
                  >
                    {analyzing ? (
                      <>
                        <span className="spinner-border spinner-border-sm me-1" />
                        Analyzing...
                      </>
                    ) : (
                      "Analyze Feedback"
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleStatus(active)}
                    className="btn btn-outline-secondary btn-sm"
                  >
                    {active.status === "active" ? "Close survey" : "Activate survey"}
                  </button>
                </div>
              </div>

              <div className="card-body d-flex flex-column gap-3">
                {/* Copy / Open Link */}
                <div className="p-3 bg-light border rounded d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2 small">
                  <div className="min-w-0 flex-grow-1">
                    <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                      Public Evaluation Link (No Login Required)
                    </div>
                    <a
                      href={active.surveyUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-decoration-none fw-medium text-truncate d-block"
                    >
                      {active.surveyUrl}
                    </a>
                  </div>
                  <div className="d-flex gap-2 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyLink(active.id, active.surveyUrl)}
                      className="btn btn-sm btn-outline-secondary"
                    >
                      <i className="bi bi-clipboard me-1" />
                      {copiedId === active.id ? "Copied" : "Copy"}
                    </button>
                    <a
                      href={active.surveyUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-sm btn-outline-primary"
                    >
                      Open <i className="bi bi-box-arrow-up-right ms-1" />
                    </a>
                  </div>
                </div>

                <div className="row g-3 text-center">
                  <div className="col-4">
                    <div className="border rounded p-2">
                      <div className="small text-muted">Responses</div>
                      <div className="h5 mb-0 tabular-nums">{active.responsesCount}</div>
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="border rounded p-2">
                      <div className="small text-muted">Participation</div>
                      <div className="h5 mb-0 tabular-nums">{participationRate(active)}</div>
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="border rounded p-2">
                      <div className="small text-muted">Mean Rating</div>
                      <div className="h5 mb-0 tabular-nums">
                        {active.avgSatisfaction > 0
                          ? `${active.avgSatisfaction.toFixed(1)} / 5`
                          : "–"}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {draftNotice && <div className="alert alert-info mb-0 small">{draftNotice}</div>}
            {analysisError && (
              <div role="alert" className="alert alert-warning mb-0 small">
                {analysisError}
              </div>
            )}

            {activeDiagnostics && <FeedbackDiagnosticsPanel diagnostics={activeDiagnostics} />}

            {/* Editable Questionnaire */}
            {editableDraft && (
              <div className="card">
                <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
                  <h3 className="h6 card-title mb-0">
                    Survey Questionnaire ({editableDraft.questions.length} questions)
                  </h3>
                  <div className="d-flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setEditableDraft({
                          ...editableDraft,
                          questions: [
                            ...editableDraft.questions,
                            {
                              id: `q-${Date.now()}`,
                              text: "New evaluation question",
                              type: "rating_1_to_5",
                              options: [],
                              required: true,
                            },
                          ],
                        })
                      }
                      className="btn btn-sm btn-outline-secondary"
                    >
                      <i className="bi bi-plus-lg me-1" /> Add Question
                    </button>
                    <button
                      type="button"
                      disabled={savingDraft}
                      onClick={() => void handleSaveEditedSurvey()}
                      className="btn btn-sm btn-primary"
                    >
                      <i className="bi bi-save me-1" /> Save Questionnaire
                    </button>
                  </div>
                </div>

                <div className="card-body d-flex flex-column gap-3">
                  <div className="row g-3">
                    <div className="col-md-6">
                      <label className="form-label small">Survey Title</label>
                      <input
                        value={editableDraft.surveyTitle}
                        onChange={(e) =>
                          setEditableDraft({ ...editableDraft, surveyTitle: e.target.value })
                        }
                        className="form-control form-control-sm"
                      />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small">Respondent Instructions</label>
                      <input
                        value={editableDraft.description}
                        onChange={(e) =>
                          setEditableDraft({ ...editableDraft, description: e.target.value })
                        }
                        className="form-control form-control-sm"
                      />
                    </div>
                  </div>

                  <div className="d-flex flex-column gap-2">
                    {editableDraft.questions.map((q, idx) => (
                      <div
                        key={q.id}
                        className="p-2 px-3 border rounded bg-light d-flex flex-wrap align-items-center gap-2"
                      >
                        <span className="font-monospace small text-muted">Q{idx + 1}</span>
                        <input
                          value={q.text}
                          onChange={(e) =>
                            setEditableDraft({
                              ...editableDraft,
                              questions: editableDraft.questions.map((item) =>
                                item.id === q.id ? { ...item, text: e.target.value } : item
                              ),
                            })
                          }
                          className="form-control form-control-sm flex-grow-1"
                          style={{ minWidth: 160 }}
                        />
                        <select
                          value={q.type}
                          onChange={(e) => {
                            const nextType = e.target.value as GeneratedQuestionType;
                            setEditableDraft({
                              ...editableDraft,
                              questions: editableDraft.questions.map((item) =>
                                item.id === q.id
                                  ? {
                                      ...item,
                                      type: nextType,
                                      options:
                                        nextType === "multiple_choice" && item.options.length === 0
                                          ? ["Yes", "No"]
                                          : nextType === "multiple_choice"
                                          ? item.options
                                          : [],
                                    }
                                  : item
                              ),
                            });
                          }}
                          className="form-select form-select-sm w-auto"
                        >
                          <option value="rating_1_to_5">1–5 Rating</option>
                          <option value="multiple_choice">Multiple Choice</option>
                          <option value="open_text">Open Text</option>
                        </select>
                        <button
                          type="button"
                          aria-label={`Remove question ${idx + 1}`}
                          onClick={() =>
                            setEditableDraft({
                              ...editableDraft,
                              questions: editableDraft.questions.filter((item) => item.id !== q.id),
                            })
                          }
                          className="btn btn-sm btn-outline-danger"
                        >
                          <i className="bi bi-trash" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Submitted Attendee Responses */}
            <div className="card">
              <div className="card-header">
                <h3 className="h6 card-title mb-0">
                  Submitted Attendee Responses ({active.responses.length})
                </h3>
              </div>
              <div className="card-body">
                {active.responses.length === 0 ? (
                  <p className="small text-muted mb-0">
                    No attendee responses submitted yet for this survey.
                  </p>
                ) : (
                  <ul className="list-group list-group-flush">
                    {active.responses.map((r, i) => (
                      <li
                        key={r.id || i}
                        className="list-group-item px-0 d-flex justify-content-between align-items-start gap-3 small"
                      >
                        <span>{r.comment || "Rating submitted."}</span>
                        <span className="badge bg-primary bg-opacity-10 text-primary flex-shrink-0">
                          {r.rating ?? "–"}/5
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="card">
            <div className="card-body py-5 text-center text-muted small">
              Create or generate a survey on the left to get started.
            </div>
          </div>
        )}
      </div>

      {/* Manual + New Survey Modal */}
      {showNewModal && (
        <div className="metis-react-modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-dialog modal-dialog-centered modal-lg">
            <form onSubmit={handleCreateManualSurvey} className="modal-content">
              <div className="modal-header">
                <h5 className="modal-title">New Manual Survey</h5>
                <button
                  type="button"
                  className="btn-close"
                  onClick={() => setShowNewModal(false)}
                  aria-label="Close"
                />
              </div>
              <div className="modal-body d-flex flex-column gap-3">
                <div>
                  <label htmlFor="manual-ev" className="form-label">
                    Target Event
                  </label>
                  <select
                    id="manual-ev"
                    value={newEventId}
                    onChange={(e) => setNewEventId(Number(e.target.value))}
                    className="form-select"
                  >
                    {events.map((ev) => (
                      <option key={ev.event_id} value={ev.event_id}>
                        {ev.title} ({formatEventDateDisplay(ev.event_date)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="manual-title" className="form-label">
                    Survey Title
                  </label>
                  <input
                    id="manual-title"
                    value={newSurveyTitle}
                    onChange={(e) => setNewSurveyTitle(e.target.value)}
                    placeholder="Optional custom title"
                    className="form-control"
                  />
                </div>
                <div>
                  <label htmlFor="manual-q" className="form-label">
                    Add Question
                  </label>
                  <div className="row g-2">
                    <div className="col-sm">
                      <input
                        id="manual-q"
                        value={newQText}
                        onChange={(e) => setNewQText(e.target.value)}
                        placeholder="Enter question text..."
                        className="form-control"
                      />
                    </div>
                    <div className="col-sm-auto">
                      <select
                        value={newQType}
                        onChange={(e) => setNewQType(e.target.value as any)}
                        className="form-select"
                      >
                        <option value="rating_1_to_5">1–5 rating</option>
                        <option value="yes_no">Yes / No</option>
                        <option value="open_text">Open text</option>
                      </select>
                    </div>
                    <div className="col-sm-auto">
                      <button
                        type="button"
                        onClick={() => {
                          if (!newQText.trim()) return;
                          setNewQuestions((prev) => [
                            ...prev,
                            {
                              id: `q-${Date.now()}`,
                              text: newQText.trim(),
                              type: newQType === "yes_no" ? "multiple_choice" : newQType,
                              options: newQType === "yes_no" ? ["Yes", "No"] : [],
                              required: true,
                            },
                          ]);
                          setNewQText("");
                        }}
                        className="btn btn-outline-secondary w-100"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                </div>
                <ul className="list-group" style={{ maxHeight: 180, overflowY: "auto" }}>
                  {newQuestions.map((q, i) => (
                    <li
                      key={q.id}
                      className="list-group-item d-flex justify-content-between align-items-center gap-2 small"
                    >
                      <span className="text-truncate">
                        {i + 1}. {q.text}
                      </span>
                      <button
                        type="button"
                        onClick={() => setNewQuestions((prev) => prev.filter((x) => x.id !== q.id))}
                        className="btn btn-sm btn-outline-danger"
                      >
                        <i className="bi bi-trash" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="btn btn-outline-secondary btn-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingDraft || newQuestions.length === 0}
                  className="btn btn-primary btn-sm"
                >
                  Publish Survey
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// VIEW 4: EVENT REPORTS (METIS REPORTS.HTML + APEXCHARTS + EXPORT CSV)
// ============================================================================

function EventReportsView({
  reportsBundle,
  loading,
  searchQuery,
  onRefresh,
}: {
  reportsBundle: EventReportsBundle | null;
  loading: boolean;
  searchQuery: string;
  onRefresh: () => Promise<void>;
}) {
  const allRows = reportsBundle?.rows || [];
  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.organization.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q)
    );
  }, [allRows, searchQuery]);

  const [selectedEventId, setSelectedEventId] = useState<number | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [reportError, setReportError] = useState("");
  const [analysisMap, setAnalysisMap] = useState<Record<string, SurveyDiagnosticsResult>>(() =>
    aiLocalCache.getFeedbackAnalyses()
  );

  const activeRow =
    allRows.find((r) => r.eventId === selectedEventId) ??
    allRows.find((r) => r.responsesCount > 0) ??
    allRows[0] ??
    null;

  const activeDiagnostics = activeRow
    ? activeRow.aiFeedbackAnalysis || analysisMap[String(activeRow.eventId)]
    : undefined;

  const turnoutBarOptions: ApexOptions = useMemo(() => {
    const slice = rows.slice(0, 8);
    return {
      chart: { type: "bar" },
      series: [
        { name: "Target Capacity", data: slice.map((r) => r.targetAttendees) },
        {
          name: "Accepted / Responses",
          data: slice.map((r) => (r.acceptedAttendees > 0 ? r.acceptedAttendees : r.responsesCount)),
        },
      ],
      xaxis: {
        categories: slice.map((r) =>
          r.title.length > 16 ? `${r.title.slice(0, 16)}…` : r.title
        ),
      },
      colors: ["#94a0b2", "#1b3b6f"],
      plotOptions: { bar: { borderRadius: 4, columnWidth: "52%" } },
      dataLabels: { enabled: false },
      grid: { borderColor: "#dfe3ea", strokeDashArray: 4 },
      legend: { position: "top", horizontalAlign: "right" },
    };
  }, [rows]);

  const statusDonutOptions: ApexOptions = useMemo(() => {
    const approved = allRows.filter((r) => r.status === "approved" || r.status === "completed").length;
    const pending = allRows.filter((r) => r.status === "pending").length;
    const revision = allRows.filter((r) => r.status === "needs_revision" || r.status === "revision").length;
    const rejected = allRows.filter((r) => r.status === "rejected").length;
    return {
      chart: { type: "donut" },
      series: [approved, pending, revision, rejected],
      labels: ["Approved", "Pending", "Needs Revision", "Rejected"],
      colors: ["#15803d", "#1b3b6f", "#b45309", "#b91c1c"],
      legend: { position: "bottom" },
      dataLabels: { enabled: false },
    };
  }, [allRows]);

  const handleAnalyzeSelected = async () => {
    if (!activeRow) return;
    setReportError("");
    if (activeRow.responses.length === 0) {
      setReportError(
        "No attendee responses have been submitted for this event yet. Analysis requires at least one live response."
      );
      return;
    }
    setAnalyzing(true);
    try {
      const result = await analyzeAiSurveyFeedback({
        eventId: activeRow.eventId,
        eventTitle: activeRow.title,
        organization: activeRow.organization,
        eventDate: activeRow.eventDate,
        averageRating: activeRow.meanRating ?? undefined,
        totalResponses: activeRow.responsesCount,
        responses: activeRow.responses,
      });
      aiLocalCache.saveFeedbackAnalysis(activeRow.eventId, result);
      setAnalysisMap((prev) => ({ ...prev, [String(activeRow.eventId)]: result }));
      await onRefresh();
    } catch (err) {
      setReportError(err instanceof Error ? err.message : "Feedback analysis failed.");
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="d-flex flex-column gap-4">
      {/* Unified 1px Hairline Metric Strip */}
      <div className="cs-metric-strip" aria-label="Department event report metrics">
        <div className="cs-metric-cell">
          <div className="cs-metric-label">Total Events</div>
          <div className="cs-metric-value">{reportsBundle?.kpis.totalEvents ?? 0}</div>
        </div>
        <div className="cs-metric-cell">
          <div className="cs-metric-label">Responses</div>
          <div className="cs-metric-value">{reportsBundle?.kpis.totalAnswered ?? 0}</div>
        </div>
        <div className="cs-metric-cell">
          <div className="cs-metric-label">Participation</div>
          <div className="cs-metric-value">
            {reportsBundle?.kpis.overallParticipationRate ?? 0}%
          </div>
        </div>
        <div className="cs-metric-cell">
          <div className="cs-metric-label">Mean Rating</div>
          <div className="cs-metric-value">
            {reportsBundle?.kpis.overallMeanRating != null
              ? `${reportsBundle.kpis.overallMeanRating.toFixed(1)} / 5`
              : "–"}
          </div>
        </div>
      </div>

      {/* ApexCharts Row: Accepted vs Target + Status Distribution */}
      {rows.length > 0 && (
        <div className="row g-4">
          <div className="col-lg-8">
            <div className="card h-100">
              <div className="card-header">
                <h2 className="h5 card-title mb-0">Accepted / Turnout vs. Target Capacity</h2>
              </div>
              <div className="card-body">
                <MetisApexChart options={turnoutBarOptions} height={280} />
              </div>
            </div>
          </div>
          <div className="col-lg-4">
            <div className="card h-100">
              <div className="card-header">
                <h2 className="h5 card-title mb-0">Event Status Distribution</h2>
              </div>
              <div className="card-body">
                <MetisApexChart options={statusDonutOptions} height={280} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Feedback Diagnostics Section */}
      {activeRow && (
        <div className="d-flex flex-column gap-3">
          <div className="card">
            <div className="card-body d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-3">
              <div>
                <h2 className="h6 mb-1 fw-semibold">Post-Event Feedback Diagnostics</h2>
                <p className="small text-muted mb-0">
                  Synthesize live attendee responses into sentiment scores and recommendations.
                </p>
              </div>
              <div className="d-flex flex-column flex-sm-row gap-2">
                <select
                  aria-label="Select event for feedback analysis"
                  value={activeRow.eventId}
                  onChange={(e) => {
                    setSelectedEventId(Number(e.target.value));
                    setReportError("");
                  }}
                  className="form-select form-select-sm"
                >
                  {allRows.map((r) => (
                    <option key={r.eventId} value={r.eventId}>
                      {r.title} ({r.responsesCount} responses)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => void handleAnalyzeSelected()}
                  className="btn btn-primary btn-sm flex-shrink-0"
                >
                  {analyzing ? (
                    <>
                      <span className="spinner-border spinner-border-sm me-1" />
                      Analyzing...
                    </>
                  ) : (
                    "Analyze Feedback"
                  )}
                </button>
              </div>
            </div>
          </div>

          {reportError && (
            <div role="alert" className="alert alert-warning mb-0 small">
              {reportError}
            </div>
          )}

          {activeDiagnostics && <FeedbackDiagnosticsPanel diagnostics={activeDiagnostics} />}
        </div>
      )}

      {/* Event Turnout Table */}
      <div className="card">
        <div className="card-header d-flex justify-content-between align-items-center">
          <h2 className="h5 card-title mb-0">Event Turnout Ledger</h2>
          <span className="small text-muted">{rows.length} events</span>
        </div>
        <div className="card-body p-0">
          {loading && rows.length === 0 ? (
            <div className="p-5 text-center text-muted small">Loading event reports...</div>
          ) : rows.length === 0 ? (
            <div className="p-5 text-center text-muted small">No events recorded yet.</div>
          ) : (
            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0">
                <thead className="table-light">
                  <tr>
                    <th>Event</th>
                    <th>Date</th>
                    <th>Status</th>
                    <th className="text-end">Responses</th>
                    <th className="text-end">Target</th>
                    <th className="text-end">Participation</th>
                    <th className="text-end">Mean Rating</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.eventId}>
                      <td>
                        <div className="fw-medium small">{r.title}</div>
                        <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                          {r.organization}
                        </div>
                      </td>
                      <td className="small text-muted text-nowrap">
                        {formatEventDateDisplay(r.eventDate)}
                      </td>
                      <td>
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="text-end tabular-nums small">{r.responsesCount}</td>
                      <td className="text-end tabular-nums small">{r.targetAttendees || "–"}</td>
                      <td className="text-end tabular-nums small fw-medium">
                        {r.participationRate}%
                      </td>
                      <td className="text-end tabular-nums small">
                        {r.meanRating !== null ? `${r.meanRating.toFixed(1)} / 5` : "–"}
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
  );
}
