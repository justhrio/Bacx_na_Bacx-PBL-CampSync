import { useState, useEffect, useMemo, useRef } from "react";
import type { ApexOptions } from "apexcharts";
import { supabase } from "../../lib/supabase";
import type { PortalUser } from "../../lib/auth";
import {
  extractProposalFromDocuments,
  type BudgetDeclaration,
  type ProposalExtractionResult,
} from "../../lib/aiClient";
import {
  carriedAttachmentToBlobUrl,
  carriedAttachmentToFile,
  decodeProposalDescription,
  MAX_PROPOSAL_FILES,
  validateProposalFile,
  validateProposalFileList,
  type CarriedAttachmentFile,
} from "../../lib/proposalAttachments";
import {
  BASELINE_FACILITATOR_ANNOUNCEMENTS,
  fetchAnnouncementsDesc,
  fetchLiveEventReports,
  formatEventDateDisplay,
  getEventBudgetDeclaration,
  submitOrResubmitProposal,
  type AnnouncementItem,
  type EventRecord,
  type EventReportsBundle,
} from "../../lib/portalData";
import { MetisShell, type MetisNavItem } from "./MetisShell";
import { MetisApexChart } from "./MetisApexChart";
import { ApcSchoolCalendarCard } from "./ApcSchoolCalendarCard";
import { ProposalDocumentPreview } from "./ProposalDocumentPreview";

export type FacilitatorUser = PortalUser;

type FacilitatorNav = "home" | "submit" | "submitted" | "reports";

function normalizeDateInput(val?: string | null): string {
  if (!val) return "";
  const isoMatch = String(val).match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const parsed = new Date(val);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().split("T")[0];
}

function normalizeTimeInput(val?: string | null): string {
  if (!val) return "";
  const match24 = String(val).match(/^(\d{1,2}):(\d{2})/);
  if (match24) {
    return `${match24[1].padStart(2, "0")}:${match24[2]}`;
  }
  return "";
}

function isRevisionStatus(status?: string | null): boolean {
  const s = (status || "").toLowerCase().trim();
  return s === "needs_revision" || s === "revision";
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function StatusBadge({ status }: { status?: string }) {
  const s = (status || "pending").toLowerCase().trim();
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

function getRevisionDeadlineLabel(eventDateStr?: string): string {
  if (!eventDateStr) return "Submit ASAP";
  const eventTime = new Date(eventDateStr).getTime();
  if (Number.isNaN(eventTime)) return "Submit ASAP";
  const deadline = new Date(eventTime - 48 * 60 * 60 * 1000);
  return deadline.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function FacilitatorInterface({
  onLogout,
  currentUser,
}: {
  onLogout?: () => void;
  currentUser?: PortalUser | null;
}) {
  const [activeNav, setActiveNav] = useState<FacilitatorNav>("home");
  const [globalSearch, setGlobalSearch] = useState("");

  const [events, setEvents] = useState<EventRecord[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>(
    BASELINE_FACILITATOR_ANNOUNCEMENTS
  );
  const [noticeSearch, setNoticeSearch] = useState("");
  const [noticeFilter, setNoticeFilter] = useState<"all" | "broadcast" | "policy">("all");
  const [noticePage, setNoticePage] = useState(1);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<AnnouncementItem | null>(null);
  const [readNoticeMap, setReadNoticeMap] = useState<Record<number, string>>(() => {
    try {
      const raw = window.localStorage.getItem("campussync_fac_read_notices");
      return raw ? (JSON.parse(raw) as Record<number, string>) : {};
    } catch {
      return {};
    }
  });
  const [reportsBundle, setReportsBundle] = useState<EventReportsBundle | null>(null);
  const [loading, setLoading] = useState(false);

  const [submittedFilter, setSubmittedFilter] = useState<
    "all" | "pending" | "revision" | "approved" | "rejected"
  >("all");
  const [submittedSort, setSubmittedSort] = useState<"newest" | "event_date" | "title">("newest");
  const [expandedEventId, setExpandedEventId] = useState<number | null>(null);
  const [copiedHashId, setCopiedHashId] = useState<number | null>(null);

  // Proposal form & edit-resubmit state
  const [editingEvent, setEditingEvent] = useState<EventRecord | null>(null);
  const [existingCarriedFiles, setExistingCarriedFiles] = useState<CarriedAttachmentFile[]>([]);
  const [title, setTitle] = useState("");
  const [organization, setOrganization] = useState(currentUser?.organization || "CS Society");
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [venue, setVenue] = useState("");
  const [expectedAttendees, setExpectedAttendees] = useState("");
  const [budgetDeclaration, setBudgetDeclaration] = useState<BudgetDeclaration>("no_budget");
  const [hasExternalGuests, setHasExternalGuests] = useState(false);
  const [description, setDescription] = useState("");
  const [regLink, setRegLink] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [extractingDocs, setExtractingDocs] = useState(false);
  const [extractionStatus, setExtractionStatus] = useState<{
    tone: "success" | "warning" | "info";
    message: string;
    detail?: string;
    filledCount?: number;
  } | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const replaceIndexRef = useRef<number | null>(null);
  const extractSeqRef = useRef(0);
  const extractAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (expandedEventId === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpandedEventId(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [expandedEventId]);

  useEffect(() => {
    if (currentUser?.organization && !editingEvent) {
      setOrganization(currentUser.organization);
    }
  }, [currentUser, editingEvent]);

  const fetchAllData = async () => {
    setLoading(true);
    try {
      const [eventsRes, anns, reports] = await Promise.all([
        supabase.from("events").select("*").order("event_id", { ascending: false }),
        fetchAnnouncementsDesc(),
        fetchLiveEventReports({ organizationFilter: currentUser?.organization }),
      ]);

      if (!eventsRes.error && Array.isArray(eventsRes.data)) {
        setEvents(eventsRes.data as EventRecord[]);
      }
      setAnnouncements(anns.length > 0 ? anns : BASELINE_FACILITATOR_ANNOUNCEMENTS);
      setReportsBundle(reports);
    } catch {
      setAnnouncements(BASELINE_FACILITATOR_ANNOUNCEMENTS);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAllData();

    const channel = supabase
      .channel("facilitator-portal-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "events" }, () => {
        void fetchAllData();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "announcements" }, () => {
        void fetchAllData();
      })
      .subscribe();

    // Refresh announcements on tab focus so new Admin posts appear immediately
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void fetchAnnouncementsDesc().then((anns) => {
          if (anns.length > 0) setAnnouncements(anns);
        });
      }
    };
    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchAnnouncementsDesc().then((anns) => {
          if (anns.length > 0) setAnnouncements(anns);
        });
      }
    }, 20_000);

    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.clearInterval(pollTimer);
    };
  }, [currentUser?.organization]);

  const resetForm = () => {
    extractAbortRef.current?.abort();
    extractSeqRef.current += 1;
    setEditingEvent(null);
    setExistingCarriedFiles([]);
    setTitle("");
    setOrganization(currentUser?.organization || "CS Society");
    setDate("");
    setStartTime("");
    setEndTime("");
    setVenue("");
    setExpectedAttendees("");
    setBudgetDeclaration("no_budget");
    setHasExternalGuests(false);
    setDescription("");
    setRegLink("");
    setSelectedFiles([]);
    setExtractingDocs(false);
    setExtractionStatus(null);
    setFormError("");
  };

  const applyExtractedProposal = (
    extracted: ProposalExtractionResult,
    overwriteExisting: boolean
  ): number => {
    let filled = 0;

    if (extracted.title && (overwriteExisting || !title.trim())) {
      setTitle(extracted.title);
      filled += 1;
    }
    if (
      extracted.organization &&
      (overwriteExisting ||
        !organization.trim() ||
        organization === (currentUser?.organization || "CS Society"))
    ) {
      setOrganization(extracted.organization);
      filled += 1;
    }
    if (extracted.eventDate && (overwriteExisting || !date)) {
      const norm = normalizeDateInput(extracted.eventDate);
      if (norm) {
        setDate(norm);
        filled += 1;
      }
    }
    if (extracted.startTime && (overwriteExisting || !startTime)) {
      const norm = normalizeTimeInput(extracted.startTime);
      if (norm) {
        setStartTime(norm);
        filled += 1;
      }
    }
    if (extracted.endTime && (overwriteExisting || !endTime)) {
      const norm = normalizeTimeInput(extracted.endTime);
      if (norm) {
        setEndTime(norm);
        filled += 1;
      }
    }
    if (extracted.venue && (overwriteExisting || !venue.trim())) {
      setVenue(extracted.venue);
      filled += 1;
    }
    if (
      extracted.expectedAttendees &&
      extracted.expectedAttendees > 0 &&
      (overwriteExisting || !expectedAttendees.trim())
    ) {
      setExpectedAttendees(String(extracted.expectedAttendees));
      filled += 1;
    }
    if (extracted.budgetDeclaration) {
      setBudgetDeclaration(extracted.budgetDeclaration);
      filled += 1;
    }
    if (extracted.hasExternalGuests !== null) {
      setHasExternalGuests(extracted.hasExternalGuests);
      filled += 1;
    }
    if (extracted.description && (overwriteExisting || !description.trim())) {
      setDescription(extracted.description);
      filled += 1;
    }
    if (extracted.registrationLink && (overwriteExisting || !regLink.trim())) {
      setRegLink(extracted.registrationLink);
      filled += 1;
    }

    return filled;
  };

  const runDocumentAutoFill = async (files: File[], overwriteExisting: boolean) => {
    if (!files.length) return;
    extractAbortRef.current?.abort();
    const controller = new AbortController();
    extractAbortRef.current = controller;
    const seq = ++extractSeqRef.current;

    setExtractingDocs(true);
    setExtractionStatus(null);

    try {
      const extracted = await extractProposalFromDocuments(files, controller.signal);
      if (seq !== extractSeqRef.current) return;

      const filledCount = applyExtractedProposal(extracted, overwriteExisting);
      const primaryName = files[0]?.name || "uploaded document";

      if (filledCount > 0) {
        setExtractionStatus({
          tone: extracted.adviserSignatureDetected ? "success" : "warning",
          filledCount,
          message: `Auto-filled ${filledCount} event detail${filledCount === 1 ? "" : "s"} from ${primaryName}. Review all fields below before submitting.`,
          detail: !extracted.adviserSignatureDetected
            ? "Offline Acting Adviser signature was not clearly detected on the uploaded scan — please confirm your signed APF is attached."
            : extracted.notes || undefined,
        });
      } else {
        setExtractionStatus({
          tone: "info",
          filledCount: 0,
          message: `Uploaded ${primaryName}, but no form fields could be read automatically. Please complete the Event Proposal Details below.`,
          detail: extracted.notes || undefined,
        });
      }
    } catch (err) {
      if (seq !== extractSeqRef.current || controller.signal.aborted) return;
      setExtractionStatus({
        tone: "info",
        message:
          "Document attached. Automatic field reading is temporarily unavailable — please fill in Event Proposal Details manually below.",
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      if (seq === extractSeqRef.current) {
        setExtractingDocs(false);
      }
    }
  };

  const handleStartEditProposal = (ev: EventRecord) => {
    extractAbortRef.current?.abort();
    extractSeqRef.current += 1;
    const decoded = decodeProposalDescription(ev.description);
    setEditingEvent(ev);
    setExistingCarriedFiles(decoded.files);
    setTitle(ev.title || "");
    setOrganization(ev.organization || currentUser?.organization || "CS Society");
    setDate(normalizeDateInput(ev.event_date));
    setStartTime(normalizeTimeInput(ev.start_time));
    setEndTime(normalizeTimeInput(ev.end_time));
    setVenue(ev.venue || "");
    setExpectedAttendees(ev.proposed_attendees ? String(ev.proposed_attendees) : "");
    setBudgetDeclaration(getEventBudgetDeclaration(ev));
    setHasExternalGuests(Boolean(ev.has_external_guests));
    setDescription(decoded.cleanDescription || "");
    setRegLink(ev.external_registration_link || ev.registration_link || "");
    setExtractingDocs(false);
    setExtractionStatus(null);
    setFormError("");
    setFormSuccess("");

    const rehydrated = decoded.files
      .map((att) => carriedAttachmentToFile(att))
      .filter((f): f is File => Boolean(f));
    setSelectedFiles(rehydrated.slice(0, MAX_PROPOSAL_FILES));
    setActiveNav("submit");
  };

  const handleAddFiles = (incomingList: FileList | null) => {
    if (!incomingList || incomingList.length === 0) return;
    setFormError("");
    const incoming = Array.from(incomingList);

    for (const f of incoming) {
      const check = validateProposalFile(f);
      if (!check.valid) {
        setFormError(check.error || "Invalid attachment file.");
        return;
      }
    }

    const hadFiles = selectedFiles.length > 0;
    const next = [...selectedFiles, ...incoming];
    const listCheck = validateProposalFileList(next);
    if (!listCheck.valid) {
      setFormError(listCheck.error || `You can attach up to ${MAX_PROPOSAL_FILES} files.`);
      return;
    }
    setSelectedFiles(next);
    // Auto-fill form details from uploaded document(s): overwrite on first primary upload, fill blanks on additional files
    void runDocumentAutoFill(next, !hadFiles && !editingEvent);
  };

  const handleRemoveFile = (index: number) => {
    setFormError("");
    const next = selectedFiles.filter((_, idx) => idx !== index);
    setSelectedFiles(next);
    if (next.length === 0) {
      extractAbortRef.current?.abort();
      extractSeqRef.current += 1;
      setExtractingDocs(false);
      setExtractionStatus(null);
    }
  };

  const handleTriggerReplace = (index: number) => {
    replaceIndexRef.current = index;
    replaceInputRef.current?.click();
  };

  const handleReplaceFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetIdx = replaceIndexRef.current;
    e.target.value = "";
    replaceIndexRef.current = null;
    if (!file || targetIdx === null) return;

    const check = validateProposalFile(file);
    if (!check.valid) {
      setFormError(check.error || "Invalid replacement file.");
      return;
    }
    setFormError("");
    const next = selectedFiles.map((f, idx) => (idx === targetIdx ? file : f));
    setSelectedFiles(next);
    // Re-read replaced file (overwrite fields if replacing the primary APF at index 0)
    void runDocumentAutoFill(next, targetIdx === 0);
  };

  const handleSubmitProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setFormSuccess("");

    if (!title.trim() || !organization.trim() || !date || !startTime || !endTime || !venue.trim()) {
      setFormError("Please complete all required event details before submitting.");
      return;
    }

    const hasExistingDocument =
      Boolean(editingEvent) &&
      (existingCarriedFiles.length > 0 || Boolean(editingEvent?.document_path));

    if (selectedFiles.length === 0 && !hasExistingDocument) {
      setFormError(
        "Please attach at least your signed Activity Proposal Form (APF) before submitting."
      );
      return;
    }

    const listCheck = validateProposalFileList(selectedFiles);
    if (!listCheck.valid) {
      setFormError(listCheck.error || "Attachment validation failed.");
      return;
    }

    setSubmitting(true);
    try {
      await submitOrResubmitProposal({
        editingEventId: editingEvent?.event_id ?? null,
        title,
        organization,
        eventDate: date,
        startTime,
        endTime,
        venue,
        description,
        registrationLink: regLink,
        expectedAttendees: expectedAttendees ? Number(expectedAttendees) : null,
        budgetDeclaration,
        hasExternalGuests,
        files: selectedFiles,
        preservedCarriedFiles: selectedFiles.length === 0 ? existingCarriedFiles : undefined,
      });

      const wasEditing = Boolean(editingEvent);
      resetForm();
      setFormSuccess(
        wasEditing
          ? "Revised proposal resubmitted for clearance review."
          : "Proposal submitted for clearance review."
      );
      await fetchAllData();
      setActiveNav("submitted");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not submit proposal.");
    } finally {
      setSubmitting(false);
    }
  };

  // Computed metrics
  const revisionEvents = useMemo(
    () => events.filter((ev) => isRevisionStatus(ev.status)),
    [events]
  );
  const pendingCount = useMemo(
    () => events.filter((ev) => (ev.status || "pending").toLowerCase() === "pending").length,
    [events]
  );
  const approvedCount = useMemo(
    () =>
      events.filter((ev) => {
        const s = (ev.status || "").toLowerCase();
        return s === "approved" || s === "completed";
      }).length,
    [events]
  );
  const rejectedCount = useMemo(
    () => events.filter((ev) => (ev.status || "").toLowerCase() === "rejected").length,
    [events]
  );

  const filteredSubmitted = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    const list = events.filter((ev) => {
      const s = (ev.status || "pending").toLowerCase();
      if (submittedFilter === "pending" && s !== "pending") return false;
      if (submittedFilter === "revision" && !isRevisionStatus(s)) return false;
      if (submittedFilter === "approved" && s !== "approved" && s !== "completed") return false;
      if (submittedFilter === "rejected" && s !== "rejected") return false;
      if (!q) return true;
      return (
        ev.title.toLowerCase().includes(q) ||
        (ev.venue || "").toLowerCase().includes(q) ||
        (ev.organization || "").toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (submittedSort === "event_date") {
        return new Date(a.event_date || 0).getTime() - new Date(b.event_date || 0).getTime();
      }
      if (submittedSort === "title") {
        return a.title.localeCompare(b.title);
      }
      return b.event_id - a.event_id;
    });
  }, [events, submittedFilter, submittedSort, globalSearch]);

  // ApexCharts configuration (Event Reports live DB data)
  const orgTurnoutChartOptions: ApexOptions = useMemo(() => {
    const rows = (reportsBundle?.rows || []).slice(0, 8);
    return {
      chart: { type: "bar" },
      series: [
        { name: "Target Attendees", data: rows.map((r) => r.targetAttendees) },
        { name: "Survey Responses", data: rows.map((r) => r.responsesCount) },
      ],
      xaxis: {
        categories: rows.map((r) =>
          r.title.length > 18 ? `${r.title.slice(0, 18)}…` : r.title
        ),
      },
      colors: ["#94a0b2", "#1b3b6f"],
      plotOptions: { bar: { borderRadius: 4, columnWidth: "52%" } },
      dataLabels: { enabled: false },
      grid: { borderColor: "#dfe3ea", strokeDashArray: 4 },
      legend: { position: "top", horizontalAlign: "right" },
    };
  }, [reportsBundle]);

  const navItems: MetisNavItem[] = [
    {
      id: "home",
      label: "Home",
      icon: "bi-speedometer2",
      section: "Workspace",
      badge: revisionEvents.length || undefined,
      badgeVariant: "warning",
    },
    {
      id: "submit",
      label: editingEvent ? "Edit & Resubmit" : "Submit Proposal",
      icon: "bi-file-earmark-plus",
    },
    {
      id: "submitted",
      label: "Submitted Proposals",
      icon: "bi-folder2-open",
      badge: events.length || undefined,
      badgeVariant: "secondary",
    },
    {
      id: "reports",
      label: "Event Reports",
      icon: "bi-bar-chart-line",
      section: "Reporting",
    },
  ];

  const pageMeta: Record<FacilitatorNav, { title: string; subtitle: string }> = {
    home: {
      title: "Facilitator Workspace",
      subtitle: `${currentUser?.organization || "Student Organization"} · Announcements, APC calendar, and proposal status`,
    },
    submit: {
      title: editingEvent
        ? `Revise Proposal #${editingEvent.event_id}`
        : "Submit Event Proposal",
      subtitle:
        "Attach signed clearance forms first to populate event details, then review before submitting (PDF, PNG, or JPEG ≤ 15 MB)",
    },
    submitted: {
      title: "Submitted Proposals",
      subtitle: "Clearance status, reviewer remarks, and RA 8792 approval receipts",
    },
    reports: {
      title: "Organization Event Reports",
      subtitle: `Read-only turnout and attendee evaluation summaries for ${currentUser?.organization || "your organization"}`,
    },
  };

  const filteredAnnouncements = useMemo(() => {
    const q = noticeSearch.trim().toLowerCase();
    return announcements.filter((ann) => {
      const isPolicy = ann.id < 0;
      if (noticeFilter === "broadcast" && isPolicy) return false;
      if (noticeFilter === "policy" && !isPolicy) return false;
      if (!q) return true;
      return (
        ann.title.toLowerCase().includes(q) ||
        ann.content.toLowerCase().includes(q) ||
        ann.created_at.toLowerCase().includes(q)
      );
    });
  }, [announcements, noticeSearch, noticeFilter]);

  const NOTICES_PER_PAGE = 4;
  const totalNoticePages = Math.max(1, Math.ceil(filteredAnnouncements.length / NOTICES_PER_PAGE));
  const safeNoticePage = Math.min(noticePage, totalNoticePages);
  const paginatedAnnouncements = useMemo(() => {
    const start = (safeNoticePage - 1) * NOTICES_PER_PAGE;
    return filteredAnnouncements.slice(start, start + NOTICES_PER_PAGE);
  }, [filteredAnnouncements, safeNoticePage]);

  const unreadNoticesCount = useMemo(
    () => announcements.filter((ann) => !readNoticeMap[ann.id]).length,
    [announcements, readNoticeMap]
  );

  const openNoticeDetail = (ann: AnnouncementItem) => {
    setSelectedAnnouncement(ann);
    setReadNoticeMap((prev) => {
      if (prev[ann.id]) return prev;
      const stamped = new Date().toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
      const next = { ...prev, [ann.id]: stamped };
      try {
        window.localStorage.setItem("campussync_fac_read_notices", JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const toggleNoticeReadState = (id: number) => {
    setReadNoticeMap((prev) => {
      const next = { ...prev };
      if (next[id]) {
        delete next[id];
      } else {
        next[id] = new Date().toLocaleString("en-US", {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        });
      }
      try {
        window.localStorage.setItem("campussync_fac_read_notices", JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const classifyNoticeStyle = (ann: AnnouncementItem, isPinnedTop: boolean) => {
    const text = `${ann.title} ${ann.content}`.toLowerCase();
    const isPolicy = ann.id < 0;
    if (isPinnedTop && !isPolicy) {
      return {
        toneClass: "tone-priority",
        tagClass: "tag-priority",
        tagLabel: "Pinned",
        categoryLabel: "Priority Broadcast",
        sourceLabel: "Student Activities Office",
      };
    }
    if (/(waiver|liability|safety|off-campus|emergency|urgent)/.test(text)) {
      return {
        toneClass: "tone-amber",
        tagClass: "tag-amber",
        tagLabel: "Safety & Waiver",
        categoryLabel: "Safety & Liability Policy",
        sourceLabel: isPolicy ? "APC SAO Policy" : "Student Activities Office",
      };
    }
    if (/(cutoff|deadline|submission|apf|clearance|policy|reminder)/.test(text)) {
      return {
        toneClass: "tone-teal",
        tagClass: "tag-teal",
        tagLabel: isPolicy ? "Clearance Policy" : "Clearance Update",
        categoryLabel: isPolicy ? "Compliance Policy" : "Clearance Update",
        sourceLabel: isPolicy ? "APC SAO Policy" : "Student Activities Office",
      };
    }
    if (/(calendar|schedule|exam|holiday|venue|hall|facility|room)/.test(text)) {
      return {
        toneClass: "tone-green",
        tagClass: "tag-green",
        tagLabel: "Campus Schedule",
        categoryLabel: "Campus & Venue Notice",
        sourceLabel: isPolicy ? "APC Registrar / SAO" : "Student Activities Office",
      };
    }
    return {
      toneClass: "tone-broadcast",
      tagClass: "tag-broadcast",
      tagLabel: "Broadcast",
      categoryLabel: "Institutional Broadcast",
      sourceLabel: "Student Activities Office",
    };
  };

  return (
    <MetisShell
      portalLabel="Facilitator Portal"
      portalBadge="Activity Facilitator"
      navItems={navItems}
      activeNavId={activeNav}
      onSelectNav={(id) => setActiveNav(id as FacilitatorNav)}
      userName={currentUser?.full_name || "Der Revelar"}
      userEmail={currentUser?.email || "sabibomb@gmail.com"}
      userRoleLabel={currentUser?.organization || "Activity Facilitator"}
      onLogout={() => onLogout?.()}
      searchValue={activeNav === "submitted" ? globalSearch : undefined}
      onSearchChange={activeNav === "submitted" ? setGlobalSearch : undefined}
      searchPlaceholder="Search submitted proposals..."
      pageTitle={pageMeta[activeNav].title}
      pageSubtitle={pageMeta[activeNav].subtitle}
      breadcrumbs={
        activeNav === "home"
          ? [{ label: "Facilitator Portal" }, { label: "Home" }]
          : [
              { label: "Home", onClick: () => setActiveNav("home") },
              { label: pageMeta[activeNav].title },
            ]
      }
      pageActions={
        <div className="d-flex gap-2">
          {activeNav !== "submit" && (
            <button
              type="button"
              onClick={() => {
                resetForm();
                setActiveNav("submit");
              }}
              className="btn btn-primary"
            >
              <i className="bi bi-plus-lg me-1" aria-hidden="true" />
              <span className="d-none d-sm-inline">Submit Proposal</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void fetchAllData()}
            className="btn btn-outline-secondary"
            aria-label="Refresh workspace"
            title="Refresh data"
          >
            <i
              className={`bi bi-arrow-clockwise ${loading ? "icon-spin" : ""}`}
              aria-hidden="true"
            />
          </button>
        </div>
      }
    >
      {activeNav === "home" && (
        <div className="d-flex flex-column gap-4">
          {/* 1. CDESK-Inspired Enterprise Noticeboard & Announcements */}
          <section className="cdesk-board" aria-label="Announcements noticeboard">
            <div className="cdesk-board-header">
              <div className="cdesk-board-heading">
                <span className="cdesk-board-icon-wrap" aria-hidden="true">
                  <img
                    src="/assets/img/cdesk-megaphone.svg"
                    alt=""
                    width={20}
                    height={20}
                    className="cdesk-board-icon"
                  />
                </span>
                <div className="min-w-0">
                  <div className="d-flex align-items-center gap-2">
                    <h2 className="cdesk-board-title">Announcements</h2>
                    {unreadNoticesCount > 0 && (
                      <span className="metis-notif-badge" title={`${unreadNoticesCount} unread`}>
                        {unreadNoticesCount}
                      </span>
                    )}
                  </div>
                  <div className="cdesk-board-subtitle">
                    Quick overview &middot; Student Activities Office &amp; Department Head notices
                  </div>
                </div>
              </div>

              <div className="cdesk-board-tools">
                <div className="cdesk-filter-group" role="group" aria-label="Filter announcements">
                  <button
                    type="button"
                    className={`cdesk-filter-btn filter-all${noticeFilter === "all" ? " active" : ""}`}
                    onClick={() => {
                      setNoticeFilter("all");
                      setNoticePage(1);
                    }}
                  >
                    All ({announcements.length})
                  </button>
                  <button
                    type="button"
                    className={`cdesk-filter-btn filter-broadcast${
                      noticeFilter === "broadcast" ? " active" : ""
                    }`}
                    onClick={() => {
                      setNoticeFilter("broadcast");
                      setNoticePage(1);
                    }}
                  >
                    Broadcasts
                  </button>
                  <button
                    type="button"
                    className={`cdesk-filter-btn filter-policy${
                      noticeFilter === "policy" ? " active" : ""
                    }`}
                    onClick={() => {
                      setNoticeFilter("policy");
                      setNoticePage(1);
                    }}
                  >
                    Policy
                  </button>
                </div>

                <div className="cdesk-search-box">
                  <input
                    type="search"
                    className="cdesk-search-input"
                    placeholder="Search notices..."
                    aria-label="Search announcements"
                    value={noticeSearch}
                    onChange={(e) => {
                      setNoticeSearch(e.target.value);
                      setNoticePage(1);
                    }}
                  />
                  {noticeSearch ? (
                    <button
                      type="button"
                      className="cdesk-search-btn"
                      onClick={() => {
                        setNoticeSearch("");
                        setNoticePage(1);
                      }}
                      aria-label="Clear search"
                      title="Clear search"
                    >
                      <i className="bi bi-x" aria-hidden="true" />
                    </button>
                  ) : (
                    <span className="cdesk-search-btn" aria-hidden="true">
                      <i className="bi bi-search" style={{ fontSize: "0.75rem" }} />
                    </span>
                  )}
                </div>
              </div>
            </div>

            {paginatedAnnouncements.length === 0 ? (
              <div className="py-4 px-3 text-center text-muted small">
                {announcements.length === 0
                  ? "No institutional announcements have been posted yet."
                  : "No notices match the current filter or search term."}
              </div>
            ) : (
              <div className="cdesk-notice-list">
                {paginatedAnnouncements.map((ann, idx) => {
                  const isPolicy = ann.id < 0;
                  const isPinnedTop =
                    safeNoticePage === 1 && idx === 0 && !noticeSearch && noticeFilter === "all";
                  const styleMeta = classifyNoticeStyle(ann, isPinnedTop);
                  const isRead = Boolean(readNoticeMap[ann.id]);

                  return (
                    <button
                      key={ann.id}
                      type="button"
                      className={`cdesk-notice-row ${styleMeta.toneClass}${isRead ? " is-read" : ""}`}
                      onClick={() => openNoticeDetail(ann)}
                    >
                      <div className="cdesk-notice-main">
                        <div className="cdesk-notice-headline">
                          <span className={`cdesk-notice-tag ${styleMeta.tagClass}`}>
                            {styleMeta.tagLabel}
                          </span>
                          <span className="cdesk-notice-title">{ann.title}</span>
                          <span className="cdesk-notice-author">
                            from {styleMeta.sourceLabel}
                          </span>
                          {isPinnedTop && (
                            <img
                              src="/assets/img/cdesk-pin.svg"
                              alt="Pinned notice"
                              width={14}
                              height={14}
                              className="cdesk-pin-icon"
                            />
                          )}
                        </div>
                        <p className="cdesk-notice-excerpt">{ann.content}</p>
                      </div>

                      <div className="cdesk-notice-right">
                        <div className="cdesk-notice-meta">
                          <span>
                            {isPolicy ? "Standing Notice" : `Posted: ${ann.created_at}`}
                          </span>
                          <span className={`cdesk-read-flag${isRead ? " is-read" : ""}`}>
                            {isRead ? "✓ Read" : "Unread"}
                          </span>
                        </div>
                        <span className="cdesk-row-action-icon" aria-hidden="true">
                          <i className="bi bi-list fs-6" />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="cdesk-board-footer">
              <span className="tabular-nums">
                {filteredAnnouncements.length === 0
                  ? "Showing 0 notices"
                  : `Showing ${(safeNoticePage - 1) * NOTICES_PER_PAGE + 1}–${Math.min(
                      safeNoticePage * NOTICES_PER_PAGE,
                      filteredAnnouncements.length
                    )} of ${filteredAnnouncements.length} notice${
                      filteredAnnouncements.length === 1 ? "" : "s"
                    }`}
              </span>

              <div className="cdesk-pager" aria-label="Announcements pagination">
                <button
                  type="button"
                  className="cdesk-pager-btn"
                  disabled={safeNoticePage <= 1}
                  onClick={() => setNoticePage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <span className="cdesk-pager-page" aria-current="page">
                  {safeNoticePage}
                </span>
                <button
                  type="button"
                  className="cdesk-pager-btn"
                  disabled={safeNoticePage >= totalNoticePages}
                  onClick={() => setNoticePage((p) => Math.min(totalNoticePages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          </section>

          {/* 2. Authentic Sneat 8/4 Overview Row (Real Sneat Illustration + Unicons KPI Cards) */}
          <div className="row g-4">
            <div className="col-lg-8">
              <div className="card h-100">
                <div className="d-flex align-items-center row h-100">
                  <div className="col-sm-7">
                    <div className="card-body">
                      <h2 className="card-title text-primary mb-2">
                        {currentUser?.organization || "Student Organization"} Clearance Hub
                      </h2>
                      <p className="mb-3 small text-muted">
                        You have{" "}
                        <span className="fw-semibold text-heading tabular-nums">
                          {approvedCount} approved
                        </span>
                        ,{" "}
                        <span className="fw-semibold text-heading tabular-nums">
                          {pendingCount} pending
                        </span>
                        , and{" "}
                        <span className="fw-semibold text-heading tabular-nums">
                          {revisionEvents.length} revision
                        </span>{" "}
                        proposal{events.length === 1 ? "" : "s"} in the APC clearance workflow.
                      </p>
                      <div className="d-flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            resetForm();
                            setActiveNav("submit");
                          }}
                          className="btn btn-sm btn-primary"
                        >
                          Submit Proposal
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveNav("submitted")}
                          className="btn btn-sm btn-outline-primary"
                        >
                          View Submissions
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="col-sm-5 text-center text-sm-end align-self-end">
                    <div className="card-body pb-0 px-0 px-md-4">
                      <img
                        src="/assets/img/illustrations/man-with-laptop.png"
                        height={138}
                        alt="Facilitator workspace illustration"
                        style={{ maxWidth: "100%", height: "auto", maxHeight: 145 }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="col-lg-4">
              <div className="row g-3 h-100">
                <div className="col-6">
                  <div className="card h-100">
                    <div className="card-body p-3">
                      <div className="d-flex align-items-center justify-content-between mb-2">
                        <img
                          src="/assets/img/icons/unicons/chart-success.png"
                          alt=""
                          width={32}
                          height={32}
                          className="rounded"
                        />
                        <span className="badge rounded-pill bg-success">Endorsed</span>
                      </div>
                      <span className="d-block small text-muted mb-1">Approved</span>
                      <div className="h4 mb-0 fw-bold tabular-nums">{approvedCount}</div>
                    </div>
                  </div>
                </div>
                <div className="col-6">
                  <div className="card h-100">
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
                      <span className="d-block small text-muted mb-1">Pending</span>
                      <div className="h4 mb-0 fw-bold tabular-nums">{pendingCount}</div>
                    </div>
                  </div>
                </div>
                <div className="col-6">
                  <div className="card h-100">
                    <div className="card-body p-3">
                      <div className="d-flex align-items-center justify-content-between mb-2">
                        <img
                          src="/assets/img/icons/unicons/cc-primary.png"
                          alt=""
                          width={32}
                          height={32}
                          className="rounded"
                        />
                        <span className="badge rounded-pill bg-warning">Action</span>
                      </div>
                      <span className="d-block small text-muted mb-1">Revisions</span>
                      <div className="h4 mb-0 fw-bold tabular-nums">{revisionEvents.length}</div>
                    </div>
                  </div>
                </div>
                <div className="col-6">
                  <div className="card h-100">
                    <div className="card-body p-3">
                      <div className="d-flex align-items-center justify-content-between mb-2">
                        <img
                          src="/assets/img/icons/unicons/chart.png"
                          alt=""
                          width={32}
                          height={32}
                          className="rounded"
                        />
                        <span className="badge rounded-pill bg-secondary">All</span>
                      </div>
                      <span className="d-block small text-muted mb-1">Total</span>
                      <div className="h4 mb-0 fw-bold tabular-nums">{events.length}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Official Asia Pacific College (APC) School Calendar */}
          <ApcSchoolCalendarCard />

          {/* 4. Action Required: Revision Deadlines */}
          <div className="card">
            <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
              <h2 className="h5 card-title mb-0">Action Required: Revision Deadlines</h2>
              <span className="badge bg-light text-secondary border tabular-nums">
                {revisionEvents.length} Pending Action
              </span>
            </div>
            <div className="card-body">
              {revisionEvents.length === 0 ? (
                <div className="py-4 text-center">
                  <i className="bi bi-check-circle text-success fs-3 d-block mb-2" />
                  <div className="fw-medium">No requested revisions</div>
                  <p className="text-muted small mb-0">
                    All submitted proposals are currently in good standing.
                  </p>
                </div>
              ) : (
                <div className="row g-3">
                  {revisionEvents.map((ev) => (
                    <div className="col-md-6" key={ev.event_id}>
                      <div className="border border-warning-subtle rounded p-3 bg-warning bg-opacity-10 h-100 d-flex flex-column justify-content-between gap-3">
                        <div>
                          <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
                            <div>
                              <h3 className="h6 mb-0 fw-semibold">{ev.title}</h3>
                              <small className="text-muted">
                                {formatEventDateDisplay(ev.event_date)} &middot; {ev.venue}
                              </small>
                            </div>
                            <span className="badge bg-danger flex-shrink-0">
                              Due {getRevisionDeadlineLabel(ev.event_date)}
                            </span>
                          </div>
                          <div className="bg-white border rounded p-2 px-3 small text-body">
                            <div className="fw-semibold text-warning-emphasis mb-1">
                              Reviewer Remarks
                            </div>
                            <div style={{ whiteSpace: "pre-line" }}>
                              {ev.admin_feedback ||
                                "Please review and update your proposal details or attached documents."}
                            </div>
                          </div>
                        </div>

                        <div className="d-flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleStartEditProposal(ev)}
                            className="btn btn-primary btn-sm"
                          >
                            <i className="bi bi-pencil-square me-1" aria-hidden="true" />
                            Edit &amp; Resubmit Proposal
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveNav("submitted")}
                            className="btn btn-outline-secondary btn-sm"
                          >
                            View in Submitted
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeNav === "submit" && (
        <div className="row g-4">
          <div className="col-lg-8">
            <form onSubmit={handleSubmitProposal} noValidate className="card">
              <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
                <h2 className="h5 card-title mb-0">
                  <i className="bi bi-file-earmark-arrow-up me-2 text-primary" aria-hidden="true" />
                  {editingEvent
                    ? `Revise Event Proposal #${editingEvent.event_id}`
                    : "Proposal Documents & Event Details"}
                </h2>
                {editingEvent && (
                  <button
                    type="button"
                    onClick={() => {
                      resetForm();
                      setActiveNav("submitted");
                    }}
                    className="btn btn-sm btn-outline-secondary"
                  >
                    <i className="bi bi-arrow-left me-1" /> Cancel Edit
                  </button>
                )}
              </div>

              <div className="card-body">
                {/* STEP 1: CLEARANCE DOCUMENTS FIRST (Auto-fills Event Proposal Details below) */}
                <div className="mb-4 pb-4 border-bottom">
                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-1">
                    <h3 className="h6 mb-0 fw-semibold">
                      1. Clearance Documents <span className="text-danger">*</span>
                    </h3>
                    <span className="badge bg-light text-secondary border">
                      {selectedFiles.length} / {MAX_PROPOSAL_FILES} files &middot; PDF/PNG/JPEG ≤
                      15 MB
                    </span>
                  </div>
                  <p className="text-muted small mb-3">
                    Upload your signed Activity Proposal Form (APF) and any required venue waivers
                    first. Event Proposal Details below will fill in automatically from your
                    document.
                  </p>

                  <input
                    ref={replaceInputRef}
                    type="file"
                    accept=".pdf,image/png,image/jpeg"
                    className="d-none"
                    onChange={handleReplaceFileChange}
                  />

                  {selectedFiles.length < MAX_PROPOSAL_FILES && (
                    <label
                      className={`metis-dropzone d-block w-100 mb-3${
                        isDragOver ? " border-primary bg-primary bg-opacity-10" : ""
                      }`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragOver(true);
                      }}
                      onDragLeave={() => setIsDragOver(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDragOver(false);
                        handleAddFiles(e.dataTransfer.files);
                      }}
                    >
                      <i className="bi bi-cloud-arrow-up fs-3 text-primary d-block mb-1" />
                      <div className="fw-semibold small">
                        Drop or Browse Signed APF, Waivers, or Supporting Venue Documents
                      </div>
                      <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                        PDF, PNG, or JPEG up to 15 MB per file (max {MAX_PROPOSAL_FILES} files)
                      </div>
                      <input
                        type="file"
                        multiple
                        accept=".pdf,image/png,image/jpeg"
                        className="d-none"
                        onChange={(e) => {
                          handleAddFiles(e.target.files);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  )}

                  {selectedFiles.length > 0 && (
                    <ul className="list-group mb-3">
                      {selectedFiles.map((file, idx) => (
                        <li
                          key={`${file.name}-${idx}`}
                          className="list-group-item d-flex flex-wrap align-items-center justify-content-between gap-2"
                        >
                          <div className="d-flex align-items-center gap-2 min-w-0">
                            <i className="bi bi-file-earmark-pdf text-primary flex-shrink-0" />
                            <div className="min-w-0">
                              <div className="small fw-medium text-truncate">{file.name}</div>
                              <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                                {formatFileSize(file.size)}{" "}
                                {idx === 0 ? "· Primary Proposal Form" : "· Supporting Document"}
                              </div>
                            </div>
                          </div>
                          <div className="d-flex gap-1 flex-shrink-0">
                            <button
                              type="button"
                              onClick={() => handleTriggerReplace(idx)}
                              className="btn btn-sm btn-outline-secondary"
                              disabled={extractingDocs}
                            >
                              Replace
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveFile(idx)}
                              aria-label={`Remove ${file.name}`}
                              className="btn btn-sm btn-outline-danger"
                            >
                              Remove
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  {extractingDocs && (
                    <div
                      role="status"
                      className="alert alert-light border d-flex align-items-center gap-2 py-2 px-3 small mb-0"
                    >
                      <span
                        className="spinner-border spinner-border-sm text-primary flex-shrink-0"
                        aria-hidden="true"
                      />
                      <span>Reading uploaded document to auto-fill Event Proposal Details...</span>
                    </div>
                  )}

                  {!extractingDocs && extractionStatus && (
                    <div
                      role="status"
                      className={`alert ${
                        extractionStatus.tone === "success"
                          ? "alert-success"
                          : extractionStatus.tone === "warning"
                          ? "alert-warning"
                          : "alert-light border"
                      } py-2 px-3 small mb-0`}
                    >
                      <div className="d-flex flex-wrap align-items-start justify-content-between gap-2">
                        <div className="d-flex align-items-start gap-2">
                          <i
                            className={`bi ${
                              extractionStatus.tone === "success"
                                ? "bi-check-circle"
                                : extractionStatus.tone === "warning"
                                ? "bi-exclamation-triangle"
                                : "bi-info-circle"
                            } mt-1 flex-shrink-0`}
                            aria-hidden="true"
                          />
                          <div>
                            <div className="fw-medium">{extractionStatus.message}</div>
                            {extractionStatus.detail && (
                              <div className="mt-1 opacity-75">{extractionStatus.detail}</div>
                            )}
                          </div>
                        </div>
                        {selectedFiles.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void runDocumentAutoFill(selectedFiles, true)}
                            className="btn btn-sm btn-outline-secondary bg-white flex-shrink-0"
                          >
                            <i className="bi bi-arrow-repeat me-1" aria-hidden="true" />
                            Re-read Form
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {editingEvent &&
                    selectedFiles.length === 0 &&
                    existingCarriedFiles.length > 0 && (
                      <div className="form-text">
                        {existingCarriedFiles.length} previously uploaded file(s) will be preserved
                        unless you upload replacements above.
                      </div>
                    )}
                </div>

                {/* STEP 2: EVENT PROPOSAL DETAILS (Auto-filled from Step 1, editable for review) */}
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                  <div>
                    <h3 className="h6 mb-0 fw-semibold">2. Event Proposal Details</h3>
                    <div className="text-muted small">
                      Review or edit the auto-filled event details below before submitting.
                    </div>
                  </div>
                </div>

                <div className="row g-3">
                  <div className="col-md-6">
                    <label htmlFor="prop-title" className="form-label">
                      Event Title <span className="text-danger">*</span>
                    </label>
                    <input
                      id="prop-title"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g., Annual Tech Hackathon"
                      className="form-control"
                    />
                  </div>
                  <div className="col-md-6">
                    <label htmlFor="prop-org" className="form-label">
                      Organization <span className="text-danger">*</span>
                    </label>
                    <input
                      id="prop-org"
                      required
                      value={organization}
                      onChange={(e) => setOrganization(e.target.value)}
                      placeholder="e.g., Computer Science Society"
                      className="form-control"
                    />
                  </div>

                  <div className="col-md-4">
                    <label htmlFor="prop-date" className="form-label">
                      Event Date <span className="text-danger">*</span>
                    </label>
                    <input
                      id="prop-date"
                      type="date"
                      required
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="form-control"
                    />
                  </div>
                  <div className="col-md-4">
                    <label htmlFor="prop-start" className="form-label">
                      Start Time <span className="text-danger">*</span>
                    </label>
                    <input
                      id="prop-start"
                      type="time"
                      required
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="form-control"
                    />
                  </div>
                  <div className="col-md-4">
                    <label htmlFor="prop-end" className="form-label">
                      End Time <span className="text-danger">*</span>
                    </label>
                    <input
                      id="prop-end"
                      type="time"
                      required
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      className="form-control"
                    />
                  </div>

                  <div className="col-md-6">
                    <label htmlFor="prop-venue" className="form-label">
                      Venue <span className="text-danger">*</span>
                    </label>
                    <input
                      id="prop-venue"
                      required
                      value={venue}
                      onChange={(e) => setVenue(e.target.value)}
                      placeholder="e.g., Multipurpose Hall 1"
                      className="form-control"
                    />
                  </div>
                  <div className="col-md-6">
                    <label htmlFor="prop-attendees" className="form-label">
                      Expected Attendees
                    </label>
                    <input
                      id="prop-attendees"
                      type="number"
                      min={1}
                      value={expectedAttendees}
                      onChange={(e) => setExpectedAttendees(e.target.value)}
                      placeholder="e.g., 150"
                      className="form-control"
                    />
                  </div>

                  {/* Routing Metadata Only: With-Budget / No-Budget + External Guests */}
                  <div className="col-md-6">
                    <label htmlFor="prop-budget-type" className="form-label">
                      Proposal Routing Classification
                    </label>
                    <select
                      id="prop-budget-type"
                      value={budgetDeclaration}
                      onChange={(e) => setBudgetDeclaration(e.target.value as BudgetDeclaration)}
                      className="form-select"
                    >
                      <option value="no_budget">No-Budget Activity</option>
                      <option value="with_budget">With-Budget Activity</option>
                    </select>
                    <div className="form-text">Used for clearance routing classification only.</div>
                  </div>
                  <div className="col-md-6 d-flex align-items-center pt-md-3">
                    <label
                      htmlFor="prop-ext-guests"
                      className="border rounded p-3 w-100 bg-light d-flex align-items-center gap-2 mb-0"
                      style={{ cursor: "pointer" }}
                    >
                      <input
                        id="prop-ext-guests"
                        type="checkbox"
                        checked={hasExternalGuests}
                        onChange={(e) => setHasExternalGuests(e.target.checked)}
                        className="form-check-input m-0 flex-shrink-0"
                      />
                      <span className="small fw-medium">
                        Includes External Guests or Speakers
                      </span>
                    </label>
                  </div>

                  <div className="col-12">
                    <label htmlFor="prop-desc" className="form-label">
                      Description &amp; Program Objectives
                    </label>
                    <textarea
                      id="prop-desc"
                      rows={3}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Summarize objectives, schedule highlights, and target participants..."
                      className="form-control"
                    />
                  </div>

                  <div className="col-12">
                    <label htmlFor="prop-reglink" className="form-label">
                      Registration Link (Optional)
                    </label>
                    <input
                      id="prop-reglink"
                      type="url"
                      value={regLink}
                      onChange={(e) => setRegLink(e.target.value)}
                      placeholder="https://forms.gle/..."
                      className="form-control"
                    />
                  </div>

                  {formError && (
                    <div className="col-12">
                      <div role="alert" className="alert alert-danger py-2 px-3 small mb-0">
                        <i className="bi bi-exclamation-circle me-2" aria-hidden="true" />
                        {formError}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="card-footer d-flex flex-wrap justify-content-end gap-2">
                {editingEvent && (
                  <button
                    type="button"
                    onClick={() => {
                      resetForm();
                      setActiveNav("submitted");
                    }}
                    className="btn btn-outline-secondary"
                  >
                    Cancel
                  </button>
                )}
                <button type="submit" disabled={submitting} className="btn btn-primary">
                  {submitting ? (
                    <>
                      <span className="spinner-border spinner-border-sm me-2" />
                      {editingEvent ? "Resubmitting..." : "Submitting..."}
                    </>
                  ) : (
                    <>
                      <i className="bi bi-send me-2" aria-hidden="true" />
                      {editingEvent ? "Save Changes & Resubmit" : "Submit Proposal"}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>

          {/* Right Column: Compliance Checklist & Revision Remarks */}
          <div className="col-lg-4 d-flex flex-column gap-4">
            {editingEvent && (
              <div className="card border-warning">
                <div className="card-header bg-warning bg-opacity-10">
                  <h2 className="h6 card-title mb-0 text-warning-emphasis">
                    <i className="bi bi-exclamation-triangle me-2" aria-hidden="true" />
                    Revision Requested
                  </h2>
                </div>
                <div className="card-body small" style={{ whiteSpace: "pre-line" }}>
                  {editingEvent.admin_feedback ||
                    "Please address reviewer remarks and resubmit with updated files."}
                </div>
              </div>
            )}

            <div className="card">
              <div className="card-header">
                <h2 className="h6 card-title mb-0">
                  <i className="bi bi-list-check me-2 text-primary" aria-hidden="true" />
                  Clearance Submission Checklist
                </h2>
              </div>
              <div className="card-body">
                <ul className="list-unstyled d-flex flex-column gap-3 mb-0 small">
                  <li className="d-flex gap-2">
                    <i className="bi bi-check2-circle text-success flex-shrink-0 mt-1" />
                    <span>
                      <strong>Attach First for Auto-Fill:</strong> Uploading your signed APF
                      automatically fills in the event details below for faster review.
                    </span>
                  </li>
                  <li className="d-flex gap-2">
                    <i className="bi bi-check2-circle text-success flex-shrink-0 mt-1" />
                    <span>
                      <strong>Offline Acting Adviser Signature:</strong> Ensure your Activity
                      Proposal Form (APF) is signed prior to scanning or exporting to PDF.
                    </span>
                  </li>
                  <li className="d-flex gap-2">
                    <i className="bi bi-check2-circle text-success flex-shrink-0 mt-1" />
                    <span>
                      <strong>Venue Waivers:</strong> Attach Participant Waivers when booking
                      Multipurpose Hall 1 (MPH1) or off-campus venues.
                    </span>
                  </li>
                  <li className="d-flex gap-2">
                    <i className="bi bi-check2-circle text-success flex-shrink-0 mt-1" />
                    <span>
                      <strong>Consistent Metadata:</strong> Verify event title, date, schedule, and
                      venue match the attached proposal document.
                    </span>
                  </li>
                  <li className="d-flex gap-2">
                    <i className="bi bi-check2-circle text-success flex-shrink-0 mt-1" />
                    <span>
                      <strong>Attachment Limits:</strong> Up to 5 files (PDF, PNG, or JPEG), max 15
                      MB each.
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeNav === "submitted" && (() => {
        const inspectedProposal =
          expandedEventId != null
            ? events.find((ev) => ev.event_id === expandedEventId) || null
            : null;
        const inspectedDecoded = inspectedProposal
          ? decodeProposalDescription(inspectedProposal.description)
          : null;
        const inspectedNeedsRev = inspectedProposal
          ? isRevisionStatus(inspectedProposal.status)
          : false;
        const inspectedApproved = inspectedProposal
          ? inspectedProposal.status === "approved" || inspectedProposal.status === "completed"
          : false;
        const inspectedRouting = inspectedProposal
          ? getEventBudgetDeclaration(inspectedProposal)
          : "no_budget";

        const handleCopyHash = async (evId: number, hash: string) => {
          try {
            await navigator.clipboard.writeText(hash);
            setCopiedHashId(evId);
            window.setTimeout(() => setCopiedHashId(null), 1800);
          } catch {
            // Ignore clipboard permission errors
          }
        };

        return (
          <div className="d-flex flex-column gap-4">
            {formSuccess && (
              <div className="alert alert-success py-2 px-3 small d-flex align-items-center justify-content-between mb-0">
                <span>
                  <i className="bx bx-check-circle me-2" aria-hidden="true" />
                  {formSuccess}
                </span>
                <button
                  type="button"
                  className="btn-close btn-sm"
                  onClick={() => setFormSuccess("")}
                  aria-label="Dismiss"
                />
              </div>
            )}

            {/* Compact 4-Cell Summary Strip */}
            <div className="cs-metric-strip" aria-label="Submitted proposals summary">
              <div className="cs-metric-cell">
                <div className="cs-metric-label">Total Submitted</div>
                <div className="cs-metric-value">{events.length}</div>
                <div className="cs-metric-sub">All proposals</div>
              </div>
              <div className="cs-metric-cell">
                <div className="cs-metric-label">Pending Review</div>
                <div className="cs-metric-value">{pendingCount}</div>
                <div className="cs-metric-sub">Awaiting decision</div>
              </div>
              <div className="cs-metric-cell">
                <div className="cs-metric-label">Needs Revision</div>
                <div className="cs-metric-value text-warning-emphasis">{revisionEvents.length}</div>
                <div className="cs-metric-sub">Action required</div>
              </div>
              <div className="cs-metric-cell">
                <div className="cs-metric-label">Approved</div>
                <div className="cs-metric-value text-success">{approvedCount}</div>
                <div className="cs-metric-sub">Cleared &amp; endorsed</div>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div className="row align-items-center g-2">
                  <div className="col">
                    <h2 className="h5 card-title mb-0">Submitted Proposals</h2>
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
                        aria-label="Filter proposals by status"
                        value={submittedFilter}
                        onChange={(e) =>
                          setSubmittedFilter(
                            e.target.value as
                              | "all"
                              | "pending"
                              | "revision"
                              | "approved"
                              | "rejected"
                          )
                        }
                        className="form-select form-select-sm"
                        style={{ width: 165 }}
                      >
                        <option value="all">All Status ({events.length})</option>
                        <option value="pending">Pending ({pendingCount})</option>
                        <option value="revision">Needs Revision ({revisionEvents.length})</option>
                        <option value="approved">Approved ({approvedCount})</option>
                        <option value="rejected">Rejected ({rejectedCount})</option>
                      </select>

                      <select
                        aria-label="Sort submitted proposals"
                        value={submittedSort}
                        onChange={(e) =>
                          setSubmittedSort(e.target.value as "newest" | "event_date" | "title")
                        }
                        className="form-select form-select-sm"
                        style={{ width: 155 }}
                      >
                        <option value="newest">Sort: Newest</option>
                        <option value="event_date">Sort: Event Date</option>
                        <option value="title">Sort: Title (A–Z)</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              <div className="card-body p-0">
                {filteredSubmitted.length === 0 ? (
                  <div className="py-5 px-3 text-center">
                    <div className="fw-semibold text-heading mb-1">
                      {events.length === 0
                        ? "No event proposals submitted yet"
                        : "No proposals match this filter"}
                    </div>
                    <p className="small text-muted mb-3">
                      {events.length === 0
                        ? "Attach your signed Activity Proposal Form to submit your first event."
                        : "Adjust the status filter or clear the search bar to see other submissions."}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        resetForm();
                        setActiveNav("submit");
                      }}
                      className="btn btn-sm btn-primary"
                    >
                      Submit Proposal
                    </button>
                  </div>
                ) : (
                  <div className="table-responsive">
                    <table className="table table-hover align-middle mb-0 metis-orders-table">
                      <thead className="table-light">
                        <tr>
                          <th>Proposal #</th>
                          <th>Schedule &amp; Venue</th>
                          <th>Submitted Files</th>
                          <th>Routing</th>
                          <th>Status</th>
                          <th className="text-end">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredSubmitted.map((item) => {
                          const decoded = decodeProposalDescription(item.description);
                          const needsRev = isRevisionStatus(item.status);
                          const routing = getEventBudgetDeclaration(item);
                          const isSelected = expandedEventId === item.event_id;
                          const primaryFile = decoded.files[0];
                          const extraFileCount = Math.max(0, decoded.files.length - 1);

                          return (
                            <tr
                              key={item.event_id}
                              onClick={() => setExpandedEventId(item.event_id)}
                              className={isSelected ? "table-active" : undefined}
                              style={{ cursor: "pointer" }}
                            >
                              <td>
                                <div className="fw-medium text-heading">{item.title}</div>
                                <small className="text-muted">
                                  <span className="font-monospace">ID: #{item.event_id}</span>{" "}
                                  &middot; {item.organization || "Student Organization"}
                                </small>
                              </td>
                              <td className="small">
                                <div className="fw-medium text-heading tabular-nums">
                                  {formatEventDateDisplay(item.event_date)}
                                </div>
                                <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                                  <span className="tabular-nums">
                                    {item.start_time || "--"} – {item.end_time || "--"}
                                  </span>{" "}
                                  &middot; {item.venue || "No venue"}
                                </div>
                              </td>
                              <td onClick={(e) => e.stopPropagation()}>
                                {primaryFile ? (
                                  <div className="d-flex flex-wrap align-items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const url = carriedAttachmentToBlobUrl(primaryFile);
                                        if (url) window.open(url, "_blank", "noopener,noreferrer");
                                      }}
                                      className="cs-file-link"
                                      title={`Open ${primaryFile.name}`}
                                    >
                                      <i className="bx bx-file-blank flex-shrink-0" aria-hidden="true" />
                                      <span className="text-truncate">{primaryFile.name}</span>
                                    </button>
                                    {extraFileCount > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => setExpandedEventId(item.event_id)}
                                        className="btn btn-link btn-sm p-0 text-decoration-none small text-muted tabular-nums"
                                      >
                                        +{extraFileCount} more
                                      </button>
                                    )}
                                  </div>
                                ) : item.document_path ? (
                                  <button
                                    type="button"
                                    onClick={() => setExpandedEventId(item.event_id)}
                                    className="cs-file-link"
                                  >
                                    <i className="bx bx-file-blank flex-shrink-0" aria-hidden="true" />
                                    <span className="text-truncate">
                                      {item.document_path.split("/").pop() || "Proposal file"}
                                    </span>
                                  </button>
                                ) : (
                                  <span className="small text-muted">No files</span>
                                )}
                              </td>
                              <td className="text-nowrap">
                                <span className="badge rounded-pill bg-secondary">
                                  {routing === "with_budget" ? "With-Budget" : "No-Budget"}
                                </span>
                              </td>
                              <td>
                                <StatusBadge status={item.status} />
                              </td>
                              <td
                                className="text-end pe-4"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="d-inline-flex align-items-center gap-2">
                                  {needsRev && (
                                    <button
                                      type="button"
                                      onClick={() => handleStartEditProposal(item)}
                                      className="btn btn-sm btn-primary py-0 px-2"
                                      style={{ fontSize: "0.78rem", height: 28 }}
                                    >
                                      Edit &amp; Resubmit
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setExpandedEventId(item.event_id)}
                                    className="btn btn-sm btn-outline-secondary py-0 px-2"
                                    style={{ fontSize: "0.78rem", height: 28 }}
                                  >
                                    Details
                                  </button>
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

            {inspectedProposal && inspectedDecoded && (
              <div
                className="cs-drawer-backdrop"
                role="dialog"
                aria-modal="true"
                aria-label={`Proposal details for ${inspectedProposal.title}`}
                onClick={() => setExpandedEventId(null)}
              >
                <div
                  className="cs-drawer-panel"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="cs-drawer-header">
                    <div className="d-flex align-items-center gap-2 min-w-0">
                      <span className="font-monospace small text-muted">
                        #{inspectedProposal.event_id}
                      </span>
                      <StatusBadge status={inspectedProposal.status} />
                    </div>
                    <button
                      type="button"
                      className="btn-close"
                      onClick={() => setExpandedEventId(null)}
                      aria-label="Close proposal details"
                    />
                  </div>

                  <div className="cs-drawer-body d-flex flex-column gap-4">
                    <div>
                      <h2 className="h5 fw-bold text-heading mb-1">
                        {inspectedProposal.title}
                      </h2>
                      <div className="small text-muted">
                        {inspectedProposal.organization || "Student Organization"}
                      </div>
                    </div>

                    {inspectedNeedsRev && (
                      <div className="alert alert-warning mb-0 small">
                        <div className="fw-semibold mb-1">Reviewer Revision Notes</div>
                        <div style={{ whiteSpace: "pre-line" }}>
                          {inspectedProposal.admin_feedback ||
                            "Updates requested before clearance endorsement."}
                        </div>
                      </div>
                    )}

                    {inspectedApproved && (
                      <div className="border border-success-subtle rounded p-3 bg-light small d-flex flex-column gap-2">
                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                          <span className="fw-semibold text-success">
                            Institutional Clearance Endorsement
                          </span>
                          <span className="cs-status-tag cs-status-approved">RA 8792 Signed</span>
                        </div>
                        {inspectedProposal.clearance_hash && (
                          <div>
                            <div className="d-flex justify-content-between align-items-center mb-1">
                              <span className="text-muted" style={{ fontSize: "0.75rem" }}>
                                Verification Hash (SHA-256)
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyHash(
                                    inspectedProposal.event_id,
                                    inspectedProposal.clearance_hash!
                                  )
                                }
                                className="btn btn-sm btn-link p-0 text-decoration-none small"
                              >
                                {copiedHashId === inspectedProposal.event_id ? "Copied" : "Copy"}
                              </button>
                            </div>
                            <div
                              className="font-monospace bg-white border rounded p-2 text-break text-heading"
                              style={{ fontSize: "0.75rem" }}
                            >
                              {inspectedProposal.clearance_hash}
                            </div>
                          </div>
                        )}
                        <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                          Endorsed and cleared for institutional event scheduling.
                        </div>
                      </div>
                    )}

                    <div className="border rounded overflow-hidden">
                      <div className="row g-0">
                        <div className="col-6 p-3 border-end border-bottom">
                          <div className="small text-muted mb-1">Event Date</div>
                          <div className="small fw-semibold text-heading tabular-nums">
                            {formatEventDateDisplay(inspectedProposal.event_date)}
                          </div>
                        </div>
                        <div className="col-6 p-3 border-bottom">
                          <div className="small text-muted mb-1">Time</div>
                          <div className="small fw-semibold text-heading tabular-nums">
                            {inspectedProposal.start_time || "--"} –{" "}
                            {inspectedProposal.end_time || "--"}
                          </div>
                        </div>
                        <div className="col-6 p-3 border-end">
                          <div className="small text-muted mb-1">Venue</div>
                          <div className="small fw-semibold text-heading">
                            {inspectedProposal.venue || "Unspecified"}
                          </div>
                        </div>
                        <div className="col-6 p-3">
                          <div className="small text-muted mb-1">Routing &amp; Attendees</div>
                          <div className="small fw-semibold text-heading">
                            {inspectedRouting === "with_budget" ? "With-Budget" : "No-Budget"}
                            {inspectedProposal.proposed_attendees
                              ? ` · ${inspectedProposal.proposed_attendees}`
                              : ""}
                          </div>
                        </div>
                      </div>
                    </div>

                    {inspectedDecoded.cleanDescription && (
                      <div>
                        <div className="small fw-semibold text-heading mb-1">
                          Description &amp; Objectives
                        </div>
                        <p className="small text-secondary mb-0" style={{ lineHeight: 1.6 }}>
                          {inspectedDecoded.cleanDescription}
                        </p>
                      </div>
                    )}

                    {(inspectedProposal.external_registration_link ||
                      inspectedProposal.registration_link) && (
                      <div>
                        <div className="small fw-semibold text-heading mb-1">
                          Registration Link
                        </div>
                        <a
                          href={
                            inspectedProposal.external_registration_link ||
                            inspectedProposal.registration_link
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="small text-break"
                        >
                          {inspectedProposal.external_registration_link ||
                            inspectedProposal.registration_link}
                        </a>
                      </div>
                    )}

                    <ProposalDocumentPreview
                      carriedFiles={inspectedDecoded.files}
                      documentBucket={inspectedProposal.document_bucket}
                      documentPath={inspectedProposal.document_path}
                      waiverPath={inspectedProposal.waiver_path}
                      compact
                      title="Submitted Files"
                    />
                  </div>

                  <div className="cs-drawer-footer">
                    {inspectedNeedsRev && (
                      <button
                        type="button"
                        onClick={() => {
                          setExpandedEventId(null);
                          handleStartEditProposal(inspectedProposal);
                        }}
                        className="btn btn-sm btn-primary me-auto"
                      >
                        Edit &amp; Resubmit Proposal
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setExpandedEventId(null)}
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

      {activeNav === "reports" && (
        <div className="d-flex flex-column gap-4">
          <div className="cs-metric-strip" aria-label="Organization event report metrics">
            <div className="cs-metric-cell">
              <div className="cs-metric-label">Org Events</div>
              <div className="cs-metric-value">{reportsBundle?.kpis.totalEvents ?? 0}</div>
              <div className="cs-metric-sub">Read-only scope</div>
            </div>
            <div className="cs-metric-cell">
              <div className="cs-metric-label">Responses</div>
              <div className="cs-metric-value">{reportsBundle?.kpis.totalAnswered ?? 0}</div>
              <div className="cs-metric-sub">Attendee evaluations</div>
            </div>
            <div className="cs-metric-cell">
              <div className="cs-metric-label">Participation</div>
              <div className="cs-metric-value">
                {reportsBundle?.kpis.overallParticipationRate ?? 0}%
              </div>
              <div className="cs-metric-sub">Turnout rate</div>
            </div>
            <div className="cs-metric-cell">
              <div className="cs-metric-label">Mean Rating</div>
              <div className="cs-metric-value">
                {reportsBundle?.kpis.overallMeanRating != null
                  ? `${reportsBundle.kpis.overallMeanRating.toFixed(1)} / 5`
                  : "–"}
              </div>
              <div className="cs-metric-sub">Post-event score</div>
            </div>
          </div>

          {reportsBundle && reportsBundle.rows.length > 0 && (
            <div className="card">
              <div className="card-header d-flex justify-content-between align-items-center">
                <h2 className="h5 card-title mb-0">Target Attendees vs. Evaluation Responses</h2>
                <span className="badge bg-light text-secondary border">Read-Only</span>
              </div>
              <div className="card-body">
                <MetisApexChart options={orgTurnoutChartOptions} height={280} />
              </div>
            </div>
          )}

          {!reportsBundle || reportsBundle.rows.length === 0 ? (
            <div className="card">
              <div className="card-body py-5 text-center text-muted">
                <i className="bi bi-bar-chart fs-2 d-block mb-2 opacity-50" />
                <div className="fw-medium text-body">No organization event reports yet</div>
                <div className="small">
                  Turnout and post-event evaluation summaries for{" "}
                  {currentUser?.organization || "your organization"} will appear here once events
                  are approved and evaluated.
                </div>
              </div>
            </div>
          ) : (
            <div className="d-flex flex-column gap-3">
              {reportsBundle.rows.map((row) => (
                <div key={row.eventId} className="card">
                  <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <div>
                      <h2 className="h6 card-title mb-0 fw-semibold">{row.title}</h2>
                      <small className="text-muted">
                        {formatEventDateDisplay(row.eventDate)} &middot; {row.venue}
                      </small>
                    </div>
                    <StatusBadge status={row.status} />
                  </div>
                  <div className="card-body d-flex flex-column gap-3">
                    <div className="row g-3 text-center">
                      <div className="col-6 col-md-3">
                        <div className="border rounded p-2 bg-light">
                          <div className="small text-muted">Target</div>
                          <div className="fw-semibold tabular-nums">
                            {row.targetAttendees || "–"}
                          </div>
                        </div>
                      </div>
                      <div className="col-6 col-md-3">
                        <div className="border rounded p-2 bg-light">
                          <div className="small text-muted">Responses</div>
                          <div className="fw-semibold tabular-nums">{row.responsesCount}</div>
                        </div>
                      </div>
                      <div className="col-6 col-md-3">
                        <div className="border rounded p-2 bg-light">
                          <div className="small text-muted">Participation</div>
                          <div className="fw-semibold tabular-nums">{row.participationRate}%</div>
                        </div>
                      </div>
                      <div className="col-6 col-md-3">
                        <div className="border rounded p-2 bg-light">
                          <div className="small text-muted">Mean Rating</div>
                          <div className="fw-semibold tabular-nums">
                            {row.meanRating !== null ? `${row.meanRating.toFixed(1)} / 5` : "–"}
                          </div>
                        </div>
                      </div>
                    </div>

                    {row.aiFeedbackAnalysis ? (
                      <div className="border rounded p-3 bg-light d-flex flex-column gap-3 small">
                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                          <span className="fw-semibold">Post-Event Feedback Summary</span>
                          <span
                            className={`badge ${
                              row.aiFeedbackAnalysis.overallSentiment === "Positive"
                                ? "bg-success"
                                : row.aiFeedbackAnalysis.overallSentiment === "Mixed"
                                ? "bg-warning text-dark"
                                : "bg-danger"
                            }`}
                          >
                            {row.aiFeedbackAnalysis.overallSentiment} &middot;{" "}
                            {row.aiFeedbackAnalysis.sentimentScore}/100
                          </span>
                        </div>
                        <p className="mb-0 text-muted">{row.aiFeedbackAnalysis.executiveSummary}</p>
                        <div className="row g-3">
                          <div className="col-md-4">
                            <div className="bg-white border rounded p-3 h-100">
                              <div className="fw-semibold text-success mb-1">Key Strengths</div>
                              <ul className="ps-3 mb-0 text-muted">
                                {row.aiFeedbackAnalysis.keyStrengths.map((s, i) => (
                                  <li key={i}>{s}</li>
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
                                {row.aiFeedbackAnalysis.areasForImprovement.map((s, i) => (
                                  <li key={i}>{s}</li>
                                ))}
                              </ul>
                            </div>
                          </div>
                          <div className="col-md-4">
                            <div className="bg-white border rounded p-3 h-100">
                              <div className="fw-semibold text-primary mb-1">Recommendations</div>
                              <ul className="ps-3 mb-0 text-muted">
                                {row.aiFeedbackAnalysis.actionableRecommendations.map((s, i) => (
                                  <li key={i}>{s}</li>
                                ))}
                              </ul>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="small text-muted">
                        {row.responsesCount > 0
                          ? "Attendee responses recorded. Executive feedback summary will appear once generated by reviewers."
                          : "No attendee evaluation responses submitted for this event yet."}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* CDESK Record Detail Modal for reading full announcement (100% opaque, color-coded) */}
      {selectedAnnouncement && (() => {
        const detailStyle = classifyNoticeStyle(
          selectedAnnouncement,
          announcements[0]?.id === selectedAnnouncement.id && selectedAnnouncement.id > 0
        );
        return (
          <div
            className={`metis-react-modal-backdrop cdesk-detail-modal ${detailStyle.toneClass}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="cdesk-notice-detail-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedAnnouncement(null);
            }}
          >
            <div className="modal-dialog modal-dialog-centered modal-lg">
              <div className="modal-content">
                <div className="modal-header">
                  <div className="d-flex align-items-center gap-2 min-w-0">
                    <span className="cdesk-board-icon-wrap" aria-hidden="true">
                      <img
                        src="/assets/img/cdesk-megaphone.svg"
                        alt=""
                        width={18}
                        height={18}
                        className="cdesk-board-icon"
                      />
                    </span>
                    <div className="min-w-0">
                      <div className="d-flex align-items-center gap-2 mb-1">
                        <span className={`cdesk-notice-tag ${detailStyle.tagClass}`}>
                          {detailStyle.tagLabel}
                        </span>
                        <small className="text-muted tabular-nums">
                          {selectedAnnouncement.id > 0
                            ? `Notice #${selectedAnnouncement.id}`
                            : "Standing Policy"}
                        </small>
                      </div>
                      <h2
                        id="cdesk-notice-detail-title"
                        className="modal-title h6 mb-0 fw-semibold"
                      >
                        {selectedAnnouncement.title}
                      </h2>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-close flex-shrink-0"
                    aria-label="Close notice detail"
                    onClick={() => setSelectedAnnouncement(null)}
                  />
                </div>
                <div className="modal-body d-flex flex-column gap-3">
                  <div className="row g-2">
                    <div className="col-sm-5">
                      <div className="cdesk-detail-label">Source Office</div>
                      <div className="cdesk-detail-field">{detailStyle.sourceLabel}</div>
                    </div>
                    <div className="col-sm-4">
                      <div className="cdesk-detail-label">Category</div>
                      <div className="cdesk-detail-field">{detailStyle.categoryLabel}</div>
                    </div>
                    <div className="col-sm-3">
                      <div className="cdesk-detail-label">Published</div>
                      <div className="cdesk-detail-field tabular-nums">
                        {selectedAnnouncement.created_at}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="cdesk-detail-label">Announcement Message</div>
                    <div className="cdesk-detail-message">{selectedAnnouncement.content}</div>
                  </div>

                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 pt-2 border-top small text-muted">
                    <span>
                      Read status:{" "}
                      <strong
                        className={
                          readNoticeMap[selectedAnnouncement.id]
                            ? "text-success"
                            : "text-warning-emphasis"
                        }
                      >
                        {readNoticeMap[selectedAnnouncement.id]
                          ? `✓ Read (${readNoticeMap[selectedAnnouncement.id]})`
                          : "Unread"}
                      </strong>
                    </span>
                    <span>Audience: All Activity Facilitators</span>
                  </div>
                </div>
                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary"
                    onClick={() => toggleNoticeReadState(selectedAnnouncement.id)}
                  >
                    {readNoticeMap[selectedAnnouncement.id] ? "Mark as Unread" : "Mark as Read"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => setSelectedAnnouncement(null)}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </MetisShell>
  );
}
