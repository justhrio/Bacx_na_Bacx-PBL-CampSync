import { type Part } from "@google/genai";
import { env } from "../config/env.js";
import { generateContentWithModelFallback } from "../config/gemini.js";
import { getSupabaseAdmin } from "../config/supabase.js";
import {
  type BatchTriageItem,
  batchTriageResponseSchema,
  emailDigestResponseSchema,
  type FormComplianceSummary,
  type FormattedEventEmailDigest,
  type GeneratedSurveyResult,
  type PreScreenResult,
  preScreenResponseSchema,
  type ProposalExtractionResult,
  proposalExtractionResponseSchema,
  type SurveyDiagnosticsResult,
  surveyDiagnosticsResponseSchema,
  surveyGeneratorResponseSchema,
  type TriageResult,
  triageResponseSchema,
} from "../schemas/aiSchemas.js";

export const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
]);

export interface DocumentInput {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}

export interface StorageDocumentRef {
  bucket?: string;
  path: string;
  filename?: string;
  mimeType?: string;
}

/**
 * Proposal metadata strictly aligned with UC-03.
 * Note: budgetDeclaration ("with_budget" | "no_budget") is routing metadata ONLY and is NEVER audited.
 */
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
  budgetDeclaration?: "with_budget" | "no_budget";
}

/**
 * Priority queue triage input strictly aligned with UC-04.
 * Factors ONLY: days remaining, expected crowd size, venue needs, external guests.
 */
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
  eventTitle: string;
  category?: string;
  organization?: string;
  venue?: string;
  objectives: string;
  questionCount?: number;
}

export interface SurveyResponseEntry {
  rating?: number;
  comment?: string;
  answers?: Record<string, string | number>;
}

export interface SurveyDiagnosticsInput {
  eventTitle: string;
  organization?: string;
  eventDate?: string;
  averageRating?: number;
  totalResponses?: number;
  responses: SurveyResponseEntry[];
}

function normalizeMimeType(mimeType: string | undefined, filename: string): string {
  const cleaned = (mimeType || "").split(";")[0].trim().toLowerCase();
  if (cleaned === "image/jpg") return "image/jpeg";
  if (ALLOWED_MIME_TYPES.has(cleaned)) return cleaned;

  const lower = filename.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";

  throw new Error(
    `Unsupported file type for "${filename}". Supported types: application/pdf, image/png, image/jpeg.`
  );
}

export interface PublicDocumentUrlRef {
  url: string;
  filename?: string;
  mimeType?: string;
}

const MAX_REMOTE_DOC_BYTES = 15 * 1024 * 1024;

export async function downloadFromDocumentUrl(
  ref: PublicDocumentUrlRef
): Promise<DocumentInput> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(ref.url);
  } catch {
    throw new Error(`Invalid document URL: "${ref.url}"`);
  }

  const configuredHost = env.supabaseUrl ? new URL(env.supabaseUrl).hostname : "";
  const isAllowedHost =
    parsedUrl.protocol === "https:" &&
    (parsedUrl.hostname.endsWith(".supabase.co") ||
      (configuredHost && parsedUrl.hostname === configuredHost));

  if (!isAllowedHost) {
    throw new Error("Document URL must be a valid HTTPS Supabase Storage URL.");
  }

  const res = await fetch(parsedUrl.toString(), {
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    throw new Error(
      `Failed to fetch attached document from storage URL (HTTP ${res.status}).`
    );
  }

  const contentLength = Number(res.headers.get("content-length") || 0);
  if (contentLength > MAX_REMOTE_DOC_BYTES) {
    throw new Error("Attached document exceeds the 15 MB maximum supported size.");
  }

  const arrayBuffer = await res.arrayBuffer();
  if (arrayBuffer.byteLength > MAX_REMOTE_DOC_BYTES) {
    throw new Error("Attached document exceeds the 15 MB maximum supported size.");
  }

  const buffer = Buffer.from(arrayBuffer);
  const pathPart = parsedUrl.pathname.split("/").pop() || "document.pdf";
  const filename = ref.filename || decodeURIComponent(pathPart);
  const mimeType = normalizeMimeType(
    ref.mimeType || res.headers.get("content-type") || undefined,
    filename
  );

  return { filename, mimeType, buffer };
}

export async function downloadFromSupabaseStorage(
  ref: StorageDocumentRef
): Promise<DocumentInput> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    throw new Error(
      "Supabase Storage retrieval requested, but SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not configured in backend/.env."
    );
  }

  const bucket = ref.bucket || env.supabaseStorageBucket;
  const { data, error } = await supabase.storage.from(bucket).download(ref.path);

  if (error || !data) {
    throw new Error(
      `Failed to retrieve "${ref.path}" from Supabase Storage bucket "${bucket}": ${error?.message || "Empty file"}`
    );
  }

  const arrayBuffer = await data.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const filename = ref.filename || ref.path.split("/").pop() || "document";
  const mimeType = normalizeMimeType(ref.mimeType || data.type, filename);

  return { filename, mimeType, buffer };
}

function parseJsonResponse<T>(rawText: string | undefined, context: string): T {
  if (!rawText) {
    throw new Error(`Gemini returned an empty response for ${context}.`);
  }
  try {
    return JSON.parse(rawText) as T;
  } catch (err) {
    throw new Error(
      `Failed to parse structured JSON from Gemini for ${context}: ${(err as Error).message}`
    );
  }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function computeDaysUntilEvent(eventDate?: string, explicitDays?: number): number | null {
  if (typeof explicitDays === "number" && Number.isFinite(explicitDays)) {
    return Math.round(explicitDays);
  }
  if (!eventDate) return null;
  const target = new Date(eventDate).getTime();
  if (Number.isNaN(target)) return null;
  return Math.round((target - Date.now()) / (1000 * 60 * 60 * 24));
}

// ============================================================================
// 0. Facilitator Document Auto-Fill Extraction (UC-03)
//    Reads uploaded APF / supporting PDF or scan to pre-populate Event Proposal Details.
// ============================================================================

interface RawProposalExtraction {
  title?: string;
  organization?: string;
  eventDate?: string;
  startTime?: string;
  endTime?: string;
  venue?: string;
  expectedAttendees?: number;
  budgetDeclaration?: "with_budget" | "no_budget" | "unknown";
  hasExternalGuests?: "yes" | "no" | "unknown";
  description?: string;
  registrationLink?: string;
  documentDetected?: string;
  adviserSignatureDetected?: boolean;
  notes?: string;
}

function normalizeExtractedDate(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const iso = trimmed.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().split("T")[0];
}

function normalizeExtractedTime(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match12 = trimmed.match(/^(\d{1,2}):(\d{2})\s*(am|pm)$/i);
  if (match12) {
    let hour = Number(match12[1]);
    const min = match12[2];
    const mer = match12[3].toLowerCase();
    if (mer === "pm" && hour < 12) hour += 12;
    if (mer === "am" && hour === 12) hour = 0;
    return `${String(hour).padStart(2, "0")}:${min}`;
  }
  const match24 = trimmed.match(/^(\d{1,2}):(\d{2})/);
  if (match24) {
    const hour = Number(match24[1]);
    const min = Number(match24[2]);
    if (hour >= 0 && hour <= 23 && min >= 0 && min <= 59) {
      return `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
    }
  }
  return null;
}

function cleanOptionalText(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /^(n\/a|none|unknown|unspecified|null|-+)$/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export async function extractProposalFromDocuments(
  documents: DocumentInput[]
): Promise<ProposalExtractionResult & { modelUsed?: string }> {
  if (!documents.length) {
    throw new Error("At least one PDF or image file is required to extract event proposal details.");
  }

  const fileParts: Part[] = documents.map((doc) => {
    const mimeType = normalizeMimeType(doc.mimeType, doc.filename);
    return {
      inlineData: {
        mimeType,
        data: doc.buffer.toString("base64"),
      },
    };
  });

  const promptText = `You are CampusSync's Proposal Form Reader for Asia Pacific College (APC) Activity Facilitators.
Read the uploaded Activity Proposal Form (APF / SAO-TEMP1) and any supporting venue documents below, and accurately extract the event details to auto-fill the web proposal submission form.

Extraction Rules:
1. Extract ONLY what is explicitly present in the document(s). Leave a field empty ("") or 0 / "unknown" if not clearly stated — NEVER invent or fabricate dates, titles, or venues.
2. title: Exact Activity Title from the APF.
3. organization: Lead Organization Name from the APF.
4. eventDate: Target event date formatted strictly as YYYY-MM-DD (if multiple dates are listed, use the first/start date).
5. startTime & endTime: Target event time window formatted strictly as 24-hour HH:mm (e.g., "09:00", "17:00").
6. venue: Exact Venue / Room / Hall / Platform stated on the APF.
7. expectedAttendees: Projected participants / expected attendees as a positive integer (0 if not stated).
8. budgetDeclaration: Routing metadata ONLY — return "with_budget" if the APF indicates requested funding/expenses/budget line items or With Budget, "no_budget" if No Budget / PHP 0 / N/A, or "unknown" if unclear. Do NOT audit or comment on financial math.
9. hasExternalGuests: Return "yes" if external guests, speakers, industry mentors, or non-APC visitors are mentioned; "no" if strictly internal APC students/faculty; otherwise "unknown".
10. description: Concise 2-4 sentence summary combining the APF Activity Description and Objectives (strictly non-financial).
11. registrationLink: Extract an explicit http/https registration URL if printed in the document, else "".
12. adviserSignatureDetected: Visually check whether a handwritten/digital signature or stamp is present on the offline Acting Adviser ("Verified by / Org Adviser") signature line.
13. notes: 1 crisp, helpful sentence for the facilitator (e.g., confirming what was read or reminding them if the Acting Adviser signature looks unsigned).`;

  const { response, modelUsed } = await generateContentWithModelFallback(
    {
      contents: [
        {
          role: "user",
          parts: [{ text: promptText }, ...fileParts],
        },
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema: proposalExtractionResponseSchema,
      },
    },
    {
      hedgeDelayMs: 2_500,
      maxTotalTimeoutMs: 20_000,
    }
  );

  const parsed = parseJsonResponse<RawProposalExtraction>(
    response.text,
    "proposal document extraction"
  );

  const rawLink = cleanOptionalText(parsed.registrationLink);
  const registrationLink = rawLink && /^https?:\/\//i.test(rawLink) ? rawLink : null;

  const expectedAttendees =
    typeof parsed.expectedAttendees === "number" &&
    Number.isFinite(parsed.expectedAttendees) &&
    parsed.expectedAttendees > 0
      ? Math.round(parsed.expectedAttendees)
      : null;

  const budgetDeclaration =
    parsed.budgetDeclaration === "with_budget" || parsed.budgetDeclaration === "no_budget"
      ? parsed.budgetDeclaration
      : null;

  const hasExternalGuests =
    parsed.hasExternalGuests === "yes"
      ? true
      : parsed.hasExternalGuests === "no"
      ? false
      : null;

  return {
    title: cleanOptionalText(parsed.title),
    organization: cleanOptionalText(parsed.organization),
    eventDate: normalizeExtractedDate(parsed.eventDate),
    startTime: normalizeExtractedTime(parsed.startTime),
    endTime: normalizeExtractedTime(parsed.endTime),
    venue: cleanOptionalText(parsed.venue),
    expectedAttendees,
    budgetDeclaration,
    hasExternalGuests,
    description: cleanOptionalText(parsed.description),
    registrationLink,
    documentDetected:
      cleanOptionalText(parsed.documentDetected) || "Uploaded Proposal Document",
    adviserSignatureDetected: Boolean(parsed.adviserSignatureDetected),
    notes:
      cleanOptionalText(parsed.notes) ||
      "Review the auto-filled event details below before submitting.",
    modelUsed,
  };
}

// ============================================================================
// 1. Multimodal Document & Visual Signature Pre-Screening (UC-03 / UC-04)
//    Strictly clearance compliance ONLY:
//      - Offline Acting Adviser & Officer signatures
//      - Required APF (SAO-TEMP1) sections & program schedule
//      - Required venue waivers (MPH1 / off-campus)
//      - Matching title, date, time, venue, organization, description
//    NO budget auditing, NO Requisition Form checking, NO financial math.
// ============================================================================

const POST_SUBMISSION_ONLY_SIG_RE =
  /\b(endorsed\s+by|funding\s+assured\s+by|approved\s+by|sao\s+endorsement|finance\s+assurance)\b/i;

const PRE_SUBMISSION_SIG_RE =
  /\b(prepared\s+by|verified\s+by|officer\s+in\s+charge|org(?:anization)?\s+adviser|acting\s+adviser|adviser)\b/i;

const BUDGET_OUT_OF_SCOPE_RE =
  /\b(requisition\s+form|\brf\b|budget\s+(?:audit|math|total|breakdown|details)|financial\s+(?:audit|review)|funding\s+assured|arithmetic)\b/i;

function isPostSubmissionOnlySignatureLine(line: string): boolean {
  return POST_SUBMISSION_ONLY_SIG_RE.test(line) && !PRE_SUBMISSION_SIG_RE.test(line);
}

function isOutOfScopeBudgetItem(line: string): boolean {
  return BUDGET_OUT_OF_SCOPE_RE.test(line);
}

function isWaiverTriggeredByVenueOrText(venue?: string, description?: string): boolean {
  const combined = `${venue || ""} ${description || ""}`;
  return /\b(mph\s*1|multipurpose\s+hall\s*1|multi-purpose\s+hall\s*1|off[-\s]?campus)\b/i.test(
    combined
  );
}

export async function preScreenDocuments(
  documents: DocumentInput[],
  metadata: ProposalFormMetadata
): Promise<PreScreenResult & { modelUsed?: string }> {
  if (!documents.length) {
    throw new Error("At least one PDF or scanned image document is required for document verification.");
  }

  const fileParts: Part[] = documents.map((doc) => {
    const mimeType = normalizeMimeType(doc.mimeType, doc.filename);
    return {
      inlineData: {
        mimeType,
        data: doc.buffer.toString("base64"),
      },
    };
  });

  const metadataSummary = JSON.stringify(
    {
      title: metadata.title || null,
      organization: metadata.organization || null,
      eventDate: metadata.eventDate || null,
      startTime: metadata.startTime || null,
      endTime: metadata.endTime || null,
      venue: metadata.venue || null,
      expectedAttendees: metadata.expectedAttendees ?? null,
      hasExternalGuests: metadata.hasExternalGuests ?? null,
      description: metadata.description || null,
      attachedFiles: documents.map((d) => ({ filename: d.filename, mimeType: d.mimeType })),
    },
    null,
    2
  );

  const promptText = `You are CampusSync's Document Verification & Executive Summary Engine for Asia Pacific College (APC) Student Activities Office (SAO) Admin Coordinators and Department Heads.
Visually and textually inspect ALL attached proposal PDF(s)/image(s) strictly for event clearance compliance and cross-check them against the submitted proposal form metadata.

Submitted Proposal Form Metadata:
${metadataSummary}

=======================================================================
STRICT SCOPE BOUNDARY (MANDATORY — DO NOT VIOLATE)
=======================================================================
- DO NOT audit budgets, line-item costs, financial figures, arithmetic totals, or Requisition Forms.
- NEVER flag missing budget tables, missing Requisition Forms, or cost discrepancies. Financial/budget auditing is STRICTLY OUT OF SCOPE.
- Evaluate ONLY clearance compliance items listed below.

=======================================================================
CLEARANCE COMPLIANCE CHECKLIST (UC-03 / UC-04)
=======================================================================

1. ACTIVITY PROPOSAL FORM (APF — SAO-TEMP1) PRESENCE & REQUIRED SECTIONS:
   - Confirm an official APF is attached and legible.
   - Required sections:
     * Activity Title, Target Date/s & Time, Date Submitted, Venue/Platform
     * Lead Organization Name & Contact Details (Mobile No. and E-mail)
     * Nature of Activity checkboxes (In-campus / Off-campus + activity category)
     * Activity Description, Objectives, Primary Audience & Projected Participants
     * Comprehensive Program Design (schedule table with Time, Duration, Activity, Person-in-Charge)
   - Optional fields (DO NOT flag if blank or "N/A"): Event Number, Secondary Audience, Co-Organization (unless checked), Budget Details table.

2. OFFLINE ACTING ADVISER & OFFICER SIGNATURES (PRE-SUBMISSION ONLY):
   - REQUIRED before submission (flag in missingSignatureLines if blank, unsigned, undated, or showing unreplaced placeholders):
     * Prepared by (Officer In Charge) + visual signature + Date
     * Verified by (Acting Adviser / Org Adviser) + visual signature + Date
   - POST-SUBMISSION SLOTS (NEVER flag if blank!):
     * "Endorsed by" / "Approved by" — signed later by institutional reviewers. Leaving these blank is NORMAL.

3. CONDITIONAL VENUE WAIVERS & SUPPORTING CLEARANCE DOCS:
   - Participant Liability Waivers are REQUIRED ONLY when the activity is Off-campus, held at Multipurpose Hall 1 (MPH1), or involves physical/sports activities.
   - For standard in-campus classrooms, auditoriums, labs, or online activities, set waiversRequired=false and waiversAttached=true.
   - Note External Guest / Co-Organization clearance or Equipment/Facility Borrowing in conditionalFormsTriggered ONLY if explicitly triggered by the APF.

4. METADATA CONSISTENCY CHECK:
   - Cross-check the submitted form metadata (title, organization, eventDate, startTime/endTime, venue, expectedAttendees, description) against the attached APF document(s).
   - Report concrete mismatches in inconsistencies[]. Empty array [] if aligned.

=======================================================================
OUTPUT REQUIREMENTS
=======================================================================
1. eventSummary: crisp 1-line headline, 2-3 sentence overview, 3-5 scannable keyHighlights (non-financial).
2. formCompliance: populate apfDetected, apfFormVersion, adviserSignaturePresent, waiversRequired, waiversAttached, detectedActivityNature, conditionalFormsTriggered (never include budget/RF forms).
3. signatureCheck: visually distinguish real handwritten/digital signatures or stamps from blank lines or placeholders. NEVER list post-submission reviewer slots in missingSignatureLines.
4. checklistEvaluation: evaluate exactly these 5 clearance checklist rows:
   (1) "Activity Proposal Form (APF) Attached & Legible"
   (2) "Offline Acting Adviser & Officer Signatures Present"
   (3) "Required APF Sections & Program Schedule Complete"
   (4) "Venue Waivers & Supporting Docs (MPH1 / Off-Campus)"
   (5) "Form Metadata Matches Document (Title, Date, Time, Venue, Description)"
5. auditStatus & overallStatus:
   - auditStatus = "COMPLETE" and overallStatus = "PASSED" ONLY when apfDetected=true, adviserSignaturePresent=true, missingFiles=[], missingFields=[], inconsistencies=[], missingSignatureLines=[], signaturesDetected=true, and every checklistEvaluation item has met=true.
   - Otherwise auditStatus = "DEFECTIVE" (overallStatus = "NEEDS_REVISION" for fixable gaps, or "FLAGGED" for missing APF, completely unsigned forms, or unrelated uploads).`;

  const { response, modelUsed } = await generateContentWithModelFallback(
    {
      contents: [
        {
          role: "user",
          parts: [{ text: promptText }, ...fileParts],
        },
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema: preScreenResponseSchema,
      },
    },
    {
      hedgeDelayMs: 3_000,
      maxTotalTimeoutMs: 22_000,
    }
  );

  const parsed = parseJsonResponse<PreScreenResult>(response.text, "proposal document verification");

  const rawMissingSigLines = parsed.signatureCheck?.missingSignatureLines || [];
  const filteredMissingSigLines = rawMissingSigLines.filter(
    (line) => !isPostSubmissionOnlySignatureLine(line) && !isOutOfScopeBudgetItem(line)
  );

  const signatureCheck = {
    signaturesDetected: Boolean(parsed.signatureCheck?.signaturesDetected),
    detectedSignatories: parsed.signatureCheck?.detectedSignatories || [],
    missingSignatureLines: filteredMissingSigLines,
    visualNotes: parsed.signatureCheck?.visualNotes || "",
  };

  const rawFc = parsed.formCompliance;
  const apfDetected = rawFc?.apfDetected !== undefined ? Boolean(rawFc.apfDetected) : true;
  const adviserSignaturePresent =
    rawFc?.adviserSignaturePresent !== undefined
      ? Boolean(rawFc.adviserSignaturePresent)
      : signatureCheck.signaturesDetected &&
        !filteredMissingSigLines.some((l) => /adviser/i.test(l));

  const venueNeedsWaiver = isWaiverTriggeredByVenueOrText(metadata.venue, metadata.description);
  const waiversRequired = Boolean(rawFc?.waiversRequired) || venueNeedsWaiver;
  const waiversAttached = waiversRequired ? Boolean(rawFc?.waiversAttached) : true;

  const conditionalFormsTriggered = Array.from(
    new Set(
      (rawFc?.conditionalFormsTriggered || [])
        .map((item) => String(item).trim())
        .filter((item) => Boolean(item) && !isOutOfScopeBudgetItem(item))
    )
  );
  if (
    waiversRequired &&
    !conditionalFormsTriggered.some((item) => /waiver/i.test(item))
  ) {
    conditionalFormsTriggered.unshift("Participant Liability Waivers — Off-campus / MPH1 Venue");
  }

  const formCompliance: FormComplianceSummary = {
    apfDetected,
    apfFormVersion:
      rawFc?.apfFormVersion?.trim() ||
      (apfDetected ? "SAO-TEMP1 (Detected)" : "Not Detected"),
    adviserSignaturePresent,
    waiversRequired,
    waiversAttached,
    detectedActivityNature: rawFc?.detectedActivityNature?.trim() || "Unspecified",
    conditionalFormsTriggered,
  };

  const missingFiles = (parsed.missingFiles || []).filter((f) => !isOutOfScopeBudgetItem(f));
  if (
    !formCompliance.apfDetected &&
    !missingFiles.some((f) => /\bapf\b|activity\s+proposal/i.test(f))
  ) {
    missingFiles.unshift("Signed Activity Proposal Form (APF — SAO-TEMP1)");
  }
  if (
    formCompliance.waiversRequired &&
    !formCompliance.waiversAttached &&
    !missingFiles.some((f) => /waiver/i.test(f))
  ) {
    missingFiles.push("Participant Liability Waivers — required for off-campus / MPH1 venue");
  }

  const missingFields = (parsed.missingFields || []).filter(
    (field) => !isPostSubmissionOnlySignatureLine(field) && !isOutOfScopeBudgetItem(field)
  );
  const inconsistencies = (parsed.inconsistencies || []).filter(
    (inc) => !isOutOfScopeBudgetItem(inc)
  );
  const checklistEvaluation = (parsed.checklistEvaluation || []).filter(
    (item) => !isOutOfScopeBudgetItem(item.requirement)
  );

  const hadOnlyFilteredDefects =
    (rawMissingSigLines.length > filteredMissingSigLines.length ||
      (parsed.missingFiles || []).length > missingFiles.length ||
      (parsed.missingFields || []).length > missingFields.length) &&
    signatureCheck.signaturesDetected &&
    adviserSignaturePresent &&
    missingFiles.length === 0 &&
    missingFields.length === 0 &&
    inconsistencies.length === 0 &&
    checklistEvaluation.every((item) => item.met);

  const hasDefects =
    !formCompliance.apfDetected ||
    !formCompliance.adviserSignaturePresent ||
    (formCompliance.waiversRequired && !formCompliance.waiversAttached) ||
    !signatureCheck.signaturesDetected ||
    signatureCheck.missingSignatureLines.length > 0 ||
    missingFiles.length > 0 ||
    missingFields.length > 0 ||
    inconsistencies.length > 0 ||
    checklistEvaluation.some((item) => !item.met) ||
    (!hadOnlyFilteredDefects &&
      (parsed.auditStatus === "DEFECTIVE" || parsed.overallStatus !== "PASSED"));

  const auditStatus: "COMPLETE" | "DEFECTIVE" = hasDefects ? "DEFECTIVE" : "COMPLETE";
  const overallStatus: "PASSED" | "NEEDS_REVISION" | "FLAGGED" = !hasDefects
    ? "PASSED"
    : !formCompliance.apfDetected || parsed.overallStatus === "FLAGGED"
    ? "FLAGGED"
    : "NEEDS_REVISION";

  const overview =
    parsed.eventSummary?.overview ||
    parsed.reviewerSummary ||
    `Automated document check completed for ${metadata.title || "submitted proposal"}.`;

  const verdictMessage =
    parsed.verdictMessage &&
    !isOutOfScopeBudgetItem(parsed.verdictMessage) &&
    !(hadOnlyFilteredDefects && auditStatus === "COMPLETE")
      ? parsed.verdictMessage
      : auditStatus === "COMPLETE"
      ? "APF is complete, signed by the Acting Adviser, and consistent with submitted event details."
      : "Submission has missing APF sections, missing offline Acting Adviser signature, missing venue waivers, or metadata discrepancies.";

  return {
    auditStatus,
    verdictMessage,
    eventSummary: {
      headline: parsed.eventSummary?.headline || metadata.title || "Event Proposal Summary",
      overview,
      keyHighlights:
        parsed.eventSummary?.keyHighlights && parsed.eventSummary.keyHighlights.length > 0
          ? parsed.eventSummary.keyHighlights.filter((h) => !isOutOfScopeBudgetItem(h))
          : [
              `Event: ${metadata.title || "Untitled Event"} (${metadata.organization || "Student Organization"})`,
              `Schedule: ${metadata.eventDate || "TBD"} ${metadata.startTime || ""}${metadata.endTime ? ` – ${metadata.endTime}` : ""}`.trim(),
              `Venue: ${metadata.venue || "Unspecified"}`,
            ],
    },
    overallStatus,
    completenessScore: clamp(
      hasDefects ? Math.min(parsed.completenessScore ?? 65, 89) : Math.max(parsed.completenessScore ?? 95, 90),
      0,
      100
    ),
    formCompliance,
    missingFiles,
    missingFields,
    signatureCheck,
    checklistEvaluation,
    inconsistencies,
    reviewerSummary: parsed.reviewerSummary || overview,
    modelUsed,
  };
}

// ============================================================================
// 2. Dynamic Priority Queue Triage (UC-04)
//    Strictly: days remaining, crowd size, venue needs, external guests.
//    Date-based deterministic fallback if Gemini times out or is unavailable.
// ============================================================================

export function computeFallbackTriage(proposal: TriageProposalInput): TriageResult {
  const days = computeDaysUntilEvent(proposal.eventDate, proposal.daysUntilEvent);
  const crowd = typeof proposal.expectedCrowdSize === "number" ? proposal.expectedCrowdSize : 0;
  const venue = proposal.venue || "";
  const isSpecialVenue = /\b(mph\s*1|multipurpose\s+hall|multi-purpose\s+hall|off[-\s]?campus|auditorium|gym)\b/i.test(
    venue
  );
  const external = Boolean(proposal.hasExternalGuests);

  const riskFlags: string[] = [];
  let complexity = 3;

  if (days !== null && days <= 4) {
    riskFlags.push(`Short lead time (${days <= 0 ? "imminent/past date" : `${days} day(s) remaining`})`);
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
    complexityScore: clamp(complexity, 1, 10),
    riskFlags,
    rationale,
  };
}

export async function triageProposal(proposal: TriageProposalInput): Promise<TriageResult> {
  const daysUntilEvent = computeDaysUntilEvent(proposal.eventDate, proposal.daysUntilEvent);

  const payload = {
    title: proposal.title,
    organization: proposal.organization || "Student Organization",
    eventDate: proposal.eventDate || null,
    daysUntilEvent,
    venue: proposal.venue || "Unspecified",
    expectedCrowdSize: proposal.expectedCrowdSize ?? null,
    hasExternalGuests: proposal.hasExternalGuests ?? false,
    tags: proposal.tags || [],
    description: stripAttachmentMarker(proposal.description || ""),
  };

  const promptText = `You are CampusSync's Priority Queue Triage Engine for university event clearance.
Evaluate the pending event proposal below and assign a clearance priority tier using ONLY these factors:
1. Days remaining until the event (daysUntilEvent)
2. Expected crowd size (expectedCrowdSize)
3. Venue needs (e.g., MPH1, off-campus, auditorium, multi-room logistics)
4. External guests / speakers (hasExternalGuests)

DO NOT consider or mention budgets or financial costs.

Proposal Data:
${JSON.stringify(payload, null, 2)}

Triage Policy:
- P1 (Urgent / High-Complexity): Event is within <= 4 days (daysUntilEvent <= 4), OR involves high logistical/safety coordination (crowd >= 150, off-campus/MPH1 venue, external guests/VIPs) with tight lead time (<= 10 days).
- P2 (Standard): Moderate lead time (5-14 days) or standard campus events (workshops, labs, seminars, 50-150 attendees) without acute urgency.
- P3 (Advance / Low-Risk): Ample lead time (> 14 days) AND low logistical complexity (small meetings, internal orientations, no external guests).
- complexityScore: integer 1 (simple meeting) to 10 (large multi-stakeholder/external event).
- riskFlags: concise logistical, safety, venue, crowd, external guest, or lead-time flags ONLY.
- rationale: crisp 1-2 sentence explanation justifying the assigned tier.`;

  try {
    const { response } = await generateContentWithModelFallback(
      {
        contents: promptText,
        config: {
          responseMimeType: "application/json",
          responseSchema: triageResponseSchema,
        },
      },
      {
        hedgeDelayMs: 3_000,
        maxTotalTimeoutMs: 18_000,
      }
    );

    const parsed = parseJsonResponse<TriageResult>(response.text, "proposal triage");
    return {
      priorityTier: parsed.priorityTier,
      complexityScore: clamp(parsed.complexityScore, 1, 10),
      riskFlags: (parsed.riskFlags || []).filter((f) => !isOutOfScopeBudgetItem(f)),
      rationale: parsed.rationale || "",
    };
  } catch (err) {
    console.warn(
      "[Triage] Gemini unavailable; applying date/logistics fallback:",
      err instanceof Error ? err.message : err
    );
    return computeFallbackTriage(proposal);
  }
}

export async function triageProposalBatch(
  proposals: Array<TriageProposalInput & { eventId: number }>
): Promise<BatchTriageItem[]> {
  if (!proposals.length) return [];

  const normalized = proposals.map((p) => ({
    eventId: p.eventId,
    title: p.title,
    organization: p.organization || "Student Organization",
    eventDate: p.eventDate || null,
    daysUntilEvent: computeDaysUntilEvent(p.eventDate, p.daysUntilEvent),
    venue: p.venue || "Unspecified",
    expectedCrowdSize: p.expectedCrowdSize ?? null,
    hasExternalGuests: p.hasExternalGuests ?? false,
    tags: p.tags || [],
    description: stripAttachmentMarker(p.description || ""),
  }));

  const promptText = `You are CampusSync's Priority Queue Triage Engine for university event clearance.
Evaluate every event proposal in the JSON array below and return one triage result per eventId using ONLY:
days remaining, expected crowd size, venue needs, and external guests.
DO NOT consider or mention budgets or financial figures.

Proposals:
${JSON.stringify(normalized, null, 2)}

Triage Policy:
- P1 (Urgent / High-Complexity): Event is within <= 4 days (daysUntilEvent <= 4), OR involves high logistical/safety coordination (crowd >= 150, off-campus/MPH1 venue, external guests) with tight lead time (<= 10 days).
- P2 (Standard): Moderate lead time (5-14 days) or standard campus events (50-150 attendees, moderate logistics).
- P3 (Advance / Low-Risk): Ample lead time (> 14 days) AND low logistical complexity.
- complexityScore: integer 1-10.
- riskFlags: specific logistical, safety, venue, crowd, external guest, or scheduling risks ONLY.
- rationale: concise 1-2 sentence justification per event.`;

  try {
    const { response } = await generateContentWithModelFallback(
      {
        contents: promptText,
        config: {
          responseMimeType: "application/json",
          responseSchema: batchTriageResponseSchema,
        },
      },
      {
        hedgeDelayMs: 3_000,
        maxTotalTimeoutMs: 20_000,
      }
    );

    const parsed = parseJsonResponse<{ results: BatchTriageItem[] }>(
      response.text,
      "batch proposal triage"
    );

    const byId = new Map<number, BatchTriageItem>();
    for (const item of parsed.results || []) {
      byId.set(item.eventId, {
        eventId: item.eventId,
        priorityTier: item.priorityTier,
        complexityScore: clamp(item.complexityScore, 1, 10),
        riskFlags: (item.riskFlags || []).filter((f) => !isOutOfScopeBudgetItem(f)),
        rationale: item.rationale || "",
      });
    }

    // Ensure every input proposal gets a result (fill any missing with deterministic fallback)
    return proposals.map((p) => {
      const aiItem = byId.get(p.eventId);
      if (aiItem) return aiItem;
      return { eventId: p.eventId, ...computeFallbackTriage(p) };
    });
  } catch (err) {
    console.warn(
      "[BatchTriage] Gemini unavailable; applying date/logistics fallback:",
      err instanceof Error ? err.message : err
    );
    return proposals.map((p) => ({
      eventId: p.eventId,
      ...computeFallbackTriage(p),
    }));
  }
}

// ============================================================================
// 3. Post-Event Survey Generator (UC-05) — strictly 5 to 8 questions
// ============================================================================

export async function generatePostEventSurvey(
  input: SurveyGeneratorInput
): Promise<GeneratedSurveyResult> {
  const count = clamp(input.questionCount ?? 6, 5, 8);

  const promptText = `You are CampusSync's Academic Event Evaluation Designer.
Generate a tailored, high-signal post-event student evaluation questionnaire based on the event details below.

Event Details:
${JSON.stringify(
  {
    eventTitle: input.eventTitle,
    category: input.category || "Academic / Student Organization Event",
    organization: input.organization || "Student Organization",
    venue: input.venue || "Campus Venue",
    objectives: input.objectives,
    targetQuestionCount: count,
  },
  null,
  2
)}

Requirements:
- Generate between 5 and 8 (target: ${count}) focused, non-redundant questions tailored specifically to this event's topic, category, and objectives.
- Include a balanced mix of "rating_1_to_5", "multiple_choice", and "open_text" questions (at least one of each).
- For "multiple_choice" questions, provide 3 to 5 clear options in the "options" array.
- For "rating_1_to_5" and "open_text" questions, return an empty array [] for "options".
- Use clean sequential IDs like "q1", "q2", ...
- Keep wording concise, formal, and student-friendly.`;

  const { response } = await generateContentWithModelFallback(
    {
      contents: promptText,
      config: {
        responseMimeType: "application/json",
        responseSchema: surveyGeneratorResponseSchema,
      },
    },
    {
      hedgeDelayMs: 3_000,
      maxTotalTimeoutMs: 22_000,
    }
  );

  const parsed = parseJsonResponse<GeneratedSurveyResult>(
    response.text,
    "post-event survey generation"
  );

  return {
    surveyTitle: parsed.surveyTitle || `${input.eventTitle} — Post-Event Evaluation`,
    description: parsed.description || "",
    questions: (parsed.questions || []).slice(0, 8).map((q, idx) => ({
      id: q.id || `q${idx + 1}`,
      text: q.text,
      type: q.type,
      required: Boolean(q.required),
      options: q.type === "multiple_choice" ? q.options || [] : [],
    })),
  };
}

// ============================================================================
// 4. Post-Event Survey Sentiment & Diagnostics Synthesis (UC-07)
// ============================================================================

export async function analyzeSurveyFeedback(
  input: SurveyDiagnosticsInput
): Promise<SurveyDiagnosticsResult> {
  if (!input.responses || input.responses.length === 0) {
    throw new Error("At least one submitted survey response is required to analyze feedback.");
  }

  const promptText = `You are CampusSync's Institutional Event Quality & Sentiment Analyst.
Analyze the post-event attendee survey responses below and synthesize an executive diagnostic report for Admin Coordinators, Department Heads, and Event Facilitators.

Event Context & Collected Responses:
${JSON.stringify(
  {
    eventTitle: input.eventTitle,
    organization: input.organization || "Student Organization",
    eventDate: input.eventDate || null,
    reportedAverageRating: input.averageRating ?? null,
    totalResponsesCount: input.totalResponses ?? input.responses.length,
    sampleResponses: input.responses,
  },
  null,
  2
)}

Analysis Instructions:
- Determine overallSentiment ("Positive", "Mixed", or "Negative") grounded strictly in the provided ratings and comments.
- Compute sentimentScore as an integer 0-100 reflecting overall attendee satisfaction.
- Identify concrete keyStrengths, areasForImprovement, and actionableRecommendations (specific to operations, pacing, venue/tech, and academic value — NO financial reporting).
- Write executiveSummary as a formal, concise paragraph (3-4 sentences) ready for institutional event reports.`;

  const { response } = await generateContentWithModelFallback(
    {
      contents: promptText,
      config: {
        responseMimeType: "application/json",
        responseSchema: surveyDiagnosticsResponseSchema,
      },
    },
    {
      hedgeDelayMs: 3_000,
      maxTotalTimeoutMs: 22_000,
    }
  );

  const parsed = parseJsonResponse<SurveyDiagnosticsResult>(
    response.text,
    "survey sentiment diagnostics"
  );

  return {
    overallSentiment: parsed.overallSentiment,
    sentimentScore: clamp(parsed.sentimentScore, 0, 100),
    keyStrengths: parsed.keyStrengths || [],
    areasForImprovement: parsed.areasForImprovement || [],
    actionableRecommendations: parsed.actionableRecommendations || [],
    executiveSummary: parsed.executiveSummary || "",
  };
}

// ============================================================================
// 5. Institutional Event Email Digest Synthesizer (UC-08)
//    Strictly omits internal remarks/feedback; includes built-in fallback.
// ============================================================================

export interface ApprovedEventEmailData {
  eventId?: number;
  title: string;
  organization?: string;
  eventDate?: string;
  startTime?: string;
  endTime?: string;
  venue?: string;
  description?: string;
  registrationLink?: string | null;
  clearanceHash?: string | null;
  surveyTitle?: string;
  highlights?: string[];
  approvedBy?: string;
}

function stripAttachmentMarker(raw?: string | null): string {
  if (!raw) return "";
  const markerIdx = raw.indexOf("<!--CAMPUSSYNC_ATTACHMENTS:");
  return (markerIdx === -1 ? raw : raw.slice(0, markerIdx)).trim();
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeEmailHtml(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
}

function ensureRequiredEmailElements(
  digest: FormattedEventEmailDigest,
  eventData: ApprovedEventEmailData,
  surveyUrl: string,
  clearanceHash: string
): FormattedEventEmailDigest {
  let htmlBody = sanitizeEmailHtml((digest.htmlBody || "").trim());
  let plainTextFallback = (digest.plainTextFallback || "").trim();
  const regLink = (eventData.registrationLink || "").trim();

  const missingHtmlBlocks: string[] = [];

  if (regLink && !htmlBody.includes(regLink)) {
    const safeReg = escapeHtml(regLink);
    missingHtmlBlocks.push(
      `<div style="margin:16px 0;padding:16px;background-color:#EAEFFA;border:1px solid #C5D3F3;border-radius:8px;">
        <p style="margin:0 0 10px 0;font-size:13px;font-weight:700;color:#1C2D63;">Event Registration</p>
        <a href="${safeReg}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:11px 20px;background-color:#24408E;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:13px;border-radius:6px;">Register for This Event</a>
        <p style="margin:10px 0 0 0;font-size:12px;color:#4B5563;word-break:break-all;">Direct link: <a href="${safeReg}" style="color:#24408E;">${safeReg}</a></p>
      </div>`
    );
  }

  if (surveyUrl && !htmlBody.includes(surveyUrl)) {
    const safeSurvey = escapeHtml(surveyUrl);
    missingHtmlBlocks.push(
      `<div style="margin:16px 0;padding:16px;background-color:#F7F8FA;border:1px solid #DDE2EA;border-radius:8px;">
        <p style="margin:0 0 8px 0;font-size:13px;font-weight:700;color:#1C2D63;">Post-Event Evaluation Survey (No Login Required)</p>
        <p style="margin:0 0 12px 0;font-size:12px;color:#4B5563;">Share your feedback immediately after attending this event:</p>
        <a href="${safeSurvey}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:11px 20px;background-color:#1F7A4D;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:13px;border-radius:6px;">Complete Post-Event Survey</a>
        <p style="margin:10px 0 0 0;font-size:12px;color:#4B5563;word-break:break-all;">Direct survey link: <a href="${safeSurvey}" style="color:#24408E;">${safeSurvey}</a></p>
      </div>`
    );
  }

  if (clearanceHash && !htmlBody.includes(clearanceHash)) {
    const safeHash = escapeHtml(clearanceHash);
    missingHtmlBlocks.push(
      `<div style="margin:20px 0 0 0;padding:14px 16px;background-color:#E6F3EC;border:1px solid #B6DFC8;border-radius:8px;font-family:Arial,Helvetica,sans-serif;">
        <p style="margin:0 0 6px 0;font-size:12px;font-weight:700;color:#1F7A4D;">Official Institutional Approval &amp; Authenticity Seal (RA 8792 Compliant)</p>
        <p style="margin:0;font-size:11px;color:#18212F;font-family:Consolas,Monaco,monospace;word-break:break-all;">SHA-256 Verification Hash: ${safeHash}</p>
      </div>`
    );
  }

  if (missingHtmlBlocks.length > 0) {
    const addon = `<div style="max-width:640px;margin:12px auto 0 auto;font-family:Arial,Helvetica,sans-serif;">${missingHtmlBlocks.join("")}</div>`;
    if (/<\/body>/i.test(htmlBody)) {
      htmlBody = htmlBody.replace(/<\/body>/i, `${addon}</body>`);
    } else {
      htmlBody = `${htmlBody}\n${addon}`;
    }
  }

  const missingTextLines: string[] = [];
  if (regLink && !plainTextFallback.includes(regLink)) {
    missingTextLines.push(`Registration Link: ${regLink}`);
  }
  if (surveyUrl && !plainTextFallback.includes(surveyUrl)) {
    missingTextLines.push(`Post-Event Evaluation Survey (No Login Required): ${surveyUrl}`);
  }
  if (clearanceHash && !plainTextFallback.includes(clearanceHash)) {
    missingTextLines.push(
      `Official Institutional Status: Approved & Cleared by Student Activities Office (RA 8792)\nSHA-256 Verification Hash: ${clearanceHash}`
    );
  }
  if (missingTextLines.length > 0) {
    plainTextFallback = `${plainTextFallback}\n\n---\n${missingTextLines.join("\n\n")}`.trim();
  }

  return {
    emailSubject:
      (digest.emailSubject || "").trim() ||
      `[Official Event Announcement] ${eventData.title}${eventData.eventDate ? ` — ${eventData.eventDate}` : ""}`,
    htmlBody,
    plainTextFallback,
  };
}

function buildFallbackInstitutionalEmailDigest(
  eventData: ApprovedEventEmailData,
  surveyUrl: string
): FormattedEventEmailDigest {
  const title = (eventData.title || "Approved Campus Event").trim();
  const org = (eventData.organization || "Student Organization").trim();
  const eventDate = (eventData.eventDate || "TBA").trim();
  const schedule =
    [eventData.startTime, eventData.endTime].filter(Boolean).join(" – ") || "TBA";
  const venue = (eventData.venue || "Campus Venue").trim();
  const cleanDescription =
    stripAttachmentMarker(eventData.description) ||
    "You are officially invited to participate in this institutionally approved campus activity.";
  const regLink = (eventData.registrationLink || "").trim();
  const clearanceHash =
    (eventData.clearanceHash || "").trim() || "PENDING-VERIFICATION-HASH";
  const highlights = (eventData.highlights || []).filter((h) => Boolean(h && h.trim()));

  const emailSubject = `[Official Event Announcement] ${title}${
    eventDate && eventDate !== "TBA" ? ` — ${eventDate}` : ""
  }`;

  const highlightsHtml =
    highlights.length > 0
      ? `<div style="margin:20px 0;padding:16px 18px;background-color:#F7F9FF;border:1px solid #C5D3F3;border-radius:6px;">
          <p style="margin:0 0 10px 0;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;color:#24408E;">Event Highlights</p>
          <ul style="margin:0;padding-left:18px;color:#18212F;font-size:13px;line-height:1.6;">
            ${highlights.map((item) => `<li style="margin-bottom:4px;">${escapeHtml(item)}</li>`).join("")}
          </ul>
        </div>`
      : "";

  const registrationHtml = regLink
    ? `<div style="margin:20px 0;padding:18px;background-color:#EAEFFA;border:1px solid #C5D3F3;border-radius:6px;">
        <p style="margin:0 0 8px 0;font-size:13px;font-weight:700;color:#1C2D63;">Event Registration</p>
        <p style="margin:0 0 12px 0;font-size:13px;color:#374151;line-height:1.5;">Confirm your attendance using the official registration link below:</p>
        <a href="${escapeHtml(regLink)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:11px 22px;background-color:#24408E;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:13px;border-radius:5px;">Register for This Event</a>
        <p style="margin:10px 0 0 0;font-size:11px;color:#5B6678;word-break:break-all;">Direct registration link: <a href="${escapeHtml(regLink)}" style="color:#24408E;">${escapeHtml(regLink)}</a></p>
      </div>`
    : "";

  const surveyHtml = `<div style="margin:20px 0;padding:18px;background-color:#F7F8FA;border:1px solid #DDE2EA;border-radius:6px;">
      <p style="margin:0 0 8px 0;font-size:13px;font-weight:700;color:#1C2D63;">Post-Event Evaluation Survey (No System Login Required)</p>
      <p style="margin:0 0 12px 0;font-size:13px;color:#374151;line-height:1.5;">After attending, please share your feedback directly using the official evaluation form below — no CampusSync login is required:</p>
      <a href="${escapeHtml(surveyUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:11px 22px;background-color:#1F7A4D;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:13px;border-radius:5px;">Complete Post-Event Survey</a>
      <p style="margin:10px 0 0 0;font-size:11px;color:#5B6678;word-break:break-all;">Direct survey link: <a href="${escapeHtml(surveyUrl)}" style="color:#24408E;">${escapeHtml(surveyUrl)}</a></p>
    </div>`;

  const htmlBody = `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px 12px;background-color:#F2F4F7;font-family:Arial,Helvetica,sans-serif;color:#18212F;">
  <div style="max-width:640px;margin:0 auto;background-color:#FFFFFF;border:1px solid #DDE2EA;border-radius:8px;overflow:hidden;">
    <div style="background-color:#1C2D63;padding:24px 28px;border-bottom:4px solid #F2B84B;">
      <div style="display:inline-block;background-color:#F2B84B;color:#1C2D63;padding:4px 10px;font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;border-radius:3px;margin-bottom:10px;">
        Official Approved Event Announcement
      </div>
      <h1 style="margin:0;color:#FFFFFF;font-size:22px;line-height:1.3;">${escapeHtml(title)}</h1>
      <p style="margin:6px 0 0 0;color:#D5DCF0;font-size:13px;">Organized by ${escapeHtml(org)} · Asia Pacific College</p>
    </div>

    <div style="padding:26px 28px;">
      <p style="margin:0 0 18px 0;font-size:14px;line-height:1.65;color:#18212F;">${escapeHtml(cleanDescription)}</p>

      <table style="width:100%;border-collapse:collapse;margin:18px 0;font-size:13px;border:1px solid #DDE2EA;">
        <tr style="background-color:#F7F8FA;border-bottom:1px solid #DDE2EA;">
          <td style="padding:10px 14px;font-weight:700;color:#24408E;width:34%;">Organizing Body</td>
          <td style="padding:10px 14px;color:#18212F;">${escapeHtml(org)}</td>
        </tr>
        <tr style="border-bottom:1px solid #DDE2EA;">
          <td style="padding:10px 14px;font-weight:700;color:#24408E;">Event Date</td>
          <td style="padding:10px 14px;color:#18212F;">${escapeHtml(eventDate)}</td>
        </tr>
        <tr style="background-color:#F7F8FA;border-bottom:1px solid #DDE2EA;">
          <td style="padding:10px 14px;font-weight:700;color:#24408E;">Schedule / Time</td>
          <td style="padding:10px 14px;color:#18212F;">${escapeHtml(schedule)}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;font-weight:700;color:#24408E;">Venue</td>
          <td style="padding:10px 14px;color:#18212F;">${escapeHtml(venue)}</td>
        </tr>
      </table>

      ${highlightsHtml}
      ${registrationHtml}
      ${surveyHtml}

      <div style="margin-top:24px;padding:14px 16px;background-color:#E6F3EC;border:1px solid #B6DFC8;border-radius:6px;">
        <p style="margin:0 0 6px 0;font-size:12px;font-weight:700;color:#1F7A4D;">
          Officially Approved &amp; Cleared by Institutional Coordinator Authority (RA 8792 Compliant)
        </p>
        <p style="margin:0;font-size:11px;color:#18212F;font-family:Consolas,Monaco,monospace;word-break:break-all;">
          SHA-256 Verification Hash: ${escapeHtml(clearanceHash)}
        </p>
      </div>
    </div>

    <div style="background-color:#F7F8FA;padding:14px 28px;border-top:1px solid #DDE2EA;text-align:center;font-size:11px;color:#5B6678;">
      CampusSync Institutional Event Governance · Asia Pacific College
    </div>
  </div>
</body>
</html>`;

  const plainTextLines = [
    `OFFICIAL APPROVED EVENT ANNOUNCEMENT`,
    `${title}`,
    `Organized by: ${org}`,
    ``,
    `Date: ${eventDate}`,
    `Schedule: ${schedule}`,
    `Venue: ${venue}`,
    ``,
    cleanDescription,
    ...(highlights.length > 0
      ? ["", "Key Highlights:", ...highlights.map((h) => `- ${h}`)]
      : []),
    ...(regLink ? ["", `Event Registration Link: ${regLink}`] : []),
    ``,
    `Post-Event Evaluation Survey (No System Login Required): ${surveyUrl}`,
    ``,
    `---`,
    `Official Institutional Status: Approved & Cleared by Institutional Coordinator Authority (RA 8792 Compliant)`,
    `SHA-256 Verification Hash: ${clearanceHash}`,
  ];

  return {
    emailSubject,
    htmlBody,
    plainTextFallback: plainTextLines.join("\n"),
  };
}

export async function formatApprovedEventEmailDigest(
  eventData: ApprovedEventEmailData,
  surveyUrl: string,
  posterAttachment?: DocumentInput | DocumentInput[]
): Promise<FormattedEventEmailDigest & { modelUsed?: string }> {
  const attachments: DocumentInput[] = posterAttachment
    ? Array.isArray(posterAttachment)
      ? posterAttachment
      : [posterAttachment]
    : [];

  const fileParts: Part[] = [];
  for (const doc of attachments) {
    try {
      const mimeType = normalizeMimeType(doc.mimeType, doc.filename);
      fileParts.push({
        inlineData: {
          mimeType,
          data: doc.buffer.toString("base64"),
        },
      });
    } catch {
      // Skip unsupported auxiliary attachment types gracefully
    }
  }

  const cleanDescription = stripAttachmentMarker(eventData.description);
  const registrationLink = (eventData.registrationLink || "").trim() || null;
  const clearanceHash =
    (eventData.clearanceHash || "").trim() || "PENDING-VERIFICATION-HASH";

  const scheduleText = [eventData.startTime, eventData.endTime]
    .filter(Boolean)
    .join(" – ");

  const structuredPayload = {
    title: eventData.title,
    organization: eventData.organization || "Student Organization",
    eventDate: eventData.eventDate || "TBA",
    schedule: scheduleText || "TBA",
    venue: eventData.venue || "Campus Venue",
    summaryAndDescription: cleanDescription || "Official approved campus event.",
    keyHighlights: eventData.highlights || [],
    registrationLink,
    postEventSurveyUrl: surveyUrl,
    surveyTitle: eventData.surveyTitle || `${eventData.title} — Post-Event Evaluation`,
    approvalStatus: "Officially Approved & Cleared by Institutional Coordinator Authority",
    sha256VerificationHash: clearanceHash,
    attachedPromotionalAssets: attachments.map((a) => ({
      filename: a.filename,
      mimeType: a.mimeType,
    })),
  };

  const promptText = `You are CampusSync's Institutional Communications Email Formatter for Asia Pacific College.
Compose an official, polished, mobile-friendly institutional announcement email for students and faculty announcing the approved event below.
${
  fileParts.length > 0
    ? "Attached is the approved event's promotional poster / proposal document via multimodal inlineData. Extract relevant public highlights, speaker details, agenda points, or key takeaways without contradicting the approved metadata."
    : ""
}

Approved Event & Survey Metadata:
${JSON.stringify(structuredPayload, null, 2)}

Strict Requirements:
1. STRICT PRIVACY RULE: Include ONLY approved public event information. NEVER include internal review remarks, admin feedback, revision history, defect lists, or budget details.
2. Visual Design (htmlBody):
   - Use clean, email-client-safe HTML with INLINE CSS ONLY (no <style> blocks, no external fonts/CSS, no <script> tags).
   - Outer background #F2F4F7, centered white card container (max-width: 640px, border: 1px solid #DDE2EA, border-radius: 8px).
   - Clean institutional header banner (#1C2D63) and readable typography (Arial, Helvetica, sans-serif).
3. Full Approved Event Details:
   - Event Title, Organizing Body, Date, Exact Schedule/Time, Venue, Full Event Summary/Description, and crisp bullet highlights.
4. Registration Link Section:
   - ${
     registrationLink
       ? `MANDATORY: Include a prominent blue CTA button (#24408E, white text) linking to the EXACT URL "${registrationLink}" AND display the raw clickable fallback URL right below the button.`
       : "No registration link was provided — omit the registration CTA section cleanly without placeholders."
   }
5. Post-Event Evaluation Survey Section:
   - MANDATORY: Include a prominent green CTA button (#1F7A4D, white text) linking to the EXACT URL "${surveyUrl}" AND display the raw clickable fallback URL right below it. Explicitly note that attendees can submit feedback directly after the event with NO system login required.
6. Institutional Authenticity Footer:
   - MANDATORY: Include an official authenticity verification box confirming the event is Officially Approved & Cleared (RA 8792 Compliant) and display the EXACT SHA-256 Verification Hash verbatim: "${clearanceHash}".
7. Plain-Text Fallback (plainTextFallback):
   - Provide a clean plain-text equivalent containing every public detail above, the exact Registration URL (if provided), the exact Post-Event Survey URL, and the exact SHA-256 Verification Hash.
8. Never alter, shorten, or replace any URL or the SHA-256 hash.`;

  try {
    const { response, modelUsed } = await generateContentWithModelFallback(
      {
        contents: [
          {
            role: "user",
            parts: [{ text: promptText }, ...fileParts],
          },
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: emailDigestResponseSchema,
        },
      },
      {
        hedgeDelayMs: 3_000,
        maxTotalTimeoutMs: 22_000,
      }
    );

    const parsed = parseJsonResponse<FormattedEventEmailDigest>(
      response.text,
      "institutional event email synthesis"
    );

    const verified = ensureRequiredEmailElements(parsed, eventData, surveyUrl, clearanceHash);
    return {
      ...verified,
      modelUsed,
    };
  } catch (aiErr) {
    console.warn(
      "[EmailSynthesizer] Gemini temporarily unavailable; falling back to institutional HTML template:",
      aiErr instanceof Error ? aiErr.message : aiErr
    );
    const fallbackDigest = buildFallbackInstitutionalEmailDigest(eventData, surveyUrl);
    return {
      ...ensureRequiredEmailElements(fallbackDigest, eventData, surveyUrl, clearanceHash),
      modelUsed: "institutional-template-fallback",
    };
  }
}
