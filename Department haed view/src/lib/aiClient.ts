/// <reference types="vite/client" />

const ENV_API_URL = (
  import.meta.env.VITE_AI_API_URL ||
  import.meta.env.VITE_AI_BACKEND_URL ||
  ""
)
  .trim()
  .replace(/\/$/, "");

const DEFAULT_DEPLOYED_BACKEND_URL = "https://bacxnabacx-pbl-notified-backend.vercel.app";

export const DEFAULT_STORAGE_BUCKET = "proposal-documents";

function isLocalhostHost(): boolean {
  if (typeof window === "undefined") return true;
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1";
}

function isPlaceholderUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes("your-backend-project.vercel.app") ||
    lower.includes("your-ai-backend.vercel.app") ||
    lower.includes("your-backend.vercel.app")
  );
}

export function getAiBackendUrl(): string {
  if (ENV_API_URL && !isPlaceholderUrl(ENV_API_URL)) return ENV_API_URL;
  return isLocalhostHost() ? "http://localhost:4000" : DEFAULT_DEPLOYED_BACKEND_URL;
}

export function isAiBackendConfigured(): boolean {
  return Boolean(getAiBackendUrl());
}

function requireAiBackendUrl(): string {
  const baseUrl = getAiBackendUrl();
  if (!baseUrl) {
    throw new Error("The backend service is not configured for this environment.");
  }
  return baseUrl;
}

// ============================================================================
// Shared Types (1:1 with backend/src/schemas/aiSchemas.ts — UC-03..UC-08)
// ============================================================================

export type BudgetDeclaration = "with_budget" | "no_budget";

export interface ProposalExtractionResult {
  title: string | null;
  organization: string | null;
  eventDate: string | null;
  startTime: string | null;
  endTime: string | null;
  venue: string | null;
  expectedAttendees: number | null;
  budgetDeclaration: BudgetDeclaration | null;
  hasExternalGuests: boolean | null;
  description: string | null;
  registrationLink: string | null;
  documentDetected: string;
  adviserSignatureDetected: boolean;
  notes: string;
  _meta?: {
    modelUsed?: string;
    source?: "extract-proposal" | "prescreen-fallback";
    inspectedFiles?: Array<{ filename: string; mimeType: string }>;
  };
}

export interface SignatureCheckResult {
  signaturesDetected: boolean;
  detectedSignatories: string[];
  missingSignatureLines: string[];
  visualNotes: string;
}

export interface ChecklistEvaluationItem {
  requirement: string;
  met: boolean;
  evidence: string;
}

export interface ExecutiveEventSummary {
  headline: string;
  overview: string;
  keyHighlights: string[];
}

export interface FormComplianceSummary {
  apfDetected: boolean;
  apfFormVersion: string;
  adviserSignaturePresent: boolean;
  waiversRequired: boolean;
  waiversAttached: boolean;
  detectedActivityNature: string;
  conditionalFormsTriggered: string[];
}

export interface PreScreenResult {
  auditStatus?: "COMPLETE" | "DEFECTIVE";
  verdictMessage?: string;
  eventSummary?: ExecutiveEventSummary;
  overallStatus: "PASSED" | "NEEDS_REVISION" | "FLAGGED";
  completenessScore: number;
  formCompliance?: FormComplianceSummary;
  missingFiles?: string[];
  missingFields?: string[];
  signatureCheck: SignatureCheckResult;
  checklistEvaluation: ChecklistEvaluationItem[];
  inconsistencies: string[];
  reviewerSummary: string;
  _meta?: {
    modelUsed?: string;
    inspectedFiles?: Array<{ filename: string; mimeType: string }>;
    persisted?: boolean;
  };
}

export function deriveAuditStatus(result: PreScreenResult): "COMPLETE" | "DEFECTIVE" {
  if (result.auditStatus === "COMPLETE" || result.auditStatus === "DEFECTIVE") {
    return result.auditStatus;
  }
  const hasDefects =
    !result.signatureCheck?.signaturesDetected ||
    (result.signatureCheck?.missingSignatureLines?.length || 0) > 0 ||
    (result.missingFiles?.length || 0) > 0 ||
    (result.missingFields?.length || 0) > 0 ||
    (result.inconsistencies?.length || 0) > 0 ||
    (result.checklistEvaluation || []).some((c) => !c.met) ||
    result.overallStatus !== "PASSED";
  return hasDefects ? "DEFECTIVE" : "COMPLETE";
}

export interface CategorizedDefect {
  category: "Missing File" | "Missing Signature" | "Missing Section" | "Inconsistency";
  detail: string;
}

export function extractDefectItems(result: PreScreenResult): CategorizedDefect[] {
  const defects: CategorizedDefect[] = [];
  for (const file of result.missingFiles || []) {
    defects.push({ category: "Missing File", detail: file });
  }
  if (
    !result.signatureCheck?.signaturesDetected &&
    (result.signatureCheck?.missingSignatureLines?.length || 0) === 0
  ) {
    defects.push({
      category: "Missing Signature",
      detail: "No handwritten/digital signatures or official stamps were detected on the attached document(s).",
    });
  }
  for (const line of result.signatureCheck?.missingSignatureLines || []) {
    defects.push({ category: "Missing Signature", detail: line });
  }
  for (const field of result.missingFields || []) {
    defects.push({ category: "Missing Section", detail: field });
  }
  for (const inc of result.inconsistencies || []) {
    defects.push({ category: "Inconsistency", detail: inc });
  }
  if (defects.length === 0) {
    for (const row of result.checklistEvaluation || []) {
      if (!row.met) {
        defects.push({
          category: "Missing Section",
          detail: `${row.requirement}: ${row.evidence}`,
        });
      }
    }
  }
  return defects;
}

export function formatDefectsForRevisionNote(result: PreScreenResult): string {
  const defects = extractDefectItems(result);
  if (defects.length === 0) {
    return result.verdictMessage || result.reviewerSummary || "Please review and update your submission.";
  }
  const lines = defects.map((d) => `- [${d.category}] ${d.detail}`);
  return `Please address the following items before resubmitting:\n${lines.join("\n")}`;
}

export interface TriageResult {
  priorityTier: "P1" | "P2" | "P3";
  complexityScore: number;
  riskFlags: string[];
  rationale: string;
}

export interface BatchTriageItem extends TriageResult {
  eventId: number;
}

export type GeneratedQuestionType = "rating_1_to_5" | "multiple_choice" | "open_text";

export interface GeneratedSurveyQuestion {
  id: string;
  text: string;
  type: GeneratedQuestionType;
  required: boolean;
  options: string[];
}

export interface GeneratedSurveyResult {
  surveyTitle: string;
  description: string;
  questions: GeneratedSurveyQuestion[];
}

export interface SurveyResponseEntry {
  id?: string;
  respondentRole?: string;
  rating?: number;
  comment?: string;
  answers?: Record<string, string | number>;
  submittedAt?: string;
}

export interface SurveyDiagnosticsResult {
  overallSentiment: "Positive" | "Mixed" | "Negative";
  sentimentScore: number;
  keyStrengths: string[];
  areasForImprovement: string[];
  actionableRecommendations: string[];
  executiveSummary: string;
}

export interface ProposalFormMetadata {
  title?: string;
  organization?: string;
  eventDate?: string;
  startTime?: string;
  endTime?: string;
  venue?: string;
  description?: string;
  expectedAttendees?: number;
  hasExternalGuests?: boolean;
  budgetDeclaration?: BudgetDeclaration;
}

export interface TriageProposalInput {
  eventId?: number;
  title: string;
  organization?: string;
  eventDate?: string;
  daysUntilEvent?: number;
  venue?: string;
  description?: string;
  expectedCrowdSize?: number;
  hasExternalGuests?: boolean;
  tags?: string[];
}

export interface SurveyGeneratorInput {
  eventId?: number;
  eventTitle: string;
  category?: string;
  organization?: string;
  venue?: string;
  objectives: string;
  questionCount?: number;
}

export interface SurveyDiagnosticsInput {
  eventId?: number;
  eventTitle: string;
  organization?: string;
  eventDate?: string;
  averageRating?: number;
  totalResponses?: number;
  responses: SurveyResponseEntry[];
}

export interface StoredEventDocumentMeta {
  index: number;
  filename: string;
  mimeType: string;
  size: number;
  downloadPath: string;
  downloadUrl: string;
}

export interface EventDocumentsPayload {
  eventId: number;
  documents: StoredEventDocumentMeta[];
  preScreenResult: PreScreenResult | null;
}

// ============================================================================
// Deterministic Date & Logistics Priority Fallback (UC-04 — NO budget factor)
// ============================================================================

export function computeFallbackTriage(proposal: TriageProposalInput): TriageResult {
  let days: number | null =
    typeof proposal.daysUntilEvent === "number" && Number.isFinite(proposal.daysUntilEvent)
      ? Math.round(proposal.daysUntilEvent)
      : null;

  if (days === null && proposal.eventDate) {
    const target = new Date(proposal.eventDate).getTime();
    if (!Number.isNaN(target)) {
      days = Math.round((target - Date.now()) / (1000 * 60 * 60 * 24));
    }
  }

  const crowd = typeof proposal.expectedCrowdSize === "number" ? proposal.expectedCrowdSize : 0;
  const venue = proposal.venue || "";
  const isSpecialVenue =
    /\b(mph\s*1|multipurpose\s+hall|multi-purpose\s+hall|off[-\s]?campus|auditorium|gym)\b/i.test(
      venue
    );
  const external = Boolean(proposal.hasExternalGuests);

  const riskFlags: string[] = [];
  let complexity = 3;

  if (days !== null && days <= 4) {
    riskFlags.push(
      `Short lead time (${days <= 0 ? "imminent/past date" : `${days} day(s) remaining`})`
    );
    complexity += 3;
  } else if (days !== null && days <= 10) {
    riskFlags.push(`Moderate lead time (${days} days remaining)`);
    complexity += 1;
  }

  if (crowd >= 150) {
    riskFlags.push(`Large expected crowd (${crowd} attendees)`);
    complexity += 2;
  } else if (crowd >= 80) {
    complexity += 1;
  }

  if (isSpecialVenue) {
    riskFlags.push(`High-coordination venue (${venue})`);
    complexity += 2;
  }

  if (external) {
    riskFlags.push("External guests / speakers declared");
    complexity += 2;
  }

  let priorityTier: "P1" | "P2" | "P3" = "P3";
  if (
    (days !== null && days <= 4) ||
    ((days === null || days <= 10) && (crowd >= 150 || isSpecialVenue || external))
  ) {
    priorityTier = "P1";
  } else if (
    (days !== null && days <= 14) ||
    crowd >= 50 ||
    isSpecialVenue ||
    external
  ) {
    priorityTier = "P2";
  }

  const rationale =
    priorityTier === "P1"
      ? "Prioritized as P1 based on tight event lead time and/or elevated venue, crowd, or external guest coordination requirements."
      : priorityTier === "P2"
      ? "Assigned P2 standard priority based on upcoming schedule window and moderate campus coordination needs."
      : "Assigned P3 advance priority with sufficient lead time and standard logistical complexity.";

  return {
    priorityTier,
    complexityScore: Math.max(1, Math.min(10, Math.round(complexity))),
    riskFlags,
    rationale,
  };
}

// ============================================================================
// HTTP Helpers (with bounded timeout so UI never hangs)
// ============================================================================

function sanitizeErrorMessage(raw?: string, status?: number): string {
  const defaultMsg =
    status !== undefined
      ? `Service request failed (HTTP ${status}).`
      : "The automated service is temporarily unavailable. Please retry in a moment.";
  if (!raw) return defaultMsg;
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") || trimmed.includes('"error":{')) {
    if (
      trimmed.includes("503") ||
      trimmed.includes("UNAVAILABLE") ||
      trimmed.includes("high demand")
    ) {
      return "The analysis service is experiencing high demand. Please retry in a moment.";
    }
    if (
      trimmed.includes("404") ||
      trimmed.includes("NOT_FOUND") ||
      trimmed.includes("no longer available")
    ) {
      return "The backend service could not find the requested endpoint or model (404).";
    }
    return defaultMsg;
  }
  return trimmed;
}

async function safeFetch(
  url: string,
  init?: RequestInit,
  timeoutMs = 28_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: init?.signal ?? controller.signal,
    });
  } catch (err) {
    console.error("[CampusSync API] Network fetch error:", { url, err });
    throw new Error(
      "The backend service timed out or could not be reached. Please retry in a moment."
    );
  } finally {
    clearTimeout(timer);
  }
}

async function handleApiResponse<T>(url: string, res: Response): Promise<T> {
  let payload: any = null;
  let rawText = "";
  try {
    rawText = await res.text();
    payload = rawText ? JSON.parse(rawText) : null;
  } catch {
    // Non-JSON response
  }
  if (!res.ok) {
    console.error("[CampusSync API] Endpoint error:", {
      url,
      status: res.status,
      error: payload?.error ?? rawText,
    });
    if (res.status === 413) {
      throw new Error(
        "The uploaded file exceeds the serverless payload limit. Please upload a smaller PDF or scan."
      );
    }
    if (res.status === 504) {
      throw new Error("The service timed out while processing this request. Please retry.");
    }
    throw new Error(sanitizeErrorMessage(payload?.error || rawText, res.status));
  }
  return payload as T;
}

export async function uploadEventDocuments(
  eventId: number,
  files: File[],
  preScreenResult?: PreScreenResult | null
): Promise<EventDocumentsPayload | null> {
  const baseUrl = getAiBackendUrl();
  if (!baseUrl || (files.length === 0 && !preScreenResult)) return null;

  try {
    const formData = new FormData();
    files.forEach((f) => formData.append("documents", f));
    if (preScreenResult) {
      formData.append("preScreenResult", JSON.stringify(preScreenResult));
    }

    const res = await safeFetch(
      `${baseUrl}/api/ai/events/${eventId}/documents`,
      { method: "POST", body: formData },
      20_000
    );
    if (!res.ok) return null;
    const data = await res.json();
    return {
      eventId: data.eventId,
      documents: (data.documents || []).map((d: any) => ({
        ...d,
        downloadUrl: `${baseUrl}${d.downloadPath}`,
      })),
      preScreenResult: data.preScreenResult ?? null,
    };
  } catch (err) {
    console.error("[CampusSync API] Document relay upload failed:", err);
    return null;
  }
}

export async function fetchEventDocuments(
  eventId: number
): Promise<EventDocumentsPayload | null> {
  const baseUrl = getAiBackendUrl();
  if (!baseUrl) return null;

  try {
    const res = await safeFetch(
      `${baseUrl}/api/ai/events/${eventId}/documents`,
      undefined,
      10_000
    );
    if (!res.ok) return null;
    const data = await res.json();
    return {
      eventId: data.eventId,
      documents: (data.documents || []).map((d: any) => ({
        ...d,
        downloadUrl: `${baseUrl}${d.downloadPath}`,
      })),
      preScreenResult: data.preScreenResult ?? null,
    };
  } catch (err) {
    console.error("[CampusSync API] Fetch event documents failed:", err);
    return null;
  }
}

const MONTH_NAME_MAP: Record<string, string> = {
  jan: "01",
  january: "01",
  feb: "02",
  february: "02",
  mar: "03",
  march: "03",
  apr: "04",
  april: "04",
  may: "05",
  jun: "06",
  june: "06",
  jul: "07",
  july: "07",
  aug: "08",
  august: "08",
  sep: "09",
  sept: "09",
  september: "09",
  oct: "10",
  october: "10",
  nov: "11",
  november: "11",
  dec: "12",
  december: "12",
};

function parseDateFromText(text: string): string | null {
  const iso = text.match(/\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const mdyNamed = text.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*[-–]\s*\d{1,2})?,?\s+(20\d{2})\b/i
  );
  if (mdyNamed) {
    const mm = MONTH_NAME_MAP[mdyNamed[1].toLowerCase()];
    if (mm) return `${mdyNamed[3]}-${mm}-${mdyNamed[2].padStart(2, "0")}`;
  }

  const dmyNamed = text.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?,?\s+(20\d{2})\b/i
  );
  if (dmyNamed) {
    const mm = MONTH_NAME_MAP[dmyNamed[2].toLowerCase()];
    if (mm) return `${dmyNamed[3]}-${mm}-${dmyNamed[1].padStart(2, "0")}`;
  }

  const slash = text.match(/\b(0?[1-9]|1[0-2])\/(0?[1-9]|[12]\d|3[01])\/(20\d{2})\b/);
  if (slash) {
    return `${slash[3]}-${slash[1].padStart(2, "0")}-${slash[2].padStart(2, "0")}`;
  }

  return null;
}

function to24HourTime(hourRaw: number, minRaw: string, meridiem?: string): string | null {
  let hour = hourRaw;
  const min = Number(minRaw);
  if (!Number.isFinite(hour) || !Number.isFinite(min) || min < 0 || min > 59) return null;
  if (meridiem) {
    const m = meridiem.toLowerCase().replace(/\./g, "");
    if (hour < 1 || hour > 12) return null;
    if (m === "pm" && hour < 12) hour += 12;
    if (m === "am" && hour === 12) hour = 0;
  } else if (hour < 0 || hour > 23) {
    return null;
  }
  return `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function parseTimeRangeFromText(text: string): { startTime: string | null; endTime: string | null } {
  const range12 = text.match(
    /\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i
  );
  if (range12) {
    const endMer = range12[6];
    const startMer = range12[3] || endMer;
    return {
      startTime: to24HourTime(Number(range12[1]), range12[2] || "00", startMer),
      endTime: to24HourTime(Number(range12[4]), range12[5] || "00", endMer),
    };
  }

  const range24 = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\s*(?:-|–|—|to)\s*([01]?\d|2[0-3]):([0-5]\d)\b/i);
  if (range24) {
    return {
      startTime: to24HourTime(Number(range24[1]), range24[2]),
      endTime: to24HourTime(Number(range24[3]), range24[4]),
    };
  }

  return { startTime: null, endTime: null };
}

function cleanExtractedFragment(val?: string | null): string | null {
  if (!val) return null;
  const cleaned = val
    .replace(/^["'`\s*•-]+|["'`\s.,;]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 2 || /^(n\/a|none|unknown|unspecified|null|tbd)$/i.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function deriveProposalExtractionFromPreScreen(
  preScreen: PreScreenResult,
  files: File[]
): ProposalExtractionResult {
  const highlights = preScreen.eventSummary?.keyHighlights || [];
  const evidenceLines = (preScreen.checklistEvaluation || []).map((c) => c.evidence || "");
  const inconsistencyLines = preScreen.inconsistencies || [];
  const headline = preScreen.eventSummary?.headline || "";
  const overview = preScreen.eventSummary?.overview || "";

  const allLines = [...highlights, ...evidenceLines, ...inconsistencyLines, overview];
  const corpus = [headline, ...allLines].filter(Boolean).join("\n");

  // 1. Title & Organization
  let title: string | null = null;
  let organization: string | null = null;

  for (const line of allLines) {
    if (!title) {
      const m = line.match(/(?:Activity\s+Title|Event\s+Title|Event|Title)\s*[:\-]\s*([^\n;|]+)/i);
      if (m) {
        const raw = m[1].trim();
        const parenOrg = raw.match(/^(.+?)\s*\(([^()]{2,80})\)\s*$/);
        if (parenOrg) {
          title = cleanExtractedFragment(parenOrg[1]);
          if (!organization) organization = cleanExtractedFragment(parenOrg[2]);
        } else {
          title = cleanExtractedFragment(raw);
        }
      }
    }
    if (!organization) {
      const mOrg = line.match(
        /(?:Lead\s+Organization|Organization|Organized\s+by|Hosted\s+by|Organizer|Org)\s*[:\-]\s*([^\n;|]+)/i
      );
      if (mOrg) {
        organization = cleanExtractedFragment(mOrg[1]);
      }
    }
  }

  if (!title && headline) {
    const parts = headline.split(/\s*(?:—|–|\s-\s|\||by\s)\s*/i);
    title = cleanExtractedFragment(parts[0]);
    if (!organization && parts[1]) {
      organization = cleanExtractedFragment(parts[1]);
    }
  }

  // 2. Date & Time
  const eventDate = parseDateFromText(corpus);
  const { startTime, endTime } = parseTimeRangeFromText(corpus);

  // 3. Venue
  let venue: string | null = null;
  for (const line of allLines) {
    const mVenue = line.match(
      /(?:Venue(?:\s*(?:\/|&|and)\s*(?:Platform|Audience|Capacity))?|Location)\s*[:\-]\s*([^\n;|]+)/i
    );
    if (mVenue) {
      const stripped = mVenue[1].replace(
        /,\s*\d[\d,]*\s*(?:expected|projected|target)?\s*(?:attendees|participants|students).*$/i,
        ""
      );
      venue = cleanExtractedFragment(stripped);
      if (venue) break;
    }
  }
  if (!venue) {
    const knownVenue = corpus.match(
      /\b(Multipurpose\s+Hall\s*\d*|MPH\s*\d*|APC\s+Auditorium|Auditorium|Gymnasium|Function\s+Room\s*\d*|Room\s+[A-Z0-9-]+|Microsoft\s+Teams|MS\s+Teams|Zoom)\b/i
    );
    if (knownVenue) venue = cleanExtractedFragment(knownVenue[1]);
  }

  // 4. Expected Attendees
  let expectedAttendees: number | null = null;
  const attLabeled = corpus.match(
    /(?:Expected\s+Attendees|Projected\s+Participants|Target\s+(?:Attendees|Participants)|Participants|Attendees)\s*[:\-]?\s*(?:approx\.?\s*|about\s*|~)?(\d{1,5})\b/i
  );
  const attInline = corpus.match(/\b(\d{2,5})\s+(?:expected\s+|projected\s+)?(?:attendees|participants|students)\b/i);
  const attVal = Number(attLabeled?.[1] || attInline?.[1] || 0);
  if (Number.isFinite(attVal) && attVal > 0) {
    expectedAttendees = Math.round(attVal);
  }

  // 5. External Guests
  let hasExternalGuests: boolean | null = null;
  if (/\b(?:no|without|zero)\s+external\s+(?:guests?|speakers?)\b/i.test(corpus)) {
    hasExternalGuests = false;
  } else if (
    /\b(?:external\s+(?:guests?|speakers?|participants?|visitors?)|guest\s+speakers?|industry\s+(?:speakers?|mentors?|guests?)|non-apc)\b/i.test(
      corpus
    )
  ) {
    hasExternalGuests = true;
  }

  // 6. Budget Routing Declaration (routing metadata only)
  let budgetDeclaration: BudgetDeclaration | null = null;
  const rawFc = preScreen.formCompliance as Record<string, unknown> | undefined;
  const conditionalText = (preScreen.formCompliance?.conditionalFormsTriggered || []).join(" ");
  if (typeof rawFc?.budgetRequested === "boolean") {
    budgetDeclaration = rawFc.budgetRequested ? "with_budget" : "no_budget";
  } else if (
    /\b(?:no[\s-]?budget|no\s+funding\s+requested|without\s+budget|php\s*0|₱\s*0)\b/i.test(corpus)
  ) {
    budgetDeclaration = "no_budget";
  } else if (
    /\b(?:with[\s-]?budget|requisition\s+form|requested\s+budget|estimated\s+budget|budget\s+allocation)\b/i.test(
      `${corpus} ${conditionalText}`
    )
  ) {
    budgetDeclaration = "with_budget";
  }

  // 7. Registration Link
  const urlMatch = corpus.match(/https?:\/\/[^\s)>"']+/i);
  const registrationLink =
    urlMatch && !urlMatch[0].includes("supabase.co") ? urlMatch[0].replace(/[.,;]+$/, "") : null;

  const missingSigs = preScreen.signatureCheck?.missingSignatureLines || [];
  const adviserSignatureDetected =
    preScreen.formCompliance?.adviserSignaturePresent !== undefined
      ? Boolean(preScreen.formCompliance.adviserSignaturePresent)
      : Boolean(
          preScreen.signatureCheck?.signaturesDetected &&
            !missingSigs.some((line) => /adviser/i.test(line))
        );

  const documentDetected = preScreen.formCompliance?.apfDetected
    ? preScreen.formCompliance.apfFormVersion || "Activity Proposal Form (APF)"
    : files[0]?.name || "Uploaded Document";

  return {
    title,
    organization,
    eventDate,
    startTime,
    endTime,
    venue,
    expectedAttendees,
    budgetDeclaration,
    hasExternalGuests,
    description: cleanExtractedFragment(overview),
    registrationLink,
    documentDetected,
    adviserSignatureDetected,
    notes:
      preScreen.verdictMessage ||
      "Review the auto-filled event details below before submitting.",
    _meta: {
      modelUsed: preScreen._meta?.modelUsed,
      source: "prescreen-fallback",
      inspectedFiles: files.map((f) => ({ filename: f.name, mimeType: f.type })),
    },
  };
}

/**
 * Extracts Event Proposal Details directly from Facilitator-uploaded PDF/PNG/JPEG attachments
 * so the proposal form auto-fills automatically upon file selection (UC-03).
 * Falls back transparently to /api/ai/prescreen if an older backend deployment does not yet expose /extract-proposal.
 */
export async function extractProposalFromDocuments(
  files: File[],
  signal?: AbortSignal
): Promise<ProposalExtractionResult> {
  if (!files.length) {
    throw new Error("Please select at least one document to extract proposal details.");
  }
  const baseUrl = requireAiBackendUrl();
  const endpoint = `${baseUrl}/api/ai/extract-proposal`;

  const formData = new FormData();
  files.forEach((file) => {
    formData.append("documents", file);
  });

  const res = await safeFetch(
    endpoint,
    {
      method: "POST",
      body: formData,
      signal,
    },
    26_000
  );

  if (res.status === 404) {
    // Graceful compatibility fallback against backends that only expose /api/ai/prescreen
    const preScreen = await runDocumentPreScreen({
      files,
      metadata: {},
    });
    return deriveProposalExtractionFromPreScreen(preScreen, files);
  }

  const parsed = await handleApiResponse<ProposalExtractionResult>(endpoint, res);
  return {
    ...parsed,
    _meta: {
      ...parsed._meta,
      source: "extract-proposal",
    },
  };
}

export async function runDocumentPreScreen(params: {
  files?: File[];
  storageDocuments?: Array<{ bucket?: string; path: string }>;
  documentUrls?: Array<{ url: string; filename?: string; mimeType?: string }>;
  metadata: ProposalFormMetadata;
  eventId?: number;
}): Promise<PreScreenResult> {
  const baseUrl = requireAiBackendUrl();
  const endpoint = `${baseUrl}/api/ai/prescreen`;
  const { files = [], storageDocuments = [], documentUrls = [], metadata, eventId } = params;

  if (files.length > 0) {
    const formData = new FormData();
    files.forEach((file) => {
      formData.append("documents", file);
    });
    formData.append("metadata", JSON.stringify(metadata));
    if (storageDocuments.length > 0) {
      formData.append("storageDocuments", JSON.stringify(storageDocuments));
    }
    if (documentUrls.length > 0) {
      formData.append("documentUrls", JSON.stringify(documentUrls));
    }
    if (eventId !== undefined) {
      formData.append("eventId", String(eventId));
    }

    const res = await safeFetch(endpoint, {
      method: "POST",
      body: formData,
    });
    return handleApiResponse<PreScreenResult>(endpoint, res);
  }

  const res = await safeFetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      documents: storageDocuments,
      documentUrls,
      metadata,
      eventId,
    }),
  });
  return handleApiResponse<PreScreenResult>(endpoint, res);
}

export async function runProposalTriage(
  proposal: TriageProposalInput
): Promise<TriageResult> {
  try {
    const baseUrl = requireAiBackendUrl();
    const endpoint = `${baseUrl}/api/ai/triage`;
    const res = await safeFetch(
      endpoint,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(proposal),
      },
      22_000
    );
    return await handleApiResponse<TriageResult>(endpoint, res);
  } catch {
    return computeFallbackTriage(proposal);
  }
}

export async function runBatchProposalTriage(
  proposals: Array<TriageProposalInput & { eventId: number }>
): Promise<BatchTriageItem[]> {
  if (!proposals.length) return [];
  try {
    const baseUrl = requireAiBackendUrl();
    const endpoint = `${baseUrl}/api/ai/triage`;
    const res = await safeFetch(
      endpoint,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposals }),
      },
      24_000
    );
    const data = await handleApiResponse<{ results: BatchTriageItem[] }>(endpoint, res);
    if (Array.isArray(data.results) && data.results.length > 0) {
      return data.results;
    }
  } catch {
    // Fall back to deterministic date + logistics sorting per UC-04
  }
  return proposals.map((p) => ({
    eventId: p.eventId,
    ...computeFallbackTriage(p),
  }));
}

export async function generateAiSurvey(
  input: SurveyGeneratorInput
): Promise<GeneratedSurveyResult> {
  const baseUrl = requireAiBackendUrl();
  const endpoint = `${baseUrl}/api/ai/surveys/generate`;
  const res = await safeFetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...input,
      questionCount: Math.max(5, Math.min(8, Math.round(input.questionCount ?? 6))),
    }),
  });
  return handleApiResponse<GeneratedSurveyResult>(endpoint, res);
}

export async function analyzeAiSurveyFeedback(
  input: SurveyDiagnosticsInput
): Promise<SurveyDiagnosticsResult> {
  if (!input.responses || input.responses.length === 0) {
    throw new Error(
      "No attendee survey responses have been submitted yet. Collect at least one response before analyzing feedback."
    );
  }
  const baseUrl = requireAiBackendUrl();
  const endpoint = `${baseUrl}/api/ai/surveys/analyze`;
  const res = await safeFetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return handleApiResponse<SurveyDiagnosticsResult>(endpoint, res);
}

// ============================================================================
// Institutional Email Syndication & Public Survey APIs (UC-02, UC-05, UC-08)
// ============================================================================

export type RecipientRole = "student" | "faculty" | "staff" | "all_campus";
export type DispatchStatus = "PENDING_SURVEY" | "SENDING" | "SENT" | "FAILED";
export type EmailProviderType = "smtp" | "resend" | "sandbox";

export interface InstitutionalRecipientRecord {
  id: string;
  email: string;
  role: RecipientRole;
  department: string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface EmailProviderStatus {
  provider: EmailProviderType;
  configured: boolean;
  mode?: "live" | "sandbox";
  requireLiveEmail?: boolean;
  fromAddress?: string | null;
  detail: string;
}

export interface EmailDispatchRecord {
  id: string;
  proposal_id: number;
  survey_id: string | null;
  survey_url: string | null;
  status: DispatchStatus;
  delivery_provider?: EmailProviderType | null;
  preview_url?: string | null;
  target_groups: RecipientRole[];
  recipient_count: number;
  email_subject: string | null;
  email_html_preview: string | null;
  email_text_fallback: string | null;
  sent_at: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublishedSurveyResponse {
  surveyId: string;
  surveyToken: string;
  surveyUrl: string;
  survey: {
    id: string;
    survey_token: string;
    event_id: number;
    survey_title: string;
    description: string;
    questions: GeneratedSurveyQuestion[];
    is_active: boolean;
    created_at: string;
    updated_at: string;
    event_meta?: {
      title: string;
      organization?: string;
      event_date?: string;
      venue?: string;
    };
  };
}

export interface SyndicateEmailParams {
  proposalId: number;
  surveyId?: string | null;
  surveyToken?: string | null;
  surveyUrl: string;
  targetRoles?: RecipientRole[];
  targetDepartment?: string;
  eventSnapshot?: Record<string, unknown>;
  fallbackRecipients?: InstitutionalRecipientRecord[];
  posterUrls?: Array<{ url: string; filename?: string; mimeType?: string }>;
  posterFiles?: File[];
}

export interface SyndicateEmailResponse {
  dispatch: EmailDispatchRecord;
  provider?: EmailProviderType;
  isSandbox?: boolean;
  previewUrl?: string | null;
  batchCount?: number;
  modelUsed?: string;
  emailProvider?: EmailProviderStatus;
  error?: string;
}

export async function publishAiSurvey(params: {
  eventId: number;
  surveyToken?: string;
  survey: GeneratedSurveyResult;
  isActive?: boolean;
  publicBaseUrl?: string;
  eventMeta?: {
    title: string;
    organization?: string;
    event_date?: string;
    venue?: string;
  };
}): Promise<PublishedSurveyResponse> {
  const baseUrl = requireAiBackendUrl();
  const endpoint = `${baseUrl}/api/ai/surveys/publish`;
  const res = await safeFetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  return handleApiResponse<PublishedSurveyResponse>(endpoint, res);
}

export async function fetchEventSurveyFromBackend(
  eventId: number
): Promise<{ survey: PublishedSurveyResponse["survey"] | null; surveyUrl: string | null } | null> {
  const baseUrl = getAiBackendUrl();
  if (!baseUrl) return null;
  try {
    const res = await safeFetch(
      `${baseUrl}/api/ai/surveys/event/${eventId}`,
      undefined,
      10_000
    );
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function updateBackendSurveyStatus(
  tokenOrId: string,
  isActive: boolean
): Promise<PublishedSurveyResponse["survey"] | null> {
  const baseUrl = getAiBackendUrl();
  if (!baseUrl) return null;
  try {
    const res = await safeFetch(
      `${baseUrl}/api/ai/surveys/${encodeURIComponent(tokenOrId)}/status`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      },
      10_000
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data?.survey ?? null;
  } catch {
    return null;
  }
}

export async function fetchPublicSurveyFromBackend(
  token: string
): Promise<PublishedSurveyResponse["survey"] | null> {
  const baseUrl = getAiBackendUrl();
  if (!baseUrl) return null;
  try {
    const res = await safeFetch(
      `${baseUrl}/api/ai/surveys/public/${encodeURIComponent(token)}`,
      undefined,
      10_000
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data?.survey ?? null;
  } catch {
    return null;
  }
}

export async function submitPublicSurveyResponseToBackend(
  token: string,
  payload: {
    eventId?: number;
    surveyId?: string | null;
    respondentRole: string;
    overallRating: number | null;
    comment: string | null;
    answers: Record<string, string | number>;
  }
): Promise<boolean> {
  const baseUrl = requireAiBackendUrl();
  const endpoint = `${baseUrl}/api/ai/surveys/public/${encodeURIComponent(token)}/responses`;
  const res = await safeFetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  await handleApiResponse(endpoint, res);
  return true;
}

export async function fetchBackendSurveyResponses(
  eventId: number
): Promise<SurveyResponseEntry[]> {
  const baseUrl = getAiBackendUrl();
  if (!baseUrl) return [];
  try {
    const res = await safeFetch(
      `${baseUrl}/api/ai/surveys/event/${eventId}/responses`,
      undefined,
      10_000
    );
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data?.responses)) return [];
    return data.responses.map((r: any) => ({
      id: r.id,
      respondentRole: r.respondent_role || r.answers?.__respondent_role || "student",
      rating: typeof r.overall_rating === "number" ? r.overall_rating : undefined,
      comment: r.comment || "",
      answers: r.answers || undefined,
      submittedAt: r.submitted_at,
    }));
  } catch {
    return [];
  }
}

export async function syndicateEventEmail(
  params: SyndicateEmailParams
): Promise<SyndicateEmailResponse> {
  const baseUrl = requireAiBackendUrl();
  const endpoint = `${baseUrl}/api/ai/syndicate-email`;

  // Strictly omit internal feedback / remarks from eventSnapshot before sending
  const cleanSnapshot = params.eventSnapshot ? { ...params.eventSnapshot } : undefined;
  if (cleanSnapshot) {
    delete cleanSnapshot.admin_feedback;
    delete cleanSnapshot.dept_head_feedback;
    delete cleanSnapshot.internal_notes;
    delete cleanSnapshot.ai_prescreen_result;
  }

  const eligibleFiles = (params.posterFiles || [])
    .filter((f) => f.size > 0 && f.size <= 2.5 * 1024 * 1024)
    .slice(0, 2);

  let res: Response;
  if (eligibleFiles.length > 0) {
    const formData = new FormData();
    eligibleFiles.forEach((file) => formData.append("poster", file));
    formData.append("proposalId", String(params.proposalId));
    if (params.surveyId) formData.append("surveyId", params.surveyId);
    if (params.surveyToken) formData.append("surveyToken", params.surveyToken);
    formData.append("surveyUrl", params.surveyUrl);
    if (params.targetRoles) {
      formData.append("targetRoles", JSON.stringify(params.targetRoles));
    }
    if (params.targetDepartment) {
      formData.append("targetDepartment", params.targetDepartment);
    }
    if (cleanSnapshot) {
      formData.append("eventSnapshot", JSON.stringify(cleanSnapshot));
    }
    if (params.fallbackRecipients) {
      formData.append("fallbackRecipients", JSON.stringify(params.fallbackRecipients));
    }
    if (params.posterUrls && params.posterUrls.length > 0) {
      formData.append("posterUrls", JSON.stringify(params.posterUrls));
    }
    res = await safeFetch(endpoint, {
      method: "POST",
      body: formData,
    });
  } else {
    res = await safeFetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        proposalId: params.proposalId,
        surveyId: params.surveyId,
        surveyToken: params.surveyToken,
        surveyUrl: params.surveyUrl,
        targetRoles: params.targetRoles,
        targetDepartment: params.targetDepartment,
        eventSnapshot: cleanSnapshot,
        fallbackRecipients: params.fallbackRecipients,
        posterUrls: params.posterUrls,
      }),
    });
  }

  let payload: any = null;
  let rawText = "";
  try {
    rawText = await res.text();
    payload = rawText ? JSON.parse(rawText) : null;
  } catch {
    // Non-JSON response
  }

  if (payload?.dispatch) {
    return payload as SyndicateEmailResponse;
  }

  if (!res.ok) {
    console.error("[CampusSync API] Email syndication error:", {
      url: endpoint,
      status: res.status,
      error: payload?.error ?? rawText,
    });
    throw new Error(sanitizeErrorMessage(payload?.error || rawText, res.status));
  }

  return payload as SyndicateEmailResponse;
}

export async function fetchEmailTransportStatus(): Promise<EmailProviderStatus | null> {
  const baseUrl = getAiBackendUrl();
  if (!baseUrl) return null;
  try {
    const res = await safeFetch(`${baseUrl}/api/email/status`, undefined, 8_000);
    if (!res.ok) return null;
    return (await res.json()) as EmailProviderStatus;
  } catch {
    return null;
  }
}

export async function fetchBackendEmailRecipients(): Promise<{
  recipients: InstitutionalRecipientRecord[];
  storage: "supabase" | "memory";
  emailProvider: EmailProviderStatus;
} | null> {
  const baseUrl = getAiBackendUrl();
  if (!baseUrl) return null;
  try {
    const res = await safeFetch(`${baseUrl}/api/email/recipients`, undefined, 10_000);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function createBackendEmailRecipient(input: {
  email: string;
  role: RecipientRole;
  department: string;
  is_active?: boolean;
}): Promise<InstitutionalRecipientRecord> {
  const baseUrl = requireAiBackendUrl();
  const endpoint = `${baseUrl}/api/email/recipients`;
  const res = await safeFetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await handleApiResponse<{ recipient: InstitutionalRecipientRecord }>(endpoint, res);
  return data.recipient;
}

export async function updateBackendEmailRecipient(
  id: string,
  patch: Partial<Pick<InstitutionalRecipientRecord, "email" | "role" | "department" | "is_active">>
): Promise<InstitutionalRecipientRecord> {
  const baseUrl = requireAiBackendUrl();
  const endpoint = `${baseUrl}/api/email/recipients/${encodeURIComponent(id)}`;
  const res = await safeFetch(endpoint, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = await handleApiResponse<{ recipient: InstitutionalRecipientRecord }>(endpoint, res);
  return data.recipient;
}

export async function deleteBackendEmailRecipient(id: string): Promise<void> {
  const baseUrl = requireAiBackendUrl();
  const endpoint = `${baseUrl}/api/email/recipients/${encodeURIComponent(id)}`;
  const res = await safeFetch(endpoint, { method: "DELETE" });
  await handleApiResponse(endpoint, res);
}

export async function fetchBackendEmailDispatches(): Promise<{
  dispatches: EmailDispatchRecord[];
  emailProvider: EmailProviderStatus;
} | null> {
  const baseUrl = getAiBackendUrl();
  if (!baseUrl) return null;
  try {
    const res = await safeFetch(`${baseUrl}/api/email/dispatches`, undefined, 10_000);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ============================================================================
// Graceful Local Cache Fallback
// ============================================================================

function readCacheMap<T>(storageKey: string): Record<string, T> {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? (JSON.parse(raw) as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeCacheEntry<T>(storageKey: string, id: string | number, value: T): void {
  try {
    const existing = readCacheMap<T>(storageKey);
    existing[String(id)] = value;
    localStorage.setItem(storageKey, JSON.stringify(existing));
  } catch {
    // Ignore storage quota errors
  }
}

const CACHE_KEYS = {
  prescreen: "campussync_ai_prescreen_cache",
  triage: "campussync_ai_triage_cache",
  surveyDraft: "campussync_ai_survey_draft_cache",
  feedbackAnalysis: "campussync_ai_feedback_analysis_cache",
  emailDispatch: "campussync_email_dispatch_cache",
  publishedSurvey: "campussync_published_survey_cache",
};

export interface CachedPublishedSurveyMeta {
  surveyId: string;
  surveyToken: string;
  surveyUrl: string;
  isActive?: boolean;
}

export const aiLocalCache = {
  getPreScreens: () => readCacheMap<PreScreenResult>(CACHE_KEYS.prescreen),
  savePreScreen: (eventId: number | string, result: PreScreenResult) =>
    writeCacheEntry(CACHE_KEYS.prescreen, eventId, result),

  getTriages: () => readCacheMap<TriageResult>(CACHE_KEYS.triage),
  saveTriage: (eventId: number | string, result: TriageResult) =>
    writeCacheEntry(CACHE_KEYS.triage, eventId, result),

  getSurveyDrafts: () => readCacheMap<GeneratedSurveyResult>(CACHE_KEYS.surveyDraft),
  saveSurveyDraft: (eventId: number | string, result: GeneratedSurveyResult) =>
    writeCacheEntry(CACHE_KEYS.surveyDraft, eventId, result),

  getFeedbackAnalyses: () =>
    readCacheMap<SurveyDiagnosticsResult>(CACHE_KEYS.feedbackAnalysis),
  saveFeedbackAnalysis: (eventId: number | string, result: SurveyDiagnosticsResult) =>
    writeCacheEntry(CACHE_KEYS.feedbackAnalysis, eventId, result),

  getEmailDispatches: () => readCacheMap<EmailDispatchRecord>(CACHE_KEYS.emailDispatch),
  saveEmailDispatch: (eventId: number | string, dispatch: EmailDispatchRecord) =>
    writeCacheEntry(CACHE_KEYS.emailDispatch, eventId, dispatch),

  getPublishedSurveys: () =>
    readCacheMap<CachedPublishedSurveyMeta>(CACHE_KEYS.publishedSurvey),
  savePublishedSurvey: (eventId: number | string, meta: CachedPublishedSurveyMeta) =>
    writeCacheEntry(CACHE_KEYS.publishedSurvey, eventId, meta),
};
