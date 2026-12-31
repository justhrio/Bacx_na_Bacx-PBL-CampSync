import { Fragment, useState, useEffect, useMemo } from "react";
import type { ApexOptions } from "apexcharts";
import { supabase } from "../lib/supabase";
import {
  clearPortalSession,
  getRememberEmailStorageKey,
  restorePortalSession,
  signInPortalUser,
  type PortalUser,
} from "../lib/auth";
import {
  aiLocalCache,
  analyzeAiSurveyFeedback,
  fetchEventDocuments,
  generateAiSurvey,
  runBatchProposalTriage,
  type CachedPublishedSurveyMeta,
  type EmailDispatchRecord,
  type EmailProviderStatus,
  type GeneratedQuestionType,
  type GeneratedSurveyResult,
  type InstitutionalRecipientRecord,
  type RecipientRole,
  type StoredEventDocumentMeta,
  type SurveyDiagnosticsResult,
  type TriageResult,
} from "../lib/aiClient";
import { decodeProposalDescription } from "../lib/proposalAttachments";
import {
  addInstitutionalDistributionEmail,
  approveEventProposal,
  buildPublicSurveyUrl,
  createManagedAccount,
  deleteManagedAccount,
  downloadEventReportsCsv,
  fetchAnnouncementsDesc,
  fetchLiveEmailDispatches,
  fetchLiveEventReports,
  fetchManagedAccounts,
  filterFacilitatorRegistry,
  formatEventDateDisplay,
  getEffectivePriorityTier,
  getEventBudgetDeclaration,
  loadInstitutionalMailingList,
  publishInstitutionalAnnouncement,
  rejectEventProposal,
  removeInstitutionalDistributionEmail,
  requestProposalRevision,
  saveAndPublishEventSurvey,
  sortProposalsByPriority,
  toggleEventSurveyActiveStatus,
  toggleInstitutionalDistributionEmail,
  triggerApprovedEventEmailPush,
  updateManagedAccount,
  type AnnouncementItem,
  type EventRecord,
  type EventReportsBundle,
  type FacilitatorAccount,
  type ManagedRoleId,
} from "../lib/portalData";
import { MetisLogin, type MetisLoginCredentials } from "./components/MetisLogin";
import { MetisShell, type MetisNavItem } from "./components/MetisShell";
import { MetisApexChart } from "./components/MetisApexChart";
import { PublicSurveyPage } from "./components/PublicSurveyPage";
import { ProposalDocumentPreview } from "./components/ProposalDocumentPreview";
import {
  EmailPreviewModal,
  EmailSyndicationStatusCard,
  formatRoleLabel,
  InstitutionalMailingListView,
} from "./components/EmailSyndicationComponents";

type AdminNav = "home" | "approvals" | "surveys" | "mailing" | "accounts" | "engagement";

function getPublicSurveyTokenFromLocation(): string | null {
  if (typeof window === "undefined") return null;
  const pathMatch = window.location.pathname.match(/^\/survey\/([^/]+)\/?$/i);
  if (pathMatch && pathMatch[1]) {
    try {
      return decodeURIComponent(pathMatch[1]);
    } catch {
      return pathMatch[1];
    }
  }
  const searchParams = new URLSearchParams(window.location.search);
  const queryToken = searchParams.get("survey")?.trim();
  return queryToken || null;
}

function normalizedStatus(s?: string): string {
  return (s || "pending").toLowerCase().trim();
}

function StatusBadge({ status }: { status?: string }) {
  const s = normalizedStatus(status);
  const cls =
    s === "approved" || s === "completed"
      ? "cs-status-approved"
      : s === "needs_revision" || s === "revision"
      ? "cs-status-revision"
      : s === "rejected"
      ? "cs-status-rejected"
      : "cs-status-pending";
  const label =
    s === "needs_revision" || s === "revision"
      ? "Needs Revision"
      : s === "approved"
      ? "Approved"
      : s === "completed"
      ? "Completed"
      : s === "rejected"
      ? "Rejected"
      : "Pending";
  return <span className={`cs-status-tag ${cls}`}>{label}</span>;
}

function PriorityBadge({ tier, complexity }: { tier: "P1" | "P2" | "P3"; complexity?: number }) {
  const cls =
    tier === "P1"
      ? "cs-status-rejected"
      : tier === "P2"
      ? "cs-status-revision"
      : "cs-status-muted";
  return (
    <span className={`cs-status-tag tabular-nums ${cls}`}>
      {tier}
      {complexity !== undefined ? ` · C${complexity}` : ""}
    </span>
  );
}

function RoleTag({ roleId, roleLabel }: { roleId: ManagedRoleId; roleLabel: string }) {
  const cls =
    roleId === 2
      ? "bg-danger"
      : roleId === 3
      ? "bg-warning"
      : "bg-primary";
  return <span className={`badge rounded-pill ${cls}`}>{roleLabel}</span>;
}

function getLeadTimeText(dateStr?: string): string {
  if (!dateStr) return "";
  const days = Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86_400_000);
  if (Number.isNaN(days)) return "";
  if (days < 0) return "Past";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

// ============================================================================
// PORTAL ENTRY (PUBLIC SURVEY ROUTE + UC-01 STRICT SIGN-IN)
// ============================================================================

export default function CoordinatorView() {
  const publicSurveyToken = getPublicSurveyTokenFromLocation();
  if (publicSurveyToken) {
    return <PublicSurveyPage surveyToken={publicSurveyToken} />;
  }

  const [currentUser, setCurrentUser] = useState<PortalUser | null>(() =>
    restorePortalSession("admin")
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  useEffect(() => {
    const restored = restorePortalSession("admin");
    if (restored) setCurrentUser(restored);
  }, []);

  const handleLogin = async (creds: MetisLoginCredentials) => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      const result = await signInPortalUser("admin", creds);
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
    clearPortalSession("admin");
    setCurrentUser(null);
    setAuthError(null);
  };

  if (!currentUser) {
    return (
      <MetisLogin
        portal="admin"
        onSubmit={handleLogin}
        error={authError}
        loading={authLoading}
        rememberEmailStorageKey={getRememberEmailStorageKey("admin")}
        onClearError={() => setAuthError(null)}
      />
    );
  }

  return <CoordinatorInterface onLogout={handleLogout} currentUser={currentUser} />;
}

// ============================================================================
// ADMIN COORDINATOR WORKSPACE (METIS BOOTSTRAP 5.3 + APEXCHARTS)
// ============================================================================

export function CoordinatorInterface({
  onLogout,
  currentUser,
}: {
  onLogout?: () => void;
  currentUser: PortalUser;
}) {
  const [activeNav, setActiveNav] = useState<AdminNav>("home");
  const [globalSearch, setGlobalSearch] = useState("");

  // Shared live state
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [facilitatorAccounts, setFacilitatorAccounts] = useState<FacilitatorAccount[]>([]);
  const [mailingRecipients, setMailingRecipients] = useState<InstitutionalRecipientRecord[]>([]);
  const [emailDispatches, setEmailDispatches] = useState<EmailDispatchRecord[]>([]);
  const [emailProvider, setEmailProvider] = useState<EmailProviderStatus | null>(null);
  const [reportsBundle, setReportsBundle] = useState<EventReportsBundle | null>(null);
  const [surveyMetaMap, setSurveyMetaMap] = useState<Record<string, CachedPublishedSurveyMeta>>(
    () => aiLocalCache.getPublishedSurveys()
  );
  const [loading, setLoading] = useState(false);
  const [dbError, setDbError] = useState("");

  // Home UC-06 announcement composer
  const [annTitle, setAnnTitle] = useState("");
  const [annContent, setAnnContent] = useState("");
  const [annSaving, setAnnSaving] = useState(false);
  const [annError, setAnnError] = useState("");
  const [annSuccess, setAnnSuccess] = useState("");

  // Approvals state
  const [reviewFilter, setReviewFilter] = useState<"PENDING" | "ALL">("PENDING");
  const [tierFilter, setTierFilter] = useState<"ALL" | "P1" | "P2" | "P3">("ALL");
  const [inspectingEventId, setInspectingEventId] = useState<number | null>(null);
  const [triageMap, setTriageMap] = useState<Record<string, TriageResult>>(() =>
    aiLocalCache.getTriages()
  );
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageError, setTriageError] = useState("");
  const [remoteDocsMap, setRemoteDocsMap] = useState<Record<number, StoredEventDocumentMeta[]>>({});
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState("");
  const [showRevisionModal, setShowRevisionModal] = useState(false);
  const [revisionFeedback, setRevisionFeedback] = useState("");

  // Account management state
  const [accountRoleFilter, setAccountRoleFilter] = useState<"all" | "1" | "2" | "3">("all");
  const [accountDrawerOpen, setAccountDrawerOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<FacilitatorAccount | null>(null);
  const [acctFullName, setAcctFullName] = useState("");
  const [acctEmail, setAcctEmail] = useState("");
  const [acctOrg, setAcctOrg] = useState("");
  const [acctRoleId, setAcctRoleId] = useState<ManagedRoleId>(1);
  const [acctPassword, setAcctPassword] = useState("");
  const [acctSaving, setAcctSaving] = useState(false);
  const [acctFormError, setAcctFormError] = useState("");
  const [acctNotice, setAcctNotice] = useState("");
  const [deletingAccount, setDeletingAccount] = useState<FacilitatorAccount | null>(null);
  const [acctDeleting, setAcctDeleting] = useState(false);
  const [acctDeleteError, setAcctDeleteError] = useState("");
  const [openAccountMenuId, setOpenAccountMenuId] = useState<string | null>(null);

  // Engagement record table controls
  const [engagementStatusFilter, setEngagementStatusFilter] = useState<string>("all");
  const [engagementSortBy, setEngagementSortBy] = useState<"date" | "reach" | "rate">("date");
  const [expandedRecordEventId, setExpandedRecordEventId] = useState<number | null>(null);

  // Surveys state
  const [surveyTargetEventId, setSurveyTargetEventId] = useState<number>(0);
  const [surveyCategory, setSurveyCategory] = useState("Academic Seminar / Workshop");
  const [surveyObjectives, setSurveyObjectives] = useState("");
  const [surveyTargetGroups, setSurveyTargetGroups] = useState<RecipientRole[]>([
    "student",
    "faculty",
  ]);
  const [surveyStatusFilter, setSurveyStatusFilter] = useState<
    "all" | "active" | "closed" | "none"
  >("all");
  const [surveyBuilderOpen, setSurveyBuilderOpen] = useState(false);
  const [inspectingSurveyEventId, setInspectingSurveyEventId] = useState<number | null>(null);
  const [surveyDrawerTab, setSurveyDrawerTab] = useState<"summary" | "responses">("summary");
  const [openSurveyMenuId, setOpenSurveyMenuId] = useState<number | null>(null);
  const [audienceDropdownOpen, setAudienceDropdownOpen] = useState(false);
  const [generatingSurvey, setGeneratingSurvey] = useState(false);
  const [syndicatingEventId, setSyndicatingEventId] = useState<number | null>(null);
  const [surveyNotice, setSurveyNotice] = useState("");
  const [surveyError, setSurveyError] = useState("");
  const [activeSurveyDraft, setActiveSurveyDraft] = useState<GeneratedSurveyResult | null>(null);
  const [savedSurveyDrafts, setSavedSurveyDrafts] = useState<Record<string, GeneratedSurveyResult>>(
    () => aiLocalCache.getSurveyDrafts()
  );
  const [surveySaveMessage, setSurveySaveMessage] = useState("");
  const [analyzingEventId, setAnalyzingEventId] = useState<number | null>(null);
  const [feedbackError, setFeedbackError] = useState("");
  const [feedbackAnalysisMap, setFeedbackAnalysisMap] = useState<
    Record<string, SurveyDiagnosticsResult>
  >(() => aiLocalCache.getFeedbackAnalyses());
  const [previewDispatch, setPreviewDispatch] = useState<EmailDispatchRecord | null>(null);
  const [copiedSurveyEventId, setCopiedSurveyEventId] = useState<number | null>(null);

  useEffect(() => {
    if (openSurveyMenuId === null && !audienceDropdownOpen && openAccountMenuId === null) return;
    const onDocClick = () => {
      setOpenSurveyMenuId(null);
      setAudienceDropdownOpen(false);
      setOpenAccountMenuId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenSurveyMenuId(null);
        setAudienceDropdownOpen(false);
        setOpenAccountMenuId(null);
      }
    };
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openSurveyMenuId, audienceDropdownOpen, openAccountMenuId]);

  const fetchAllData = async () => {
    setLoading(true);
    setDbError("");
    try {
      const [
        eventsRes,
        anns,
        facilitators,
        mailingRes,
        dispatchesRes,
        reports,
        surveysDbRes,
      ] = await Promise.all([
        supabase.from("events").select("*").order("event_id", { ascending: false }),
        fetchAnnouncementsDesc(),
        fetchManagedAccounts(),
        loadInstitutionalMailingList(),
        fetchLiveEmailDispatches(),
        fetchLiveEventReports(),
        supabase.from("event_surveys").select("*").order("created_at", { ascending: false }),
      ]);

      if (eventsRes.error) {
        setDbError(`Could not sync events: ${eventsRes.error.message}`);
      } else if (Array.isArray(eventsRes.data)) {
        const list = eventsRes.data as EventRecord[];
        setEvents(list);
        if (!surveyTargetEventId && list.length > 0) {
          const firstApproved = list.find((e) => {
            const st = normalizedStatus(e.status);
            return st === "approved" || st === "completed";
          });
          const fallback = list.find((e) => normalizedStatus(e.status) !== "rejected");
          const initial = firstApproved || fallback;
          if (initial) setSurveyTargetEventId(initial.event_id);
        }
      }

      setAnnouncements(anns);
      setFacilitatorAccounts(facilitators);
      setMailingRecipients(mailingRes.recipients);
      setEmailDispatches(dispatchesRes.dispatches);
      setEmailProvider(dispatchesRes.emailProvider || mailingRes.emailProvider);
      setReportsBundle(reports);

      if (!surveysDbRes.error && Array.isArray(surveysDbRes.data)) {
        const nextMeta: Record<string, CachedPublishedSurveyMeta> = { ...surveyMetaMap };
        const nextDrafts: Record<string, GeneratedSurveyResult> = { ...savedSurveyDrafts };
        for (const row of surveysDbRes.data as any[]) {
          const evId = String(row.event_id);
          const token = String(row.survey_token || row.id);
          nextMeta[evId] = {
            surveyId: String(row.id),
            surveyToken: token,
            surveyUrl: buildPublicSurveyUrl(token),
            isActive: row.is_active !== false,
          };
          if (Array.isArray(row.questions) && row.questions.length > 0) {
            nextDrafts[evId] = {
              surveyTitle: row.survey_title || "Post-Event Evaluation",
              description: row.description || "",
              questions: row.questions,
            };
          }
        }
        setSurveyMetaMap(nextMeta);
        setSavedSurveyDrafts(nextDrafts);
      }
    } catch (err) {
      setDbError(err instanceof Error ? err.message : "Failed to load CampusSync data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAllData();

    const channel = supabase
      .channel("admin-portal-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "events" }, () => {
        void fetchAllData();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "announcements" }, () => {
        void fetchAllData();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "event_surveys" }, () => {
        void fetchAllData();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "survey_responses" }, () => {
        void fetchAllData();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "email_dispatches" }, () => {
        void fetchAllData();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const pendingReviewEvents = useMemo(
    () => events.filter((e) => normalizedStatus(e.status) === "pending"),
    [events]
  );

  const approvedEvents = useMemo(
    () =>
      events.filter((e) => {
        const s = normalizedStatus(e.status);
        return s === "approved" || s === "completed";
      }),
    [events]
  );

  const p1UrgentCount = useMemo(
    () =>
      pendingReviewEvents.filter(
        (e) => getEffectivePriorityTier(e, triageMap).priorityTier === "P1"
      ).length,
    [pendingReviewEvents, triageMap]
  );

  const triagedEvents = useMemo(() => {
    const base = reviewFilter === "PENDING" ? pendingReviewEvents : events;
    const sorted = sortProposalsByPriority(base, triageMap);
    const q = globalSearch.trim().toLowerCase();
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
  }, [events, pendingReviewEvents, reviewFilter, tierFilter, triageMap, globalSearch]);

  const selectedEvent = useMemo(
    () =>
      inspectingEventId !== null
        ? events.find((e) => e.event_id === inspectingEventId) ?? null
        : null,
    [events, inspectingEventId]
  );

  // Auto-run priority queueing on load for unrecorded pending events
  useEffect(() => {
    if (pendingReviewEvents.length === 0) return;
    const missing = pendingReviewEvents.filter(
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
          const next: Record<string, TriageResult> = {};
          results.forEach((r) => {
            if (r.eventId !== undefined) {
              aiLocalCache.saveTriage(r.eventId, r);
              next[String(r.eventId)] = r;
            }
          });
          setTriageMap((prev) => ({ ...prev, ...next }));
        }
      } catch {
        // Fallback sorting handles priority deterministically
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pendingReviewEvents.length]);

  // Fetch stored proposal files when inspecting a proposal
  useEffect(() => {
    if (activeNav !== "approvals" || !selectedEvent) return;
    let cancelled = false;
    void fetchEventDocuments(selectedEvent.event_id).then((docsRes) => {
      if (!cancelled && docsRes?.documents) {
        setRemoteDocsMap((prev) => ({ ...prev, [selectedEvent.event_id]: docsRes.documents }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeNav, selectedEvent?.event_id, selectedEvent?.updated_at]);

  // Helper lookups
  const getEventDispatch = (ev: EventRecord): EmailDispatchRecord | null => {
    const live = emailDispatches.find((d) => d.proposal_id === ev.event_id);
    if (live) return live;
    const cached = aiLocalCache.getEmailDispatches()[String(ev.event_id)];
    if (cached) return cached;
    const decoded = decodeProposalDescription(ev.description);
    if (decoded.emailDispatch) {
      const m = decoded.emailDispatch;
      return {
        id: m.id,
        proposal_id: ev.event_id,
        survey_id: decoded.publishedSurvey?.surveyId || null,
        survey_url: m.surveyUrl || decoded.publishedSurvey?.surveyUrl || null,
        target_groups: m.targetGroups || ["student", "faculty"],
        recipient_count: m.recipientCount || 0,
        status: m.status,
        delivery_provider: m.deliveryProvider || null,
        preview_url: m.previewUrl || null,
        email_subject: m.emailSubject,
        email_html_preview: null,
        email_text_fallback: null,
        error_message: m.errorMessage,
        sent_at: m.sentAt,
        created_at: m.sentAt || ev.created_at || new Date().toISOString(),
        updated_at: m.sentAt || ev.updated_at || new Date().toISOString(),
      };
    }
    return null;
  };

  const getEventPublishedSurvey = (ev: EventRecord): CachedPublishedSurveyMeta | null => {
    const fromState = surveyMetaMap[String(ev.event_id)];
    if (fromState) return fromState;
    const decoded = decodeProposalDescription(ev.description);
    if (decoded.publishedSurvey) {
      return {
        surveyId: decoded.publishedSurvey.surveyId,
        surveyToken: decoded.publishedSurvey.surveyToken,
        surveyUrl: decoded.publishedSurvey.surveyUrl,
        isActive: decoded.publishedSurvey.isActive !== false,
      };
    }
    return null;
  };

  // Handlers
  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setAnnError("");
    setAnnSuccess("");
    if (!annTitle.trim() || !annContent.trim()) {
      setAnnError("Both Announcement Title and Bulletin Message are required.");
      return;
    }
    setAnnSaving(true);
    try {
      const updated = await publishInstitutionalAnnouncement(annTitle, annContent);
      setAnnouncements(updated);
      setAnnTitle("");
      setAnnContent("");
      setAnnSuccess("Announcement published to Facilitator portals.");
    } catch (err) {
      setAnnError(err instanceof Error ? err.message : "Could not publish announcement.");
    } finally {
      setAnnSaving(false);
    }
  };

  const handleRunBatchTriage = async () => {
    const targetList = reviewFilter === "PENDING" ? pendingReviewEvents : events;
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
      const next: Record<string, TriageResult> = {};
      results.forEach((r) => {
        if (r.eventId !== undefined) {
          aiLocalCache.saveTriage(r.eventId, r);
          next[String(r.eventId)] = r;
        }
      });
      setTriageMap((prev) => ({ ...prev, ...next }));
    } catch (err) {
      setTriageError(err instanceof Error ? err.message : "Priority queueing failed.");
    } finally {
      setTriageLoading(false);
    }
  };

  const handleDecision = async (
    action: "approved" | "needs_revision" | "rejected",
    remarks?: string
  ) => {
    if (!selectedEvent) return;
    setActionLoading(true);
    setActionError("");
    try {
      if (action === "approved") {
        await approveEventProposal(selectedEvent, currentUser.email);
      } else if (action === "needs_revision") {
        await requestProposalRevision(selectedEvent.event_id, remarks || revisionFeedback);
        setShowRevisionModal(false);
        setRevisionFeedback("");
      } else {
        await rejectEventProposal(selectedEvent.event_id);
      }
      await fetchAllData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Decision update failed.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleGenerateSurveyAndAutoPush = async () => {
    const targetEv =
      events.find((e) => e.event_id === surveyTargetEventId) ??
      approvedEvents[0] ??
      events.find((e) => normalizedStatus(e.status) !== "rejected") ??
      null;
    if (!targetEv) return;

    setGeneratingSurvey(true);
    setSurveyError("");
    setSurveyNotice("");
    setSurveySaveMessage("");

    try {
      const draft = await generateAiSurvey({
        eventId: targetEv.event_id,
        eventTitle: targetEv.title,
        organization: targetEv.organization,
        venue: targetEv.venue,
        category: surveyCategory,
        objectives:
          surveyObjectives.trim() ||
          decodeProposalDescription(targetEv.description).cleanDescription ||
          `Evaluate attendee satisfaction and outcomes for ${targetEv.title}.`,
      });

      setActiveSurveyDraft(draft);
      const published = await saveAndPublishEventSurvey({
        event: targetEv,
        survey: draft,
        surveyToken: getEventPublishedSurvey(targetEv)?.surveyToken,
        isActive: true,
      });

      setSurveyMetaMap((prev) => ({
        ...prev,
        [String(targetEv.event_id)]: {
          surveyId: published.surveyId,
          surveyToken: published.surveyToken,
          surveyUrl: published.surveyUrl,
          isActive: published.isActive,
        },
      }));
      setSavedSurveyDrafts((prev) => ({ ...prev, [String(targetEv.event_id)]: draft }));

      if (!published.canAutoPushEmail) {
        setSurveyNotice(
          "Survey draft saved cleanly. Institutional email push is withheld until this event proposal is approved."
        );
        await fetchAllData();
        return;
      }

      const activeMatching = mailingRecipients.filter(
        (r) => r.is_active && (surveyTargetGroups.includes(r.role) || r.role === "all_campus")
      );
      if (activeMatching.length === 0) {
        setSurveyNotice(
          "Survey published! Email dispatch halted because no active mailing list aliases match the selected audiences. Add or activate an alias under Mailing List."
        );
        await fetchAllData();
        return;
      }

      setSyndicatingEventId(targetEv.event_id);
      try {
        await triggerApprovedEventEmailPush({
          event: targetEv,
          surveyId: published.surveyId,
          surveyToken: published.surveyToken,
          surveyUrl: published.surveyUrl,
          targetRoles: surveyTargetGroups,
          fallbackRecipients: activeMatching,
        });
        setSurveyNotice("Survey published and institutional email announcement dispatched.");
      } catch (pushErr) {
        setSurveyError(
          pushErr instanceof Error ? pushErr.message : "Email dispatch failed. You can retry below."
        );
      } finally {
        setSyndicatingEventId(null);
      }

      await fetchAllData();
    } catch (err) {
      setSurveyError(err instanceof Error ? err.message : "Survey generation failed.");
    } finally {
      setGeneratingSurvey(false);
    }
  };

  const handleSaveSurveyDraft = async () => {
    const targetEv =
      events.find((e) => e.event_id === surveyTargetEventId) ??
      approvedEvents[0] ??
      events[0] ??
      null;
    if (!targetEv || !activeSurveyDraft) return;
    setSurveySaveMessage("");
    setSurveyError("");
    try {
      const existing = getEventPublishedSurvey(targetEv);
      const saved = await saveAndPublishEventSurvey({
        event: targetEv,
        survey: activeSurveyDraft,
        surveyToken: existing?.surveyToken,
        isActive: existing?.isActive ?? true,
      });
      setSurveyMetaMap((prev) => ({
        ...prev,
        [String(targetEv.event_id)]: {
          surveyId: saved.surveyId,
          surveyToken: saved.surveyToken,
          surveyUrl: saved.surveyUrl,
          isActive: saved.isActive,
        },
      }));
      setSavedSurveyDrafts((prev) => ({
        ...prev,
        [String(targetEv.event_id)]: activeSurveyDraft,
      }));
      setSurveySaveMessage("Survey questionnaire saved and live link updated.");
      await fetchAllData();
    } catch (err) {
      setSurveyError(err instanceof Error ? err.message : "Could not save questionnaire.");
    }
  };

  const handleRetryEmailDispatch = async (
    ev: EventRecord,
    existingDispatch?: EmailDispatchRecord | null
  ) => {
    const published = getEventPublishedSurvey(ev);
    const surveyUrl = published?.surveyUrl || existingDispatch?.survey_url || "";
    const surveyId = published?.surveyId || existingDispatch?.survey_id || "";
    const surveyToken = published?.surveyToken || "";
    if (!surveyUrl) {
      setSurveyError("Publish a post-event survey first before retrying email dispatch.");
      return;
    }

    const roles =
      existingDispatch?.target_groups && existingDispatch.target_groups.length > 0
        ? existingDispatch.target_groups
        : surveyTargetGroups;
    const activeMatching = mailingRecipients.filter(
      (r) => r.is_active && (roles.includes(r.role) || r.role === "all_campus")
    );
    if (activeMatching.length === 0) {
      setSurveyError(
        "No active mailing list aliases match the target audiences. Add or activate an alias in Mailing List."
      );
      return;
    }

    setSyndicatingEventId(ev.event_id);
    setSurveyError("");
    try {
      await triggerApprovedEventEmailPush({
        event: ev,
        surveyId,
        surveyToken,
        surveyUrl,
        targetRoles: roles,
        fallbackRecipients: activeMatching,
      });
      await fetchAllData();
    } catch (err) {
      setSurveyError(err instanceof Error ? err.message : "Retry email dispatch failed.");
    } finally {
      setSyndicatingEventId(null);
    }
  };

  const handleAnalyzeEventFeedback = async (ev: EventRecord) => {
    setFeedbackError("");
    const reportRow = reportsBundle?.rows.find((r) => r.eventId === ev.event_id);
    const responses = reportRow?.responses || [];
    if (responses.length === 0) {
      setFeedbackError(
        `No attendee responses have been submitted for "${ev.title}" yet. Feedback analysis requires at least one live response.`
      );
      return;
    }

    setAnalyzingEventId(ev.event_id);
    try {
      const result = await analyzeAiSurveyFeedback({
        eventId: ev.event_id,
        eventTitle: ev.title,
        organization: ev.organization,
        eventDate: ev.event_date,
        averageRating: reportRow?.meanRating ?? undefined,
        totalResponses: responses.length,
        responses,
      });
      aiLocalCache.saveFeedbackAnalysis(ev.event_id, result);
      setFeedbackAnalysisMap((prev) => ({ ...prev, [String(ev.event_id)]: result }));
      await fetchAllData();
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : "Feedback analysis failed.");
    } finally {
      setAnalyzingEventId(null);
    }
  };

  const handleToggleSurveyActive = async (ev: EventRecord) => {
    const meta = getEventPublishedSurvey(ev);
    if (!meta) return;
    await toggleEventSurveyActiveStatus(meta.surveyToken || meta.surveyId, !meta.isActive);
    await fetchAllData();
  };

  const handleCopySurveyLink = async (evId: number, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSurveyEventId(evId);
      window.setTimeout(() => setCopiedSurveyEventId(null), 2000);
    } catch {
      // ignore
    }
  };

  const openCreateAccountDrawer = () => {
    setEditingAccount(null);
    setAcctFullName("");
    setAcctEmail("");
    setAcctOrg("");
    setAcctRoleId(1);
    setAcctPassword("");
    setAcctFormError("");
    setAccountDrawerOpen(true);
  };

  const openEditAccountDrawer = (acc: FacilitatorAccount) => {
    setEditingAccount(acc);
    setAcctFullName(acc.full_name);
    setAcctEmail(acc.email);
    setAcctOrg(acc.organization);
    setAcctRoleId(acc.role_id);
    setAcctPassword("");
    setAcctFormError("");
    setAccountDrawerOpen(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAcctFormError("");
    setAcctNotice("");
    setAcctSaving(true);
    try {
      if (editingAccount) {
        await updateManagedAccount(editingAccount.user_id, {
          full_name: acctFullName,
          email: acctEmail,
          organization: acctOrg,
          role_id: acctRoleId,
          password: acctPassword || undefined,
        });
        setAcctNotice(`Updated account for ${acctFullName.trim()}.`);
      } else {
        await createManagedAccount({
          full_name: acctFullName,
          email: acctEmail,
          organization: acctOrg,
          role_id: acctRoleId,
          password: acctPassword,
        });
        setAcctNotice(`Created school-issued account for ${acctFullName.trim()}.`);
      }
      setAccountDrawerOpen(false);
      await fetchAllData();
    } catch (err) {
      setAcctFormError(err instanceof Error ? err.message : "Could not save account changes.");
    } finally {
      setAcctSaving(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (!deletingAccount) return;
    setAcctDeleteError("");
    setAcctDeleting(true);
    try {
      await deleteManagedAccount(deletingAccount.user_id);
      const removedName = deletingAccount.full_name;
      setDeletingAccount(null);
      setAcctNotice(`Deleted account for ${removedName}.`);
      await fetchAllData();
    } catch (err) {
      setAcctDeleteError(err instanceof Error ? err.message : "Could not delete account.");
    } finally {
      setAcctDeleting(false);
    }
  };

  const filteredFacilitators = useMemo(() => {
    const bySearch = filterFacilitatorRegistry(facilitatorAccounts, globalSearch);
    if (accountRoleFilter === "all") return bySearch;
    const targetRoleId = Number(accountRoleFilter);
    return bySearch.filter((acc) => acc.role_id === targetRoleId);
  }, [facilitatorAccounts, globalSearch, accountRoleFilter]);

  const engagementRows = useMemo(() => {
    const rows = reportsBundle?.rows || [];
    const q = globalSearch.trim().toLowerCase();
    const filtered = rows.filter((r) => {
      if (engagementStatusFilter !== "all") {
        const st = normalizedStatus(r.status);
        if (engagementStatusFilter === "approved" && st !== "approved" && st !== "completed") {
          return false;
        }
        if (
          engagementStatusFilter === "revision" &&
          st !== "needs_revision" &&
          st !== "revision"
        ) {
          return false;
        }
        if (
          engagementStatusFilter !== "approved" &&
          engagementStatusFilter !== "revision" &&
          st !== engagementStatusFilter
        ) {
          return false;
        }
      }
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.organization.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      if (engagementSortBy === "reach") {
        const reachA = Math.max(a.dispatchedRecipients, a.targetAttendees, a.responsesCount);
        const reachB = Math.max(b.dispatchedRecipients, b.targetAttendees, b.responsesCount);
        return reachB - reachA;
      }
      if (engagementSortBy === "rate") {
        return b.participationRate - a.participationRate;
      }
      return new Date(b.eventDate || 0).getTime() - new Date(a.eventDate || 0).getTime();
    });
  }, [reportsBundle, globalSearch, engagementStatusFilter, engagementSortBy]);

  // ApexCharts Options (100% live DB data)
  const homeOverviewChartOptions: ApexOptions = useMemo(() => {
    const slice = (reportsBundle?.rows || []).slice(0, 7);
    return {
      chart: { type: "area" },
      series: [
        {
          name: "Views / Reach",
          data: slice.map((r) =>
            Math.max(r.dispatchedRecipients, r.targetAttendees, r.responsesCount)
          ),
        },
        { name: "Answered", data: slice.map((r) => r.responsesCount) },
      ],
      xaxis: {
        categories: slice.map((r) =>
          r.title.length > 14 ? `${r.title.slice(0, 14)}…` : r.title
        ),
      },
      colors: ["#2563eb", "#16a34a"],
      stroke: { curve: "smooth", width: 2 },
      fill: { type: "gradient", gradient: { opacityFrom: 0.18, opacityTo: 0.02 } },
      dataLabels: { enabled: false },
      grid: { borderColor: "#dfe3ea", strokeDashArray: 4 },
      legend: { position: "top", horizontalAlign: "right" },
    };
  }, [reportsBundle]);

  const homeStatusDonutOptions: ApexOptions = useMemo(() => {
    const rev = events.filter((e) => {
      const s = normalizedStatus(e.status);
      return s === "needs_revision" || s === "revision";
    }).length;
    const rej = events.filter((e) => normalizedStatus(e.status) === "rejected").length;
    return {
      chart: { type: "donut" },
      series: [approvedEvents.length, pendingReviewEvents.length, rev, rej],
      labels: ["Approved", "Pending", "Needs Revision", "Rejected"],
      colors: ["#16a34a", "#2563eb", "#d97706", "#dc2626"],
      legend: { position: "bottom" },
      dataLabels: { enabled: false },
    };
  }, [events, approvedEvents.length, pendingReviewEvents.length]);

  const engagementBarOptions: ApexOptions = useMemo(() => {
    const slice = engagementRows.slice(0, 8);
    return {
      chart: { type: "bar" },
      series: [
        {
          name: "Views / Reach",
          data: slice.map((r) =>
            Math.max(r.dispatchedRecipients, r.targetAttendees, r.responsesCount)
          ),
        },
        { name: "Answered", data: slice.map((r) => r.responsesCount) },
        { name: "Unread", data: slice.map((r) => r.unreadCount) },
      ],
      xaxis: {
        categories: slice.map((r) =>
          r.title.length > 15 ? `${r.title.slice(0, 15)}…` : r.title
        ),
      },
      colors: ["#1b3b6f", "#15803d", "#b45309"],
      plotOptions: { bar: { borderRadius: 4, columnWidth: "56%" } },
      dataLabels: { enabled: false },
      grid: { borderColor: "#dfe3ea", strokeDashArray: 4 },
      legend: { position: "top", horizontalAlign: "right" },
    };
  }, [engagementRows]);

  const engagementDonutOptions: ApexOptions = useMemo(
    () => ({
      chart: { type: "donut" },
      series: [
        reportsBundle?.kpis.totalAnswered ?? 0,
        reportsBundle?.kpis.totalUnread ?? 0,
      ],
      labels: ["Answered Surveys", "Unread / Pending"],
      colors: ["#15803d", "#b45309"],
      legend: { position: "bottom" },
      dataLabels: { enabled: false },
    }),
    [reportsBundle]
  );

  const activeAliasesCount = mailingRecipients.filter((r) => r.is_active).length;

  const navItems: MetisNavItem[] = [
    { id: "home", label: "Home", icon: "bi-speedometer2", section: "Overview" },
    {
      id: "approvals",
      label: "Pending Approvals",
      icon: "bi-clipboard-check",
      badge: pendingReviewEvents.length || undefined,
      badgeVariant: "primary",
      section: "Clearance Workflow",
    },
    {
      id: "surveys-analytics-group",
      label: "Surveys & Analytics",
      icon: "bi-graph-up",
      section: "Insights & Outreach",
      children: [
        { id: "surveys", label: "Post-Event Surveys" },
        { id: "engagement", label: "Engagement Analytics" },
        {
          id: "mailing",
          label: "Mailing List",
          badge: activeAliasesCount || undefined,
          badgeVariant: "secondary",
        },
      ],
    },
    {
      id: "accounts",
      label: "Account Management",
      icon: "bi-people",
      section: "Administration",
    },
  ];

  const pageMeta: Record<AdminNav, { title: string; subtitle: string }> = {
    home: {
      title: "Admin Coordinator Workspace",
      subtitle: "Clearance queue overview, proposal status, and facilitator notices",
    },
    approvals: {
      title: "Pending Approvals",
      subtitle: "P1–P3 proposal queue, document inspection, and RA 8792 endorsement",
    },
    surveys: {
      title: "Post-Event Surveys",
      subtitle: "Manage event questionnaires, public links, email dispatch, and attendee feedback",
    },
    mailing: {
      title: "Institutional Mailing List",
      subtitle: "Campus group email aliases and RA 10173 BCC dispatch log",
    },
    accounts: {
      title: "Users Directory",
      subtitle: "Manage users, roles, and organization assignments",
    },
    engagement: {
      title: "Engagement Analytics",
      subtitle: "Email reach, evaluation responses, and turnout metrics",
    },
  };

  const searchEnabled =
    activeNav === "approvals" ||
    activeNav === "surveys" ||
    activeNav === "mailing" ||
    activeNav === "accounts" ||
    activeNav === "engagement";

  const searchPlaceholderMap: Partial<Record<AdminNav, string>> = {
    approvals: "Search proposals, organizations, or venues...",
    surveys: "Search event surveys or organizations...",
    mailing: "Search mailing list emails or departments...",
    accounts: "Search name, email, or organization...",
    engagement: "Search events or organizations...",
  };

  const selectedDecoded = selectedEvent
    ? decodeProposalDescription(selectedEvent.description)
    : null;
  const selectedTriage = selectedEvent
    ? getEffectivePriorityTier(selectedEvent, triageMap)
    : null;
  const selectedPreScreen = selectedEvent
    ? selectedEvent.ai_prescreen_result || selectedDecoded?.preScreen || null
    : null;
  const selectedRemoteDocs = selectedEvent ? remoteDocsMap[selectedEvent.event_id] || [] : [];
  const selectedCarriedFiles = selectedDecoded?.files || [];
  const selectedRouting = selectedEvent ? getEventBudgetDeclaration(selectedEvent) : "no_budget";

  return (
    <MetisShell
      portalLabel="Admin Coordinator Portal"
      portalBadge="Admin Coordinator"
      navItems={navItems}
      activeNavId={activeNav}
      onSelectNav={(id) => {
        setActiveNav(id as AdminNav);
        setGlobalSearch("");
        if (id !== "approvals") setInspectingEventId(null);
      }}
      userName={currentUser.full_name}
      userEmail={currentUser.email}
      userRoleLabel="Admin Coordinator"
      onLogout={() => onLogout?.()}
      searchValue={searchEnabled ? globalSearch : undefined}
      onSearchChange={searchEnabled ? setGlobalSearch : undefined}
      searchPlaceholder={searchPlaceholderMap[activeNav] || "Search..."}
      pageTitle={pageMeta[activeNav].title}
      pageSubtitle={pageMeta[activeNav].subtitle}
      breadcrumbs={
        activeNav === "home"
          ? [{ label: "Admin Portal" }, { label: "Dashboard" }]
          : [
              { label: "Dashboard", onClick: () => setActiveNav("home") },
              { label: pageMeta[activeNav].title },
            ]
      }
      pageActions={
        <div className="d-flex gap-2">
          {activeNav === "home" && (
            <button
              type="button"
              onClick={() => setActiveNav("approvals")}
              className="btn btn-primary"
              aria-label={`Review Pending (${pendingReviewEvents.length})`}
              title={`Review Pending (${pendingReviewEvents.length})`}
            >
              <i className="bi bi-clipboard-check me-sm-1" aria-hidden="true" />
              <span className="d-none d-sm-inline">
                Review Pending ({pendingReviewEvents.length})
              </span>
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
      {dbError && (
        <div className="alert alert-danger d-flex flex-wrap align-items-center justify-content-between gap-2 mb-4 small">
          <span>
            <i className="bi bi-exclamation-circle me-2" aria-hidden="true" />
            {dbError}
          </span>
          <button
            type="button"
            onClick={() => void fetchAllData()}
            className="btn btn-sm btn-outline-danger"
          >
            Retry
          </button>
        </div>
      )}

      {activeNav === "home" && (
        <div className="d-flex flex-column gap-4">
          {/* Unboxed Overview Hero + Smooth-Curved KPI Stat Boxes */}
          <div className="row g-4 align-items-center cs-unboxed-hero">
            <div className="col-lg-8">
              <div className="d-flex align-items-center row g-3">
                <div className="col-sm-7">
                  <h2 className="h4 fw-bold text-primary mb-2">
                    Student Activities Office Clearance Queue
                  </h2>
                  <p className="mb-3 small text-muted">
                    Currently tracking{" "}
                    <span className="fw-semibold text-heading tabular-nums">
                      {pendingReviewEvents.length} pending
                    </span>{" "}
                    proposals ({p1UrgentCount} urgent P1) and{" "}
                    <span className="fw-semibold text-heading tabular-nums">
                      {approvedEvents.length} approved
                    </span>{" "}
                    campus events across {facilitatorAccounts.length} registered facilitators.
                  </p>
                  <div className="d-flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveNav("approvals")}
                      className="btn btn-sm btn-primary"
                    >
                      Open Pending Queue
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveNav("surveys")}
                      className="btn btn-sm btn-outline-primary"
                    >
                      Manage Surveys
                    </button>
                  </div>
                </div>
                <div className="col-sm-5 text-center text-sm-end">
                  <img
                    src="/assets/img/illustrations/man-with-laptop.png"
                    height={138}
                    alt="Admin workspace illustration"
                    style={{ maxWidth: "100%", height: "auto", maxHeight: 145 }}
                  />
                </div>
              </div>
            </div>

            <div className="col-lg-4">
              <div className="row g-3 h-100">
                <div className="col-6">
                  <div className="card cs-kpi-card h-100">
                    <div className="card-body p-3">
                      <div className="d-flex align-items-center justify-content-between mb-2">
                        <img
                          src="/assets/img/icons/unicons/wallet-info.png"
                          alt=""
                          width={32}
                          height={32}
                          className="rounded"
                        />
                        <span className="badge rounded-pill bg-primary">Queue</span>
                      </div>
                      <span className="d-block small text-muted mb-1">Pending Review</span>
                      <div className="h4 mb-0 fw-bold tabular-nums">
                        {pendingReviewEvents.length}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="col-6">
                  <div className="card cs-kpi-card h-100">
                    <div className="card-body p-3">
                      <div className="d-flex align-items-center justify-content-between mb-2">
                        <img
                          src="/assets/img/icons/unicons/cc-primary.png"
                          alt=""
                          width={32}
                          height={32}
                          className="rounded"
                        />
                        <span className="badge rounded-pill bg-danger">Urgent</span>
                      </div>
                      <span className="d-block small text-muted mb-1">P1 Urgent</span>
                      <div className="h4 mb-0 fw-bold tabular-nums text-danger">
                        {p1UrgentCount}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="col-6">
                  <div className="card cs-kpi-card h-100">
                    <div className="card-body p-3">
                      <div className="d-flex align-items-center justify-content-between mb-2">
                        <img
                          src="/assets/img/icons/unicons/chart-success.png"
                          alt=""
                          width={32}
                          height={32}
                          className="rounded"
                        />
                        <span className="badge rounded-pill bg-success">Sealed</span>
                      </div>
                      <span className="d-block small text-muted mb-1">Approved</span>
                      <div className="h4 mb-0 fw-bold tabular-nums">{approvedEvents.length}</div>
                    </div>
                  </div>
                </div>
                <div className="col-6">
                  <div className="card cs-kpi-card h-100">
                    <div className="card-body p-3">
                      <div className="d-flex align-items-center justify-content-between mb-2">
                        <img
                          src="/assets/img/icons/unicons/chart.png"
                          alt=""
                          width={32}
                          height={32}
                          className="rounded"
                        />
                        <span className="badge rounded-pill bg-secondary">Active</span>
                      </div>
                      <span className="d-block small text-muted mb-1">Facilitators</span>
                      <div className="h4 mb-0 fw-bold tabular-nums">
                        {facilitatorAccounts.length}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 8/4 Overview Row: Sharp Chart Panel + Unboxed Active Announcements Rail */}
          <div className="row g-4">
            <div className="col-lg-8">
              <div className="card cs-sharp-panel h-100">
                <div className="card-header d-flex justify-content-between align-items-center">
                  <h2 className="h5 card-title mb-0">Event Reach &amp; Evaluation Overview</h2>
                  <button
                    type="button"
                    onClick={() => setActiveNav("engagement")}
                    className="btn btn-sm btn-outline-primary"
                  >
                    Full Analytics
                  </button>
                </div>
                <div className="card-body">
                  {!reportsBundle || reportsBundle.rows.length === 0 ? (
                    <div className="py-5 text-center text-muted small">
                      No live event reach metrics recorded yet.
                    </div>
                  ) : (
                    <MetisApexChart options={homeOverviewChartOptions} height={290} />
                  )}
                </div>
              </div>
            </div>

            <div className="col-lg-4">
              <section className="cs-unboxed-section h-100">
                <div className="cs-unboxed-header">
                  <h2 className="h5 card-title mb-0">Active Announcements</h2>
                  <span className="badge bg-light text-secondary border tabular-nums">
                    {announcements.length}
                  </span>
                </div>
                <div className="cs-unboxed-body">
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
              </section>
            </div>
          </div>

          {/* Unboxed Broadcast Composer + Sharp Status Distribution Panel */}
          <div className="row g-4 cs-unboxed-divider">
            <div className="col-lg-7">
              <section className="cs-unboxed-section h-100">
                <div className="cs-unboxed-header">
                  <h2 className="h5 card-title mb-0">Broadcast Facilitator Announcement</h2>
                </div>
                <div className="cs-unboxed-body">
                  <form
                    onSubmit={handlePublishAnnouncement}
                    noValidate
                    className="d-flex flex-column gap-3"
                  >
                    <div>
                      <label htmlFor="admin-ann-title" className="form-label">
                        Announcement Title <span className="text-danger">*</span>
                      </label>
                      <input
                        id="admin-ann-title"
                        required
                        value={annTitle}
                        onChange={(e) => setAnnTitle(e.target.value)}
                        placeholder="e.g., Term 2 Proposal Submission Cutoff"
                        className="form-control"
                      />
                    </div>
                    <div>
                      <label htmlFor="admin-ann-content" className="form-label">
                        Bulletin Message <span className="text-danger">*</span>
                      </label>
                      <textarea
                        id="admin-ann-content"
                        rows={3}
                        required
                        value={annContent}
                        onChange={(e) => setAnnContent(e.target.value)}
                        placeholder="Enter clearance guidelines, deadlines, or institutional notices..."
                        className="form-control"
                      />
                    </div>
                    {annError && (
                      <div role="alert" className="alert alert-danger py-2 px-3 small mb-0">
                        {annError}
                      </div>
                    )}
                    {annSuccess && (
                      <div className="alert alert-success py-2 px-3 small mb-0">{annSuccess}</div>
                    )}
                    <div className="d-flex justify-content-end">
                      <button type="submit" disabled={annSaving} className="btn btn-primary">
                        {annSaving ? (
                          <span className="spinner-border spinner-border-sm me-2" />
                        ) : (
                          <i className="bi bi-send me-2" aria-hidden="true" />
                        )}
                        Publish Announcement
                      </button>
                    </div>
                  </form>
                </div>
              </section>
            </div>

            <div className="col-lg-5">
              <div className="card cs-sharp-panel h-100">
                <div className="card-header">
                  <h2 className="h5 card-title mb-0">Proposal Status Distribution</h2>
                </div>
                <div className="card-body">
                  {events.length === 0 ? (
                    <div className="py-5 text-center text-muted small">
                      No proposals submitted yet.
                    </div>
                  ) : (
                    <MetisApexChart options={homeStatusDonutOptions} height={260} />
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeNav === "approvals" &&
        (selectedEvent ? (
          <div className="d-flex flex-column gap-4">
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setInspectingEventId(null);
                  setActionError("");
                }}
                className="btn btn-outline-secondary btn-sm"
              >
                <i className="bi bi-arrow-left me-1" aria-hidden="true" />
                Back to Proposal Queue
              </button>
              <div className="d-flex flex-wrap align-items-center gap-2">
                <StatusBadge status={selectedEvent.status} />
                {selectedTriage && (
                  <PriorityBadge
                    tier={selectedTriage.priorityTier}
                    complexity={selectedTriage.complexityScore}
                  />
                )}
                <span className="badge bg-light text-secondary border">
                  {selectedRouting === "with_budget" ? "With-Budget" : "No-Budget"}
                </span>
              </div>
            </div>

            {/* Proposal Title & Priority Rationale */}
            <div className="card">
              <div className="card-body">
                <h2 className="h4 fw-semibold mb-1">{selectedEvent.title}</h2>
                <p className="text-muted mb-3">
                  {selectedEvent.organization || "Student Organization"}
                </p>
                {selectedTriage && (
                  <div className="p-3 rounded bg-light border small d-flex flex-column gap-2">
                    <div>
                      <strong className="text-body">Priority Queue Rationale:</strong>{" "}
                      {selectedTriage.rationale}
                    </div>
                    {selectedTriage.riskFlags.length > 0 && (
                      <div className="d-flex flex-wrap gap-1">
                        {selectedTriage.riskFlags.map((flag, i) => (
                          <span
                            key={i}
                            className="badge bg-danger bg-opacity-10 text-danger border border-danger-subtle"
                          >
                            {flag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Hairline Logistics Strip */}
            <div className="cs-metric-strip" aria-label="Proposal logistics">
              <div className="cs-metric-cell">
                <div className="cs-metric-label">Date</div>
                <div className="cs-metric-value-sm">
                  {formatEventDateDisplay(selectedEvent.event_date)}
                </div>
              </div>
              <div className="cs-metric-cell">
                <div className="cs-metric-label">Schedule</div>
                <div className="cs-metric-value-sm">
                  {selectedEvent.start_time || "--"} – {selectedEvent.end_time || "--"}
                </div>
              </div>
              <div className="cs-metric-cell">
                <div className="cs-metric-label">Venue</div>
                <div className="cs-metric-value-sm text-truncate">
                  {selectedEvent.venue || "No venue"}
                </div>
              </div>
              <div className="cs-metric-cell">
                <div className="cs-metric-label">Expected Crowd</div>
                <div className="cs-metric-value-sm">
                  {selectedEvent.proposed_attendees
                    ? `${selectedEvent.proposed_attendees} attendees`
                    : "Unspecified"}
                  {selectedEvent.has_external_guests ? " · External Guests" : ""}
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
                <h3 className="h6 card-title mb-0 fw-semibold">Executive Summary</h3>
                <span className="small text-muted">
                  Proposal #{selectedEvent.event_id}
                </span>
              </div>

              <div className="card-body d-flex flex-column gap-3 small">
                {selectedPreScreen?.eventSummary ? (
                  <>
                    <div className="fw-semibold text-heading">
                      {selectedPreScreen.eventSummary.headline}
                    </div>
                    <p className="text-body mb-0" style={{ lineHeight: 1.6 }}>
                      {selectedPreScreen.eventSummary.overview}
                    </p>
                    {selectedPreScreen.eventSummary.keyHighlights?.length > 0 && (
                      <ul className="ps-3 mb-0 text-muted d-flex flex-column gap-1">
                        {selectedPreScreen.eventSummary.keyHighlights.map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : (
                  <p className="text-body mb-0" style={{ lineHeight: 1.6 }}>
                    {selectedDecoded?.cleanDescription ||
                      `${selectedEvent.organization || "Student Organization"} proposes "${
                        selectedEvent.title
                      }" on ${formatEventDateDisplay(selectedEvent.event_date)} (${
                        selectedEvent.start_time || "--"
                      } – ${selectedEvent.end_time || "--"}) at ${
                        selectedEvent.venue || "TBD"
                      }.`}
                  </p>
                )}

                {selectedPreScreen?.eventSummary &&
                  selectedDecoded?.cleanDescription &&
                  selectedDecoded.cleanDescription !==
                    selectedPreScreen.eventSummary.overview && (
                    <div className="pt-3 border-top">
                      <div className="fw-semibold text-muted mb-1">Proposal Notes</div>
                      <p className="text-secondary mb-0" style={{ lineHeight: 1.55 }}>
                        {selectedDecoded.cleanDescription}
                      </p>
                    </div>
                  )}

                {(selectedEvent.external_registration_link ||
                  selectedEvent.registration_link) && (
                  <div className="pt-3 border-top d-flex flex-wrap align-items-center justify-content-between gap-2">
                    <div className="min-w-0">
                      <span className="text-muted me-2">Registration Link:</span>
                      <a
                        href={
                          selectedEvent.external_registration_link ||
                          selectedEvent.registration_link
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-break"
                      >
                        {selectedEvent.external_registration_link ||
                          selectedEvent.registration_link}
                      </a>
                    </div>
                    <a
                      href={
                        selectedEvent.external_registration_link ||
                        selectedEvent.registration_link
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-sm btn-outline-primary flex-shrink-0"
                    >
                      Open Link
                    </a>
                  </div>
                )}
              </div>
            </div>

            <ProposalDocumentPreview
              carriedFiles={selectedCarriedFiles}
              remoteDocs={selectedRemoteDocs}
              documentBucket={selectedEvent.document_bucket}
              documentPath={selectedEvent.document_path}
              waiverPath={selectedEvent.waiver_path}
              title="Proposal Files Preview"
            />

            {/* Approved Clearance Seal + Email Syndication Status */}
            {(normalizedStatus(selectedEvent.status) === "approved" ||
              normalizedStatus(selectedEvent.status) === "completed") && (
              <div className="d-flex flex-column gap-3">
                <div className="alert alert-success d-flex flex-column gap-2 mb-0 small">
                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <span className="fw-semibold">
                      <i className="bi bi-shield-check me-1" /> Tamper-Evident Institutional
                      Clearance Seal
                    </span>
                    <span className="badge bg-success">RA 8792 Compliant</span>
                  </div>
                  <div className="font-monospace bg-white border border-success-subtle rounded p-2 text-break text-body">
                    SHA-256: {selectedEvent.clearance_hash || "Recorded on approval"}
                  </div>
                </div>

                <EmailSyndicationStatusCard
                  dispatch={getEventDispatch(selectedEvent)}
                  surveyUrl={getEventPublishedSurvey(selectedEvent)?.surveyUrl}
                  isSending={syndicatingEventId === selectedEvent.event_id}
                  onPreview={(d) => setPreviewDispatch(d)}
                  onRetry={() =>
                    void handleRetryEmailDispatch(selectedEvent, getEventDispatch(selectedEvent))
                  }
                  onOpenSurveyTab={() => {
                    setSurveyTargetEventId(selectedEvent.event_id);
                    setSurveyObjectives(
                      decodeProposalDescription(selectedEvent.description).cleanDescription
                    );
                    setActiveSurveyDraft(
                      selectedEvent.ai_survey_draft ||
                        savedSurveyDrafts[String(selectedEvent.event_id)] ||
                        null
                    );
                    setSurveyBuilderOpen(true);
                    setActiveNav("surveys");
                  }}
                />
              </div>
            )}

            {actionError && (
              <div role="alert" className="alert alert-danger mb-0 small">
                {actionError}
              </div>
            )}

            {/* Sticky Human Decision Bar */}
            {normalizedStatus(selectedEvent.status) === "pending" && (
              <div className="card metis-sticky-actions">
                <div className="card-body py-3 d-flex flex-wrap justify-content-end gap-2">
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => void handleDecision("rejected")}
                    className="btn btn-outline-danger"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => setShowRevisionModal(true)}
                    className="btn btn-outline-warning text-dark"
                  >
                    Request Revision
                  </button>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => void handleDecision("approved")}
                    className="btn btn-success"
                  >
                    <i className="bi bi-check-circle me-1" aria-hidden="true" />
                    Approve &amp; Sign (SHA-256)
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="card">
            <div className="card-header">
              <div className="row align-items-center g-2">
                <div className="col">
                  <h2 className="h5 card-title mb-0">
                    Pending Proposals{" "}
                    <span className="metis-notif-badge ms-1">{pendingReviewEvents.length}</span>
                  </h2>
                </div>
                <div className="col-auto">
                  <div className="d-flex flex-wrap align-items-center gap-2">
                    <div className="position-relative">
                      <input
                        type="search"
                        value={globalSearch}
                        onChange={(e) => setGlobalSearch(e.target.value)}
                        placeholder="Search proposals..."
                        className="form-control form-control-sm pe-4"
                        style={{ width: 200 }}
                      />
                      <i className="bi bi-search position-absolute top-50 end-0 translate-middle-y me-2 text-muted small" />
                    </div>

                    <select
                      aria-label="Filter proposals by queue status"
                      value={reviewFilter}
                      onChange={(e) => setReviewFilter(e.target.value as "PENDING" | "ALL")}
                      className="form-select form-select-sm"
                      style={{ width: 150 }}
                    >
                      <option value="PENDING">Pending ({pendingReviewEvents.length})</option>
                      <option value="ALL">All Status ({events.length})</option>
                    </select>

                    <select
                      aria-label="Filter proposals by priority tier"
                      value={tierFilter}
                      onChange={(e) =>
                        setTierFilter(e.target.value as "ALL" | "P1" | "P2" | "P3")
                      }
                      className="form-select form-select-sm"
                      style={{ width: 130 }}
                    >
                      <option value="ALL">All Tiers</option>
                      <option value="P1">P1 Urgent</option>
                      <option value="P2">P2 Standard</option>
                      <option value="P3">P3 Advance</option>
                    </select>

                    <button
                      type="button"
                      onClick={handleRunBatchTriage}
                      disabled={triageLoading || events.length === 0}
                      className="btn btn-sm btn-outline-primary"
                    >
                      {triageLoading ? (
                        <>
                          <span className="spinner-border spinner-border-sm me-1" />
                          Sorting...
                        </>
                      ) : (
                        <>
                          <i className="bi bi-funnel me-1" aria-hidden="true" />
                          Run Priority Queueing
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {triageError && (
              <div className="px-4 pt-3">
                <div role="alert" className="alert alert-danger py-2 px-3 small mb-0">
                  {triageError}
                </div>
              </div>
            )}

            <div className="card-body p-0">
              {loading && events.length === 0 ? (
                <div className="p-5 text-center text-muted small">Loading proposals...</div>
              ) : triagedEvents.length === 0 ? (
                <div className="p-5 text-center text-muted">
                  <i className="bi bi-inbox fs-2 d-block mb-2 opacity-50" />
                  <div className="fw-medium text-body">Queue is empty</div>
                  <div className="small">No proposals match the current filter.</div>
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="table table-hover align-middle mb-0 metis-orders-table">
                    <thead className="table-light">
                      <tr>
                        <th>Proposal #</th>
                        <th>Organization &amp; Venue</th>
                        <th>Routing</th>
                        <th>Priority</th>
                        <th>Status</th>
                        <th>Date</th>
                        <th className="text-end">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {triagedEvents.map((item) => {
                        const triage = getEffectivePriorityTier(item, triageMap);
                        const routing = getEventBudgetDeclaration(item);
                        return (
                          <tr
                            key={item.event_id}
                            style={{ cursor: "pointer" }}
                            onClick={() => setInspectingEventId(item.event_id)}
                          >
                            <td>
                              <div className="fw-medium text-heading">{item.title}</div>
                              <small className="text-muted font-monospace">
                                ID: #{item.event_id}
                              </small>
                            </td>
                            <td>
                              <div className="fw-medium small text-heading">
                                {item.organization || "Student Organization"}
                              </div>
                              <small className="text-muted">
                                {item.venue || "No venue"}
                                {item.proposed_attendees
                                  ? ` · ${item.proposed_attendees} attendees`
                                  : ""}
                              </small>
                            </td>
                            <td>
                              <span className="badge rounded-pill bg-secondary">
                                {routing === "with_budget" ? "With-Budget" : "No-Budget"}
                              </span>
                            </td>
                            <td>
                              <PriorityBadge
                                tier={triage.priorityTier}
                                complexity={triage.complexityScore}
                              />
                            </td>
                            <td>
                              <StatusBadge status={item.status} />
                            </td>
                            <td className="small text-nowrap">
                              <div className="tabular-nums text-heading">
                                {formatEventDateDisplay(item.event_date)}
                              </div>
                              <small className="text-muted">
                                {getLeadTimeText(item.event_date)}
                              </small>
                            </td>
                            <td className="text-end">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setInspectingEventId(item.event_id);
                                }}
                                className="btn btn-sm btn-primary"
                              >
                                Review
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
        ))}

      {activeNav === "surveys" && (() => {
        const eligibleSurveyEvents = events.filter(
          (e) => normalizedStatus(e.status) !== "rejected"
        );

        const openBuilderForEvent = (ev?: EventRecord | null) => {
          const target = ev ?? approvedEvents[0] ?? eligibleSurveyEvents[0] ?? null;
          setSurveyError("");
          setSurveyNotice("");
          setSurveySaveMessage("");
          if (target) {
            setSurveyTargetEventId(target.event_id);
            setSurveyObjectives(decodeProposalDescription(target.description).cleanDescription);
            setActiveSurveyDraft(
              target.ai_survey_draft || savedSurveyDrafts[String(target.event_id)] || null
            );
          }
          setSurveyBuilderOpen(true);
        };

        const openInspectDrawer = (ev: EventRecord, tab: "summary" | "responses" = "summary") => {
          setFeedbackError("");
          setSurveyDrawerTab(tab);
          setInspectingSurveyEventId(ev.event_id);
        };

        const activeSurveysCount = approvedEvents.filter(
          (ev) => getEventPublishedSurvey(ev)?.isActive
        ).length;
        const closedSurveysCount = approvedEvents.filter((ev) => {
          const p = getEventPublishedSurvey(ev);
          return Boolean(p && !p.isActive);
        }).length;
        const uncreatedCount = approvedEvents.filter(
          (ev) => !getEventPublishedSurvey(ev)
        ).length;

        const q = globalSearch.trim().toLowerCase();
        const filteredSurveyEvents = approvedEvents.filter((ev) => {
          const pub = getEventPublishedSurvey(ev);
          if (surveyStatusFilter === "active" && !pub?.isActive) return false;
          if (surveyStatusFilter === "closed" && (!pub || pub.isActive)) return false;
          if (surveyStatusFilter === "none" && Boolean(pub)) return false;
          if (!q) return true;
          return (
            ev.title.toLowerCase().includes(q) ||
            (ev.organization || "").toLowerCase().includes(q) ||
            (ev.venue || "").toLowerCase().includes(q)
          );
        });

        const inspectedSurveyEvent =
          inspectingSurveyEventId !== null
            ? approvedEvents.find((e) => e.event_id === inspectingSurveyEventId) ?? null
            : null;
        const inspectedReportRow = inspectedSurveyEvent
          ? reportsBundle?.rows.find((r) => r.eventId === inspectedSurveyEvent.event_id)
          : null;
        const inspectedResponses = inspectedReportRow?.responses || [];
        const inspectedPublished = inspectedSurveyEvent
          ? getEventPublishedSurvey(inspectedSurveyEvent)
          : null;
        const inspectedDispatch = inspectedSurveyEvent
          ? getEventDispatch(inspectedSurveyEvent)
          : null;
        const inspectedAnalysis = inspectedSurveyEvent
          ? inspectedSurveyEvent.ai_feedback_analysis ||
            feedbackAnalysisMap[String(inspectedSurveyEvent.event_id)]
          : null;

        const builderTargetEvent =
          events.find((e) => e.event_id === surveyTargetEventId) ??
          approvedEvents[0] ??
          eligibleSurveyEvents[0] ??
          null;

        const totalResponsesAll = approvedEvents.reduce((acc, ev) => {
          const row = reportsBundle?.rows.find((r) => r.eventId === ev.event_id);
          return acc + (row?.responses.length || 0);
        }, 0);

        return (
          <div className="d-flex flex-column gap-4">
            <div className="cs-metric-strip" aria-label="Survey summary">
              <div className="cs-metric-cell">
                <div className="cs-metric-label">Approved Events</div>
                <div className="cs-metric-value">{approvedEvents.length}</div>
                <div className="cs-metric-sub">Eligible for evaluation</div>
              </div>
              <div className="cs-metric-cell">
                <div className="cs-metric-label">Active Surveys</div>
                <div className="cs-metric-value text-success">{activeSurveysCount}</div>
                <div className="cs-metric-sub">Accepting responses</div>
              </div>
              <div className="cs-metric-cell">
                <div className="cs-metric-label">Total Responses</div>
                <div className="cs-metric-value">{totalResponsesAll.toLocaleString()}</div>
                <div className="cs-metric-sub">Submitted evaluations</div>
              </div>
              <div className="cs-metric-cell">
                <div className="cs-metric-label">Mean Rating</div>
                <div className="cs-metric-value">
                  {reportsBundle?.kpis.overallMeanRating != null
                    ? `${reportsBundle.kpis.overallMeanRating.toFixed(1)} / 5`
                    : "—"}
                </div>
                <div className="cs-metric-sub">Across evaluated events</div>
              </div>
            </div>

            {surveyNotice && (
              <div className="alert alert-success py-2 px-3 small d-flex align-items-center justify-content-between mb-0">
                <span>{surveyNotice}</span>
                <button
                  type="button"
                  className="btn-close btn-sm"
                  onClick={() => setSurveyNotice("")}
                  aria-label="Dismiss"
                />
              </div>
            )}
            {surveyError && (
              <div
                role="alert"
                className="alert alert-danger py-2 px-3 small d-flex align-items-center justify-content-between mb-0"
              >
                <span>{surveyError}</span>
                <button
                  type="button"
                  className="btn-close btn-sm"
                  onClick={() => setSurveyError("")}
                  aria-label="Dismiss"
                />
              </div>
            )}

            <div className="card">
              <div className="card-header">
                <div className="row align-items-center g-2">
                  <div className="col">
                    <h2 className="h5 card-title mb-0">Event Surveys</h2>
                  </div>
                  <div className="col-auto">
                    <div className="d-flex flex-wrap align-items-center gap-2">
                      <div className="position-relative">
                        <input
                          type="search"
                          value={globalSearch}
                          onChange={(e) => setGlobalSearch(e.target.value)}
                          placeholder="Search surveys..."
                          className="form-control form-control-sm pe-4"
                          style={{ width: 200 }}
                        />
                        <i className="bi bi-search position-absolute top-50 end-0 translate-middle-y me-2 text-muted small" />
                      </div>

                      <select
                        aria-label="Filter surveys by status"
                        value={surveyStatusFilter}
                        onChange={(e) =>
                          setSurveyStatusFilter(
                            e.target.value as "all" | "active" | "closed" | "none"
                          )
                        }
                        className="form-select form-select-sm"
                        style={{ width: 155 }}
                      >
                        <option value="all">All Status ({approvedEvents.length})</option>
                        <option value="active">Active ({activeSurveysCount})</option>
                        <option value="closed">Closed ({closedSurveysCount})</option>
                        <option value="none">Not Created ({uncreatedCount})</option>
                      </select>

                      <button
                        type="button"
                        disabled={eligibleSurveyEvents.length === 0}
                        onClick={() => openBuilderForEvent()}
                        className="btn btn-sm btn-primary d-inline-flex align-items-center gap-1"
                      >
                        <i className="bi bi-plus-lg" aria-hidden="true" />
                        <span>Create Survey</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="card-body p-0">
                {filteredSurveyEvents.length === 0 ? (
                  <div className="py-5 px-3 text-center">
                    <div className="fw-semibold text-heading mb-1">
                      {approvedEvents.length === 0
                        ? "No approved events ready for surveys"
                        : "No event surveys match this filter"}
                    </div>
                    <p className="small text-muted mb-3">
                      {approvedEvents.length === 0
                        ? "Approve an event proposal first to publish post-event surveys and collect feedback."
                        : "Adjust the status filter or clear the search input to view other events."}
                    </p>
                    {approvedEvents.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSurveyStatusFilter("all");
                          setGlobalSearch("");
                        }}
                        className="btn btn-sm btn-outline-secondary"
                      >
                        Reset Filters
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="table-responsive cs-table-dropdown-safe">
                    <table className="table table-hover align-middle mb-0 metis-orders-table">
                      <thead className="table-light">
                        <tr>
                          <th>Event</th>
                          <th>Survey Status</th>
                          <th>Email Push</th>
                          <th className="text-end">Responses</th>
                          <th className="text-end">Rating</th>
                          <th className="text-end">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredSurveyEvents.map((ev, rowIdx) => {
                          const reportRow = reportsBundle?.rows.find(
                            (r) => r.eventId === ev.event_id
                          );
                          const responsesCount = reportRow?.responses.length || 0;
                          const avgRating =
                            reportRow?.meanRating != null
                              ? `${reportRow.meanRating.toFixed(1)} / 5`
                              : "—";
                          const evPublished = getEventPublishedSurvey(ev);
                          const evDispatch = getEventDispatch(ev);
                          const isSandbox =
                            evDispatch?.delivery_provider === "sandbox" ||
                            Boolean(evDispatch?.preview_url);
                          const isMenuOpen = openSurveyMenuId === ev.event_id;
                          const isNearBottom =
                            filteredSurveyEvents.length > 2 &&
                            rowIdx >= filteredSurveyEvents.length - 2;

                          return (
                            <tr
                              key={ev.event_id}
                              style={{ cursor: "pointer" }}
                              onClick={() => openInspectDrawer(ev, "summary")}
                            >
                              <td>
                                <div className="fw-medium text-heading">{ev.title}</div>
                                <small className="text-muted">
                                  {ev.organization || "Student Organization"} &middot;{" "}
                                  {formatEventDateDisplay(ev.event_date)}
                                </small>
                              </td>
                              <td>
                                {evPublished ? (
                                  <span
                                    className={`cs-status-tag ${
                                      evPublished.isActive
                                        ? "cs-status-approved"
                                        : "cs-status-muted"
                                    }`}
                                  >
                                    {evPublished.isActive ? "Active" : "Closed"}
                                  </span>
                                ) : (
                                  <span className="cs-status-tag cs-status-muted">
                                    Not Created
                                  </span>
                                )}
                              </td>
                              <td onClick={(e) => e.stopPropagation()}>
                                {syndicatingEventId === ev.event_id ? (
                                  <span className="cs-status-tag cs-status-pending">
                                    Sending...
                                  </span>
                                ) : evDispatch?.status === "SENT" ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      evDispatch.email_html_preview
                                        ? setPreviewDispatch(evDispatch)
                                        : evDispatch.preview_url
                                        ? window.open(
                                            evDispatch.preview_url,
                                            "_blank",
                                            "noopener,noreferrer"
                                          )
                                        : undefined
                                    }
                                    className={`cs-status-tag ${
                                      isSandbox ? "cs-status-revision" : "cs-status-approved"
                                    }`}
                                    style={{ cursor: "pointer" }}
                                    title="Preview dispatched email"
                                  >
                                    {isSandbox ? "Sandbox" : "Dispatched"}
                                  </button>
                                ) : evDispatch?.status === "FAILED" ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleRetryEmailDispatch(ev, evDispatch)}
                                    className="cs-status-tag cs-status-rejected"
                                    style={{ cursor: "pointer" }}
                                    title="Click to retry email push"
                                  >
                                    Failed · Retry
                                  </button>
                                ) : (
                                  <span className="small text-muted">Pending</span>
                                )}
                              </td>
                              <td className="text-end tabular-nums small fw-medium text-heading">
                                {responsesCount}
                              </td>
                              <td className="text-end tabular-nums small text-body text-nowrap">
                                {avgRating}
                              </td>
                              <td
                                className="text-end pe-4"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="d-inline-flex align-items-center gap-1 position-relative">
                                  {evPublished ? (
                                    <button
                                      type="button"
                                      onClick={() => openInspectDrawer(ev, "summary")}
                                      className="btn btn-sm btn-outline-secondary py-0 px-2"
                                      style={{ fontSize: "0.78rem", height: 28 }}
                                    >
                                      View
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => openBuilderForEvent(ev)}
                                      className="btn btn-sm btn-primary py-0 px-2"
                                      style={{ fontSize: "0.78rem", height: 28 }}
                                    >
                                      Build
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    aria-label={`More actions for ${ev.title}`}
                                    aria-expanded={isMenuOpen}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOpenSurveyMenuId(isMenuOpen ? null : ev.event_id);
                                    }}
                                    className="btn btn-sm btn-outline-secondary py-0 px-2"
                                    style={{ height: 28 }}
                                  >
                                    <i className="bx bx-dots-vertical-rounded" aria-hidden="true" />
                                  </button>

                                  {isMenuOpen && (
                                    <div
                                      className={`cs-action-menu${isNearBottom ? " dropup" : ""}`}
                                      role="menu"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <button
                                        type="button"
                                        role="menuitem"
                                        className="cs-action-menu-item"
                                        onClick={() => {
                                          setOpenSurveyMenuId(null);
                                          openBuilderForEvent(ev);
                                        }}
                                      >
                                        <i className="bx bx-edit-alt" aria-hidden="true" />
                                        <span>
                                          {evPublished ? "Edit Questionnaire" : "Create Survey"}
                                        </span>
                                      </button>

                                      <button
                                        type="button"
                                        role="menuitem"
                                        className="cs-action-menu-item"
                                        onClick={() => {
                                          setOpenSurveyMenuId(null);
                                          openInspectDrawer(ev, "responses");
                                        }}
                                      >
                                        <i className="bx bx-message-square-detail" aria-hidden="true" />
                                        <span>Responses ({responsesCount})</span>
                                      </button>

                                      {evPublished && (
                                        <>
                                          <button
                                            type="button"
                                            role="menuitem"
                                            className="cs-action-menu-item"
                                            onClick={() => {
                                              void handleCopySurveyLink(
                                                ev.event_id,
                                                evPublished.surveyUrl
                                              );
                                              setOpenSurveyMenuId(null);
                                            }}
                                          >
                                            <i className="bx bx-copy" aria-hidden="true" />
                                            <span>
                                              {copiedSurveyEventId === ev.event_id
                                                ? "Link Copied"
                                                : "Copy Public Link"}
                                            </span>
                                          </button>
                                          <a
                                            role="menuitem"
                                            href={evPublished.surveyUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="cs-action-menu-item"
                                            onClick={() => setOpenSurveyMenuId(null)}
                                          >
                                            <i className="bx bx-link-external" aria-hidden="true" />
                                            <span>Open Public Survey</span>
                                          </a>
                                        </>
                                      )}

                                      {evDispatch?.email_html_preview && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          className="cs-action-menu-item"
                                          onClick={() => {
                                            setOpenSurveyMenuId(null);
                                            setPreviewDispatch(evDispatch);
                                          }}
                                        >
                                          <i className="bx bx-envelope" aria-hidden="true" />
                                          <span>Preview Dispatched Email</span>
                                        </button>
                                      )}

                                      {evPublished && (
                                        <>
                                          <div className="cs-action-menu-divider" />
                                          <button
                                            type="button"
                                            role="menuitem"
                                            className="cs-action-menu-item"
                                            onClick={() => {
                                              setOpenSurveyMenuId(null);
                                              void handleToggleSurveyActive(ev);
                                            }}
                                          >
                                            <i
                                              className={`bx ${
                                                evPublished.isActive
                                                  ? "bx-pause-circle"
                                                  : "bx-play-circle"
                                              }`}
                                              aria-hidden="true"
                                            />
                                            <span>
                                              {evPublished.isActive
                                                ? "Close Survey"
                                                : "Reopen Survey"}
                                            </span>
                                          </button>
                                        </>
                                      )}
                                    </div>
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

            {surveyBuilderOpen && (
              <div
                className="cs-drawer-backdrop"
                role="dialog"
                aria-modal="true"
                aria-label="Survey Builder"
                onClick={() => !generatingSurvey && setSurveyBuilderOpen(false)}
              >
                <div
                  className="cs-drawer-panel"
                  style={{ maxWidth: "42rem" }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="cs-drawer-header">
                    <div>
                      <h3 className="h6 fw-semibold mb-0">Survey Builder &amp; Email Dispatch</h3>
                      {builderTargetEvent && (
                        <div className="small text-muted">{builderTargetEvent.title}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn-close"
                      disabled={generatingSurvey}
                      onClick={() => setSurveyBuilderOpen(false)}
                      aria-label="Close survey builder"
                    />
                  </div>

                  <div className="cs-drawer-body d-flex flex-column gap-4">
                    <div className="row g-3">
                      <div className="col-md-6">
                        <label htmlFor="survey-target" className="form-label">
                          Target Event
                        </label>
                        <select
                          id="survey-target"
                          value={surveyTargetEventId || ""}
                          onChange={(e) => {
                            const nextId = Number(e.target.value);
                            setSurveyTargetEventId(nextId);
                            const found = events.find((ev) => ev.event_id === nextId);
                            if (found) {
                              setSurveyObjectives(
                                decodeProposalDescription(found.description).cleanDescription
                              );
                              setActiveSurveyDraft(
                                found.ai_survey_draft || savedSurveyDrafts[String(nextId)] || null
                              );
                            }
                          }}
                          className="form-select form-select-sm"
                        >
                          {eligibleSurveyEvents.length === 0 ? (
                            <option value="">No eligible events</option>
                          ) : (
                            eligibleSurveyEvents.map((ev) => (
                              <option key={ev.event_id} value={ev.event_id}>
                                {ev.title} ({ev.status})
                              </option>
                            ))
                          )}
                        </select>
                      </div>

                      <div className="col-md-6">
                        <label htmlFor="survey-category" className="form-label">
                          Event Category
                        </label>
                        <select
                          id="survey-category"
                          value={surveyCategory}
                          onChange={(e) => setSurveyCategory(e.target.value)}
                          className="form-select form-select-sm"
                        >
                          <option value="Academic Seminar / Workshop">
                            Academic Seminar / Workshop
                          </option>
                          <option value="Hackathon / Technical Competition">
                            Hackathon / Technical Competition
                          </option>
                          <option value="Student Orientation / Assembly">
                            Student Orientation / Assembly
                          </option>
                          <option value="Cultural / Org Fair">Cultural / Org Fair</option>
                          <option value="Community Outreach / Off-Campus">
                            Community Outreach / Off-Campus
                          </option>
                        </select>
                      </div>

                      <div className="col-12">
                        <label htmlFor="survey-objectives" className="form-label">
                          Focus Objectives (Optional)
                        </label>
                        <textarea
                          id="survey-objectives"
                          rows={2}
                          value={surveyObjectives}
                          onChange={(e) => setSurveyObjectives(e.target.value)}
                          placeholder="Optional areas or program outcomes to evaluate..."
                          className="form-control form-control-sm"
                        />
                      </div>

                      <div className="col-12">
                        <div className="d-flex justify-content-between align-items-center mb-1">
                          <label className="form-label mb-0">Email Distribution Audiences</label>
                          <button
                            type="button"
                            onClick={() => {
                              setSurveyBuilderOpen(false);
                              setActiveNav("mailing");
                            }}
                            className="btn btn-link btn-sm p-0 text-decoration-none small"
                          >
                            Manage Mailing List
                          </button>
                        </div>
                        <div className="position-relative">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setAudienceDropdownOpen((prev) => !prev);
                            }}
                            className="form-select form-select-sm text-start d-flex justify-content-between align-items-center"
                          >
                            <span className="text-truncate">
                              {surveyTargetGroups.map((r) => formatRoleLabel(r)).join(", ")}
                            </span>
                          </button>
                          {audienceDropdownOpen && (
                            <div
                              className="position-absolute start-0 end-0 mt-1 bg-white border rounded shadow-sm p-2 d-flex flex-column gap-1"
                              style={{ zIndex: 1060 }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {(["student", "faculty", "staff", "all_campus"] as const).map(
                                (role) => {
                                  const checked = surveyTargetGroups.includes(role);
                                  const count = mailingRecipients.filter(
                                    (r) => r.is_active && r.role === role
                                  ).length;
                                  return (
                                    <label
                                      key={role}
                                      className="d-flex align-items-center justify-content-between px-2 py-1 rounded small"
                                      style={{ cursor: "pointer" }}
                                    >
                                      <span className="d-flex align-items-center gap-2">
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={(e) =>
                                            setSurveyTargetGroups((prev) => {
                                              if (e.target.checked) {
                                                return Array.from(new Set([...prev, role]));
                                              }
                                              const next = prev.filter((item) => item !== role);
                                              return next.length > 0 ? next : prev;
                                            })
                                          }
                                          className="form-check-input m-0"
                                        />
                                        <span>{formatRoleLabel(role)}</span>
                                      </span>
                                      <span className="text-muted tabular-nums">
                                        {count} active
                                      </span>
                                    </label>
                                  );
                                }
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="d-flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={generatingSurvey || syndicatingEventId !== null}
                        onClick={() => void handleGenerateSurveyAndAutoPush()}
                        className="btn btn-primary btn-sm"
                      >
                        {generatingSurvey ? (
                          <>
                            <span className="spinner-border spinner-border-sm me-1" />
                            Generating &amp; Publishing...
                          </>
                        ) : (
                          "Generate Survey & Push Email"
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveSurveyDraft((prev) => ({
                            surveyTitle:
                              prev?.surveyTitle ||
                              `${builderTargetEvent?.title || "Event"} Evaluation`,
                            description:
                              prev?.description ||
                              "Share your feedback to help improve future campus events.",
                            questions: [
                              ...(prev?.questions || []),
                              {
                                id: `q-${Date.now()}`,
                                text: "New evaluation question",
                                type: "rating_1_to_5",
                                options: [],
                                required: true,
                              },
                            ],
                          }))
                        }
                        className="btn btn-outline-secondary btn-sm"
                      >
                        + Add Question
                      </button>
                    </div>

                    {activeSurveyDraft && (
                      <div className="border-top pt-3 d-flex flex-column gap-3">
                        <div className="row g-2">
                          <div className="col-md-6">
                            <label className="form-label small">Survey Title</label>
                            <input
                              value={activeSurveyDraft.surveyTitle}
                              onChange={(e) =>
                                setActiveSurveyDraft({
                                  ...activeSurveyDraft,
                                  surveyTitle: e.target.value,
                                })
                              }
                              className="form-control form-control-sm"
                            />
                          </div>
                          <div className="col-md-6">
                            <label className="form-label small">Instructions</label>
                            <input
                              value={activeSurveyDraft.description}
                              onChange={(e) =>
                                setActiveSurveyDraft({
                                  ...activeSurveyDraft,
                                  description: e.target.value,
                                })
                              }
                              className="form-control form-control-sm"
                            />
                          </div>
                        </div>

                        <div className="d-flex flex-column gap-2">
                          <div className="small fw-semibold text-heading">
                            Questions ({activeSurveyDraft.questions.length})
                          </div>
                          {activeSurveyDraft.questions.map((q, idx) => (
                            <div
                              key={q.id}
                              className="p-2 px-3 bg-light border rounded d-flex flex-column gap-2"
                            >
                              <div className="d-flex flex-wrap align-items-center gap-2">
                                <span className="font-monospace small text-muted">Q{idx + 1}</span>
                                <input
                                  value={q.text}
                                  onChange={(e) =>
                                    setActiveSurveyDraft({
                                      ...activeSurveyDraft,
                                      questions: activeSurveyDraft.questions.map((item) =>
                                        item.id === q.id
                                          ? { ...item, text: e.target.value }
                                          : item
                                      ),
                                    })
                                  }
                                  className="form-control form-control-sm flex-grow-1 bg-white"
                                  style={{ minWidth: 170 }}
                                />
                                <select
                                  value={q.type}
                                  onChange={(e) => {
                                    const nextType = e.target.value as GeneratedQuestionType;
                                    setActiveSurveyDraft({
                                      ...activeSurveyDraft,
                                      questions: activeSurveyDraft.questions.map((item) =>
                                        item.id === q.id
                                          ? {
                                              ...item,
                                              type: nextType,
                                              options:
                                                nextType === "multiple_choice" &&
                                                item.options.length === 0
                                                  ? [
                                                      "Very Satisfied",
                                                      "Satisfied",
                                                      "Neutral",
                                                      "Needs Improvement",
                                                    ]
                                                  : nextType === "multiple_choice"
                                                  ? item.options
                                                  : [],
                                            }
                                          : item
                                      ),
                                    });
                                  }}
                                  className="form-select form-select-sm w-auto bg-white"
                                >
                                  <option value="rating_1_to_5">1–5 Rating</option>
                                  <option value="multiple_choice">Multiple Choice</option>
                                  <option value="open_text">Open Text</option>
                                </select>
                                <div className="form-check mb-0">
                                  <input
                                    id={`req-${q.id}`}
                                    type="checkbox"
                                    checked={q.required}
                                    onChange={(e) =>
                                      setActiveSurveyDraft({
                                        ...activeSurveyDraft,
                                        questions: activeSurveyDraft.questions.map((item) =>
                                          item.id === q.id
                                            ? { ...item, required: e.target.checked }
                                            : item
                                        ),
                                      })
                                    }
                                    className="form-check-input"
                                  />
                                  <label htmlFor={`req-${q.id}`} className="form-check-label small">
                                    Req
                                  </label>
                                </div>
                                <button
                                  type="button"
                                  aria-label={`Remove question ${idx + 1}`}
                                  onClick={() =>
                                    setActiveSurveyDraft({
                                      ...activeSurveyDraft,
                                      questions: activeSurveyDraft.questions.filter(
                                        (item) => item.id !== q.id
                                      ),
                                    })
                                  }
                                  className="btn btn-sm btn-outline-danger py-0 px-2"
                                  style={{ height: 28 }}
                                >
                                  <i className="bx bx-trash" aria-hidden="true" />
                                </button>
                              </div>

                              {q.type === "multiple_choice" && (
                                <input
                                  value={q.options.join(", ")}
                                  onChange={(e) =>
                                    setActiveSurveyDraft({
                                      ...activeSurveyDraft,
                                      questions: activeSurveyDraft.questions.map((item) =>
                                        item.id === q.id
                                          ? {
                                              ...item,
                                              options: e.target.value
                                                .split(",")
                                                .map((s) => s.trim())
                                                .filter(Boolean),
                                            }
                                          : item
                                      ),
                                    })
                                  }
                                  placeholder="Comma-separated choices"
                                  className="form-control form-control-sm bg-white"
                                />
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="cs-drawer-footer">
                    {surveySaveMessage && (
                      <span className="small text-success fw-medium me-auto">
                        {surveySaveMessage}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setSurveyBuilderOpen(false)}
                      className="btn btn-sm btn-outline-secondary"
                    >
                      Close
                    </button>
                    {activeSurveyDraft && (
                      <button
                        type="button"
                        onClick={() => void handleSaveSurveyDraft()}
                        className="btn btn-sm btn-primary"
                      >
                        Save Questionnaire
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {inspectedSurveyEvent && (
              <div
                className="cs-drawer-backdrop"
                role="dialog"
                aria-modal="true"
                aria-label={`Survey details for ${inspectedSurveyEvent.title}`}
                onClick={() => setInspectingSurveyEventId(null)}
              >
                <div
                  className="cs-drawer-panel"
                  style={{ maxWidth: "40rem" }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="cs-drawer-header">
                    <div className="min-w-0">
                      <h3 className="h6 fw-semibold mb-0 text-truncate">
                        {inspectedSurveyEvent.title}
                      </h3>
                      <div className="small text-muted">
                        {inspectedSurveyEvent.organization || "Student Organization"} &middot;{" "}
                        {formatEventDateDisplay(inspectedSurveyEvent.event_date)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-close"
                      onClick={() => setInspectingSurveyEventId(null)}
                      aria-label="Close survey details"
                    />
                  </div>

                  <div className="px-4 border-bottom d-flex align-items-center justify-content-between">
                    <div className="cs-tabs" role="tablist">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={surveyDrawerTab === "summary"}
                        onClick={() => setSurveyDrawerTab("summary")}
                        className={`cs-tab-btn${surveyDrawerTab === "summary" ? " active" : ""}`}
                      >
                        Overview &amp; Summary
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={surveyDrawerTab === "responses"}
                        onClick={() => setSurveyDrawerTab("responses")}
                        className={`cs-tab-btn${
                          surveyDrawerTab === "responses" ? " active" : ""
                        }`}
                      >
                        <span>Responses</span>
                        <span className="cs-tab-count">{inspectedResponses.length}</span>
                      </button>
                    </div>
                  </div>

                  <div className="cs-drawer-body d-flex flex-column gap-4 small">
                    {feedbackError && (
                      <div role="alert" className="alert alert-warning py-2 px-3 mb-0">
                        {feedbackError}
                      </div>
                    )}

                    {surveyDrawerTab === "summary" ? (
                      <>
                        <div className="border rounded overflow-hidden">
                          <div className="row g-0">
                            <div className="col-4 p-3 border-end">
                              <div className="text-muted mb-1">Responses</div>
                              <div className="fw-semibold text-heading tabular-nums">
                                {inspectedResponses.length}
                              </div>
                            </div>
                            <div className="col-4 p-3 border-end">
                              <div className="text-muted mb-1">Mean Rating</div>
                              <div className="fw-semibold text-heading tabular-nums">
                                {inspectedReportRow?.meanRating != null
                                  ? `${inspectedReportRow.meanRating.toFixed(1)} / 5`
                                  : "—"}
                              </div>
                            </div>
                            <div className="col-4 p-3">
                              <div className="text-muted mb-1">Survey State</div>
                              <div>
                                {inspectedPublished ? (
                                  <span
                                    className={`cs-status-tag ${
                                      inspectedPublished.isActive
                                        ? "cs-status-approved"
                                        : "cs-status-muted"
                                    }`}
                                  >
                                    {inspectedPublished.isActive ? "Active" : "Closed"}
                                  </span>
                                ) : (
                                  <span className="cs-status-tag cs-status-muted">
                                    Not Created
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>

                        {inspectedPublished ? (
                          <div className="border rounded p-3 bg-light d-flex flex-column gap-2">
                            <div className="d-flex justify-content-between align-items-center gap-2">
                              <span className="fw-semibold text-heading">Public Survey Link</span>
                              <div className="d-flex gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopySurveyLink(
                                      inspectedSurveyEvent.event_id,
                                      inspectedPublished.surveyUrl
                                    )
                                  }
                                  className="btn btn-sm btn-outline-secondary py-0 px-2"
                                  style={{ fontSize: "0.78rem", height: 26 }}
                                >
                                  {copiedSurveyEventId === inspectedSurveyEvent.event_id
                                    ? "Copied"
                                    : "Copy"}
                                </button>
                                <a
                                  href={inspectedPublished.surveyUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="btn btn-sm btn-outline-primary py-0 px-2"
                                  style={{ fontSize: "0.78rem", height: 26, lineHeight: "24px" }}
                                >
                                  Open
                                </a>
                              </div>
                            </div>
                            <div className="font-monospace text-muted text-break" style={{ fontSize: "0.76rem" }}>
                              {inspectedPublished.surveyUrl}
                            </div>
                          </div>
                        ) : (
                          <div className="border rounded p-3 bg-light d-flex flex-wrap justify-content-between align-items-center gap-2">
                            <span className="text-muted">
                              No post-event survey published for this event yet.
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setInspectingSurveyEventId(null);
                                openBuilderForEvent(inspectedSurveyEvent);
                              }}
                              className="btn btn-sm btn-primary"
                            >
                              Create Survey
                            </button>
                          </div>
                        )}

                        <div className="border rounded p-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
                          <div>
                            <div className="fw-semibold text-heading">Email Announcement</div>
                            <div className="text-muted">
                              {inspectedDispatch?.status === "SENT"
                                ? `Dispatched to ${inspectedDispatch.recipient_count} list${
                                    inspectedDispatch.recipient_count === 1 ? "" : "s"
                                  }`
                                : inspectedDispatch?.status === "FAILED"
                                ? inspectedDispatch.error_message || "Email dispatch failed"
                                : "Awaiting survey publication"}
                            </div>
                          </div>
                          <div className="d-flex gap-2">
                            {inspectedDispatch?.email_html_preview && (
                              <button
                                type="button"
                                onClick={() => setPreviewDispatch(inspectedDispatch)}
                                className="btn btn-sm btn-outline-secondary"
                              >
                                Preview Email
                              </button>
                            )}
                            {inspectedDispatch?.status === "FAILED" && (
                              <button
                                type="button"
                                disabled={syndicatingEventId === inspectedSurveyEvent.event_id}
                                onClick={() =>
                                  void handleRetryEmailDispatch(
                                    inspectedSurveyEvent,
                                    inspectedDispatch
                                  )
                                }
                                className="btn btn-sm btn-danger"
                              >
                                Retry
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="d-flex flex-column gap-3">
                          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                            <span className="fw-semibold text-heading">Feedback Summary</span>
                            <button
                              type="button"
                              disabled={analyzingEventId === inspectedSurveyEvent.event_id}
                              onClick={() => void handleAnalyzeEventFeedback(inspectedSurveyEvent)}
                              className="btn btn-sm btn-primary"
                            >
                              {analyzingEventId === inspectedSurveyEvent.event_id
                                ? "Analyzing..."
                                : inspectedAnalysis
                                ? "Refresh Summary"
                                : "Analyze Feedback"}
                            </button>
                          </div>

                          {inspectedAnalysis ? (
                            <div className="border rounded p-3 bg-light d-flex flex-column gap-3">
                              <div className="d-flex justify-content-between align-items-center gap-2">
                                <span className="fw-semibold text-heading">Overall Sentiment</span>
                                <span
                                  className={`cs-status-tag ${
                                    inspectedAnalysis.overallSentiment === "Positive"
                                      ? "cs-status-approved"
                                      : inspectedAnalysis.overallSentiment === "Mixed"
                                      ? "cs-status-revision"
                                      : "cs-status-rejected"
                                  }`}
                                >
                                  {inspectedAnalysis.overallSentiment} ·{" "}
                                  {inspectedAnalysis.sentimentScore}/100
                                </span>
                              </div>
                              <p className="mb-0 text-body">{inspectedAnalysis.executiveSummary}</p>
                              <div className="d-flex flex-column gap-2">
                                <div className="bg-white border rounded p-3">
                                  <div className="fw-semibold text-success mb-1">Key Strengths</div>
                                  <ul className="ps-3 mb-0 text-muted">
                                    {inspectedAnalysis.keyStrengths.map((s, idx) => (
                                      <li key={idx}>{s}</li>
                                    ))}
                                  </ul>
                                </div>
                                <div className="bg-white border rounded p-3">
                                  <div className="fw-semibold text-warning-emphasis mb-1">
                                    Areas for Improvement
                                  </div>
                                  <ul className="ps-3 mb-0 text-muted">
                                    {inspectedAnalysis.areasForImprovement.map((s, idx) => (
                                      <li key={idx}>{s}</li>
                                    ))}
                                  </ul>
                                </div>
                                <div className="bg-white border rounded p-3">
                                  <div className="fw-semibold text-primary mb-1">
                                    Recommendations
                                  </div>
                                  <ul className="ps-3 mb-0 text-muted">
                                    {inspectedAnalysis.actionableRecommendations.map((s, idx) => (
                                      <li key={idx}>{s}</li>
                                    ))}
                                  </ul>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="border rounded p-3 bg-light text-muted">
                              {inspectedResponses.length > 0
                                ? "Click Analyze Feedback to summarize strengths and recommendations from submitted responses."
                                : "No attendee responses submitted yet."}
                            </div>
                          )}
                        </div>
                      </>
                    ) : inspectedResponses.length === 0 ? (
                      <div className="border rounded p-4 text-center text-muted bg-light">
                        No attendee responses have been submitted for this event yet.
                      </div>
                    ) : (
                      <div className="border rounded overflow-hidden">
                        {inspectedResponses.map((r, i) => (
                          <div
                            key={r.id || i}
                            className={`p-3 bg-white d-flex justify-content-between align-items-start gap-3${
                              i > 0 ? " border-top" : ""
                            }`}
                          >
                            <div className="text-body">{r.comment || "No comment left."}</div>
                            <span className="cs-status-tag cs-status-pending tabular-nums flex-shrink-0">
                              {r.rating ?? "—"} / 5
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="cs-drawer-footer">
                    {inspectedPublished && (
                      <button
                        type="button"
                        onClick={() => void handleToggleSurveyActive(inspectedSurveyEvent)}
                        className="btn btn-sm btn-outline-secondary me-auto"
                      >
                        {inspectedPublished.isActive ? "Close Survey" : "Reopen Survey"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setInspectingSurveyEventId(null);
                        openBuilderForEvent(inspectedSurveyEvent);
                      }}
                      className="btn btn-sm btn-outline-primary"
                    >
                      Edit Questionnaire
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectingSurveyEventId(null)}
                      className="btn btn-sm btn-outline-secondary"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {activeNav === "mailing" && (
        <InstitutionalMailingListView
          recipients={mailingRecipients}
          dispatches={emailDispatches}
          emailProvider={emailProvider}
          eventTitleMap={Object.fromEntries(events.map((e) => [e.event_id, e.title]))}
          loading={loading}
          retryingProposalId={syndicatingEventId}
          globalSearch={globalSearch}
          onAddRecipient={async (input) => {
            await addInstitutionalDistributionEmail(input);
            await fetchAllData();
          }}
          onToggleRecipient={async (rec) => {
            await toggleInstitutionalDistributionEmail(rec.id, !rec.is_active);
            await fetchAllData();
          }}
          onDeleteRecipient={async (id) => {
            await removeInstitutionalDistributionEmail(id);
            await fetchAllData();
          }}
          onRefresh={fetchAllData}
          onPreviewDispatch={(d) => setPreviewDispatch(d)}
          onRetryDispatch={async (d) => {
            const foundEv = events.find((e) => e.event_id === d.proposal_id);
            if (foundEv) {
              await handleRetryEmailDispatch(foundEv, d);
            }
          }}
        />
      )}

      {activeNav === "accounts" && (() => {
        const facilitatorsTotal = facilitatorAccounts.filter((a) => a.role_id === 1).length;
        const deptHeadsTotal = facilitatorAccounts.filter((a) => a.role_id === 3).length;
        const coordinatorsTotal = facilitatorAccounts.filter((a) => a.role_id === 2).length;

        return (
        <div className="d-flex flex-column gap-4">
          {acctNotice && (
            <div className="alert alert-success py-2 px-3 small d-flex align-items-center justify-content-between mb-0">
              <span>{acctNotice}</span>
              <button
                type="button"
                className="btn-close btn-sm"
                onClick={() => setAcctNotice("")}
                aria-label="Dismiss"
              />
            </div>
          )}

          <div className="row g-3">
            <div className="col-xl-3 col-sm-6">
              <div className="card metis-stats-card h-100">
                <div className="card-body p-3 d-flex align-items-center gap-3">
                  <div className="metis-stats-icon">
                    <i className="bi bi-people" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="metis-stats-label">Total Users</div>
                    <div className="h3 mb-0 fw-semibold tabular-nums text-heading">
                      {facilitatorAccounts.length}
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="col-xl-3 col-sm-6">
              <div className="card metis-stats-card h-100">
                <div className="card-body p-3 d-flex align-items-center gap-3">
                  <div className="metis-stats-icon">
                    <i className="bi bi-person-badge" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="metis-stats-label">Facilitators</div>
                    <div className="h3 mb-0 fw-semibold tabular-nums text-heading">
                      {facilitatorsTotal}
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="col-xl-3 col-sm-6">
              <div className="card metis-stats-card h-100">
                <div className="card-body p-3 d-flex align-items-center gap-3">
                  <div className="metis-stats-icon">
                    <i className="bi bi-building" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="metis-stats-label">Department Heads</div>
                    <div className="h3 mb-0 fw-semibold tabular-nums text-heading">
                      {deptHeadsTotal}
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="col-xl-3 col-sm-6">
              <div className="card metis-stats-card h-100">
                <div className="card-body p-3 d-flex align-items-center gap-3">
                  <div className="metis-stats-icon">
                    <i className="bi bi-shield-check" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="metis-stats-label">Coordinators</div>
                    <div className="h3 mb-0 fw-semibold tabular-nums text-heading">
                      {coordinatorsTotal}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="row align-items-center g-2">
                <div className="col">
                  <h2 className="h5 card-title mb-0">Users Directory</h2>
                </div>
                <div className="col-auto">
                  <div className="d-flex flex-wrap align-items-center gap-2">
                    <div className="position-relative">
                      <input
                        type="search"
                        value={globalSearch}
                        onChange={(e) => setGlobalSearch(e.target.value)}
                        placeholder="Search users..."
                        className="form-control form-control-sm pe-4"
                        style={{ width: 200 }}
                      />
                      <i className="bi bi-search position-absolute top-50 end-0 translate-middle-y me-2 text-muted small" />
                    </div>

                    <select
                      aria-label="Filter users by role"
                      value={accountRoleFilter}
                      onChange={(e) =>
                        setAccountRoleFilter(e.target.value as "all" | "1" | "2" | "3")
                      }
                      className="form-select form-select-sm"
                      style={{ width: 165 }}
                    >
                      <option value="all">All Roles</option>
                      <option value="1">Activity Facilitator</option>
                      <option value="3">Department Head</option>
                      <option value="2">Admin Coordinator</option>
                    </select>

                    <button
                      type="button"
                      onClick={openCreateAccountDrawer}
                      className="btn btn-sm btn-primary d-inline-flex align-items-center gap-1"
                    >
                      <i className="bi bi-person-plus" aria-hidden="true" />
                      <span>Add User</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="card-body p-0">
              {filteredFacilitators.length === 0 ? (
                <div className="p-5 text-center text-muted">
                  <div className="fw-medium text-heading mb-1">
                    {globalSearch.trim() || accountRoleFilter !== "all"
                      ? "No matching users found"
                      : "No users found in directory"}
                  </div>
                  <div className="small mb-3">
                    {globalSearch.trim() || accountRoleFilter !== "all"
                      ? "Adjust the role filter or search query."
                      : "Add a school-issued facilitator, department head, or coordinator account."}
                  </div>
                  <button
                    type="button"
                    onClick={openCreateAccountDrawer}
                    className="btn btn-sm btn-primary"
                  >
                    Add User
                  </button>
                </div>
              ) : (
                <div className="table-responsive cs-table-dropdown-safe">
                  <table className="table table-hover align-middle mb-0 metis-orders-table">
                    <thead className="table-light">
                      <tr>
                        <th>Name</th>
                        <th>Email</th>
                        <th>Organization</th>
                        <th>Role</th>
                        <th>Status</th>
                        <th>Last Active</th>
                        <th className="text-end" style={{ width: 96 }}>
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredFacilitators.map((acc, idx) => {
                        const isSelf =
                          acc.email.toLowerCase() === currentUser.email.toLowerCase();
                        const isMenuOpen = openAccountMenuId === acc.id;
                        const isNearBottom =
                          filteredFacilitators.length > 2 &&
                          idx >= filteredFacilitators.length - 2;

                        return (
                          <tr key={acc.id}>
                            <td>
                              <div className="d-flex align-items-center">
                                <img
                                  src="/assets/images/avatar-placeholder.svg"
                                  alt={acc.full_name}
                                  width={32}
                                  height={32}
                                  className="rounded-circle me-2 flex-shrink-0"
                                />
                                <div>
                                  <div className="fw-medium text-heading d-flex align-items-center gap-2">
                                    <span>{acc.full_name}</span>
                                    {isSelf && (
                                      <span className="badge rounded-pill bg-secondary">You</span>
                                    )}
                                  </div>
                                  <small className="text-muted font-monospace">ID: {acc.id}</small>
                                </div>
                              </div>
                            </td>
                            <td className="small text-body">
                              <div className="text-truncate" style={{ maxWidth: 190 }} title={acc.email}>
                                {acc.email}
                              </div>
                            </td>
                            <td className="small text-muted">
                              <div
                                className="text-truncate"
                                style={{ maxWidth: 135 }}
                                title={acc.organization}
                              >
                                {acc.organization}
                              </div>
                            </td>
                            <td>
                              <RoleTag roleId={acc.role_id} roleLabel={acc.role} />
                            </td>
                            <td>
                              <span className="badge rounded-pill bg-success">{acc.status}</span>
                            </td>
                            <td className="small text-muted tabular-nums text-nowrap">
                              <div>{acc.last_active}</div>
                              {acc.role_id === 1 && (
                                <small className="text-muted">
                                  {acc.proposalsCount} proposal
                                  {acc.proposalsCount === 1 ? "" : "s"}
                                </small>
                              )}
                            </td>
                            <td className="text-end">
                              <div className="d-inline-block position-relative">
                                <button
                                  type="button"
                                  aria-label={`Actions for ${acc.full_name}`}
                                  aria-expanded={isMenuOpen}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenAccountMenuId(isMenuOpen ? null : acc.id);
                                  }}
                                  className="btn btn-sm btn-outline-secondary"
                                >
                                  <i className="bi bi-three-dots" aria-hidden="true" />
                                </button>

                                {isMenuOpen && (
                                  <div
                                    className={`cs-action-menu${isNearBottom ? " dropup" : ""}`}
                                    role="menu"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <button
                                      type="button"
                                      role="menuitem"
                                      className="cs-action-menu-item"
                                      onClick={() => {
                                        setOpenAccountMenuId(null);
                                        openEditAccountDrawer(acc);
                                      }}
                                    >
                                      <i className="bi bi-pencil" aria-hidden="true" />
                                      <span>Edit User</span>
                                    </button>
                                    <div className="cs-action-menu-divider" />
                                    <button
                                      type="button"
                                      role="menuitem"
                                      disabled={isSelf}
                                      className="cs-action-menu-item text-danger"
                                      onClick={() => {
                                        setOpenAccountMenuId(null);
                                        setAcctDeleteError("");
                                        setDeletingAccount(acc);
                                      }}
                                    >
                                      <i className="bi bi-trash" aria-hidden="true" />
                                      <span>{isSelf ? "Active Session" : "Delete User"}</span>
                                    </button>
                                  </div>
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

          {accountDrawerOpen && (
            <div
              className="cs-drawer-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label={editingAccount ? "Edit Account" : "Add Account"}
              onClick={() => !acctSaving && setAccountDrawerOpen(false)}
            >
              <form
                onSubmit={handleSaveAccount}
                noValidate
                className="cs-drawer-panel"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="cs-drawer-header">
                  <div>
                    <h3 className="h6 fw-semibold mb-0">
                      {editingAccount ? `Edit Account (${editingAccount.id})` : "Add School-Issued Account"}
                    </h3>
                  </div>
                  <button
                    type="button"
                    className="btn-close"
                    disabled={acctSaving}
                    onClick={() => setAccountDrawerOpen(false)}
                    aria-label="Close"
                  />
                </div>

                <div className="cs-drawer-body d-flex flex-column gap-3">
                  <div>
                    <label htmlFor="acct-full-name" className="form-label">
                      Full Name <span className="text-danger">*</span>
                    </label>
                    <input
                      id="acct-full-name"
                      type="text"
                      required
                      value={acctFullName}
                      onChange={(e) => setAcctFullName(e.target.value)}
                      placeholder="e.g., Juan Dela Cruz"
                      className="form-control"
                    />
                  </div>

                  <div>
                    <label htmlFor="acct-email" className="form-label">
                      Institutional Email <span className="text-danger">*</span>
                    </label>
                    <input
                      id="acct-email"
                      type="email"
                      required
                      value={acctEmail}
                      onChange={(e) => setAcctEmail(e.target.value)}
                      placeholder="e.g., facilitator@apc.edu.ph"
                      className="form-control"
                    />
                  </div>

                  <div>
                    <label htmlFor="acct-org" className="form-label">
                      Organization or Office <span className="text-danger">*</span>
                    </label>
                    <input
                      id="acct-org"
                      type="text"
                      required
                      value={acctOrg}
                      onChange={(e) => setAcctOrg(e.target.value)}
                      placeholder="e.g., Computer Science Society / SoCIT"
                      className="form-control"
                    />
                  </div>

                  <div>
                    <label htmlFor="acct-role" className="form-label">
                      Portal Role <span className="text-danger">*</span>
                    </label>
                    <select
                      id="acct-role"
                      value={acctRoleId}
                      onChange={(e) => setAcctRoleId(Number(e.target.value) as ManagedRoleId)}
                      className="form-select"
                    >
                      <option value={1}>Activity Facilitator</option>
                      <option value={3}>Department Head</option>
                      <option value={2}>Admin Coordinator</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="acct-password" className="form-label">
                      {editingAccount ? "Reset Password (Optional)" : "Initial Password"}{" "}
                      {!editingAccount && <span className="text-danger">*</span>}
                    </label>
                    <input
                      id="acct-password"
                      type="password"
                      minLength={6}
                      required={!editingAccount}
                      value={acctPassword}
                      onChange={(e) => setAcctPassword(e.target.value)}
                      placeholder={
                        editingAccount
                          ? "Leave blank to keep existing password"
                          : "Minimum 6 characters"
                      }
                      className="form-control"
                    />
                  </div>

                  {acctFormError && (
                    <div role="alert" className="alert alert-danger py-2 px-3 small mb-0">
                      {acctFormError}
                    </div>
                  )}
                </div>

                <div className="cs-drawer-footer">
                  <button
                    type="button"
                    disabled={acctSaving}
                    onClick={() => setAccountDrawerOpen(false)}
                    className="btn btn-sm btn-outline-secondary"
                  >
                    Cancel
                  </button>
                  <button type="submit" disabled={acctSaving} className="btn btn-sm btn-primary">
                    {acctSaving
                      ? "Saving..."
                      : editingAccount
                      ? "Save Changes"
                      : "Create Account"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {deletingAccount && (
            <div
              className="metis-react-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="Delete Account Confirmation"
              onClick={() => !acctDeleting && setDeletingAccount(null)}
            >
              <div
                className="modal-dialog modal-dialog-centered"
                style={{ maxWidth: 440 }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="modal-content">
                  <div className="modal-header">
                    <h3 className="h6 modal-title fw-semibold mb-0">
                      Delete account for {deletingAccount.full_name}?
                    </h3>
                    <button
                      type="button"
                      className="btn-close"
                      disabled={acctDeleting}
                      onClick={() => setDeletingAccount(null)}
                      aria-label="Close"
                    />
                  </div>
                  <div className="modal-body small d-flex flex-column gap-2">
                    <p className="mb-0 text-body">
                      This permanently removes{" "}
                      <span className="font-monospace fw-medium">{deletingAccount.email}</span> (
                      {deletingAccount.role}) from the school directory and revokes portal sign-in
                      immediately.
                    </p>
                    <p className="mb-0 text-muted">
                      Submitted event proposals linked to {deletingAccount.organization} will remain
                      preserved in the event archive.
                    </p>
                    {acctDeleteError && (
                      <div role="alert" className="alert alert-danger py-2 px-3 mb-0">
                        {acctDeleteError}
                      </div>
                    )}
                  </div>
                  <div className="modal-footer">
                    <button
                      type="button"
                      disabled={acctDeleting}
                      onClick={() => setDeletingAccount(null)}
                      className="btn btn-sm btn-outline-secondary"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={acctDeleting}
                      onClick={() => void handleConfirmDeleteAccount()}
                      className="btn btn-sm btn-danger"
                    >
                      {acctDeleting ? "Deleting..." : "Delete Account"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
        );
      })()}

      {activeNav === "engagement" && (
        <div className="d-flex flex-column gap-4">
          <div className="cs-metric-strip" aria-label="Engagement metrics">
            <div className="cs-metric-cell">
              <div className="cs-metric-label">Total Views / Reach</div>
              <div className="cs-metric-value">
                {(reportsBundle?.kpis.totalViews ?? 0).toLocaleString()}
              </div>
              <div className="cs-metric-sub">Combined reach across events</div>
            </div>
            <div className="cs-metric-cell">
              <div className="cs-metric-label">Answered</div>
              <div className="cs-metric-value text-success">
                {(reportsBundle?.kpis.totalAnswered ?? 0).toLocaleString()}
              </div>
              <div className="cs-metric-sub">Completed evaluations</div>
            </div>
            <div className="cs-metric-cell">
              <div className="cs-metric-label">Unread</div>
              <div className="cs-metric-value text-warning-emphasis">
                {(reportsBundle?.kpis.totalUnread ?? 0).toLocaleString()}
              </div>
              <div className="cs-metric-sub">Pending follow-up</div>
            </div>
            <div className="cs-metric-cell">
              <div className="cs-metric-label">Participation Rate</div>
              <div className="cs-metric-value">
                {reportsBundle?.kpis.overallParticipationRate ?? 0}%
              </div>
              <div className="cs-metric-sub">Response turnout</div>
            </div>
          </div>

          {/* 8/4 ApexCharts Analytics Row */}
          <div className="row g-4">
            <div className="col-lg-8">
              <div className="card h-100">
                <div className="card-header">
                  <h2 className="h5 card-title mb-0">Event Engagement Breakdown</h2>
                </div>
                <div className="card-body">
                  {engagementRows.length === 0 ? (
                    <div className="py-5 text-center text-muted small">
                      No live event engagement records available yet.
                    </div>
                  ) : (
                    <MetisApexChart options={engagementBarOptions} height={290} />
                  )}
                </div>
              </div>
            </div>
            <div className="col-lg-4">
              <div className="card h-100">
                <div className="card-header">
                  <h2 className="h5 card-title mb-0">Response Share</h2>
                </div>
                <div className="card-body">
                  {(reportsBundle?.kpis.totalViews ?? 0) === 0 ? (
                    <div className="py-5 text-center text-muted small">No reach data yet.</div>
                  ) : (
                    <MetisApexChart options={engagementDonutOptions} height={260} />
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="row align-items-center g-2">
                <div className="col">
                  <h2 className="h5 card-title mb-0">Per-Event Engagement Record</h2>
                </div>
                <div className="col-auto">
                  <div className="d-flex flex-wrap align-items-center gap-2">
                    <select
                      aria-label="Filter record by status"
                      value={engagementStatusFilter}
                      onChange={(e) => setEngagementStatusFilter(e.target.value)}
                      className="form-select form-select-sm"
                      style={{ width: 145 }}
                    >
                      <option value="all">All Status</option>
                      <option value="approved">Approved</option>
                      <option value="pending">Pending</option>
                      <option value="revision">Needs Revision</option>
                      <option value="rejected">Rejected</option>
                    </select>

                    <select
                      aria-label="Sort engagement record"
                      value={engagementSortBy}
                      onChange={(e) =>
                        setEngagementSortBy(e.target.value as "date" | "reach" | "rate")
                      }
                      className="form-select form-select-sm"
                      style={{ width: 165 }}
                    >
                      <option value="date">Sort: Most Recent</option>
                      <option value="reach">Sort: Highest Reach</option>
                      <option value="rate">Sort: Response Rate</option>
                    </select>

                    <button
                      type="button"
                      disabled={engagementRows.length === 0}
                      onClick={() => downloadEventReportsCsv(engagementRows)}
                      className="btn btn-sm btn-outline-secondary"
                    >
                      Export CSV
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="card-body p-0">
              {engagementRows.length === 0 ? (
                <div className="p-5 text-center text-muted small">
                  No event records match your filter.
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="table table-hover align-middle mb-0 metis-orders-table">
                    <thead className="table-light">
                      <tr>
                        <th>Event</th>
                        <th>Date</th>
                        <th>Status</th>
                        <th className="text-end">Reach</th>
                        <th className="text-end">Answered</th>
                        <th className="text-end">Unread</th>
                        <th className="text-end">Response Rate</th>
                        <th className="text-end">Rating</th>
                      </tr>
                    </thead>
                    <tbody>
                      {engagementRows.map((row) => {
                        const views = Math.max(
                          row.dispatchedRecipients,
                          row.targetAttendees,
                          row.responsesCount
                        );
                        const isExpanded = expandedRecordEventId === row.eventId;
                        return (
                          <Fragment key={row.eventId}>
                            <tr
                              style={{ cursor: "pointer" }}
                              onClick={() =>
                                setExpandedRecordEventId(isExpanded ? null : row.eventId)
                              }
                            >
                              <td>
                                <div className="fw-medium text-heading">{row.title}</div>
                                <small className="text-muted">{row.organization}</small>
                              </td>
                              <td className="small text-muted text-nowrap tabular-nums">
                                {formatEventDateDisplay(row.eventDate)}
                              </td>
                              <td>
                                <StatusBadge status={row.status} />
                              </td>
                              <td className="text-end tabular-nums small fw-medium text-heading">
                                {views.toLocaleString()}
                              </td>
                              <td className="text-end tabular-nums small text-body">
                                {row.responsesCount.toLocaleString()}
                              </td>
                              <td className="text-end tabular-nums small text-muted">
                                {row.unreadCount.toLocaleString()}
                              </td>
                              <td className="text-end text-nowrap">
                                <div className="d-inline-flex align-items-center gap-2">
                                  <span className="cs-rate-bar" aria-hidden="true">
                                    <span
                                      className="cs-rate-bar-fill d-block"
                                      style={{
                                        width: `${Math.min(100, Math.max(0, row.participationRate))}%`,
                                      }}
                                    />
                                  </span>
                                  <span
                                    className="tabular-nums small fw-medium text-heading"
                                    style={{ minWidth: 34 }}
                                  >
                                    {row.participationRate}%
                                  </span>
                                </div>
                              </td>
                              <td className="text-end tabular-nums small text-body text-nowrap">
                                {row.meanRating !== null ? `${row.meanRating.toFixed(1)} / 5` : "—"}
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr className="cs-row-detail">
                                <td colSpan={8}>
                                  <div className="row g-3 small align-items-center">
                                    <div className="col-md-4">
                                      <span className="text-muted d-block">Venue</span>
                                      <span className="fw-medium text-heading">
                                        {row.venue || "Not specified"}
                                      </span>
                                    </div>
                                    <div className="col-md-3">
                                      <span className="text-muted d-block">Target Capacity</span>
                                      <span className="fw-medium text-heading tabular-nums">
                                        {row.targetAttendees
                                          ? `${row.targetAttendees.toLocaleString()} attendees`
                                          : "Unspecified"}
                                      </span>
                                    </div>
                                    <div className="col-md-3">
                                      <span className="text-muted d-block">Email Lists Reached</span>
                                      <span className="fw-medium text-heading tabular-nums">
                                        {row.dispatchedRecipients.toLocaleString()}
                                      </span>
                                    </div>
                                    <div className="col-md-2 text-md-end">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setInspectingEventId(row.eventId);
                                          setActiveNav("approvals");
                                        }}
                                        className="btn btn-sm btn-outline-primary"
                                      >
                                        Open Record
                                      </button>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Revision Modal */}
      {showRevisionModal && selectedEvent && (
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
                <label htmlFor="admin-rev-notes" className="form-label small text-muted">
                  Enter the feedback or document corrections required before endorsement:
                </label>
                <textarea
                  id="admin-rev-notes"
                  rows={4}
                  value={revisionFeedback}
                  onChange={(e) => setRevisionFeedback(e.target.value)}
                  placeholder="e.g., Attach the Activity Proposal Form with the offline Acting Adviser signature..."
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
                  disabled={!revisionFeedback.trim() || actionLoading}
                  onClick={() => void handleDecision("needs_revision", revisionFeedback)}
                  className="btn btn-primary btn-sm"
                >
                  Send Revision Request
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Preview Dispatched Email Modal */}
      {previewDispatch && (
        <EmailPreviewModal
          dispatch={previewDispatch}
          eventTitle={events.find((e) => e.event_id === previewDispatch.proposal_id)?.title}
          onClose={() => setPreviewDispatch(null)}
          retrying={syndicatingEventId === previewDispatch.proposal_id}
          onRetry={
            previewDispatch.status === "FAILED"
              ? () => {
                  const foundEv = events.find(
                    (e) => e.event_id === previewDispatch.proposal_id
                  );
                  if (foundEv) {
                    setPreviewDispatch(null);
                    void handleRetryEmailDispatch(foundEv, previewDispatch);
                  }
                }
              : undefined
          }
        />
      )}
    </MetisShell>
  );
}
