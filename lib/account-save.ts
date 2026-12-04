// lib/account-save.ts
// 账号云存档：账号 = 云存档。登录哪个账号加载哪个账号的全套数据（聊天/主题/角色/设置）。
// 复用项目自带的 createBackupBlob / importBackupBlob / clearModules。

import { createBackupBlob, importBackupBlob, clearModules } from "./data-management/backup";
import { kvGet, kvSet } from "./kv-db";

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
const ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  "";

const BUCKET = "ai-phone-account-saves";
const LOCAL_ACC_KEY = "ai_phone_account_save_owner_v1";
const SAVE_DEBOUNCE_MS = 4000;
const MIN_SAVE_INTERVAL_MS = 15000;

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let lastSaveAt = 0;
let saving = false;
let restoring = false;
let currentUserId: string | null = null;

function headers(): HeadersInit {
  return { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` };
}

function enabled(): boolean {
  return Boolean(SUPABASE_URL && ANON_KEY);
}

export function loadSaveOwner(): string {
  try { return kvGet(LOCAL_ACC_KEY) || ""; } catch { return ""; }
}

function setSaveOwner(id: string): void {
  try { kvSet(LOCAL_ACC_KEY, id); } catch { /* noop */ }
}

function objectPath(userId: string): string {
  return `saves/${encodeURIComponent(userId)}.zip`;
}

export async function cloudSaveExists(userId: string): Promise<{ updatedAt: string; bytes: number; records: number } | null> {
  if (!enabled()) return null;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/account_saves?user_id=eq.${encodeURIComponent(userId)}&select=updated_at,bytes,records`,
      { headers: headers() },
    );
    if (!res.ok) return null;
    const rows = await res.json() as Array<{ updated_at: string; bytes: number; records: number }>;
    return rows[0] || null;
  } catch { return null; }
}

export async function uploadAccountSave(userId: string): Promise<{ ok: boolean; error?: string }> {
  if (!enabled() || saving) return { ok: false, error: "disabled-or-busy" };
  saving = true;
  try {
    const { blob } = await createBackupBlob(undefined, { excludeMedia: false });
    const path = objectPath(userId);
    const upload = await fetch(
      `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`,
      { method: "POST", headers: { ...headers(), "Content-Type": "application/zip", "x-upsert": "true" }, body: blob },
    );
    if (!upload.ok) throw new Error(`upload ${upload.status}: ${(await upload.text()).slice(0, 160)}`);
    const res = await fetch(`${SUPABASE_URL}/rest/v1/account_saves`, {
      method: "POST",
      headers: { ...headers(), "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ user_id: userId, storage_path: path, bytes: blob.size, records: 0, updated_at: new Date().toISOString() }),
    });
    if (!res.ok) throw new Error(`meta ${res.status}: ${(await res.text()).slice(0, 160)}`);
    setSaveOwner(userId);
    lastSaveAt = Date.now();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String((err as Error)?.message || err).slice(0, 300) };
  } finally { saving = false; }
}

export async function downloadAccountSave(userId: string): Promise<{ ok: boolean; restored?: number; error?: string; empty?: boolean }> {
  if (!enabled() || restoring) return { ok: false, error: "disabled-or-busy" };
  restoring = true;
  try {
    const meta = await cloudSaveExists(userId);
    if (!meta) {
      // 新账号云端没有存档 → 给一个干净的空起点（绝不继承本机/旧账号数据）
      setSaveOwner(userId);
      return { ok: true, empty: true };
    }
    const path = objectPath(userId);
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, { headers: headers() });
    if (!res.ok) throw new Error(`download ${res.status}`);
    const blob = await res.blob();
    if (!blob.size) throw new Error("empty-blob");
    await clearModules(undefined);
    const result = await importBackupBlob(blob);
    setSaveOwner(userId);
    const restored = (result.added || 0) + (result.overwritten || 0);
    return { ok: true, restored };
  } catch (err) {
    return { ok: false, error: String((err as Error)?.message || err).slice(0, 300) };
  } finally { restoring = false; }
}

export async function switchAccountSave(userId: string): Promise<{ switched: boolean; ok: boolean; error?: string; empty?: boolean; needReload?: boolean }> {
  const owner = loadSaveOwner();
  currentUserId = userId;
  if (owner === userId) return { switched: false, ok: true };
  try {
    // ① 先把本机当前数据（属于旧账号 owner）存回旧账号云端，避免旧账号数据丢失
    if (owner) {
      const saved = await uploadAccountSave(owner);
      if (!saved.ok) console.warn("[account-save] 保存旧账号存档失败:", saved.error);
    }
    // ② 清空本机全部数据（聊天/主题/角色/设置），为新账号腾出干净空间
    await clearModules(undefined);
    setSaveOwner(userId);
    // ③ 拉取新账号自己的云端存档
    const result = await downloadAccountSave(userId);
    return { switched: true, needReload: true, ...result };
  } catch (err) {
    return { switched: true, ok: false, error: String((err as Error)?.message || err).slice(0, 300) };
  }
}

export function markAccountReady(userId: string): void {
  currentUserId = userId;
}

export function scheduleAccountSave(): void {
  if (!currentUserId || !enabled()) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const elapsed = Date.now() - lastSaveAt;
    if (elapsed < MIN_SAVE_INTERVAL_MS) {
      saveTimer = setTimeout(() => { saveTimer = null; void uploadAccountSave(currentUserId!); }, MIN_SAVE_INTERVAL_MS - elapsed);
      return;
    }
    void uploadAccountSave(currentUserId);
  }, SAVE_DEBOUNCE_MS);
}

export function isAccountSaveEnabled(): boolean {
  return enabled();
}

/** 立即保存（页面隐藏/关闭前调用） */
export function saveNow(): void {
  if (!currentUserId || !enabled()) return;
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  void uploadAccountSave(currentUserId);
}
