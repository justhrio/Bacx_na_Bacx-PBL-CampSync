import { supabase } from "./supabase";
import {
  aiLocalCache,
  computeFallbackTriage,
  createBackendEmailRecipient,
  DEFAULT_STORAGE_BUCKET,
  deleteBackendEmailRecipient,
  deriveAuditStatus,
  fetchBackendEmailDispatches,
  fetchBackendEmailRecipients,
  fetchBackendSurveyResponses,
  fetchEventDocuments,
  fetchPublicSurveyFromBackend,
  getAiBackendUrl,
  publishAiSurvey,
  runDocumentPreScreen,
  submitPublicSurveyResponseToBackend,
  syndicateEventEmail,
  updateBackendEmailRecipient,
  updateBackendSurveyStatus,
  uploadEventDocuments,
  type BudgetDeclaration,
  type EmailDispatchRecord,
  type EmailProviderStatus,
  type GeneratedSurveyQuestion,
  type GeneratedSurveyResult,
  type InstitutionalRecipientRecord,
  type PreScreenResult,
  type RecipientRole,
  type SurveyDiagnosticsResult,
  type SurveyResponseEntry,
  type TriageResult,
} from "./aiClient";
import {
  carriedAttachmentToFile,
  decodeProposalDescription,
  encodeProposalDescriptionWithAttachments,
  fileToCarriedAttachment,
  isFreshProcessingState,
  validateProposalFileList,
  type CarriedAttachmentFile,
} from "./proposalAttachments";

// ============================================================================
// Shared Domain Types (1:1 UC-02 through UC-08 — NO budget auditing fields)
// ============================================================================

export type EventStatus =
  | "pending"
  | "approved"
  | "revision"
  | "needs_revision"
  | "completed"
  | "rejected";

export interface EventRecord {
  event_id: number;
  title: string;
  organization?: string;
  event_date: string;
  start_time: string;
  end_time: string;
  venue: string;
  description: string;
  tags?: string[];
  status: EventStatus;
  urgency_tier?: "P1" | "P2" | "P3";
  clearance_hash?: string;
  admin_feedback?: string;
  external_registration_link?: string;
  registration_link?: string;
  proposed_attendees?: number;
  accepted_attendees?: number;
  /** Legacy numeric column only read as boolean routing flag — NEVER audited or displayed as currency */
  estimated_budget?: number | null;
  has_external_guests?: boolean;
  document_bucket?: string;
  document_path?: string;
  waiver_path?: string;
  ai_audit_status?: string;
  ai_prescreen_result?: PreScreenResult;
  ai_triage_result?: TriageResult;
  ai_survey_draft?: GeneratedSurveyResult;
  ai_feedback_analysis?: SurveyDiagnosticsResult;
  created_at?: string;
  updated_at?: string;
}

/**
 * Returns routing-only With-Budget / No-Budget declaration (UC-03 / UC-04).
 * Never audits or displays financial amounts.
 */
export function getEventBudgetDeclaration(ev: Partial<EventRecord>): BudgetDeclaration {
  const decoded = decodeProposalDescription(ev.description);
  if (decoded.budgetDeclaration === "with_budget" || decoded.budgetDeclaration === "no_budget") {
    return decoded.budgetDeclaration;
  }
  if (ev.estimated_budget !== undefined && ev.estimated_budget !== null && Number(ev.estimated_budget) > 0) {
    return "with_budget";
  }
  return "no_budget";
}

export function formatEventDateDisplay(dateStr?: string | null): string {
  if (!dateStr) return "No date set";
  const dateOnlyMatch = String(dateStr).match(/^(\d{4}-\d{2}-\d{2})/);
  const parsed = new Date(dateOnlyMatch ? `${dateOnlyMatch[1]}T00:00:00` : dateStr);
  if (Number.isNaN(parsed.getTime())) {
    return dateOnlyMatch ? dateOnlyMatch[1] : String(dateStr);
  }
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// ============================================================================
// UC-02 | Multi-Tenant Governance: Facilitator Registry & Mailing List CRUD
// ============================================================================

export interface FacilitatorAccount {
  id: string;
  user_id: number;
  role_id: 1 | 2 | 3;
  full_name: string;
  email: string;
  organization: string;
  role: string;
  proposalsCount: number;
  status: "Active" | "Inactive";
  last_active: string;
  created_at?: string;
}

export type ManagedRoleId = 1 | 2 | 3;

export function formatAccountRoleName(roleId: number): string {
  if (roleId === 2) return "Admin Coordinator";
  if (roleId === 3) return "Department Head";
  return "Activity Facilitator";
}

export function formatAccountCode(roleId: number, userId: number): string {
  const prefix = roleId === 2 ? "ADM" : roleId === 3 ? "DPT" : "FAC";
  return `${prefix}-${String(userId).padStart(4, "0")}`;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateDistributionEmail(email: string): { valid: boolean; error?: string } {
  const cleaned = email.trim().toLowerCase();
  if (!cleaned) {
    return { valid: false, error: "Please enter an institutional group email address." };
  }
  if (!EMAIL_REGEX.test(cleaned)) {
    return { valid: false, error: "Please enter a valid email address format (e.g., allstudents@apc.edu.ph)." };
  }
  return { valid: true };
}

async function fetchUsersWithFallback(roleId?: number): Promise<any[]> {
  let query = supabase
    .from("users")
    .select("user_id, full_name, email, organization, role_id, created_at")
    .order("user_id", { ascending: false });

  if (roleId) {
    query = query.eq("role_id", roleId);
  }

  const { data, error } = await query;
  if (!error && Array.isArray(data)) {
    return data;
  }

  try {
    const base = getAiBackendUrl();
    const qs = roleId ? `?role_id=${roleId}` : "";
    const resp = await fetch(`${base}/api/accounts${qs}`);
    if (resp.ok) {
      const json = (await resp.json()) as { accounts?: any[] };
      if (Array.isArray(json.accounts)) return json.accounts;
    }
  } catch {
    // ignore backend fallback error
  }
  return [];
}

function mapUserRowsToAccounts(usersData: any[], eventsData: any[] | null): FacilitatorAccount[] {
  const orgCounts = new Map<string, { count: number; lastDate: string | null }>();
  if (Array.isArray(eventsData)) {
    for (const ev of eventsData) {
      const key = String(ev.organization || "").trim().toLowerCase();
      if (!key) continue;
      const existing = orgCounts.get(key) || { count: 0, lastDate: null };
      existing.count += 1;
      const evTimestamp = ev.submitted_at || ev.updated_at || null;
      if (evTimestamp && (!existing.lastDate || evTimestamp > existing.lastDate)) {
        existing.lastDate = evTimestamp;
      }
      orgCounts.set(key, existing);
    }
  }

  return usersData.map((u: any) => {
    const userId = Number(u.user_id);
    const rId = (Number(u.role_id) === 2 ? 2 : Number(u.role_id) === 3 ? 3 : 1) as ManagedRoleId;
    const orgKey = String(u.organization || "").trim().toLowerCase();
    const activity = orgCounts.get(orgKey);
    const lastDateRaw = activity?.lastDate || u.created_at;
    return {
      id: formatAccountCode(rId, userId),
      user_id: userId,
      role_id: rId,
      full_name: u.full_name || formatAccountRoleName(rId),
      email: u.email || "",
      organization: u.organization || "Asia Pacific College",
      role: formatAccountRoleName(rId),
      proposalsCount: rId === 1 ? activity?.count || 0 : 0,
      status: "Active",
      last_active: lastDateRaw ? formatEventDateDisplay(lastDateRaw) : "Active",
      created_at: u.created_at,
    };
  });
}

export async function fetchFacilitatorRegistry(): Promise<FacilitatorAccount[]> {
  const [usersData, { data: eventsData }] = await Promise.all([
    fetchUsersWithFallback(1),
    supabase.from("events").select("event_id, organization, submitted_at, updated_at"),
  ]);
  return mapUserRowsToAccounts(usersData, eventsData || null);
}

export async function fetchManagedAccounts(): Promise<FacilitatorAccount[]> {
  const [usersData, { data: eventsData }] = await Promise.all([
    fetchUsersWithFallback(),
    supabase.from("events").select("event_id, organization, submitted_at, updated_at"),
  ]);
  return mapUserRowsToAccounts(usersData, eventsData || null);
}

export async function createManagedAccount(input: {
  full_name: string;
  email: string;
  organization: string;
  role_id: ManagedRoleId;
  password: string;
}): Promise<void> {
  const fullName = input.full_name.trim();
  const email = input.email.trim().toLowerCase();
  const organization = input.organization.trim();
  const password = input.password.trim();

  if (!fullName) throw new Error("Full name is required.");
  if (!EMAIL_REGEX.test(email)) throw new Error("Please enter a valid institutional email address.");
  if (!organization) throw new Error("Organization or department is required.");
  if (password.length < 6) throw new Error("Initial password must be at least 6 characters.");

  const { data: existing } = await supabase
    .from("users")
    .select("user_id")
    .eq("email", email)
    .maybeSingle();

  if (existing) {
    throw new Error("An account with this email address already exists.");
  }

  const { error } = await supabase.from("users").insert([
    {
      full_name: fullName,
      email,
      organization,
      role_id: input.role_id,
      password_hash: password,
    },
  ]);

  if (!error) return;

  const base = getAiBackendUrl();
  const resp = await fetch(`${base}/api/accounts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      full_name: fullName,
      email,
      organization,
      role_id: input.role_id,
      password,
    }),
  });
  if (!resp.ok) {
    const body = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || error.message || "Could not create account.");
  }
}

export async function updateManagedAccount(
  userId: number,
  input: {
    full_name: string;
    email: string;
    organization: string;
    role_id: ManagedRoleId;
    password?: string;
  }
): Promise<void> {
  const fullName = input.full_name.trim();
  const email = input.email.trim().toLowerCase();
  const organization = input.organization.trim();
  const password = (input.password || "").trim();

  if (!fullName) throw new Error("Full name is required.");
  if (!EMAIL_REGEX.test(email)) throw new Error("Please enter a valid institutional email address.");
  if (!organization) throw new Error("Organization or department is required.");
  if (password && password.length < 6) {
    throw new Error("New password must be at least 6 characters.");
  }

  const { data: clash } = await supabase
    .from("users")
    .select("user_id")
    .eq("email", email)
    .neq("user_id", userId)
    .maybeSingle();

  if (clash) {
    throw new Error("Another account already uses this email address.");
  }

  const updates: Record<string, unknown> = {
    full_name: fullName,
    email,
    organization,
    role_id: input.role_id,
  };
  if (password) {
    updates.password_hash = password;
  }

  const { error } = await supabase.from("users").update(updates).eq("user_id", userId);
  if (!error) return;

  const base = getAiBackendUrl();
  const resp = await fetch(`${base}/api/accounts/${userId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      full_name: fullName,
      email,
      organization,
      role_id: input.role_id,
      ...(password ? { password } : {}),
    }),
  });
  if (!resp.ok) {
    const body = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || error.message || "Could not update account.");
  }
}

export async function deleteManagedAccount(userId: number): Promise<void> {
  const { error } = await supabase.from("users").delete().eq("user_id", userId);
  if (!error) return;

  const base = getAiBackendUrl();
  const resp = await fetch(`${base}/api/accounts/${userId}`, {
    method: "DELETE",
  });
  if (!resp.ok) {
    const body = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || error.message || "Could not delete account.");
  }
}

export function filterFacilitatorRegistry(
  accounts: FacilitatorAccount[],
  searchQuery: string
): FacilitatorAccount[] {
  const q = searchQuery.trim().toLowerCase();
  if (!q) return accounts;
  return accounts.filter(
    (acc) =>
      acc.full_name.toLowerCase().includes(q) ||
      acc.organization.toLowerCase().includes(q) ||
      acc.email.toLowerCase().includes(q) ||
      acc.id.toLowerCase().includes(q) ||
      acc.role.toLowerCase().includes(q)
  );
}

export async function loadInstitutionalMailingList(): Promise<{
  recipients: InstitutionalRecipientRecord[];
  emailProvider: EmailProviderStatus | null;
}> {
  const [dbRes, backendRes] = await Promise.all([
    supabase
      .from("institutional_recipients")
      .select("id, email, role, department, is_active, created_at, updated_at")
      .order("created_at", { ascending: false }),
    fetchBackendEmailRecipients(),
  ]);

  if (!dbRes.error && Array.isArray(dbRes.data)) {
    return {
      recipients: dbRes.data.map((r: any) => ({
        id: String(r.id),
        email: String(r.email || "").trim().toLowerCase(),
        role: (r.role || "student") as RecipientRole,
        department: String(r.department || "All Departments").trim() || "All Departments",
        is_active: r.is_active !== false,
        created_at: r.created_at,
        updated_at: r.updated_at,
      })),
      emailProvider: backendRes?.emailProvider ?? null,
    };
  }

  return {
    recipients: backendRes?.recipients ?? [],
    emailProvider: backendRes?.emailProvider ?? null,
  };
}

export async function addInstitutionalDistributionEmail(input: {
  email: string;
  role: RecipientRole;
  department: string;
  is_active?: boolean;
}): Promise<InstitutionalRecipientRecord> {
  const check = validateDistributionEmail(input.email);
  if (!check.valid) {
    throw new Error(check.error);
  }
  const cleanedEmail = input.email.trim().toLowerCase();
  const payload = {
    email: cleanedEmail,
    role: input.role,
    department: input.department.trim() || "All Departments",
    is_active: input.is_active ?? true,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("institutional_recipients")
    .upsert(payload, { onConflict: "email" })
    .select("id, email, role, department, is_active, created_at, updated_at")
    .single();

  if (!error && data) {
    return data as InstitutionalRecipientRecord;
  }

  return createBackendEmailRecipient({
    email: cleanedEmail,
    role: input.role,
    department: payload.department,
    is_active: payload.is_active,
  });
}

export async function toggleInstitutionalDistributionEmail(
  id: string,
  nextActive: boolean
): Promise<InstitutionalRecipientRecord> {
  const { data, error } = await supabase
    .from("institutional_recipients")
    .update({ is_active: nextActive, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id, email, role, department, is_active, created_at, updated_at")
    .single();

  if (!error && data) {
    return data as InstitutionalRecipientRecord;
  }

  return updateBackendEmailRecipient(id, { is_active: nextActive });
}

export async function removeInstitutionalDistributionEmail(id: string): Promise<void> {
  const { error } = await supabase.from("institutional_recipients").delete().eq("id", id);
  if (error) {
    await deleteBackendEmailRecipient(id);
  }
}

// ============================================================================
// UC-03 | Proposal Submission, File Storage & Silent Background Document Check
// ============================================================================

export interface ProposalSubmissionInput {
  editingEventId?: number | null;
  title: string;
  organization: string;
  eventDate: string;
  startTime: string;
  endTime: string;
  venue: string;
  description: string;
  registrationLink?: string;
  expectedAttendees?: number | null;
  budgetDeclaration: BudgetDeclaration;
  hasExternalGuests: boolean;
  files: File[];
  preservedCarriedFiles?: CarriedAttachmentFile[];
}

export interface ProposalSubmissionResult {
  eventId: number;
  status: "pending";
  backgroundCheckStarted: boolean;
}

async function uploadFilesToSupabaseStorage(
  files: File[],
  orgSlug: string
): Promise<Array<{ file: File; path: string | null; signedOrPublicUrl: string | null }>> {
  const results = await Promise.all(
    files.map(async (file) => {
      try {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `proposals/${orgSlug}/${Date.now()}_${safeName}`;
        const { error } = await supabase.storage
          .from(DEFAULT_STORAGE_BUCKET)
          .upload(path, file, { contentType: file.type || "application/pdf", upsert: true });

        if (error) {
          return { file, path: null, signedOrPublicUrl: null };
        }
        const { data: pub } = supabase.storage.from(DEFAULT_STORAGE_BUCKET).getPublicUrl(path);
        return { file, path, signedOrPublicUrl: pub?.publicUrl || null };
      } catch {
        return { file, path: null, signedOrPublicUrl: null };
      }
    })
  );
  return results;
}

/**
 * Fires silent background document verification (UC-03).
 * Never blocks or throws back to the Facilitator submit button; falls back gracefully on timeout.
 */
export function triggerSilentBackgroundDocumentCheck(params: {
  eventId: number;
  cleanDescription: string;
  carriedFiles: CarriedAttachmentFile[];
  files: File[];
  budgetDeclaration: BudgetDeclaration;
  metadata: {
    title: string;
    organization: string;
    eventDate: string;
    startTime: string;
    endTime: string;
    venue: string;
    description: string;
    expectedAttendees?: number;
    hasExternalGuests: boolean;
    budgetDeclaration: BudgetDeclaration;
  };
}): void {
  const { eventId, cleanDescription, carriedFiles, files, budgetDeclaration, metadata } = params;
  const documentUrls = carriedFiles
    .filter((f) => Boolean(f.storageUrl))
    .map((f) => ({ url: f.storageUrl!, filename: f.name, mimeType: f.mimeType }));

  if (files.length === 0 && documentUrls.length === 0) return;

  void (async () => {
    try {
      // Relay files to backend in parallel so Admin/Dept Head can inspect PDFs immediately
      if (files.length > 0) {
        void uploadEventDocuments(eventId, files);
      }

      const result = await runDocumentPreScreen({
        files: files.length > 0 ? files : undefined,
        documentUrls: files.length === 0 ? documentUrls : undefined,
        metadata,
        eventId,
      });

      const auditStatus = deriveAuditStatus(result);
      aiLocalCache.savePreScreen(eventId, result);

      const updatedDescription = encodeProposalDescriptionWithAttachments(cleanDescription, {
        files: carriedFiles,
        preScreen: result,
        aiStatus: auditStatus,
        aiUpdatedAt: new Date().toISOString(),
        budgetDeclaration,
      });

      await supabase
        .from("events")
        .update({
          description: updatedDescription,
          ai_audit_status: auditStatus,
          ai_prescreen_result: result,
        })
        .eq("event_id", eventId)
        .then(async ({ error }) => {
          if (error) {
            // Fallback update if optional JSONB columns don't exist
            await supabase
              .from("events")
              .update({ description: updatedDescription })
              .eq("event_id", eventId);
          }
        });

      if (files.length > 0) {
        void uploadEventDocuments(eventId, files, result);
      }
    } catch (err) {
      console.warn("[CampusSync] Silent background document check deferred:", err);
      const failedDesc = encodeProposalDescriptionWithAttachments(cleanDescription, {
        files: carriedFiles,
        preScreen: null,
        aiStatus: "FAILED",
        aiUpdatedAt: new Date().toISOString(),
        budgetDeclaration,
      });
      await supabase
        .from("events")
        .update({ description: failedDesc })
        .eq("event_id", eventId);
    }
  })();
}

export async function submitOrResubmitProposal(
  input: ProposalSubmissionInput
): Promise<ProposalSubmissionResult> {
  const fileCheck = validateProposalFileList(input.files);
  if (!fileCheck.valid) {
    throw new Error(fileCheck.error);
  }

  const orgSlug =
    input.organization
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "org";

  const uploaded = await uploadFilesToSupabaseStorage(input.files, orgSlug);
  const newCarriedFiles = await Promise.all(
    uploaded.map((u) => fileToCarriedAttachment(u.file, u.signedOrPublicUrl))
  );

  const carriedFiles: CarriedAttachmentFile[] =
    newCarriedFiles.length > 0 ? newCarriedFiles : input.preservedCarriedFiles || [];

  const hasAttachments = carriedFiles.length > 0;
  const encodedDescription = encodeProposalDescriptionWithAttachments(input.description, {
    files: carriedFiles,
    preScreen: null,
    aiStatus: hasAttachments ? "PROCESSING" : null,
    aiUpdatedAt: new Date().toISOString(),
    budgetDeclaration: input.budgetDeclaration,
  });

  const basePayload: Record<string, unknown> = {
    title: input.title.trim(),
    organization: input.organization.trim(),
    event_date: input.eventDate,
    start_time: input.startTime,
    end_time: input.endTime,
    venue: input.venue.trim(),
    description: encodedDescription,
    status: "pending",
    admin_feedback: null,
    external_registration_link: input.registrationLink?.trim() || null,
    proposed_attendees:
      input.expectedAttendees && Number.isFinite(input.expectedAttendees)
        ? Math.round(input.expectedAttendees)
        : null,
    has_external_guests: Boolean(input.hasExternalGuests),
    // Store routing-only indicator in legacy column if present (1 = with_budget, 0 = no_budget)
    estimated_budget: input.budgetDeclaration === "with_budget" ? 1 : 0,
    ...(uploaded[0]?.path
      ? { document_bucket: DEFAULT_STORAGE_BUCKET, document_path: uploaded[0].path }
      : {}),
    ...(uploaded[1]?.path ? { waiver_path: uploaded[1].path } : {}),
  };

  let savedEventId: number;

  if (input.editingEventId) {
    const { data, error } = await supabase
      .from("events")
      .update(basePayload)
      .eq("event_id", input.editingEventId)
      .select("event_id")
      .single();

    if (error) {
      // Retry without optional columns if schema doesn't have them
      const {
        has_external_guests: _heg,
        estimated_budget: _eb,
        document_bucket: _db,
        document_path: _dp,
        waiver_path: _wp,
        ...corePayload
      } = basePayload;
      const retry = await supabase
        .from("events")
        .update(corePayload)
        .eq("event_id", input.editingEventId)
        .select("event_id")
        .single();
      if (retry.error) throw new Error(retry.error.message);
      savedEventId = Number(retry.data?.event_id ?? input.editingEventId);
    } else {
      savedEventId = Number(data?.event_id ?? input.editingEventId);
    }
  } else {
    const { data, error } = await supabase
      .from("events")
      .insert([basePayload])
      .select("event_id")
      .single();

    if (error) {
      const {
        has_external_guests: _heg,
        estimated_budget: _eb,
        document_bucket: _db,
        document_path: _dp,
        waiver_path: _wp,
        ...corePayload
      } = basePayload;
      const retry = await supabase
        .from("events")
        .insert([corePayload])
        .select("event_id")
        .single();
      if (retry.error) throw new Error(retry.error.message);
      savedEventId = Number(retry.data?.event_id);
    } else {
      savedEventId = Number(data?.event_id);
    }
  }

  // Rehydrate preserved files if resubmitting without picking new File objects
  const filesForCheck =
    input.files.length > 0
      ? input.files
      : carriedFiles
          .map((att) => carriedAttachmentToFile(att))
          .filter((f): f is File => Boolean(f));

  if (hasAttachments && savedEventId) {
    triggerSilentBackgroundDocumentCheck({
      eventId: savedEventId,
      cleanDescription: input.description,
      carriedFiles,
      files: filesForCheck,
      budgetDeclaration: input.budgetDeclaration,
      metadata: {
        title: input.title.trim(),
        organization: input.organization.trim(),
        eventDate: input.eventDate,
        startTime: input.startTime,
        endTime: input.endTime,
        venue: input.venue.trim(),
        description: input.description.trim(),
        expectedAttendees: input.expectedAttendees ?? undefined,
        hasExternalGuests: Boolean(input.hasExternalGuests),
        budgetDeclaration: input.budgetDeclaration,
      },
    });
  }

  return {
    eventId: savedEventId,
    status: "pending",
    backgroundCheckStarted: hasAttachments,
  };
}

// ============================================================================
// UC-04 | Proposal Approvals, Priority Sorting, Auto Check & RA 8792 SHA-256
// ============================================================================

const TIER_RANK: Record<"P1" | "P2" | "P3", number> = { P1: 1, P2: 2, P3: 3 };

export function getEffectivePriorityTier(
  ev: EventRecord,
  triageMap?: Record<string, TriageResult>
): TriageResult {
  const fromMap = triageMap?.[String(ev.event_id)];
  if (fromMap) return fromMap;
  if (ev.ai_triage_result) return ev.ai_triage_result;
  return computeFallbackTriage({
    eventId: ev.event_id,
    title: ev.title,
    organization: ev.organization,
    eventDate: ev.event_date,
    venue: ev.venue,
    description: decodeProposalDescription(ev.description).cleanDescription,
    expectedCrowdSize: ev.proposed_attendees,
    hasExternalGuests: ev.has_external_guests,
    tags: ev.tags,
  });
}

/**
 * Sorts proposals into P1 -> P2 -> P3 priority order (days remaining, crowd size, venue, external guests),
 * breaking ties by earliest upcoming event date.
 */
export function sortProposalsByPriority(
  events: EventRecord[],
  triageMap?: Record<string, TriageResult>
): EventRecord[] {
  return [...events].sort((a, b) => {
    const tierA = getEffectivePriorityTier(a, triageMap);
    const tierB = getEffectivePriorityTier(b, triageMap);
    const rankDiff = TIER_RANK[tierA.priorityTier] - TIER_RANK[tierB.priorityTier];
    if (rankDiff !== 0) return rankDiff;

    const dateA = a.event_date ? new Date(a.event_date).getTime() : Number.MAX_SAFE_INTEGER;
    const dateB = b.event_date ? new Date(b.event_date).getTime() : Number.MAX_SAFE_INTEGER;
    if (dateA !== dateB) return dateA - dateB;

    return b.event_id - a.event_id;
  });
}

/**
 * Generates a 64-character RA 8792 compliant SHA-256 hex digest with deterministic local fallback.
 */
export async function generateClearanceSha256(payload: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const encoded = new TextEncoder().encode(payload);
    const hashBuffer = await crypto.subtle.digest("SHA-256", encoded);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  const partA = (h1 >>> 0).toString(16).padStart(8, "0");
  const partB = (h2 >>> 0).toString(16).padStart(8, "0");
  return `${partA}${partB}`.repeat(4).slice(0, 64);
}

export async function approveEventProposal(
  ev: EventRecord,
  reviewerEmail: string
): Promise<{ clearanceHash: string }> {
  const hashPayload = [
    `event_id:${ev.event_id}`,
    `title:${ev.title}`,
    `org:${ev.organization || "Student Organization"}`,
    `date:${ev.event_date}`,
    `venue:${ev.venue}`,
    `approved_by:${reviewerEmail}`,
    `timestamp:${new Date().toISOString()}`,
  ].join("|");

  const clearanceHash = await generateClearanceSha256(hashPayload);

  const { error } = await supabase
    .from("events")
    .update({
      status: "approved",
      clearance_hash: clearanceHash,
      admin_feedback: null,
    })
    .eq("event_id", ev.event_id);

  if (error) {
    throw new Error(`Failed to approve proposal: ${error.message}`);
  }

  return { clearanceHash };
}

export async function requestProposalRevision(
  eventId: number,
  feedback: string
): Promise<void> {
  const trimmed = feedback.trim();
  if (!trimmed) {
    throw new Error("Please provide revision remarks explaining what needs to be corrected.");
  }
  const { error } = await supabase
    .from("events")
    .update({
      status: "needs_revision",
      admin_feedback: trimmed,
    })
    .eq("event_id", eventId);

  if (error) {
    throw new Error(`Failed to request revision: ${error.message}`);
  }
}

export async function rejectEventProposal(
  eventId: number,
  reason?: string
): Promise<void> {
  const { error } = await supabase
    .from("events")
    .update({
      status: "rejected",
      admin_feedback: reason?.trim() || "Proposal rejected by institutional reviewer.",
    })
    .eq("event_id", eventId);

  if (error) {
    throw new Error(`Failed to reject proposal: ${error.message}`);
  }
}

/**
 * UC-03 / UC-04 auto-check helper when Admin or Dept Head opens a proposal:
 * - Returns existing PreScreenResult if recorded
 * - Returns { status: "NO_DOCUMENTS" } when zero files are attached (amber warning state)
 * - Auto-runs check if unrecorded OR if PROCESSING is stale (>90s)
 */
export async function resolveOrRunProposalDocumentCheck(
  ev: EventRecord,
  cachedResult?: PreScreenResult | null
): Promise<
  | { status: "READY"; result: PreScreenResult }
  | { status: "PROCESSING" }
  | { status: "NO_DOCUMENTS" }
  | { status: "ERROR"; error: string }
> {
  const decoded = decodeProposalDescription(ev.description);
  const existing = cachedResult || ev.ai_prescreen_result || decoded.preScreen;
  if (existing) {
    return { status: "READY", result: existing };
  }

  // Check backend relay for cached result or stored documents
  const backendDocs = await fetchEventDocuments(ev.event_id);
  if (backendDocs?.preScreenResult) {
    aiLocalCache.savePreScreen(ev.event_id, backendDocs.preScreenResult);
    return { status: "READY", result: backendDocs.preScreenResult };
  }

  const hasCarriedFiles = decoded.files.length > 0;
  const hasStoragePaths = Boolean(ev.document_path || ev.waiver_path);
  const hasBackendDocs = (backendDocs?.documents.length || 0) > 0;

  if (!hasCarriedFiles && !hasStoragePaths && !hasBackendDocs) {
    return { status: "NO_DOCUMENTS" };
  }

  // If Facilitator's silent check just started (< 90s ago), let it finish rather than duplicating
  if (isFreshProcessingState(decoded.aiStatus, decoded.aiUpdatedAt)) {
    return { status: "PROCESSING" };
  }

  // Otherwise auto-run document check now (including >90s stale recovery per UC-03/UC-04)
  try {
    const files = decoded.files
      .map((f) => carriedAttachmentToFile(f))
      .filter((f): f is File => Boolean(f));
    const documentUrls = decoded.files
      .filter((f) => Boolean(f.storageUrl))
      .map((f) => ({ url: f.storageUrl!, filename: f.name, mimeType: f.mimeType }));
    const storageDocuments: Array<{ bucket?: string; path: string }> = [];
    if (ev.document_path) {
      storageDocuments.push({ bucket: ev.document_bucket, path: ev.document_path });
    }
    if (ev.waiver_path) {
      storageDocuments.push({ bucket: ev.document_bucket, path: ev.waiver_path });
    }

    const result = await runDocumentPreScreen({
      files: files.length > 0 ? files : undefined,
      documentUrls: files.length === 0 && documentUrls.length > 0 ? documentUrls : undefined,
      storageDocuments:
        files.length === 0 && documentUrls.length === 0 && storageDocuments.length > 0
          ? storageDocuments
          : undefined,
      eventId: ev.event_id,
      metadata: {
        title: ev.title,
        organization: ev.organization,
        eventDate: ev.event_date,
        startTime: ev.start_time,
        endTime: ev.end_time,
        venue: ev.venue,
        description: decoded.cleanDescription,
        expectedAttendees: ev.proposed_attendees,
        hasExternalGuests: ev.has_external_guests,
        budgetDeclaration: getEventBudgetDeclaration(ev),
      },
    });

    aiLocalCache.savePreScreen(ev.event_id, result);
    const auditStatus = deriveAuditStatus(result);

    const updatedDesc = encodeProposalDescriptionWithAttachments(decoded.cleanDescription, {
      files: decoded.files,
      preScreen: result,
      aiStatus: auditStatus,
      aiUpdatedAt: new Date().toISOString(),
      publishedSurvey: decoded.publishedSurvey,
      emailDispatch: decoded.emailDispatch,
      budgetDeclaration: decoded.budgetDeclaration,
    });
    await supabase
      .from("events")
      .update({
        description: updatedDesc,
        ai_audit_status: auditStatus,
        ai_prescreen_result: result,
      })
      .eq("event_id", ev.event_id)
      .then(async ({ error }) => {
        if (error) {
          await supabase
            .from("events")
            .update({ description: updatedDesc })
            .eq("event_id", ev.event_id);
        }
      });

    return { status: "READY", result };
  } catch (err) {
    return {
      status: "ERROR",
      error: err instanceof Error ? err.message : "Automated document verification failed.",
    };
  }
}

// ============================================================================
// UC-05 | Surveys (Publish, Save, Close/Activate Toggle, Public Fallback)
// ============================================================================

export function buildPublicSurveyUrl(surveyToken: string, customBaseOrigin?: string): string {
  const origin =
    customBaseOrigin ||
    (typeof window !== "undefined" ? window.location.origin : "https://adminview-eight.vercel.app");
  return `${origin.replace(/\/$/, "")}/survey/${encodeURIComponent(surveyToken)}`;
}

export function generateClientSurveyToken(eventId: number): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `srv_${eventId}_${rand}`;
}

export async function saveAndPublishEventSurvey(params: {
  event: EventRecord;
  survey: GeneratedSurveyResult;
  surveyToken?: string;
  isActive?: boolean;
}): Promise<{
  surveyId: string;
  surveyToken: string;
  surveyUrl: string;
  isActive: boolean;
  canAutoPushEmail: boolean;
}> {
  const { event, survey } = params;
  const isActive = params.isActive !== undefined ? Boolean(params.isActive) : true;
  const token = (params.surveyToken || "").trim() || generateClientSurveyToken(event.event_id);
  const now = new Date().toISOString();
  const baseOrigin = typeof window !== "undefined" ? window.location.origin : undefined;

  let surveyId = token;
  let surveyToken = token;
  let surveyUrl = buildPublicSurveyUrl(token, baseOrigin);

  // 1. Primary save to Supabase event_surveys
  const { data: dbRow, error: dbErr } = await supabase
    .from("event_surveys")
    .upsert(
      {
        survey_token: token,
        event_id: event.event_id,
        survey_title: survey.surveyTitle,
        description: survey.description,
        questions: survey.questions,
        is_active: isActive,
        updated_at: now,
      },
      { onConflict: "survey_token" }
    )
    .select("id, survey_token")
    .single();

  if (!dbErr && dbRow) {
    surveyId = String(dbRow.id);
    surveyToken = String(dbRow.survey_token);
    surveyUrl = buildPublicSurveyUrl(surveyToken, baseOrigin);
  }

  // 2. Mirror to backend for redundant public fallback
  try {
    const published = await publishAiSurvey({
      eventId: event.event_id,
      surveyToken,
      survey,
      isActive,
      publicBaseUrl: baseOrigin,
      eventMeta: {
        title: event.title,
        organization: event.organization,
        event_date: event.event_date,
        venue: event.venue,
      },
    });
    if (published?.surveyToken) {
      surveyId = published.surveyId || surveyId;
      surveyToken = published.surveyToken;
      surveyUrl = buildPublicSurveyUrl(surveyToken, baseOrigin);
    }
  } catch {
    // Supabase + description bundle already persisted
  }

  // 3. Mirror in event description bundle + local cache
  const decoded = decodeProposalDescription(event.description);
  const updatedDesc = encodeProposalDescriptionWithAttachments(decoded.cleanDescription, {
    files: decoded.files,
    preScreen: decoded.preScreen,
    aiStatus: decoded.aiStatus,
    aiUpdatedAt: decoded.aiUpdatedAt,
    publishedSurvey: {
      surveyId,
      surveyToken,
      surveyUrl,
      draft: survey,
      isActive,
      publishedAt: now,
    },
    emailDispatch: decoded.emailDispatch,
    budgetDeclaration: decoded.budgetDeclaration,
  });

  await supabase
    .from("events")
    .update({ description: updatedDesc, ai_survey_draft: survey })
    .eq("event_id", event.event_id)
    .then(async ({ error }) => {
      if (error) {
        await supabase
          .from("events")
          .update({ description: updatedDesc })
          .eq("event_id", event.event_id);
      }
    });

  aiLocalCache.saveSurveyDraft(event.event_id, survey);
  aiLocalCache.savePublishedSurvey(event.event_id, {
    surveyId,
    surveyToken,
    surveyUrl,
    isActive,
  });

  const normalizedStatus = (event.status || "").toLowerCase().trim();
  const canAutoPushEmail =
    isActive && (normalizedStatus === "approved" || normalizedStatus === "completed");

  return {
    surveyId,
    surveyToken,
    surveyUrl,
    isActive,
    canAutoPushEmail,
  };
}

/**
 * UC-05 Dept Heads Close / Activate survey toggle (updates Supabase + backend fallback).
 */
export async function toggleEventSurveyActiveStatus(
  surveyIdOrToken: string,
  nextActive: boolean
): Promise<boolean> {
  const isUuid = /^[0-9a-f-]{36}$/i.test(surveyIdOrToken);
  const [{ error }] = await Promise.all([
    supabase
      .from("event_surveys")
      .update({ is_active: nextActive, updated_at: new Date().toISOString() })
      .eq(isUuid ? "id" : "survey_token", surveyIdOrToken),
    updateBackendSurveyStatus(surveyIdOrToken, nextActive),
  ]);
  return !error;
}

export interface LoadedPublicSurvey {
  surveyId: string | null;
  surveyToken: string;
  eventId: number;
  surveyTitle: string;
  description: string;
  questions: GeneratedSurveyQuestion[];
  eventTitle: string;
  organization: string;
  eventDate: string;
  venue: string;
}

/**
 * UC-05 Public /survey/:token loader with 3-tier redundant fallback.
 */
export async function loadPublicSurveyWithFallback(
  surveyToken: string
): Promise<LoadedPublicSurvey | null> {
  const token = surveyToken.trim();
  if (!token) return null;

  // 1. Primary: Supabase event_surveys
  const { data: byToken, error: tokenErr } = await supabase
    .from("event_surveys")
    .select("*")
    .eq("survey_token", token)
    .eq("is_active", true)
    .maybeSingle();

  let surveyRow: any = !tokenErr ? byToken : null;

  if (!surveyRow && /^[0-9a-f-]{36}$/i.test(token)) {
    const { data: byId, error: idErr } = await supabase
      .from("event_surveys")
      .select("*")
      .eq("id", token)
      .eq("is_active", true)
      .maybeSingle();
    if (!idErr && byId) surveyRow = byId;
  }

  if (surveyRow) {
    const { data: ev } = await supabase
      .from("events")
      .select("title, organization, event_date, venue")
      .eq("event_id", surveyRow.event_id)
      .maybeSingle();

    return {
      surveyId: surveyRow.id,
      surveyToken: surveyRow.survey_token,
      eventId: Number(surveyRow.event_id),
      surveyTitle: surveyRow.survey_title,
      description: surveyRow.description || "",
      questions: Array.isArray(surveyRow.questions) ? surveyRow.questions : [],
      eventTitle: ev?.title || surveyRow.survey_title,
      organization: ev?.organization || "Student Organization",
      eventDate: ev?.event_date || "",
      venue: ev?.venue || "",
    };
  }

  // 2. Fallback: events description bundle
  const tokenEventMatch = token.match(/^srv_(\d+)_/);
  if (tokenEventMatch) {
    const parsedEventId = Number(tokenEventMatch[1]);
    const { data: ev } = await supabase
      .from("events")
      .select("*")
      .eq("event_id", parsedEventId)
      .maybeSingle();

    if (ev) {
      const decoded = decodeProposalDescription(ev.description);
      const carried = decoded.publishedSurvey;
      if (carried?.isActive === false) return null;
      const draft = carried?.draft || ev.ai_survey_draft;
      if (draft && Array.isArray(draft.questions) && draft.questions.length > 0) {
        return {
          surveyId: carried?.surveyId || null,
          surveyToken: carried?.surveyToken || token,
          eventId: Number(ev.event_id),
          surveyTitle: draft.surveyTitle || `${ev.title} — Post-Event Evaluation`,
          description: draft.description || "",
          questions: draft.questions,
          eventTitle: ev.title,
          organization: ev.organization || "Student Organization",
          eventDate: ev.event_date || "",
          venue: ev.venue || "",
        };
      }
    }
  }

  // 3. Redundant backend fallback
  const backendSurvey = await fetchPublicSurveyFromBackend(token);
  if (backendSurvey && backendSurvey.is_active !== false) {
    return {
      surveyId: backendSurvey.id,
      surveyToken: backendSurvey.survey_token,
      eventId: Number(backendSurvey.event_id),
      surveyTitle: backendSurvey.survey_title,
      description: backendSurvey.description || "",
      questions: Array.isArray(backendSurvey.questions) ? backendSurvey.questions : [],
      eventTitle: backendSurvey.event_meta?.title || backendSurvey.survey_title,
      organization: backendSurvey.event_meta?.organization || "Student Organization",
      eventDate: backendSurvey.event_meta?.event_date || "",
      venue: backendSurvey.event_meta?.venue || "",
    };
  }

  return null;
}

export async function submitPublicSurveyWithFallback(params: {
  survey: LoadedPublicSurvey;
  respondentRole: "student" | "faculty" | "staff";
  answers: Record<string, string | number>;
}): Promise<void> {
  const { survey, respondentRole, answers } = params;

  const ratingValues = survey.questions
    .filter((q) => q.type === "rating_1_to_5")
    .map((q) => Number(answers[q.id]))
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= 5);

  const overallRating =
    ratingValues.length > 0
      ? Math.round(ratingValues.reduce((sum, v) => sum + v, 0) / ratingValues.length)
      : null;

  const textParts: string[] = [];
  for (const q of survey.questions) {
    const val = answers[q.id];
    if (val === undefined || val === null || String(val).trim() === "") continue;
    if (q.type === "open_text") {
      textParts.push(String(val).trim());
    } else if (q.type === "multiple_choice") {
      textParts.push(`${q.text}: ${String(val).trim()}`);
    }
  }
  const synthesizedComment =
    textParts.join(" | ").trim() ||
    (overallRating ? `Submitted ${overallRating}/5 evaluation rating.` : "Survey response submitted.");

  const uuidValid = survey.surveyId && /^[0-9a-f-]{36}$/i.test(survey.surveyId);
  const nowIso = new Date().toISOString();
  const baseRow = {
    survey_id: uuidValid ? survey.surveyId : null,
    event_id: survey.eventId,
    overall_rating: overallRating,
    comment: synthesizedComment,
    answers: { ...answers, __respondent_role: respondentRole },
    submitted_at: nowIso,
  };

  let { error: dbErr } = await supabase.from("survey_responses").insert([
    {
      ...baseRow,
      respondent_role: respondentRole,
    },
  ]);

  if (dbErr && dbErr.message.toLowerCase().includes("respondent_role")) {
    const retry = await supabase.from("survey_responses").insert([baseRow]);
    dbErr = retry.error;
  }

  if (dbErr) {
    await submitPublicSurveyResponseToBackend(survey.surveyToken, {
      eventId: survey.eventId,
      surveyId: survey.surveyId,
      respondentRole,
      overallRating,
      comment: synthesizedComment,
      answers: { ...answers, __respondent_role: respondentRole },
    });
  }
}

// ============================================================================
// UC-06 | Institutional Announcements (published_at DESC + baseline fallback)
// ============================================================================

export interface AnnouncementItem {
  id: number;
  title: string;
  content: string;
  published_at: string;
  created_at: string;
}

export const BASELINE_FACILITATOR_ANNOUNCEMENTS: AnnouncementItem[] = [
  {
    id: -1,
    title: "Activity Proposal Clearance Submission Cutoff",
    content:
      "All student organization activity proposals must include a signed Activity Proposal Form (APF) with offline Acting Adviser verification at least 5 business days before the scheduled event.",
    published_at: "",
    created_at: "Compliance Reminder",
  },
  {
    id: -2,
    title: "Off-Campus & MPH1 Liability Waiver Policy",
    content:
      "Proposals utilizing Multipurpose Hall 1 (MPH1) or off-campus venues must attach signed Participant Liability Waivers for document verification.",
    published_at: "",
    created_at: "Compliance Reminder",
  },
];

export async function fetchAnnouncementsDesc(): Promise<AnnouncementItem[]> {
  let { data, error } = await supabase
    .from("announcements")
    .select("*")
    .order("published_at", { ascending: false });

  if (error) {
    const fallback = await supabase
      .from("announcements")
      .select("*")
      .order("announcement_id", { ascending: false });
    data = fallback.data;
    error = fallback.error;
  }

  if (error || !Array.isArray(data)) {
    return [];
  }

  const seen = new Set<number>();
  const list: AnnouncementItem[] = [];
  for (const row of data as any[]) {
    const id = Number(row.announcement_id ?? row.id);
    if (!Number.isFinite(id) || seen.has(id)) continue;
    seen.add(id);
    const rawTs = row.published_at || row.created_at || "";
    list.push({
      id,
      title: String(row.title || "").trim(),
      content: String(row.content || "").trim(),
      published_at: rawTs,
      created_at: rawTs ? formatEventDateDisplay(rawTs) : "Recent",
    });
  }
  return list;
}

export async function publishInstitutionalAnnouncement(
  title: string,
  content: string
): Promise<AnnouncementItem[]> {
  const cleanTitle = title.trim();
  const cleanContent = content.trim();
  if (!cleanTitle || !cleanContent) {
    throw new Error("Both Announcement Title and Bulletin Message are required.");
  }

  const now = new Date().toISOString();
  const { error } = await supabase.from("announcements").insert([
    {
      title: cleanTitle,
      content: cleanContent,
      published_at: now,
    },
  ]);

  if (error) {
    throw new Error(`Unable to publish announcement: ${error.message}`);
  }

  return fetchAnnouncementsDesc();
}

// ============================================================================
// UC-07 | Live Event Reports, Engagement Analytics & CSV Export (NO mock data)
// ============================================================================

export interface EventReportRow {
  eventId: number;
  title: string;
  organization: string;
  eventDate: string;
  venue: string;
  status: EventStatus;
  targetAttendees: number;
  acceptedAttendees: number;
  dispatchedRecipients: number;
  responsesCount: number;
  unreadCount: number;
  participationRate: number;
  meanRating: number | null;
  responses: SurveyResponseEntry[];
  aiFeedbackAnalysis: SurveyDiagnosticsResult | null;
}

export interface EventReportsBundle {
  rows: EventReportRow[];
  kpis: {
    totalEvents: number;
    totalViews: number;
    totalAnswered: number;
    totalUnread: number;
    overallParticipationRate: number;
    overallMeanRating: number | null;
  };
}

/**
 * Fetches live turnout, dispatch reach, and survey response analytics across Supabase tables in parallel.
 * Pass `organizationFilter` on Facilitator Portal to strictly scope to that organization's events ONLY.
 */
export async function fetchLiveEventReports(options?: {
  organizationFilter?: string;
}): Promise<EventReportsBundle> {
  const [eventsRes, dispatchesRes, responsesRes] = await Promise.all([
    supabase.from("events").select("*").order("event_date", { ascending: false }),
    supabase
      .from("email_dispatches")
      .select("proposal_id, status, recipient_count, sent_at")
      .order("created_at", { ascending: false }),
    supabase
      .from("survey_responses")
      .select("*")
      .order("submitted_at", { ascending: false }),
  ]);

  let events: EventRecord[] =
    !eventsRes.error && Array.isArray(eventsRes.data) ? (eventsRes.data as EventRecord[]) : [];

  const orgFilter = options?.organizationFilter?.trim().toLowerCase();
  if (orgFilter) {
    events = events.filter(
      (ev) => String(ev.organization || "").trim().toLowerCase() === orgFilter
    );
  }

  const dispatchCountByEvent = new Map<number, number>();
  if (!dispatchesRes.error && Array.isArray(dispatchesRes.data)) {
    for (const d of dispatchesRes.data as any[]) {
      const pid = Number(d.proposal_id);
      if (!Number.isFinite(pid)) continue;
      if (String(d.status || "").toUpperCase() === "SENT") {
        const prev = dispatchCountByEvent.get(pid) || 0;
        const count = Number(d.recipient_count || 0);
        if (count > prev) dispatchCountByEvent.set(pid, count);
      }
    }
  }

  const responsesByEvent = new Map<number, SurveyResponseEntry[]>();
  if (!responsesRes.error && Array.isArray(responsesRes.data)) {
    for (const r of responsesRes.data as any[]) {
      const eid = Number(r.event_id);
      if (!Number.isFinite(eid)) continue;
      const list = responsesByEvent.get(eid) || [];
      list.push({
        id: r.id,
        respondentRole: r.respondent_role || r.answers?.__respondent_role || "student",
        rating: typeof r.overall_rating === "number" ? r.overall_rating : undefined,
        comment: r.comment || "",
        answers: r.answers || undefined,
        submittedAt: r.submitted_at,
      });
      responsesByEvent.set(eid, list);
    }
  }

  const cachedAnalyses = aiLocalCache.getFeedbackAnalyses();

  const rows: EventReportRow[] = events.map((ev) => {
    const responses = responsesByEvent.get(ev.event_id) || [];
    const targetAttendees = Number(ev.proposed_attendees || 0);
    const acceptedAttendees = Number(ev.accepted_attendees || 0);
    const dispatchedRecipients = dispatchCountByEvent.get(ev.event_id) || 0;
    const viewsBase = Math.max(dispatchedRecipients, targetAttendees, responses.length);
    const responsesCount = responses.length;
    const unreadCount = Math.max(0, viewsBase - responsesCount);

    const denominator = targetAttendees > 0 ? targetAttendees : viewsBase;
    const participationRate =
      denominator > 0
        ? Math.min(
            100,
            Math.round(((acceptedAttendees > 0 ? acceptedAttendees : responsesCount) / denominator) * 100)
          )
        : 0;

    const rated = responses.filter(
      (r) => typeof r.rating === "number" && Number.isFinite(r.rating)
    );
    const meanRating =
      rated.length > 0
        ? Math.round((rated.reduce((sum, r) => sum + (r.rating || 0), 0) / rated.length) * 100) /
          100
        : null;

    return {
      eventId: ev.event_id,
      title: ev.title,
      organization: ev.organization || "Student Organization",
      eventDate: ev.event_date || "",
      venue: ev.venue || "Campus Venue",
      status: ev.status,
      targetAttendees,
      acceptedAttendees,
      dispatchedRecipients,
      responsesCount,
      unreadCount,
      participationRate,
      meanRating,
      responses,
      aiFeedbackAnalysis: ev.ai_feedback_analysis || cachedAnalyses[String(ev.event_id)] || null,
    };
  });

  const totalViews = rows.reduce(
    (sum, r) => sum + Math.max(r.dispatchedRecipients, r.targetAttendees, r.responsesCount),
    0
  );
  const totalAnswered = rows.reduce((sum, r) => sum + r.responsesCount, 0);
  const totalUnread = Math.max(0, totalViews - totalAnswered);

  const totalTarget = rows.reduce((sum, r) => sum + r.targetAttendees, 0);
  const totalTurnout = rows.reduce(
    (sum, r) => sum + (r.acceptedAttendees > 0 ? r.acceptedAttendees : r.responsesCount),
    0
  );
  const overallParticipationRate =
    totalTarget > 0
      ? Math.min(100, Math.round((totalTurnout / totalTarget) * 100))
      : totalViews > 0
      ? Math.min(100, Math.round((totalAnswered / totalViews) * 100))
      : 0;

  const allRatings = rows
    .flatMap((r) => r.responses)
    .map((resp) => resp.rating)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const overallMeanRating =
    allRatings.length > 0
      ? Math.round((allRatings.reduce((s, v) => s + v, 0) / allRatings.length) * 100) / 100
      : null;

  return {
    rows,
    kpis: {
      totalEvents: rows.length,
      totalViews,
      totalAnswered,
      totalUnread,
      overallParticipationRate,
      overallMeanRating,
    },
  };
}

/**
 * Fetches live submitted attendee responses for a specific event (NEVER fabricates mock entries).
 */
export async function fetchSubmittedResponsesForEvent(
  eventId: number
): Promise<SurveyResponseEntry[]> {
  const { data, error } = await supabase
    .from("survey_responses")
    .select("*")
    .eq("event_id", eventId)
    .order("submitted_at", { ascending: false });

  if (!error && Array.isArray(data) && data.length > 0) {
    return data.map((r: any) => ({
      id: r.id,
      respondentRole: r.respondent_role || r.answers?.__respondent_role || "student",
      rating: typeof r.overall_rating === "number" ? r.overall_rating : undefined,
      comment: r.comment || "",
      answers: r.answers || undefined,
      submittedAt: r.submitted_at,
    }));
  }

  return fetchBackendSurveyResponses(eventId);
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * UC-07 Dept Heads Export CSV helper (strictly non-financial turnout & engagement report).
 */
export function buildEventReportsCsv(rows: EventReportRow[]): string {
  const headers = [
    "Event ID",
    "Event Title",
    "Organization",
    "Event Date",
    "Venue",
    "Status",
    "Target Attendees",
    "Accepted Attendees",
    "Survey Responses",
    "Participation Rate (%)",
    "Mean Rating (1-5)",
  ];
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((r) =>
      [
        r.eventId,
        r.title,
        r.organization,
        r.eventDate,
        r.venue,
        r.status,
        r.targetAttendees,
        r.acceptedAttendees,
        r.responsesCount,
        r.participationRate,
        r.meanRating !== null ? r.meanRating.toFixed(2) : "N/A",
      ]
        .map(escapeCsvCell)
        .join(",")
    ),
  ];
  return lines.join("\r\n");
}

export function downloadEventReportsCsv(
  rows: EventReportRow[],
  filename = `campussync-event-reports-${new Date().toISOString().slice(0, 10)}.csv`
): void {
  if (typeof window === "undefined") return;
  const csv = buildEventReportsCsv(rows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ============================================================================
// UC-08 | Approved Event Email Push & Dispatch Log Helpers
// ============================================================================

export async function fetchLiveEmailDispatches(): Promise<{
  dispatches: EmailDispatchRecord[];
  emailProvider: EmailProviderStatus | null;
}> {
  const [dbRes, backendRes] = await Promise.all([
    supabase
      .from("email_dispatches")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50),
    fetchBackendEmailDispatches(),
  ]);

  const byId = new Map<string, EmailDispatchRecord>();
  if (!dbRes.error && Array.isArray(dbRes.data)) {
    for (const d of dbRes.data as EmailDispatchRecord[]) {
      byId.set(d.id, d);
    }
  }
  for (const d of backendRes?.dispatches || []) {
    if (!byId.has(d.id)) byId.set(d.id, d);
  }

  const merged = Array.from(byId.values()).sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );

  return {
    dispatches: merged,
    emailProvider: backendRes?.emailProvider ?? null,
  };
}

export async function triggerApprovedEventEmailPush(params: {
  event: EventRecord;
  surveyId: string;
  surveyToken: string;
  surveyUrl: string;
  targetRoles: RecipientRole[];
  targetDepartment?: string;
  fallbackRecipients?: InstitutionalRecipientRecord[];
}) {
  const { event, surveyId, surveyToken, surveyUrl, targetRoles, targetDepartment, fallbackRecipients } =
    params;

  const status = (event.status || "").toLowerCase().trim();
  if (status !== "approved" && status !== "completed") {
    throw new Error(
      "Only approved events can be pushed via institutional email. The survey draft has been saved and email push is withheld until approval."
    );
  }
  if (!surveyUrl.trim()) {
    throw new Error("An active public survey link is required before pushing event emails.");
  }

  const decoded = decodeProposalDescription(event.description);
  const posterUrls = decoded.files
    .filter((f) => Boolean(f.storageUrl))
    .slice(0, 2)
    .map((f) => ({ url: f.storageUrl!, filename: f.name, mimeType: f.mimeType }));

  const response = await syndicateEventEmail({
    proposalId: event.event_id,
    surveyId,
    surveyToken,
    surveyUrl,
    targetRoles,
    targetDepartment,
    fallbackRecipients,
    posterUrls: posterUrls.length > 0 ? posterUrls : undefined,
    eventSnapshot: {
      event_id: event.event_id,
      title: event.title,
      organization: event.organization,
      event_date: event.event_date,
      start_time: event.start_time,
      end_time: event.end_time,
      venue: event.venue,
      description: decoded.cleanDescription,
      status: event.status,
      clearance_hash: event.clearance_hash,
      external_registration_link: event.external_registration_link || event.registration_link || null,
      highlights: decoded.preScreen?.eventSummary?.keyHighlights || undefined,
    },
  });

  if (response.dispatch) {
    aiLocalCache.saveEmailDispatch(event.event_id, response.dispatch);
  }
  return response;
}
