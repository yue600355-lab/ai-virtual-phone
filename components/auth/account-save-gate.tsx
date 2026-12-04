// components/auth/account-save-gate.tsx
// 账号云存档门：账号确定后切换到该账号的云存档，再放行 children。
// 恢复会整包替换 IndexedDB → reload 让所有模块重新水合，避免内存旧数据覆盖。

"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { AccountProvider } from "@/lib/account-context";
import {
  isAccountSaveEnabled,
  loadSaveOwner,
  switchAccountSave,
  markAccountReady,
  uploadAccountSave,
  scheduleAccountSave,
  saveNow,
} from "@/lib/account-save";

type Props = {
  account: Parameters<typeof AccountProvider>[0]["account"];
  refreshAccount: () => Promise;
  logout: () => Promise;
  children: ReactNode;
};

function SaveGate({ account, children }: { account: Props["account"]; children: ReactNode }) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [err, setErr] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!isAccountSaveEnabled()) { markAccountReady(account.id); setState("ready"); return; }
      const owner = loadSaveOwner();
      try {
        if (owner !== account.id) {
          const r = await switchAccountSave(account.id);
          if (!r.ok && !r.empty) throw new Error(r.error || "存档切换失败");
          if (r.switched && !r.empty) { window.location.reload(); return; }
          if (r.empty) void uploadAccountSave(account.id);
        }
        if (cancelled) return;
        markAccountReady(account.id);
        setState("ready");
      } catch (e) {
        if (cancelled) return;
        setErr(String((e as Error)?.message || e).slice(0, 200));
        setState("error");
      }
    })();
    return () => { cancelled = true; };
  }, [account.id]);

  useEffect(() => {
    if (state !== "ready" || !isAccountSaveEnabled()) return;
    const tick = () => scheduleAccountSave();
    const onHide = () => { if (document.visibilityState === "hidden") saveNow(); };
    const timer = window.setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [state]);

  if (state === "loading") {
    return (
      <main className="app-root" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100dvh", gap: 12, color: "#e8e8ef" }}>
        <Loader2 className="account-gate-spinner" size={22} />
        <span>正在加载云端存档…</span>
      </main>
    );
  }
  if (state === "error") {
    return (
      <main className="app-root" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "100dvh", gap: 12, padding: 24, color: "#e8e8ef" }}>
        <span>云端存档加载失败：{err}</span>
        <button type="button" onClick={() => window.location.reload()} style={{ padding: "8px 18px", border: "1px solid currentColor", borderRadius: 8 }}>重试</button>
      </main>
    );
  }
  return <>{children}</>;
}

export function AccountSaveProvider({ account, refreshAccount, logout, children }: Props) {
  return (
    <AccountProvider account={account} refreshAccount={refreshAccount} logout={logout}>
      <SaveGate account={account}>{children}</SaveGate>
    </AccountProvider>
  );
}
