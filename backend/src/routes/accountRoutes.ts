import { Router, type Request, type Response } from "express";
import { getSupabaseClient } from "../config/supabase.js";

const router = Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_ROLE_IDS = new Set([1, 2, 3]);

function parseRoleId(raw: unknown): number | null {
  const num = Number(raw);
  if (VALID_ROLE_IDS.has(num)) return num;
  const lower = String(raw || "").toLowerCase().trim();
  if (lower === "facilitator" || lower === "activity facilitator") return 1;
  if (lower === "admin" || lower === "admin coordinator") return 2;
  if (lower === "department_head" || lower === "department head") return 3;
  return null;
}

router.get("/", async (req: Request, res: Response): Promise<void> => {
  const supabase = getSupabaseClient();
  if (!supabase) {
    res.status(503).json({ error: "Database connection is not configured on the backend." });
    return;
  }

  try {
    let query = supabase
      .from("users")
      .select("user_id, full_name, email, organization, role_id, created_at")
      .order("user_id", { ascending: false });

    const roleFilter = req.query.role_id ? parseRoleId(req.query.role_id) : null;
    if (roleFilter) {
      query = query.eq("role_id", roleFilter);
    }

    const { data, error } = await query;
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ accounts: data || [] });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to load accounts.",
    });
  }
});

router.post("/", async (req: Request, res: Response): Promise<void> => {
  const supabase = getSupabaseClient();
  if (!supabase) {
    res.status(503).json({ error: "Database connection is not configured on the backend." });
    return;
  }

  try {
    const body = req.body || {};
    const fullName = String(body.full_name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const organization = String(body.organization || "").trim();
    const roleId = parseRoleId(body.role_id) ?? 1;
    const password = String(body.password || "").trim();

    if (!fullName) {
      res.status(400).json({ error: "Full name is required." });
      return;
    }
    if (!email || !EMAIL_REGEX.test(email)) {
      res.status(400).json({ error: "A valid institutional email address is required." });
      return;
    }
    if (!organization) {
      res.status(400).json({ error: "Organization or department is required." });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: "Initial password must be at least 6 characters long." });
      return;
    }

    const { data: existing } = await supabase
      .from("users")
      .select("user_id")
      .eq("email", email)
      .maybeSingle();

    if (existing) {
      res.status(409).json({ error: "An account with this email address already exists." });
      return;
    }

    const { data, error } = await supabase
      .from("users")
      .insert([
        {
          full_name: fullName,
          email,
          organization,
          role_id: roleId,
          password_hash: password,
        },
      ])
      .select("user_id, full_name, email, organization, role_id, created_at")
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.status(201).json({ account: data });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to create account.",
    });
  }
});

router.patch("/:userId", async (req: Request, res: Response): Promise<void> => {
  const supabase = getSupabaseClient();
  if (!supabase) {
    res.status(503).json({ error: "Database connection is not configured on the backend." });
    return;
  }

  try {
    const userId = Number(req.params.userId);
    if (!Number.isFinite(userId) || userId <= 0) {
      res.status(400).json({ error: "Valid numeric userId is required." });
      return;
    }

    const body = req.body || {};
    const updates: Record<string, unknown> = {};

    if (body.full_name !== undefined) {
      const fullName = String(body.full_name).trim();
      if (!fullName) {
        res.status(400).json({ error: "Full name cannot be empty." });
        return;
      }
      updates.full_name = fullName;
    }

    if (body.email !== undefined) {
      const email = String(body.email).trim().toLowerCase();
      if (!EMAIL_REGEX.test(email)) {
        res.status(400).json({ error: "Please enter a valid institutional email address." });
        return;
      }
      const { data: clash } = await supabase
        .from("users")
        .select("user_id")
        .eq("email", email)
        .neq("user_id", userId)
        .maybeSingle();
      if (clash) {
        res.status(409).json({ error: "Another account already uses this email address." });
        return;
      }
      updates.email = email;
    }

    if (body.organization !== undefined) {
      const org = String(body.organization).trim();
      if (!org) {
        res.status(400).json({ error: "Organization or department cannot be empty." });
        return;
      }
      updates.organization = org;
    }

    if (body.role_id !== undefined) {
      const roleId = parseRoleId(body.role_id);
      if (!roleId) {
        res.status(400).json({ error: "Invalid role selection." });
        return;
      }
      updates.role_id = roleId;
    }

    if (body.password !== undefined && String(body.password).trim() !== "") {
      const pw = String(body.password).trim();
      if (pw.length < 6) {
        res.status(400).json({ error: "New password must be at least 6 characters long." });
        return;
      }
      updates.password_hash = pw;
    }

    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: "No fields provided to update." });
      return;
    }

    const { data, error } = await supabase
      .from("users")
      .update(updates)
      .eq("user_id", userId)
      .select("user_id, full_name, email, organization, role_id, created_at")
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.json({ account: data });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to update account.",
    });
  }
});

router.delete("/:userId", async (req: Request, res: Response): Promise<void> => {
  const supabase = getSupabaseClient();
  if (!supabase) {
    res.status(503).json({ error: "Database connection is not configured on the backend." });
    return;
  }

  try {
    const userId = Number(req.params.userId);
    if (!Number.isFinite(userId) || userId <= 0) {
      res.status(400).json({ error: "Valid numeric userId is required." });
      return;
    }

    const { error } = await supabase.from("users").delete().eq("user_id", userId);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.json({ deleted: true, user_id: userId });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to delete account.",
    });
  }
});

export default router;
