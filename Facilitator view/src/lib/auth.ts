import { supabase } from "./supabase";

/**
 * UC-01 | Strict School-Issued Role-Based Authentication
 * - Sign In ONLY (zero self-registration, zero Create Account, zero Forgot Password, zero auto-signup)
 * - Remember Me persists & pre-fills email in browser
 * - Validates missing fields, email format, and password >= 6 characters
 * - Blocks unknown accounts, wrong passwords, and wrong-portal role logins
 * - Exit to Login clears active session cleanly
 */

export type PortalRole = "admin" | "department_head" | "facilitator";

export interface PortalUser {
  user_id?: number;
  full_name: string;
  email: string;
  organization: string;
  department?: string;
  role: PortalRole;
}

export interface LoginCredentialsInput {
  email: string;
  password: string;
  rememberMe: boolean;
}

export interface LoginAuthResult {
  ok: boolean;
  user?: PortalUser;
  error?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const STORAGE_KEYS: Record<
  PortalRole,
  { session: string; rememberedEmail: string; profile: string }
> = {
  admin: {
    session: "campussync_admin_logged_in",
    rememberedEmail: "campussync_admin_remembered_email",
    profile: "campussync_admin_profile",
  },
  department_head: {
    session: "campussync_depthead_logged_in",
    rememberedEmail: "campussync_depthead_remembered_email",
    profile: "campussync_depthead_profile",
  },
  facilitator: {
    session: "campussync_facilitator_logged_in",
    rememberedEmail: "campussync_facilitator_remembered_email",
    profile: "campussync_facilitator_profile",
  },
};

const PORTAL_LABELS: Record<PortalRole, string> = {
  admin: "Admin Coordinator Portal",
  department_head: "Department Heads Portal",
  facilitator: "Facilitator Portal",
};

interface SeededInstitutionalAccount {
  email: string;
  password: string;
  role: PortalRole;
  full_name: string;
  organization: string;
  department?: string;
}

/**
 * School-issued default directory accounts (fallback when a role hasn't been seeded in public.users yet).
 * Unknown emails are NEVER auto-registered (strict UC-01 Exception 1.2 compliance).
 */
const DEFAULT_PORTAL_PERSONA: Record<
  PortalRole,
  { full_name: string; email: string; organization: string; department?: string }
> = {
  admin: {
    full_name: "Xander Revelar",
    email: "xsrevelar@student.apc.edu.ph",
    organization: "Student Activities Office",
    department: "Student Activities Office",
  },
  facilitator: {
    full_name: "Der Revelar",
    email: "sabibomb@gmail.com",
    organization: "CS Society",
  },
  department_head: {
    full_name: "Doe Revelar",
    email: "xombxbomb1@gmail.com",
    organization: "School of Computing and Information Technologies",
    department: "SoCIT",
  },
};

const LEGACY_GENERIC_NAMES = new Set([
  "sao admin coordinator",
  "admin coordinator",
  "activity facilitator",
  "department head",
  "academic department head",
]);

const SCHOOL_ISSUED_DIRECTORY: SeededInstitutionalAccount[] = [
  {
    email: "xsrevelar@student.apc.edu.ph",
    password: "adminpassword123",
    role: "admin",
    full_name: "Xander Revelar",
    organization: "Student Activities Office",
    department: "Student Activities Office",
  },
  {
    email: "coordinator@apc.edu.ph",
    password: "adminpassword123",
    role: "admin",
    full_name: "Xander Revelar",
    organization: "Student Activities Office",
    department: "Student Activities Office",
  },
  {
    email: "admin@apc.edu.ph",
    password: "adminpassword123",
    role: "admin",
    full_name: "Xander Revelar",
    organization: "Asia Pacific College",
    department: "Student Activities Office",
  },
  {
    email: "xombxbomb1@gmail.com",
    password: "depthead123",
    role: "department_head",
    full_name: "Doe Revelar",
    organization: "School of Computing and Information Technologies",
    department: "SoCIT",
  },
  {
    email: "depthead@apc.edu.ph",
    password: "depthead123",
    role: "department_head",
    full_name: "Doe Revelar",
    organization: "School of Computing and Information Technologies",
    department: "SoCIT",
  },
  {
    email: "dean@apc.edu.ph",
    password: "depthead123",
    role: "department_head",
    full_name: "Doe Revelar",
    organization: "Asia Pacific College",
    department: "Academic Affairs",
  },
  {
    email: "sabibomb@gmail.com",
    password: "password123",
    role: "facilitator",
    full_name: "Der Revelar",
    organization: "CS Society",
  },
  {
    email: "facilitator@apc.edu.ph",
    password: "password123",
    role: "facilitator",
    full_name: "Der Revelar",
    organization: "CS Society",
  },
  {
    email: "facilitator@organization.edu",
    password: "password123",
    role: "facilitator",
    full_name: "Der Revelar",
    organization: "CS Society",
  },
];

function mapDbRoleIdToPortalRole(roleId: unknown, email: string): PortalRole | null {
  const num = Number(roleId);
  if (num === 1) return "facilitator";
  if (num === 2) return "admin";
  if (num === 3) return "department_head";

  // Fallback check if DB row has text role column
  const lower = String(roleId || "").toLowerCase().trim();
  if (lower.includes("facilitator")) return "facilitator";
  if (lower.includes("dept") || lower.includes("head") || lower.includes("dean")) {
    return "department_head";
  }
  if (lower.includes("admin") || lower.includes("coord") || lower.includes("sao")) {
    return "admin";
  }

  const seeded = SCHOOL_ISSUED_DIRECTORY.find((a) => a.email === email);
  return seeded ? seeded.role : null;
}

export function getRememberEmailStorageKey(portal: PortalRole): string {
  return STORAGE_KEYS[portal].rememberedEmail;
}

export function getRememberedEmail(portal: PortalRole): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(STORAGE_KEYS[portal].rememberedEmail) || "";
  } catch {
    return "";
  }
}

export function restorePortalSession(portal: PortalRole): PortalUser | null {
  if (typeof window === "undefined") return null;
  try {
    const keys = STORAGE_KEYS[portal];
    if (window.localStorage.getItem(keys.session) !== "true") {
      return null;
    }
    const rawProfile = window.localStorage.getItem(keys.profile);
    if (rawProfile) {
      const parsed = JSON.parse(rawProfile) as PortalUser;
      if (parsed && parsed.email && parsed.role === portal) {
        if (LEGACY_GENERIC_NAMES.has(parsed.full_name.trim().toLowerCase())) {
          const persona = DEFAULT_PORTAL_PERSONA[portal];
          const upgraded: PortalUser = {
            ...parsed,
            full_name: persona.full_name,
            email: persona.email,
          };
          window.localStorage.setItem(keys.profile, JSON.stringify(upgraded));
          return upgraded;
        }
        return parsed;
      }
    }
    const remembered = window.localStorage.getItem(keys.rememberedEmail);
    if (remembered) {
      const persona = DEFAULT_PORTAL_PERSONA[portal];
      return {
        full_name: persona.full_name,
        email: persona.email,
        organization: persona.organization,
        department: persona.department,
        role: portal,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function persistPortalSession(
  portal: PortalRole,
  user: PortalUser,
  rememberMe: boolean
): void {
  if (typeof window === "undefined") return;
  try {
    const keys = STORAGE_KEYS[portal];
    window.localStorage.setItem(keys.session, "true");
    window.localStorage.setItem(keys.profile, JSON.stringify(user));
    if (rememberMe) {
      window.localStorage.setItem(keys.rememberedEmail, user.email);
    } else {
      window.localStorage.removeItem(keys.rememberedEmail);
    }
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * UC-01 Exit to Login: clears active portal session and profile, returning cleanly to Sign In.
 * Preserves remembered email if the user previously opted into Remember Me.
 */
export function clearPortalSession(portal: PortalRole): void {
  if (typeof window === "undefined") return;
  try {
    const keys = STORAGE_KEYS[portal];
    window.localStorage.removeItem(keys.session);
    window.localStorage.removeItem(keys.profile);
  } catch {
    // Ignore storage errors
  }
}

export function validateLoginCredentials(
  email: string,
  password: string
): { valid: boolean; error?: string; normalizedEmail: string; normalizedPassword: string } {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedPassword = password.trim();

  if (!normalizedEmail || !normalizedPassword) {
    return {
      valid: false,
      error: "Please enter both your institutional email address and password.",
      normalizedEmail,
      normalizedPassword,
    };
  }
  if (!EMAIL_REGEX.test(normalizedEmail)) {
    return {
      valid: false,
      error: "Please enter a valid institutional email address.",
      normalizedEmail,
      normalizedPassword,
    };
  }
  if (normalizedPassword.length < 6) {
    return {
      valid: false,
      error: "Password must be at least 6 characters long.",
      normalizedEmail,
      normalizedPassword,
    };
  }
  return { valid: true, normalizedEmail, normalizedPassword };
}

/**
 * Verifies school-issued credentials against Supabase `public.users` (and seeded institutional accounts),
 * enforcing strict portal role guards and denying unknown accounts or wrong passwords.
 */
export async function signInPortalUser(
  portal: PortalRole,
  creds: LoginCredentialsInput
): Promise<LoginAuthResult> {
  const validation = validateLoginCredentials(creds.email, creds.password);
  if (!validation.valid) {
    return { ok: false, error: validation.error };
  }

  const { normalizedEmail, normalizedPassword } = validation;

  // 1. Check authoritative school-issued accounts in Supabase public.users
  try {
    const { data: dbUser, error: dbErr } = await supabase
      .from("users")
      .select("user_id, role_id, full_name, email, organization, password_hash")
      .eq("email", normalizedEmail)
      .maybeSingle();

    if (!dbErr && dbUser) {
      const accountRole = mapDbRoleIdToPortalRole(dbUser.role_id, normalizedEmail);
      if (accountRole && accountRole !== portal) {
        return {
          ok: false,
          error: `This school-issued account belongs to the ${PORTAL_LABELS[accountRole]}. Please sign in on the correct portal.`,
        };
      }

      if (String(dbUser.password_hash || "") !== normalizedPassword) {
        return {
          ok: false,
          error: "Incorrect password. Please check your credentials and try again.",
        };
      }

      const user: PortalUser = {
        user_id: dbUser.user_id,
        full_name: dbUser.full_name || normalizedEmail.split("@")[0],
        email: normalizedEmail,
        organization: dbUser.organization || "Asia Pacific College",
        department: dbUser.organization || undefined,
        role: portal,
      };
      persistPortalSession(portal, user, creds.rememberMe);
      return { ok: true, user };
    }
  } catch (err) {
    console.warn("[CampusSync Auth] Supabase users lookup failed; checking school directory:", err);
  }

  // 2. Check school-issued institutional directory accounts (strict role & password match)
  const directoryMatch = SCHOOL_ISSUED_DIRECTORY.find((a) => a.email === normalizedEmail);
  if (directoryMatch) {
    if (directoryMatch.role !== portal) {
      return {
        ok: false,
        error: `This school-issued account belongs to the ${PORTAL_LABELS[directoryMatch.role]}. Please sign in on the correct portal.`,
      };
    }
    if (directoryMatch.password !== normalizedPassword) {
      return {
        ok: false,
        error: "Incorrect password. Please check your credentials and try again.",
      };
    }

    const persona = DEFAULT_PORTAL_PERSONA[portal];
    const user: PortalUser = {
      full_name: directoryMatch.full_name,
      email: persona.email,
      organization: directoryMatch.organization,
      department: directoryMatch.department,
      role: portal,
    };
    persistPortalSession(portal, user, creds.rememberMe);
    return { ok: true, user };
  }

  // 3. Strict UC-01 Exception 1.2: Never auto-create or admit unknown accounts
  return {
    ok: false,
    error:
      "No school-issued account was found for this email address. Please verify your institutional credentials or contact the Admin Coordinator.",
  };
}
