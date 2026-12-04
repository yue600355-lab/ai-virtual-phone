// components/auth/account-save-gate.tsx
// 账号云存档门：账号确定后切换到该账号的云存档，再放行 children。
// 恢复会整包替换 IndexedDB → reload 让所有模块重新水合，避免内存旧数据覆盖。

"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { AccountProvider, useAccount } from "@/lib/account-context";
import {
  isAccountSaveEnabled,
  loadSaveOwner,
  switchAccountSave,
  markAccountReady,
  scheduleAccountSave,
} from "@/lib/account-save";

type Props = {
  account: Parameters<typeof AccountProvider>[0]["account"];
  refreshAccount: () => Promise;
  logout: () => Promise;
  children: ReactNode;
};

function SaveReady({ account }: { account: Props["account"] }) {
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
        }
        if (cancelled) return;
        markAccountReady(account.id);
        // 首次登录（该账号云端无存档）→ 把本机当前数据作为该账号初始存档上传
        if (owner !== account.id) void import("@/lib/account-save").then(m => m.uploadAccountSave(account.id));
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
    if (state !== "ready") return;
    const onChange = () => scheduleAccountSave();
    window.addEventListener("storage", onChange);
    window.addEventListener("ai-phone:data-changed", onChange);
    document.addEventListener("click", onChange, { passive: true });
    const timer = window.setInterval(onChange, 30_000);
    return () => {
      window.removeEventListener("storage", onChange);
      window.removeEventListener("ai-phone:data-changed", onChange);
      document.removeEventListener("click", onChange);
      window.clearInterval(timer);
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
  return <SaveChildrenGate />;
}

function SaveChildrenGate() {
  // 占位：children 由外层包裹传入，这里通过 context 不需要，直接返回 null 不用
  return null;
}

export function AccountSaveProvider({ account, refreshAccount, logout, children }: Props) {
  return (
    <AccountProvider account={account} refreshAccount={refreshAccount} logout={logout}>
      <SaveReadyWithChildren account={account}>{children}</SaveReadyWithChildren>
    </AccountProvider>
  );
}

import { type ReactNode as RN } from "react";
function SaveReadyWithChildren({ account, children }: { account: Props["account"]; children: RN }) {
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
        }
        if (cancelled) return;
        markAccountReady(account.id);
        if (owner !== account.id) void import("@/lib/account-save").then(m => m.uploadAccountSave(account.id));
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
    if (state !== "ready") return;
    const onChange = () => scheduleAccountSave();
    window.addEventListener("storage", onChange);
    document.addEventListener("click", onChange, { passive: true });
    const timer = window.setInterval(onChange, 30_000);
    return () => {
      window.removeEventListener("storage", onChange);
      document.removeEventListener("click", onChange);
      window.clearInterval(timer);
    }
  }, [state]);
  if (state === "loading") return (<main className="app-root" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100dvh", gap: 12, color: "#e8e8ef" }}><Loader2 className="account-gate-spinner" size={22} /><span>正在加载云端存档…</span></main>);
  if (state === "error") return (<main className="app-root" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "100dvh", gap: 12, padding: 24, color: "#e8e8ef" }}><span>云端存档加载失败：{err}</span><button type="button" onClick={() => window.location.reload()} style={{ padding: "8px 18px", border: "1px solid currentColor", borderRadius: 8 }}>重试</button></main>);
  return <>{children}</>;
}
