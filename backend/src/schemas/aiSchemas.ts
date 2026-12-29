import { Type, type Schema } from "@google/genai";

// ============================================================================
// 0. Facilitator Document Auto-Fill Extraction (UC-03)
//    Extracts event proposal form fields from uploaded APF/supporting PDFs/images.
//    Budget field is routing classification ONLY ("with_budget" | "no_budget").
// ============================================================================

export interface ProposalExtractionResult {
  title: string | null;
  organization: string | null;
  eventDate: string | null;
  startTime: string | null;
  endTime: string | null;
  venue: string | null;
  expectedAttendees: number | null;
  budgetDeclaration: "with_budget" | "no_budget" | null;
  hasExternalGuests: boolean | null;
  description: string | null;
  registrationLink: string | null;
  documentDetected: string;
  adviserSignatureDetected: boolean;
  notes: string;
}

export const proposalExtractionResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    title: {
      type: Type.STRING,
      description:
        "Exact Activity Title / Event Title found in the document, or empty string if not present.",
    },
    organization: {
      type: Type.STRING,
      description:
        "Lead Organization Name found in the document, or empty string if not present.",
    },
    eventDate: {
      type: Type.STRING,
      description:
        "Target event date normalized strictly to YYYY-MM-DD (if a date range is given, use the first/start date), or empty string if not present.",
    },
    startTime: {
      type: Type.STRING,
      description:
        "Event start time normalized strictly to 24-hour HH:mm format (e.g. '09:00', '13:30'), or empty string if not present.",
    },
    endTime: {
      type: Type.STRING,
      description:
        "Event end time normalized strictly to 24-hour HH:mm format (e.g. '17:00', '18:30'), or empty string if not present.",
    },
    venue: {
      type: Type.STRING,
      description:
        "Event venue, room, hall, or online platform stated in the document, or empty string if not present.",
    },
    expectedAttendees: {
      type: Type.INTEGER,
      description:
        "Projected / expected number of participants as a positive integer, or 0 if not stated.",
    },
    budgetDeclaration: {
      type: Type.STRING,
      enum: ["with_budget", "no_budget", "unknown"],
      description:
        "Routing classification ONLY: 'with_budget' if the APF indicates requested budget, expenses, funding, or checked With Budget; 'no_budget' if explicitly No Budget / PHP 0 / N/A; otherwise 'unknown'. Do NOT audit amounts.",
    },
    hasExternalGuests: {
      type: Type.STRING,
      enum: ["yes", "no", "unknown"],
      description:
        "'yes' if external speakers, guest lecturers, industry guests, or non-APC visitors are mentioned; 'no' if strictly internal APC participants; otherwise 'unknown'.",
    },
    description: {
      type: Type.STRING,
      description:
        "Concise 2-4 sentence summary combining the Activity Description and key Objectives from the document (strictly non-financial), or empty string if not present.",
    },
    registrationLink: {
      type: Type.STRING,
      description:
        "Event registration URL (http/https) if explicitly shown in the document, or empty string if none.",
    },
    documentDetected: {
      type: Type.STRING,
      description:
        "Short label for the document detected (e.g. 'Activity Proposal Form (SAO-TEMP1)', 'Event Proposal Document', or 'Supporting Attachment').",
    },
    adviserSignatureDetected: {
      type: Type.BOOLEAN,
      description:
        "True if a real handwritten/digital signature or stamp is visually present on the Acting Adviser ('Verified by / Org Adviser') line.",
    },
    notes: {
      type: Type.STRING,
      description:
        "Brief 1-sentence helpful note for the facilitator (e.g. noting any unreadable fields or if the offline Acting Adviser signature appears unsigned). Never mention budget math.",
    },
  },
  required: [
    "title",
    "organization",
    "eventDate",
    "startTime",
    "endTime",
    "venue",
    "expectedAttendees",
    "budgetDeclaration",
    "hasExternalGuests",
    "description",
    "registrationLink",
    "documentDetected",
    "adviserSignatureDetected",
    "notes",
  ],
};

// ============================================================================
// 1. Multimodal Document & Visual Signature Pre-Screening (UC-03 / UC-04)
//    Strictly clearance compliance ONLY — ZERO budget/financial math auditing.
// ============================================================================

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
  auditStatus: "COMPLETE" | "DEFECTIVE";
  verdictMessage: string;
  eventSummary: ExecutiveEventSummary;
  overallStatus: "PASSED" | "NEEDS_REVISION" | "FLAGGED";
  completenessScore: number;
  formCompliance: FormComplianceSummary;
  missingFiles: string[];
  missingFields: string[];
  signatureCheck: SignatureCheckResult;
  checklistEvaluation: ChecklistEvaluationItem[];
  inconsistencies: string[];
  reviewerSummary: string;
}

export const preScreenResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    auditStatus: {
      type: Type.STRING,
      enum: ["COMPLETE", "DEFECTIVE"],
      description:
        "COMPLETE ONLY when the mandatory APC Activity Proposal Form (APF — SAO-TEMP1) is attached, all required pre-submission APF sections and offline signatures (Prepared by & Verified by Acting Adviser) are present, any required venue waivers (for off-campus or MPH1) are attached, and zero metadata inconsistencies exist. Otherwise DEFECTIVE.",
    },
    verdictMessage: {
      type: Type.STRING,
      description:
        "Clear, concise 1-sentence readiness verdict summarizing APF clearance compliance, offline Acting Adviser signature status, venue waivers, and whether revisions are needed. Do NOT comment on budgets or financial figures.",
    },
    eventSummary: {
      type: Type.OBJECT,
      properties: {
        headline: {
          type: Type.STRING,
          description:
            "Short 1-line executive headline capturing what the event is and which organization is hosting it.",
        },
        overview: {
          type: Type.STRING,
          description:
            "Clear 2-3 sentence executive summary synthesizing both the submitted proposal details and the attached APF / supporting venue documents.",
        },
        keyHighlights: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            "3 to 5 crisp, scannable bullet points extracted from the APF and attached files covering Nature of Activity, objectives, schedule, venue/audience, and logistical/waiver notes.",
        },
      },
      required: ["headline", "overview", "keyHighlights"],
    },
    overallStatus: {
      type: Type.STRING,
      enum: ["PASSED", "NEEDS_REVISION", "FLAGGED"],
      description:
        "PASSED if auditStatus is COMPLETE; NEEDS_REVISION for fixable missing APF sections, missing offline Acting Adviser/officer signatures, missing venue waivers, or metadata mismatches; FLAGGED for missing APF, completely unsigned/blank forms, or unrelated uploads.",
    },
    completenessScore: {
      type: Type.INTEGER,
      description: "Overall clearance compliance and completeness score from 0 to 100.",
    },
    formCompliance: {
      type: Type.OBJECT,
      properties: {
        apfDetected: {
          type: Type.BOOLEAN,
          description:
            "True if the official Activity Proposal Form (APF / SAO-TEMP1) is visually present in the uploaded documents.",
        },
        apfFormVersion: {
          type: Type.STRING,
          description:
            "Detected APF template identifier/version (e.g., 'SAO-TEMP1 V3.0, August 2024', 'APF (Version Unspecified)', or 'Not Detected').",
        },
        adviserSignaturePresent: {
          type: Type.BOOLEAN,
          description:
            "True ONLY if a real handwritten or digital signature / official stamp is visually present on the offline Acting Adviser ('Verified by / Org Adviser') signature block.",
        },
        waiversRequired: {
          type: Type.BOOLEAN,
          description:
            "True ONLY if the activity is Off-campus, held at Multipurpose Hall 1 (MPH1), or involves high-risk physical/sports activities requiring Participant Liability Waivers.",
        },
        waiversAttached: {
          type: Type.BOOLEAN,
          description:
            "True if Participant Liability Waivers are visually present in the uploaded attachments (or true when waiversRequired is false).",
        },
        detectedActivityNature: {
          type: Type.STRING,
          description:
            "Concise summary of the checked Nature of Activity location (In-campus / Off-campus) and category checkbox(es) from the APF.",
        },
        conditionalFormsTriggered: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            "List of conditional clearance/supporting forms triggered by the APF (e.g., 'Participant Liability Waivers — Off-campus / MPH1 Activity', 'Equipment/Facility Borrowing Form', 'External Guest / Co-Organization Clearance'). NEVER include Requisition Forms or budget forms. Empty array [] if none are triggered.",
        },
      },
      required: [
        "apfDetected",
        "apfFormVersion",
        "adviserSignaturePresent",
        "waiversRequired",
        "waiversAttached",
        "detectedActivityNature",
        "conditionalFormsTriggered",
      ],
    },
    missingFiles: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "List of missing mandatory or triggered clearance documents (e.g., 'Signed Activity Proposal Form (APF — SAO-TEMP1)', 'Participant Liability Waivers — required for off-campus / MPH1 venue'). NEVER flag Requisition Forms or budget sheets. Empty array [] if all required clearance files are attached.",
    },
    missingFields: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "List of required APF (SAO-TEMP1) sections/fields that are blank, incomplete, or still contain unreplaced template placeholders (e.g., 'APF Lead Organization Contact Details', 'APF Nature of Activity checkboxes', 'APF Comprehensive Program Design'). NEVER flag budget tables or financial fields. Empty array [] if all required sections are filled.",
    },
    signatureCheck: {
      type: Type.OBJECT,
      properties: {
        signaturesDetected: {
          type: Type.BOOLEAN,
          description:
            "Whether at least one required pre-submission handwritten/digital signature or official stamp is visually detected.",
        },
        detectedSignatories: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            "List of visually detected signatories and their roles/form slots (e.g., 'APF Prepared by — Officer In Charge', 'APF Verified by — Acting Adviser').",
        },
        missingSignatureLines: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            "List of REQUIRED pre-submission signature/date blocks that appear blank, unsigned, undated, or still show template placeholders: APF 'Prepared by' + Date and APF 'Verified by (Acting Adviser)' + Date. NEVER include post-submission institutional slots (APF 'Endorsed by', 'Approved by').",
        },
        visualNotes: {
          type: Type.STRING,
          description:
            "Concise visual notes on scan legibility, checkbox markings, stamp/signature clarity, cropping, or visual anomalies.",
        },
      },
      required: [
        "signaturesDetected",
        "detectedSignatories",
        "missingSignatureLines",
        "visualNotes",
      ],
    },
    checklistEvaluation: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          requirement: {
            type: Type.STRING,
            description: "APC institutional clearance requirement evaluated.",
          },
          met: {
            type: Type.BOOLEAN,
            description:
              "Whether the requirement is satisfied (or not applicable when a conditional form is not triggered by the APF).",
          },
          evidence: {
            type: Type.STRING,
            description: "Brief factual evidence cited from the uploaded document(s).",
          },
        },
        required: ["requirement", "met", "evidence"],
      },
      description: "Evaluation of the 5 APC clearance compliance checklist items.",
    },
    inconsistencies: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "List of discrepancies between submitted proposal form metadata (title, eventDate, startTime/endTime, venue, organization, expectedAttendees, description) and the APF contents. NEVER report budget or arithmetic discrepancies. Empty array [] if consistent.",
    },
    reviewerSummary: {
      type: Type.STRING,
      description:
        "Concise 2-3 sentence clearance readiness summary for Admin Coordinators and Department Heads (strictly non-financial).",
    },
  },
  required: [
    "auditStatus",
    "verdictMessage",
    "eventSummary",
    "overallStatus",
    "completenessScore",
    "formCompliance",
    "missingFiles",
    "missingFields",
    "signatureCheck",
    "checklistEvaluation",
    "inconsistencies",
    "reviewerSummary",
  ],
};

// ============================================================================
// 2. Dynamic Priority Queue Triage (UC-04)
//    Strictly: days remaining, expected crowd size, venue needs, external guests.
//    ZERO budget factor.
// ============================================================================

export interface TriageResult {
  priorityTier: "P1" | "P2" | "P3";
  complexityScore: number;
  riskFlags: string[];
  rationale: string;
}

export const triageResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    priorityTier: {
      type: Type.STRING,
      enum: ["P1", "P2", "P3"],
      description:
        "P1 for Urgent / High-Complexity proposals requiring immediate review; P2 for Standard priority; P3 for Advance / Low-Risk proposals.",
    },
    complexityScore: {
      type: Type.INTEGER,
      description: "Logistical and governance complexity score from 1 (low) to 10 (very high).",
    },
    riskFlags: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Specific logistical, safety, venue, crowd-size, external guest, or lead-time risks identified. Do NOT include budget or financial flags.",
    },
    rationale: {
      type: Type.STRING,
      description: "Brief 1-2 sentence explanation justifying the assigned priority tier.",
    },
  },
  required: ["priorityTier", "complexityScore", "riskFlags", "rationale"],
};

export interface BatchTriageItem extends TriageResult {
  eventId: number;
}

export const batchTriageResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    results: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          eventId: {
            type: Type.INTEGER,
            description: "The event_id matching the input proposal.",
          },
          priorityTier: {
            type: Type.STRING,
            enum: ["P1", "P2", "P3"],
          },
          complexityScore: {
            type: Type.INTEGER,
          },
          riskFlags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          rationale: {
            type: Type.STRING,
          },
        },
        required: ["eventId", "priorityTier", "complexityScore", "riskFlags", "rationale"],
      },
    },
  },
  required: ["results"],
};

// ============================================================================
// 3. Post-Event Survey Generator (UC-05) — 5 to 8 questions
// ============================================================================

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

export const surveyGeneratorResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    surveyTitle: {
      type: Type.STRING,
      description: "Concise, formal post-event evaluation survey title.",
    },
    description: {
      type: Type.STRING,
      description: "Brief 1-2 sentence instruction/introduction shown to student respondents.",
    },
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: {
            type: Type.STRING,
            description: "Unique short question identifier (e.g. 'q1', 'q2').",
          },
          text: {
            type: Type.STRING,
            description: "Clear evaluation question tailored to the event's objectives and category.",
          },
          type: {
            type: Type.STRING,
            enum: ["rating_1_to_5", "multiple_choice", "open_text"],
          },
          required: {
            type: Type.BOOLEAN,
          },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description:
              "Answer choices for multiple_choice questions (3-5 concise options). Empty array for rating_1_to_5 and open_text.",
          },
        },
        required: ["id", "text", "type", "required", "options"],
      },
      description:
        "5 to 8 balanced post-event evaluation questions mixing 1-5 ratings, multiple choice, and open-ended feedback.",
    },
  },
  required: ["surveyTitle", "description", "questions"],
};

// ============================================================================
// 4. Post-Event Survey Sentiment & Diagnostics Synthesis (UC-07)
// ============================================================================

export interface SurveyDiagnosticsResult {
  overallSentiment: "Positive" | "Mixed" | "Negative";
  sentimentScore: number;
  keyStrengths: string[];
  areasForImprovement: string[];
  actionableRecommendations: string[];
  executiveSummary: string;
}

export const surveyDiagnosticsResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    overallSentiment: {
      type: Type.STRING,
      enum: ["Positive", "Mixed", "Negative"],
    },
    sentimentScore: {
      type: Type.INTEGER,
      description: "Aggregate attendee sentiment score from 0 (very negative) to 100 (very positive).",
    },
    keyStrengths: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "3-5 concise bullet points highlighting the strongest aspects praised by attendees.",
    },
    areasForImprovement: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "2-5 concise bullet points identifying pain points, logistics issues, or content gaps.",
    },
    actionableRecommendations: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "3-5 concrete, practical recommendations for the organizing committee and SAO/Department Head.",
    },
    executiveSummary: {
      type: Type.STRING,
      description:
        "Concise, formal 3-4 sentence executive diagnostic paragraph suitable for institutional governance reports.",
    },
  },
  required: [
    "overallSentiment",
    "sentimentScore",
    "keyStrengths",
    "areasForImprovement",
    "actionableRecommendations",
    "executiveSummary",
  ],
};

// ============================================================================
// 5. Institutional Event Email Digest Synthesizer (UC-08)
// ============================================================================

export interface FormattedEventEmailDigest {
  emailSubject: string;
  htmlBody: string;
  plainTextFallback: string;
}

export const emailDigestResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    emailSubject: {
      type: Type.STRING,
      description:
        "Concise, clear, formal institutional email subject line announcing the approved campus event (under 110 characters).",
    },
    htmlBody: {
      type: Type.STRING,
      description:
        "Complete, self-contained, mobile-friendly HTML email body using inline CSS only (no external stylesheets, no scripts). Must include ONLY approved public event details (title, organizer, date, schedule/time, venue, summary/highlights), a prominent Registration CTA button + raw URL (if provided), a prominent Post-Event Evaluation Survey CTA button + raw URL, and an Institutional Authenticity Footer showing the official approval status and exact SHA-256 verification hash. STRICTLY OMIT all internal coordinator or department head remarks.",
    },
    plainTextFallback: {
      type: Type.STRING,
      description:
        "Clean plain-text version of the institutional event announcement containing approved event details, the exact Registration URL (if provided), the exact Post-Event Survey URL, and the official approval status with the exact SHA-256 Verification Hash. Strictly omit internal remarks.",
    },
  },
  required: ["emailSubject", "htmlBody", "plainTextFallback"],
};
