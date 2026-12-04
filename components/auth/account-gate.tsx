"use client";

import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { Loader2, LogIn } from "lucide-react";

import { AccountSaveProvider } from "@/components/auth/account-save-gate";
import { ACCOUNT_NETWORK_ERROR, fetchCurrentAccount, loginAccount, logoutAccount, saveActiveAccountId, type AccountProfile } from "@/lib/account-client";
import { isSelfHostedModeEnabled } from "@/lib/self-hosting";
import { VERIFY_APPLICATIONS_CLOSED_MESSAGE, VERIFY_APPLICATIONS_OPEN } from "@/lib/verification-availability";

type AccountGateProps = {
  children: ReactNode;
};

type GateStatus = "checking" | "ready" | "signed-out" | "unreachable";

const SELF_HOSTED_ACCOUNT: AccountProfile = {
  id: "local_user",
  username: "local_user",
  displayName: "本地用户",
  status: "active",
};

const gateRootFallbackStyle: CSSProperties = {
  minHeight: "100vh",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};

const gatePanelFallbackStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 14,
  textAlign: "center",
};

export function AccountGate({ children }: AccountGateProps) {
  const selfHostedMode = isSelfHostedModeEnabled();
  const [status, setStatus] = useState<GateStatus>(selfHostedMode ? "ready" : "checking");
  const [account, setAccount] = useState<AccountProfile | null>(selfHostedMode ? SELF_HOSTED_ACCOUNT : null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [activationCode, setActivationCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function refreshAccount() {
    if (selfHostedMode) {
      setAccount(SELF_HOSTED_ACCOUNT);
      saveActiveAccountId(SELF_HOSTED_ACCOUNT.id);
      setStatus("ready");
      setError("");
      return;
    }
    let result: Awaited<ReturnType<typeof fetchCurrentAccount>>;
    try {
      result = await fetchCurrentAccount();
    } catch {
      result = { ok: false, account: null, error: ACCOUNT_NETWORK_ERROR };
    }
    if (result.ok && result.account) {
      setAccount(result.account);
      saveActiveAccountId(result.account.id);
      setStatus("ready");
      setError("");
      return;
    }
    if (result.error === ACCOUNT_NETWORK_ERROR) {
      setStatus("unreachable");
      return;
    }
    setAccount(null);
    saveActiveAccountId("");
    setStatus("signed-out");
    if (result.error && !/账号状态读取失败/.test(result.error)) setError(result.error);
  }

  useEffect(() => {
    if (selfHostedMode) {
      setAccount(SELF_HOSTED_ACCOUNT);
      saveActiveAccountId(SELF_HOSTED_ACCOUNT.id);
      setStatus("ready");
      setError("");
      return;
    }
    void refreshAccount();
    const onOnline = () => {
      setStatus(current => {
        if (current === "checking" || current === "unreachable") {
          void refreshAccount();
        }
        return current;
      });
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selfHostedMode]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await loginAccount({
        username,
        password,
        activationCode: activationCode.trim() || undefined,
      });
      if (!result.ok || !result.account) {
        setError(result.error || "登录失败。");
        return;
      }
      setAccount(result.account);
      setStatus("ready");
      setPassword("");
      setActivationCode("");
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    if (selfHostedMode) {
      setAccount(SELF_HOSTED_ACCOUNT);
      saveActiveAccountId(SELF_HOSTED_ACCOUNT.id);
      setStatus("ready");
      return;
    }
    await logoutAccount();
    setAccount(null);
    saveActiveAccountId("");
    setStatus("signed-out");
  }

  const serviceError = error && /账号表尚未创建|Supabase 环境变量/.test(error);

  if (status === "unreachable") {
    return (
      <main className="app-root account-gate-root" style={gateRootFallbackStyle}>
        <section className="account-gate-card" aria-label="账号登录" style={gatePanelFallbackStyle}>
          <span>网络连接不畅，账号校验失败</span>
          <button type="button" onClick={() => { setStatus("checking"); void refreshAccount(); }}>重试</button>
        </section>
      </main>
    );
  }

  if (status === "checking") {
    return (
      <main className="app-root account-gate-root" style={gateRootFallbackStyle}>
        <section className="account-gate-panel" aria-live="polite" style={gatePanelFallbackStyle}>
          <Loader2 className="account-gate-spinner" size={24} />
          <span>正在校验账号...</span>
        </section>
      </main>
    );
  }

  if (status === "ready" && account) {
    return (
      <AccountSaveProvider account={account} refreshAccount={refreshAccount} logout={handleLogout}>
        {children}
      </AccountSaveProvider>
    );
  }

  return (
    <main className="app-root account-gate-root" style={gateRootFallbackStyle}>
      <section className="account-gate-card" aria-label="账号登录" style={gatePanelFallbackStyle}>
        <div className="account-gate-copy">
          <span>AI PHONE ACCESS</span>
          {serviceError ? <p>账号服务尚未就绪</p> : null}
        </div>
        <form className="account-gate-form" onSubmit={handleSubmit}>
          <label>
            <span>账号</span>
            <input value={username} onChange={event => setUsername(event.target.value)} autoComplete="username" inputMode="text" placeholder="例如 user001" />
          </label>
          <label>
            <span>密码</span>
            <input value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" type="password" placeholder="至少 6 位" />
          </label>
          <label>
            <span>激活码</span>
            <input value={activationCode} onChange={event => setActivationCode(event.target.value)} autoComplete="one-time-code" inputMode="text" placeholder="首次使用该账号时填写" />
          </label>
          {VERIFY_APPLICATIONS_OPEN ? (
            <a href="/verify">没有激活码？申请访问资格 →</a>
          ) : (
            <p>{VERIFY_APPLICATIONS_CLOSED_MESSAGE}</p>
          )}
          {error ? <p className="account-gate-error">{error}</p> : null}
          <button type="submit" disabled={busy}>{busy ? "处理中" : "登录 / 激活"}</button>
        </form>
      </section>
    </main>
  );
}
