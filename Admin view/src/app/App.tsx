import { useState, useEffect, useMemo } from "react";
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
  deriveAuditStatus,
  extractDefectItems,
  fetchEventDocuments,
  formatDefectsForRevisionNote,
  generateAiSurvey,
  runBatchProposalTriage,
  type CachedPublishedSurveyMeta,
  type EmailDispatchRecord,
  type EmailProviderStatus,
  type GeneratedQuestionType,
  type GeneratedSurveyResult,
  type InstitutionalRecipientRecord,
  type PreScreenResult,
  type RecipientRole,
  type StoredEventDocumentMeta,
  type SurveyDiagnosticsResult,
  type TriageResult,
} from "../lib/aiClient";
import {
  carriedAttachmentToBlobUrl,
  decodeProposalDescription,
} from "../lib/proposalAttachments";
import {
  addInstitutionalDistributionEmail,
  approveEventProposal,
  buildPublicSurveyUrl,
  fetchAnnouncementsDesc,
  fetchFacilitatorRegistry,
  fetchLiveEmailDispatches,
  fetchLiveEventReports,
  filterFacilitatorRegistry,
  formatEventDateDisplay,
  getEffectivePriorityTier,
  getEventBudgetDeclaration,
  loadInstitutionalMailingList,
  publishInstitutionalAnnouncement,
  rejectEventProposal,
  removeInstitutionalDistributionEmail,
  requestProposalRevision,
  resolveOrRunProposalDocumentCheck,
  saveAndPublishEventSurvey,
  sortProposalsByPriority,
  toggleEventSurveyActiveStatus,
  toggleInstitutionalDistributionEmail,
  triggerApprovedEventEmailPush,
  type AnnouncementItem,
  type EventRecord,
  type EventReportsBundle,
  type FacilitatorAccount,
} from "../lib/portalData";
import { MetisLogin, type MetisLoginCredentials } from "./components/MetisLogin";
import { MetisShell, type MetisNavItem } from "./components/MetisShell";
import { MetisApexChart } from "./components/MetisApexChart";
import { PublicSurveyPage } from "./components/PublicSurveyPage";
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

function getLeadTimeText(dateStr?: string): string {
  if (!dateStr) return "";
  const days = Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86_400_000);
  if (Number.isNaN(days)) return "";
  if (days < 0) return "Past";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "FA";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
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

  // Approvals UC-04 state (Twitch-style Split Review Workspace + RAMS Table View toggle)
  const [reviewFilter, setReviewFilter] = useState<"PENDING" | "ALL">("PENDING");
  const [tierFilter, setTierFilter] = useState<"ALL" | "P1" | "P2" | "P3">("ALL");
  const [approvalsLayout, setApprovalsLayout] = useState<"split" | "table">("split");
  const [queueRailCollapsed, setQueueRailCollapsed] = useState(false);
  const [inspectingEventId, setInspectingEventId] = useState<number | null>(null);
  const [acctSortCol, setAcctSortCol] = useState<"id" | "name" | "org" | "proposals">("name");
  const [acctSortDir, setAcctSortDir] = useState<"asc" | "desc">("asc");
  const [engSortCol, setEngSortCol] = useState<"title" | "views" | "answered" | "unread" | "date">("date");
  const [engSortDir, setEngSortDir] = useState<"asc" | "desc">("desc");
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
  const [actionError, setActionError] = useState("");
  const [showRevisionModal, setShowRevisionModal] = useState(false);
  const [revisionFeedback, setRevisionFeedback] = useState("");

  // Surveys UC-05 + UC-07 + UC-08 state
  const [surveyTargetEventId, setSurveyTargetEventId] = useState<number>(0);
  const [surveyCategory, setSurveyCategory] = useState("Academic Seminar / Workshop");
  const [surveyObjectives, setSurveyObjectives] = useState("");
  const [surveyTargetGroups, setSurveyTargetGroups] = useState<RecipientRole[]>([
    "student",
    "faculty",
  ]);
  const [generatingSurvey, setGeneratingSurvey] = useState(false);
  const [syndicatingEventId, setSyndicatingEventId] = useState<number | null>(null);
  const [surveyNotice, setSurveyNotice] = useState("");
  const [surveyError, setSurveyError] = useState("");
  const [activeSurveyDraft, setActiveSurveyDraft] = useState<GeneratedSurveyResult | null>(null);
  const [savedSurveyDrafts, setSavedSurveyDrafts] = useState<Record<string, GeneratedSurveyResult>>(
    () => aiLocalCache.getSurveyDrafts()
  );
  const [surveySaveMessage, setSurveySaveMessage] = useState("");
  const [expandedFeedbackEventId, setExpandedFeedbackEventId] = useState<number | null>(null);
  const [analyzingEventId, setAnalyzingEventId] = useState<number | null>(null);
  const [feedbackError, setFeedbackError] = useState("");
  const [feedbackAnalysisMap, setFeedbackAnalysisMap] = useState<
    Record<string, SurveyDiagnosticsResult>
  >(() => aiLocalCache.getFeedbackAnalyses());
  const [previewDispatch, setPreviewDispatch] = useState<EmailDispatchRecord | null>(null);
  const [copiedSurveyEventId, setCopiedSurveyEventId] = useState<number | null>(null);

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
        fetchFacilitatorRegistry(),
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

  const selectedEvent = useMemo(() => {
    if (inspectingEventId !== null) {
      return events.find((e) => e.event_id === inspectingEventId) ?? null;
    }
    if (approvalsLayout === "split" && triagedEvents.length > 0) {
      return triagedEvents[0];
    }
    return null;
  }, [events, inspectingEventId, approvalsLayout, triagedEvents]);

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

  // Auto-run document check when inspecting a proposal (UC-04)
  useEffect(() => {
    if (activeNav !== "approvals" || !selectedEvent) {
      setDocCheckState("IDLE");
      return;
    }
    let cancelled = false;
    setDocCheckError("");
    setDocCheckState("PROCESSING");

    void (async () => {
      const [checkRes, docsRes] = await Promise.all([
        resolveOrRunProposalDocumentCheck(
          selectedEvent,
          preScreenMap[String(selectedEvent.event_id)]
        ),
        fetchEventDocuments(selectedEvent.event_id),
      ]);
      if (cancelled) return;

      if (docsRes?.documents) {
        setRemoteDocsMap((prev) => ({ ...prev, [selectedEvent.event_id]: docsRes.documents }));
      }
      if (checkRes.status === "READY") {
        setPreScreenMap((prev) => ({
          ...prev,
          [String(selectedEvent.event_id)]: checkRes.result,
        }));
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

  const toggleAcctSort = (col: "id" | "name" | "org" | "proposals") => {
    if (acctSortCol === col) setAcctSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setAcctSortCol(col);
      setAcctSortDir(col === "proposals" ? "desc" : "asc");
    }
  };

  const filteredFacilitators = useMemo(() => {
    const base = filterFacilitatorRegistry(facilitatorAccounts, globalSearch);
    return [...base].sort((a, b) => {
      let cmp = 0;
      if (acctSortCol === "id") cmp = String(a.id).localeCompare(String(b.id));
      else if (acctSortCol === "name") cmp = a.full_name.localeCompare(b.full_name);
      else if (acctSortCol === "org") cmp = a.organization.localeCompare(b.organization);
      else cmp = a.proposalsCount - b.proposalsCount;
      return acctSortDir === "asc" ? cmp : -cmp;
    });
  }, [facilitatorAccounts, globalSearch, acctSortCol, acctSortDir]);

  const toggleEngSort = (col: "title" | "views" | "answered" | "unread" | "date") => {
    if (engSortCol === col) setEngSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setEngSortCol(col);
      setEngSortDir(col === "title" ? "asc" : "desc");
    }
  };

  const engagementRows = useMemo(() => {
    const rows = reportsBundle?.rows || [];
    const q = globalSearch.trim().toLowerCase();
    const filtered = !q
      ? rows
      : rows.filter(
          (r) =>
            r.title.toLowerCase().includes(q) ||
            r.organization.toLowerCase().includes(q) ||
            r.status.toLowerCase().includes(q)
        );
    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (engSortCol === "title") cmp = a.title.localeCompare(b.title);
      else if (engSortCol === "views") {
        const va = Math.max(a.dispatchedRecipients, a.targetAttendees, a.responsesCount);
        const vb = Math.max(b.dispatchedRecipients, b.targetAttendees, b.responsesCount);
        cmp = va - vb;
      } else if (engSortCol === "answered") cmp = a.responsesCount - b.responsesCount;
      else if (engSortCol === "unread") cmp = a.unreadCount - b.unreadCount;
      else cmp = (new Date(a.eventDate || 0).getTime() || 0) - (new Date(b.eventDate || 0).getTime() || 0);
      return engSortDir === "asc" ? cmp : -cmp;
    });
  }, [reportsBundle, globalSearch, engSortCol, engSortDir]);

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
      colors: ["#1b3b6f", "#15803d"],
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
      colors: ["#15803d", "#1b3b6f", "#b45309", "#b91c1c"],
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
      id: "surveys",
      label: "Surveys",
      icon: "bi-ui-checks",
      section: "Governance & Analytics",
    },
    {
      id: "mailing",
      label: "Mailing List",
      icon: "bi-envelope-at",
      badge: activeAliasesCount || undefined,
      badgeVariant: "secondary",
    },
    { id: "accounts", label: "Account Management", icon: "bi-people" },
    { id: "engagement", label: "Engagement Analytics", icon: "bi-graph-up" },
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
      subtitle: "Questionnaires, public survey links, email dispatch, and response summaries",
    },
    mailing: {
      title: "Institutional Mailing List",
      subtitle: "Campus group email aliases and RA 10173 BCC dispatch log",
    },
    accounts: {
      title: "Account Management",
      subtitle: "School-issued organization facilitator directory",
    },
    engagement: {
      title: "Engagement Analytics",
      subtitle: "Email reach, evaluation responses, and turnout metrics",
    },
  };

  const searchEnabled =
    activeNav === "approvals" ||
    activeNav === "mailing" ||
    activeNav === "accounts" ||
    activeNav === "engagement";

  const searchPlaceholderMap: Partial<Record<AdminNav, string>> = {
    approvals: "Filter proposals",
    mailing: "Filter mailing lists",
    accounts: "Filter facilitators",
    engagement: "Filter events",
  };

  const selectedDecoded = selectedEvent
    ? decodeProposalDescription(selectedEvent.description)
    : null;
  const selectedTriage = selectedEvent
    ? getEffectivePriorityTier(selectedEvent, triageMap)
    : null;
  const selectedPreScreen = selectedEvent
    ? preScreenMap[String(selectedEvent.event_id)] ||
      selectedEvent.ai_prescreen_result ||
      selectedDecoded?.preScreen ||
      null
    : null;
  const selectedAuditStatus = selectedPreScreen ? deriveAuditStatus(selectedPreScreen) : null;
  const selectedDefects = selectedPreScreen ? extractDefectItems(selectedPreScreen) : [];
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
      headerStats={[
        {
          label: "Pending",
          value: pendingReviewEvents.length,
          tone: "primary",
          onClick: () => {
            setReviewFilter("PENDING");
            setTierFilter("ALL");
            setActiveNav("approvals");
          },
          title: "Open pending approval queue",
        },
        {
          label: "P1 Urgent",
          value: p1UrgentCount,
          tone: p1UrgentCount > 0 ? "danger" : "default",
          onClick: () => {
            setReviewFilter("PENDING");
            setTierFilter("P1");
            setActiveNav("approvals");
          },
          title: "Filter P1 urgent proposals",
        },
        {
          label: "Approved",
          value: approvedEvents.length,
          tone: "success",
          onClick: () => {
            setReviewFilter("ALL");
            setTierFilter("ALL");
            setActiveNav("approvals");
          },
          title: "View all proposals",
        },
        {
          label: "Lists",
          value: activeAliasesCount,
          tone: "default",
          onClick: () => setActiveNav("mailing"),
          title: "Manage institutional mailing lists",
        },
      ]}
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
            >
              <i className="bi bi-clipboard-check me-1" aria-hidden="true" />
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

      {/* ── TAB 1: HOME (RAMS STATUS BANNER + CLICKABLE METRIC STRIP + APEXCHARTS + UC-06) ── */}
      {activeNav === "home" && (
        <div className="d-flex flex-column gap-3">
          {/* RAMS-Style Contextual Status Banner */}
          <div
            className={`cs-status-banner ${
              p1UrgentCount > 0 ? "cs-status-banner-warning" : "cs-status-banner-navy"
            }`}
            role="status"
          >
            <div className="d-flex align-items-center gap-2">
              <i
                className={`bx ${
                  p1UrgentCount > 0 ? "bx-time-five" : "bx-check-shield"
                } fs-5 flex-shrink-0`}
                aria-hidden="true"
              />
              <span>
                AY 2026–2027, Term 2 ·{" "}
                <strong>{pendingReviewEvents.length}</strong> proposal
                {pendingReviewEvents.length === 1 ? "" : "s"} awaiting SAO clearance
                {p1UrgentCount > 0 ? ` (${p1UrgentCount} P1 urgent within 96h)` : ""}.
              </span>
            </div>
            <div className="d-flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveNav("approvals")}
                className={`btn btn-sm ${
                  p1UrgentCount > 0 ? "btn-dark" : "btn-light text-dark fw-semibold"
                }`}
              >
                Open Pending Queue
              </button>
              <button
                type="button"
                onClick={() => setActiveNav("surveys")}
                className={`btn btn-sm ${
                  p1UrgentCount > 0 ? "btn-outline-dark" : "btn-outline-light"
                }`}
              >
                Manage Surveys
              </button>
            </div>
          </div>

          {/* Twitch-Style Clickable 4-Cell Summary Strip */}
          <div className="cs-metric-strip" aria-label="Coordinator operational counters">
            <button
              type="button"
              className="cs-metric-cell"
              onClick={() => {
                setReviewFilter("PENDING");
                setTierFilter("ALL");
                setActiveNav("approvals");
              }}
            >
              <div className="cs-metric-label">Pending Review</div>
              <div className="cs-metric-value text-primary">{pendingReviewEvents.length}</div>
              <div className="cs-metric-sub">Open split review queue &rarr;</div>
            </button>
            <button
              type="button"
              className="cs-metric-cell"
              onClick={() => {
                setReviewFilter("PENDING");
                setTierFilter("P1");
                setActiveNav("approvals");
              }}
            >
              <div className="cs-metric-label">P1 Urgent (&le;96h)</div>
              <div className="cs-metric-value text-danger">{p1UrgentCount}</div>
              <div className="cs-metric-sub">Priority lead time</div>
            </button>
            <button
              type="button"
              className="cs-metric-cell"
              onClick={() => {
                setReviewFilter("ALL");
                setTierFilter("ALL");
                setActiveNav("approvals");
              }}
            >
              <div className="cs-metric-label">Approved Events</div>
              <div className="cs-metric-value text-success">{approvedEvents.length}</div>
              <div className="cs-metric-sub">RA 8792 SHA-256 sealed</div>
            </button>
            <button
              type="button"
              className="cs-metric-cell"
              onClick={() => setActiveNav("accounts")}
            >
              <div className="cs-metric-label">Facilitators</div>
              <div className="cs-metric-value">{facilitatorAccounts.length}</div>
              <div className="cs-metric-sub">School-issued accounts</div>
            </button>
          </div>

          {/* 8/4 Metis Overview Row: ApexCharts Engagement Overview + Announcements Activity Feed */}
          <div className="row g-4">
            <div className="col-lg-8">
              <div className="card h-100">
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
              <div className="card card-fill-row h-100">
                <div className="card-header d-flex justify-content-between align-items-center">
                  <h2 className="h5 card-title mb-0">Active Announcements</h2>
                  <span className="badge bg-light text-secondary border">
                    {announcements.length}
                  </span>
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

          {/* 6/6 Metis Row: Broadcast Announcement Composer + Status Distribution Donut */}
          <div className="row g-4">
            <div className="col-lg-7">
              <div className="card h-100">
                <div className="card-header">
                  <h2 className="h5 card-title mb-0">Broadcast Facilitator Announcement</h2>
                </div>
                <div className="card-body">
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
              </div>
            </div>

            <div className="col-lg-5">
              <div className="card h-100">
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

      {/* ── TAB 2: PENDING APPROVALS (TWITCH SPLIT REVIEW WORKSPACE + RAMS TABLE TOGGLE) ── */}
      {activeNav === "approvals" && (
        <div className="d-flex flex-column gap-3">
          {/* Compact Workspace Toolbar */}
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
            <div className="d-flex flex-wrap align-items-center gap-2">
              <div className="btn-group btn-group-sm" role="group" aria-label="Proposal status filter">
                <button
                  type="button"
                  onClick={() => setReviewFilter("PENDING")}
                  className={`btn ${
                    reviewFilter === "PENDING" ? "btn-primary" : "btn-outline-secondary bg-white"
                  }`}
                >
                  Pending ({pendingReviewEvents.length})
                </button>
                <button
                  type="button"
                  onClick={() => setReviewFilter("ALL")}
                  className={`btn ${
                    reviewFilter === "ALL" ? "btn-primary" : "btn-outline-secondary bg-white"
                  }`}
                >
                  All ({events.length})
                </button>
              </div>

              <div className="btn-group btn-group-sm" role="group" aria-label="Priority tier">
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
                  onClick={() => setApprovalsLayout("split")}
                  className={`btn ${
                    approvalsLayout === "split" ? "btn-primary" : "btn-outline-secondary bg-white"
                  }`}
                  title="Docked Split Review Workspace"
                >
                  <i className="bx bx-columns me-1" aria-hidden="true" />
                  Split View
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setApprovalsLayout("table");
                    setInspectingEventId(null);
                  }}
                  className={`btn ${
                    approvalsLayout === "table" ? "btn-primary" : "btn-outline-secondary bg-white"
                  }`}
                  title="Full-Width Queue Table"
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

          {approvalsLayout === "table" && !inspectingEventId ? (
            <div className="card">
              <div className="card-body p-0">
                {loading && events.length === 0 ? (
                  <div className="p-5 text-center text-muted small">Loading proposals...</div>
                ) : triagedEvents.length === 0 ? (
                  <div className="p-5 text-center text-muted">
                    <i className="bx bx-inbox fs-2 d-block mb-2 opacity-50" />
                    <div className="fw-medium text-heading">Queue is empty</div>
                    <div className="small">No proposals match the current filter.</div>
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
                        {triagedEvents.map((item) => {
                          const triage = getEffectivePriorityTier(item, triageMap);
                          const routing = getEventBudgetDeclaration(item);
                          return (
                            <tr
                              key={item.event_id}
                              style={{ cursor: "pointer" }}
                              onClick={() => {
                                setInspectingEventId(item.event_id);
                                setApprovalsLayout("split");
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
                                  <span className="text-muted">
                                    ({getLeadTimeText(item.event_date)})
                                  </span>
                                </div>
                                <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                                  {item.venue || "No venue"}
                                  {item.proposed_attendees
                                    ? ` · ${item.proposed_attendees} attendees`
                                    : ""}
                                </div>
                              </td>
                              <td>
                                <span className="badge bg-label-secondary">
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
                              <td className="text-end pe-3">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setInspectingEventId(item.event_id);
                                    setApprovalsLayout("split");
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
            <div
              className={`cs-split-workspace${queueRailCollapsed ? " queue-collapsed" : ""}`}
            >
              {/* Left Docked Queue Rail (Twitch Stream Manager Activity Feed style) */}
              {!queueRailCollapsed && (
                <section className="cs-split-rail" aria-label="Proposal priority queue">
                  <div className="cs-split-rail-header">
                    <div className="d-flex align-items-center justify-content-between gap-2">
                      <span className="fw-semibold small text-heading">
                        Proposal Queue ({triagedEvents.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setQueueRailCollapsed(true)}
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
                      <div className="p-4 text-center text-muted small">Loading queue...</div>
                    ) : triagedEvents.length === 0 ? (
                      <div className="p-4 text-center text-muted small">
                        No proposals match the current filter.
                      </div>
                    ) : (
                      triagedEvents.map((item) => {
                        const triage = getEffectivePriorityTier(item, triageMap);
                        const isActive = selectedEvent?.event_id === item.event_id;
                        return (
                          <button
                            key={item.event_id}
                            type="button"
                            className={`cs-queue-item${isActive ? " active" : ""}`}
                            onClick={() => {
                              setInspectingEventId(item.event_id);
                              setActionError("");
                            }}
                          >
                            <div className="d-flex align-items-center justify-content-between gap-2 w-100">
                              <PriorityBadge
                                tier={triage.priorityTier}
                                complexity={triage.complexityScore}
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
                              <span className="text-truncate">
                                {item.organization || "Student Org"}
                              </span>
                              <span className="tabular-nums flex-shrink-0">
                                {getLeadTimeText(item.event_date) ||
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

              {/* Right Docked Inspection Pane */}
              <section className="cs-split-detail" aria-label="Proposal inspection pane">
                {!selectedEvent ? (
                  <div className="p-5 text-center text-muted my-auto">
                    <i className="bx bx-task fs-1 d-block mb-2 opacity-50" />
                    <div className="fw-semibold text-heading">No proposal selected</div>
                    <div className="small">
                      Select an event proposal from the queue rail to inspect its forms and issue a
                      clearance decision.
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="cs-split-detail-header">
                      <div className="d-flex align-items-center gap-2 min-w-0">
                        {queueRailCollapsed && (
                          <button
                            type="button"
                            onClick={() => setQueueRailCollapsed(false)}
                            className="btn btn-sm btn-outline-secondary d-none d-lg-inline-flex align-items-center gap-1"
                            title="Show queue rail"
                          >
                            <i className="bx bx-arrow-from-left" aria-hidden="true" />
                            <span>Queue</span>
                          </button>
                        )}
                        <span className="font-monospace small text-muted">
                          #{selectedEvent.event_id}
                        </span>
                        <h2 className="h6 mb-0 fw-bold text-heading text-truncate">
                          {selectedEvent.title}
                        </h2>
                      </div>
                      <div className="d-flex flex-wrap align-items-center gap-1">
                        <StatusBadge status={selectedEvent.status} />
                        {selectedTriage && (
                          <PriorityBadge
                            tier={selectedTriage.priorityTier}
                            complexity={selectedTriage.complexityScore}
                          />
                        )}
                        <span className="badge bg-label-secondary">
                          {selectedRouting === "with_budget" ? "With-Budget" : "No-Budget"}
                        </span>
                      </div>
                    </div>

                    <div className="cs-split-detail-body">
                      {/* Organization & Priority Rationale */}
                      <div>
                        <div className="small text-muted mb-2">
                          Organization:{" "}
                          <strong className="text-heading">
                            {selectedEvent.organization || "Student Organization"}
                          </strong>
                        </div>
                        {selectedTriage && (
                          <div className="p-2 px-3 rounded bg-light border small d-flex flex-column gap-1">
                            <div>
                              <strong className="text-heading">Priority Queue Rationale:</strong>{" "}
                              {selectedTriage.rationale}
                            </div>
                            {selectedTriage.riskFlags.length > 0 && (
                              <div className="d-flex flex-wrap gap-1 mt-1">
                                {selectedTriage.riskFlags.map((flag, i) => (
                                  <span key={i} className="badge bg-label-danger">
                                    {flag}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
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

                      {/* Document Verification & Executive Summary */}
                      <div className="card">
                        <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
                          <h3 className="h6 card-title mb-0 fw-semibold">
                            Document Verification &amp; Executive Summary
                          </h3>
                          {docCheckState === "PROCESSING" ? (
                            <span className="badge bg-primary">
                              <span className="spinner-border spinner-border-sm me-1" />{" "}
                              Verifying...
                            </span>
                          ) : selectedAuditStatus === "COMPLETE" ? (
                            <span className="badge bg-success">Complete &amp; Verified</span>
                          ) : selectedAuditStatus === "DEFECTIVE" ? (
                            <span className="badge bg-danger">Defects Found</span>
                          ) : null}
                        </div>

                        <div className="card-body d-flex flex-column gap-3 small">
                          {(selectedCarriedFiles.length > 0 ||
                            selectedRemoteDocs.length > 0 ||
                            selectedEvent.document_path) && (
                            <div>
                              <div className="fw-semibold text-muted mb-2">Submitted Documents</div>
                              <div className="list-group">
                                {selectedCarriedFiles.map((att, idx) => (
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
                                {selectedCarriedFiles.length === 0 &&
                                  selectedRemoteDocs.map((doc) => (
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

                          {docCheckState === "NO_DOCUMENTS" && !selectedPreScreen && (
                            <div className="alert alert-warning mb-0">
                              <div className="fw-semibold">
                                <i className="bi bi-exclamation-triangle me-2" />
                                No proposal documents were attached to this submission.
                              </div>
                              <div className="mt-1">
                                Request revisions from the facilitator to attach the signed
                                Activity Proposal Form and required waivers.
                              </div>
                            </div>
                          )}

                          {docCheckState === "ERROR" && docCheckError && (
                            <div role="alert" className="alert alert-danger mb-0">
                              {docCheckError}
                            </div>
                          )}

                          {docCheckState === "PROCESSING" && !selectedPreScreen && (
                            <div className="d-flex align-items-center gap-2 text-muted p-3 bg-light rounded border">
                              <span className="spinner-border spinner-border-sm text-primary" />
                              <span>
                                Verifying attached clearance forms, offline adviser signature, and
                                metadata...
                              </span>
                            </div>
                          )}

                          {selectedPreScreen && (
                            <div className="d-flex flex-column gap-3">
                              {selectedPreScreen.eventSummary && (
                                <div className="bg-light border rounded p-3">
                                  <div className="fw-semibold mb-1">
                                    {selectedPreScreen.eventSummary.headline}
                                  </div>
                                  <p className="text-muted mb-2">
                                    {selectedPreScreen.eventSummary.overview}
                                  </p>
                                  {selectedPreScreen.eventSummary.keyHighlights?.length > 0 && (
                                    <ul className="ps-3 mb-0 text-muted">
                                      {selectedPreScreen.eventSummary.keyHighlights.map((pt, i) => (
                                        <li key={i}>{pt}</li>
                                      ))}
                                    </ul>
                                  )}
                                </div>
                              )}

                              <div
                                className={`alert ${
                                  selectedAuditStatus === "COMPLETE"
                                    ? "alert-success"
                                    : "alert-danger"
                                } mb-0`}
                              >
                                <div className="d-flex flex-wrap justify-content-between gap-2 fw-semibold mb-1">
                                  <span>
                                    {selectedAuditStatus === "COMPLETE"
                                      ? "Complete & Verified — Ready for Approval"
                                      : "Defective Submission — Missing Items or Discrepancies"}
                                  </span>
                                  <span className="font-monospace">
                                    Score: {selectedPreScreen.completenessScore}/100
                                  </span>
                                </div>
                                <div>
                                  {selectedPreScreen.verdictMessage ||
                                    selectedPreScreen.reviewerSummary}
                                </div>
                              </div>

                              {selectedDefects.length > 0 && (
                                <div className="d-flex flex-column gap-2">
                                  <ul className="list-group">
                                    {selectedDefects.map((d, idx) => (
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
                                  {normalizedStatus(selectedEvent.status) === "pending" && (
                                    <div>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setRevisionFeedback(
                                            formatDefectsForRevisionNote(selectedPreScreen)
                                          );
                                          setShowRevisionModal(true);
                                        }}
                                        className="btn btn-sm btn-outline-warning text-dark"
                                      >
                                        Pre-fill Revision Notes &amp; Request Revision
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}

                              <div className="border rounded p-3 bg-light">
                                <div className="d-flex justify-content-between align-items-center gap-2 mb-1">
                                  <span className="fw-semibold">
                                    <i className="bi bi-pen me-1 text-primary" /> Signature
                                    Verification
                                  </span>
                                  <span
                                    className={`badge ${
                                      selectedPreScreen.signatureCheck.signaturesDetected &&
                                      selectedPreScreen.signatureCheck.missingSignatureLines
                                        .length === 0
                                        ? "bg-success"
                                        : "bg-danger"
                                    }`}
                                  >
                                    {selectedPreScreen.signatureCheck.signaturesDetected
                                      ? selectedPreScreen.signatureCheck.missingSignatureLines
                                          .length > 0
                                        ? "Partially Signed"
                                        : "Signatures Detected"
                                      : "No Signatures Detected"}
                                  </span>
                                </div>
                                {selectedPreScreen.signatureCheck.visualNotes && (
                                  <div className="text-muted">
                                    {selectedPreScreen.signatureCheck.visualNotes}
                                  </div>
                                )}
                              </div>

                              {selectedPreScreen.checklistEvaluation.length > 0 && (
                                <div className="row g-2">
                                  {selectedPreScreen.checklistEvaluation.map((row, idx) => (
                                    <div className="col-md-6" key={idx}>
                                      <div className="border rounded p-3 bg-white h-100">
                                        <div className="d-flex justify-content-between align-items-center gap-2 mb-1">
                                          <span className="fw-medium">{row.requirement}</span>
                                          <span
                                            className={`badge ${
                                              row.met ? "bg-success" : "bg-danger"
                                            }`}
                                          >
                                            {row.met ? "Met" : "Missing"}
                                          </span>
                                        </div>
                                        <div
                                          className="text-muted"
                                          style={{ fontSize: "0.75rem" }}
                                        >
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
                            <div className="card-body small">
                              {selectedDecoded?.cleanDescription || "No description provided."}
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
                                {selectedEvent.external_registration_link ||
                                  selectedEvent.registration_link ||
                                  "No external link provided"}
                              </span>
                              {(selectedEvent.external_registration_link ||
                                selectedEvent.registration_link) && (
                                <a
                                  href={
                                    selectedEvent.external_registration_link ||
                                    selectedEvent.registration_link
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

                      {/* Approved Clearance Seal + Email Syndication Status */}
                      {(normalizedStatus(selectedEvent.status) === "approved" ||
                        normalizedStatus(selectedEvent.status) === "completed") && (
                        <div className="d-flex flex-column gap-3">
                          <div className="alert alert-success d-flex flex-column gap-2 mb-0 small">
                            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                              <span className="fw-semibold">
                                <i className="bi bi-shield-check me-1" /> Tamper-Evident
                                Institutional Clearance Seal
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
                              void handleRetryEmailDispatch(
                                selectedEvent,
                                getEventDispatch(selectedEvent)
                              )
                            }
                            onOpenSurveyTab={() => {
                              setSurveyTargetEventId(selectedEvent.event_id);
                              setSurveyObjectives(
                                decodeProposalDescription(selectedEvent.description)
                                  .cleanDescription
                              );
                              setActiveSurveyDraft(
                                selectedEvent.ai_survey_draft ||
                                  savedSurveyDrafts[String(selectedEvent.event_id)] ||
                                  null
                              );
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
                    </div>

                    {/* Docked Sticky Human Decision Bar */}
                    {normalizedStatus(selectedEvent.status) === "pending" && (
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
                            if (
                              selectedPreScreen &&
                              selectedAuditStatus === "DEFECTIVE" &&
                              !revisionFeedback.trim()
                            ) {
                              setRevisionFeedback(formatDefectsForRevisionNote(selectedPreScreen));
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
                          Approve &amp; Sign (SHA-256)
                        </button>
                      </div>
                    )}
                  </>
                )}
              </section>
            </div>
          )}
        </div>
      )}

      {/* ── TAB 3: SURVEYS & POST-EVENT DIAGNOSTICS (UC-05, UC-07, UC-08) ── */}
      {activeNav === "surveys" && (
        <div className="d-flex flex-column gap-4">
          {/* Section A: Survey Builder & Auto-Push */}
          <div className="card">
            <div className="card-header">
              <h2 className="h5 card-title mb-0">
                <i className="bi bi-ui-checks me-2 text-primary" aria-hidden="true" />
                Survey Builder &amp; Institutional Email Push
              </h2>
            </div>

            <div className="card-body d-flex flex-column gap-3">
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
                    className="form-select"
                  >
                    {events.filter((e) => normalizedStatus(e.status) !== "rejected").length ===
                    0 ? (
                      <option value="">No eligible events</option>
                    ) : (
                      events
                        .filter((e) => normalizedStatus(e.status) !== "rejected")
                        .map((ev) => (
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
                    className="form-select"
                  >
                    <option value="Academic Seminar / Workshop">Academic Seminar / Workshop</option>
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
                    placeholder="Optional objectives or areas to evaluate..."
                    className="form-control"
                  />
                </div>
              </div>

              {/* Target Distribution Audiences */}
              <div className="p-3 bg-light border rounded d-flex flex-wrap align-items-center justify-content-between gap-3 small">
                <div>
                  <div className="fw-semibold">Target Distribution Audiences</div>
                  <div className="text-muted">
                    Approved events automatically BCC-dispatch to active matching mailing aliases.
                  </div>
                </div>
                <div className="d-flex flex-wrap align-items-center gap-2">
                  {(["student", "faculty", "staff", "all_campus"] as const).map((role) => {
                    const checked = surveyTargetGroups.includes(role);
                    const count = mailingRecipients.filter(
                      (r) => r.is_active && r.role === role
                    ).length;
                    return (
                      <label
                        key={role}
                        className={`btn btn-sm ${
                          checked ? "btn-primary" : "btn-outline-secondary bg-white"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSurveyTargetGroups((prev) => {
                              if (e.target.checked) return Array.from(new Set([...prev, role]));
                              const next = prev.filter((item) => item !== role);
                              return next.length > 0 ? next : prev;
                            })
                          }
                          className="form-check-input me-1"
                        />
                        {formatRoleLabel(role)} ({count})
                      </label>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setActiveNav("mailing")}
                    className="btn btn-sm btn-link text-decoration-none"
                  >
                    Manage Mailing List
                  </button>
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
                      Generating Survey...
                    </>
                  ) : (
                    <>
                      <i className="bi bi-send me-1" aria-hidden="true" />
                      Generate Survey &amp; Auto-Push Email
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveSurveyDraft((prev) => ({
                      surveyTitle: prev?.surveyTitle || "Post-Event Evaluation Survey",
                      description:
                        prev?.description ||
                        "Please share your feedback to help improve future campus events.",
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
                  <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Add Custom Question
                </button>
              </div>

              {surveyNotice && <div className="alert alert-info mb-0 small">{surveyNotice}</div>}
              {surveyError && (
                <div role="alert" className="alert alert-danger mb-0 small">
                  {surveyError}
                </div>
              )}

              {/* Live Email Syndication Status Card */}
              {(() => {
                const targetEv =
                  events.find((e) => e.event_id === surveyTargetEventId) ??
                  approvedEvents[0] ??
                  null;
                if (!targetEv) return null;
                const isApproved =
                  normalizedStatus(targetEv.status) === "approved" ||
                  normalizedStatus(targetEv.status) === "completed";
                if (!isApproved) return null;
                return (
                  <EmailSyndicationStatusCard
                    dispatch={getEventDispatch(targetEv)}
                    surveyUrl={getEventPublishedSurvey(targetEv)?.surveyUrl}
                    isSending={syndicatingEventId === targetEv.event_id}
                    onPreview={(d) => setPreviewDispatch(d)}
                    onRetry={() =>
                      void handleRetryEmailDispatch(targetEv, getEventDispatch(targetEv))
                    }
                  />
                );
              })()}

              {/* Editable Survey Questionnaire */}
              {activeSurveyDraft && (
                <div className="p-3 bg-light border rounded d-flex flex-column gap-3">
                  <div className="row g-3">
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
                      <label className="form-label small">Respondent Instructions</label>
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
                    <div className="small fw-semibold text-muted">
                      Questions ({activeSurveyDraft.questions.length})
                    </div>
                    {activeSurveyDraft.questions.map((q, idx) => (
                      <div key={q.id} className="p-2 px-3 bg-white border rounded d-flex flex-column gap-2">
                        <div className="d-flex flex-wrap align-items-center gap-2">
                          <span className="font-monospace small text-muted">Q{idx + 1}</span>
                          <input
                            value={q.text}
                            onChange={(e) =>
                              setActiveSurveyDraft({
                                ...activeSurveyDraft,
                                questions: activeSurveyDraft.questions.map((item) =>
                                  item.id === q.id ? { ...item, text: e.target.value } : item
                                ),
                              })
                            }
                            className="form-control form-control-sm flex-grow-1"
                            style={{ minWidth: 180 }}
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
                            className="form-select form-select-sm w-auto"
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
                              Required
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
                            className="btn btn-sm btn-outline-danger"
                          >
                            <i className="bi bi-trash" />
                          </button>
                        </div>

                        {q.type === "multiple_choice" && (
                          <div>
                            <label className="form-label mb-1 text-muted" style={{ fontSize: "0.75rem" }}>
                              Options (comma-separated)
                            </label>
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
                              className="form-control form-control-sm"
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pt-2 border-top">
                    <span className="small text-success fw-medium">{surveySaveMessage}</span>
                    <button
                      type="button"
                      onClick={() => void handleSaveSurveyDraft()}
                      className="btn btn-success btn-sm ms-auto"
                    >
                      <i className="bi bi-save me-1" /> Save Survey Questionnaire
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Section B: Approved Event Surveys & Live Feedback Diagnostics */}
          <div className="d-flex flex-column gap-3">
            <div className="d-flex justify-content-between align-items-center">
              <h2 className="h5 mb-0">Event Surveys &amp; Feedback Diagnostics</h2>
              <span className="small text-muted">
                {approvedEvents.length} approved event{approvedEvents.length === 1 ? "" : "s"}
              </span>
            </div>

            {feedbackError && (
              <div role="alert" className="alert alert-warning mb-0 small">
                {feedbackError}
              </div>
            )}

            {approvedEvents.length === 0 ? (
              <div className="card">
                <div className="card-body py-5 text-center text-muted small">
                  Approve an event proposal to publish surveys and analyze attendee feedback.
                </div>
              </div>
            ) : (
              approvedEvents.map((ev) => {
                const reportRow = reportsBundle?.rows.find((r) => r.eventId === ev.event_id);
                const responses = reportRow?.responses || [];
                const avgRating =
                  reportRow?.meanRating != null ? reportRow.meanRating.toFixed(1) : "–";
                const analysis =
                  ev.ai_feedback_analysis || feedbackAnalysisMap[String(ev.event_id)];
                const evDispatch = getEventDispatch(ev);
                const evPublished = getEventPublishedSurvey(ev);
                const isExpanded = expandedFeedbackEventId === ev.event_id;
                const isAnalyzing = analyzingEventId === ev.event_id;

                return (
                  <div key={ev.event_id} className="card">
                    <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
                      <div>
                        <div className="d-flex flex-wrap align-items-center gap-2">
                          <h3 className="h6 card-title mb-0 fw-semibold">{ev.title}</h3>
                          {evPublished && (
                            <span
                              className={`badge ${
                                evPublished.isActive ? "bg-success" : "bg-secondary"
                              }`}
                            >
                              {evPublished.isActive ? "Survey Active" : "Survey Closed"}
                            </span>
                          )}
                        </div>
                        <small className="text-muted">
                          {ev.organization || "Student Organization"} &middot;{" "}
                          {formatEventDateDisplay(ev.event_date)}
                        </small>
                      </div>

                      <div className="d-flex flex-wrap gap-2">
                        {evPublished && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopySurveyLink(ev.event_id, evPublished.surveyUrl)
                              }
                              className="btn btn-sm btn-outline-secondary"
                            >
                              <i className="bi bi-clipboard me-1" />
                              {copiedSurveyEventId === ev.event_id ? "Copied" : "Copy Link"}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleSurveyActive(ev)}
                              className="btn btn-sm btn-outline-secondary"
                            >
                              {evPublished.isActive ? "Close Survey" : "Activate Survey"}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedFeedbackEventId(isExpanded ? null : ev.event_id)
                          }
                          className="btn btn-sm btn-outline-secondary"
                        >
                          {isExpanded ? "Hide Responses" : `Responses (${responses.length})`}
                        </button>
                        <button
                          type="button"
                          disabled={isAnalyzing}
                          onClick={() => void handleAnalyzeEventFeedback(ev)}
                          className="btn btn-sm btn-primary"
                        >
                          {isAnalyzing ? (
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

                    <div className="card-body d-flex flex-column gap-3">
                      <EmailSyndicationStatusCard
                        compact
                        dispatch={evDispatch}
                        surveyUrl={evPublished?.surveyUrl}
                        isSending={syndicatingEventId === ev.event_id}
                        onPreview={(d) => setPreviewDispatch(d)}
                        onRetry={() => void handleRetryEmailDispatch(ev, evDispatch)}
                      />

                      <div className="row g-3 text-center">
                        <div className="col-4">
                          <div className="border rounded p-2 bg-light">
                            <div className="small text-muted">Live Responses</div>
                            <div className="fw-semibold tabular-nums">{responses.length}</div>
                          </div>
                        </div>
                        <div className="col-4">
                          <div className="border rounded p-2 bg-light">
                            <div className="small text-muted">Mean Rating</div>
                            <div className="fw-semibold tabular-nums">{avgRating} / 5</div>
                          </div>
                        </div>
                        <div className="col-4">
                          <div className="border rounded p-2 bg-light">
                            <div className="small text-muted">Sentiment</div>
                            <div className="fw-semibold">
                              {analysis
                                ? `${analysis.overallSentiment} (${analysis.sentimentScore}/100)`
                                : "Not analyzed"}
                            </div>
                          </div>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="p-3 bg-light border rounded">
                          <div className="small fw-semibold text-muted mb-2">
                            Submitted Attendee Responses
                          </div>
                          {responses.length === 0 ? (
                            <p className="small text-muted mb-0">
                              No attendee responses submitted yet.
                            </p>
                          ) : (
                            <ul className="list-group">
                              {responses.map((r, i) => (
                                <li
                                  key={r.id || i}
                                  className="list-group-item d-flex justify-content-between align-items-start gap-3 small"
                                >
                                  <span>{r.comment}</span>
                                  <span className="badge bg-primary bg-opacity-10 text-primary flex-shrink-0">
                                    {r.rating ?? "–"}/5
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}

                      {analysis && (
                        <div className="p-3 bg-light border rounded d-flex flex-column gap-3 small">
                          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-2">
                            <span className="fw-semibold">Executive Feedback Diagnostics</span>
                            <span
                              className={`badge ${
                                analysis.overallSentiment === "Positive"
                                  ? "bg-success"
                                  : analysis.overallSentiment === "Mixed"
                                  ? "bg-warning text-dark"
                                  : "bg-danger"
                              }`}
                            >
                              {analysis.overallSentiment} &middot; Score {analysis.sentimentScore}
                              /100
                            </span>
                          </div>
                          <p className="mb-0 text-muted">{analysis.executiveSummary}</p>
                          <div className="row g-3">
                            <div className="col-md-4">
                              <div className="bg-white border rounded p-3 h-100">
                                <div className="fw-semibold text-success mb-1">Key Strengths</div>
                                <ul className="ps-3 mb-0 text-muted">
                                  {analysis.keyStrengths.map((s, idx) => (
                                    <li key={idx}>{s}</li>
                                  ))}
                                </ul>
                              </div>
                            </div>
                            <div className="col-md-4">
                              <div className="bg-white border rounded p-3 h-100">
                                <div className="fw-semibold text-warning-emphasis mb-1">
                                  Areas for Improvement
                                </div>
                                <ul className="ps-3 mb-0 text-muted">
                                  {analysis.areasForImprovement.map((s, idx) => (
                                    <li key={idx}>{s}</li>
                                  ))}
                                </ul>
                              </div>
                            </div>
                            <div className="col-md-4">
                              <div className="bg-white border rounded p-3 h-100">
                                <div className="fw-semibold text-primary mb-1">
                                  Recommendations
                                </div>
                                <ul className="ps-3 mb-0 text-muted">
                                  {analysis.actionableRecommendations.map((s, idx) => (
                                    <li key={idx}>{s}</li>
                                  ))}
                                </ul>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ── TAB 4: INSTITUTIONAL MAILING LIST (UC-02 & UC-08) ── */}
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

      {/* ── TAB 5: ACCOUNT MANAGEMENT — FACILITATOR REGISTRY (METIS USERS.HTML) ── */}
      {activeNav === "accounts" && (
        <div className="d-flex flex-column gap-4">
          <div className="card">
            <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
              <h2 className="h5 card-title mb-0">
                School-Issued Facilitator Accounts ({filteredFacilitators.length})
              </h2>
              <div className="position-relative" style={{ minWidth: 220 }}>
                <input
                  type="search"
                  value={globalSearch}
                  onChange={(e) => setGlobalSearch(e.target.value)}
                  placeholder="Search facilitator or organization..."
                  className="form-control form-control-sm pe-4"
                />
                <i className="bi bi-search position-absolute top-50 end-0 translate-middle-y me-2 text-muted small" />
              </div>
            </div>

            <div className="card-body p-0">
              {filteredFacilitators.length === 0 ? (
                <div className="p-5 text-center text-muted">
                  <i className="bi bi-people fs-2 d-block mb-2 opacity-50" />
                  <div className="fw-medium text-body">
                    {globalSearch.trim()
                      ? "No matching facilitator accounts"
                      : "No school-issued facilitator accounts found"}
                  </div>
                  <div className="small">
                    {globalSearch.trim()
                      ? "Try a different facilitator name or student organization."
                      : "School-issued facilitator accounts provisioned in the directory appear here."}
                  </div>
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="table table-striped table-hover align-middle mb-0">
                    <thead>
                      <tr>
                        <th>
                          <button type="button" className="cs-sort-btn" onClick={() => toggleAcctSort("id")}>
                            <span>Account ID</span>
                            <span className="cs-sort-arrows" aria-hidden="true">
                              <span className={acctSortCol === "id" && acctSortDir === "asc" ? "active" : ""}>▲</span>
                              <span className={acctSortCol === "id" && acctSortDir === "desc" ? "active" : ""}>▼</span>
                            </span>
                          </button>
                        </th>
                        <th>
                          <button type="button" className="cs-sort-btn" onClick={() => toggleAcctSort("name")}>
                            <span>Facilitator Name</span>
                            <span className="cs-sort-arrows" aria-hidden="true">
                              <span className={acctSortCol === "name" && acctSortDir === "asc" ? "active" : ""}>▲</span>
                              <span className={acctSortCol === "name" && acctSortDir === "desc" ? "active" : ""}>▼</span>
                            </span>
                          </button>
                        </th>
                        <th>Institutional Email</th>
                        <th>
                          <button type="button" className="cs-sort-btn" onClick={() => toggleAcctSort("org")}>
                            <span>Organization</span>
                            <span className="cs-sort-arrows" aria-hidden="true">
                              <span className={acctSortCol === "org" && acctSortDir === "asc" ? "active" : ""}>▲</span>
                              <span className={acctSortCol === "org" && acctSortDir === "desc" ? "active" : ""}>▼</span>
                            </span>
                          </button>
                        </th>
                        <th>
                          <button type="button" className="cs-sort-btn" onClick={() => toggleAcctSort("proposals")}>
                            <span>Activity</span>
                            <span className="cs-sort-arrows" aria-hidden="true">
                              <span className={acctSortCol === "proposals" && acctSortDir === "asc" ? "active" : ""}>▲</span>
                              <span className={acctSortCol === "proposals" && acctSortDir === "desc" ? "active" : ""}>▼</span>
                            </span>
                          </button>
                        </th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredFacilitators.map((acc) => (
                        <tr key={acc.id}>
                          <td className="font-monospace small text-muted">{acc.id}</td>
                          <td>
                            <span className="fw-medium small text-heading">{acc.full_name}</span>
                          </td>
                          <td className="small text-muted">{acc.email}</td>
                          <td className="small fw-medium text-primary">{acc.organization}</td>
                          <td className="small text-muted tabular-nums">
                            {acc.proposalsCount} proposal{acc.proposalsCount === 1 ? "" : "s"} &middot;{" "}
                            {acc.last_active}
                          </td>
                          <td>
                            <span className="badge bg-label-success">{acc.status}</span>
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
      )}

      {/* ── TAB 6: ENGAGEMENT ANALYTICS (HAIRLINE METRIC STRIP + APEXCHARTS) ── */}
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

          {/* Per-Event Engagement Table */}
          <div className="card">
            <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
              <h2 className="h5 card-title mb-0">Per-Event Engagement Ledger</h2>
              <span className="small text-muted">{engagementRows.length} events</span>
            </div>
            <div className="card-body p-0">
              {engagementRows.length === 0 ? (
                <div className="p-5 text-center text-muted small">
                  No event records match your filter.
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="table table-striped table-hover align-middle mb-0">
                    <thead>
                      <tr>
                        <th>
                          <button type="button" className="cs-sort-btn" onClick={() => toggleEngSort("title")}>
                            <span>Event</span>
                            <span className="cs-sort-arrows" aria-hidden="true">
                              <span className={engSortCol === "title" && engSortDir === "asc" ? "active" : ""}>▲</span>
                              <span className={engSortCol === "title" && engSortDir === "desc" ? "active" : ""}>▼</span>
                            </span>
                          </button>
                        </th>
                        <th>Organization</th>
                        <th className="text-end">
                          <button type="button" className="cs-sort-btn ms-auto" onClick={() => toggleEngSort("views")}>
                            <span>Views / Reach</span>
                            <span className="cs-sort-arrows" aria-hidden="true">
                              <span className={engSortCol === "views" && engSortDir === "asc" ? "active" : ""}>▲</span>
                              <span className={engSortCol === "views" && engSortDir === "desc" ? "active" : ""}>▼</span>
                            </span>
                          </button>
                        </th>
                        <th className="text-end">
                          <button type="button" className="cs-sort-btn ms-auto" onClick={() => toggleEngSort("answered")}>
                            <span>Answered</span>
                            <span className="cs-sort-arrows" aria-hidden="true">
                              <span className={engSortCol === "answered" && engSortDir === "asc" ? "active" : ""}>▲</span>
                              <span className={engSortCol === "answered" && engSortDir === "desc" ? "active" : ""}>▼</span>
                            </span>
                          </button>
                        </th>
                        <th className="text-end">
                          <button type="button" className="cs-sort-btn ms-auto" onClick={() => toggleEngSort("unread")}>
                            <span>Unread</span>
                            <span className="cs-sort-arrows" aria-hidden="true">
                              <span className={engSortCol === "unread" && engSortDir === "asc" ? "active" : ""}>▲</span>
                              <span className={engSortCol === "unread" && engSortDir === "desc" ? "active" : ""}>▼</span>
                            </span>
                          </button>
                        </th>
                        <th>Status</th>
                        <th>
                          <button type="button" className="cs-sort-btn" onClick={() => toggleEngSort("date")}>
                            <span>Date</span>
                            <span className="cs-sort-arrows" aria-hidden="true">
                              <span className={engSortCol === "date" && engSortDir === "asc" ? "active" : ""}>▲</span>
                              <span className={engSortCol === "date" && engSortDir === "desc" ? "active" : ""}>▼</span>
                            </span>
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {engagementRows.map((row) => {
                        const views = Math.max(
                          row.dispatchedRecipients,
                          row.targetAttendees,
                          row.responsesCount
                        );
                        return (
                          <tr key={row.eventId}>
                            <td className="fw-medium small">{row.title}</td>
                            <td className="small text-muted">{row.organization}</td>
                            <td className="text-end tabular-nums small fw-medium text-primary">
                              {views.toLocaleString()}
                            </td>
                            <td className="text-end tabular-nums small fw-medium text-success">
                              {row.responsesCount.toLocaleString()}
                            </td>
                            <td className="text-end tabular-nums small fw-medium text-warning-emphasis">
                              {row.unreadCount.toLocaleString()}
                            </td>
                            <td>
                              <StatusBadge status={row.status} />
                            </td>
                            <td className="small text-muted text-nowrap">
                              {formatEventDateDisplay(row.eventDate)}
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
