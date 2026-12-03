// components/cloud-sync-bootstrap.tsx
// 多设备实时同步启动器：检测到云端环境变量即自动开启（消息/会话/联系人）。
// 用户无需任何配置——Netlify 环境变量已内置，打开网站即同步。

"use client";

import { useEffect } from "react";

import {
  getCloudSyncConfig,
  hasCloudSyncEnv,
  installHooksIfNeeded,
  saveCloudSyncConfig,
  startCloudSync,
} from "@/lib/cloud-sync";
import { chatDb } from "@/lib/chat-db";

export function CloudSyncBootstrap() {
  useEffect(() => {
    installHooksIfNeeded(chatDb);
    // 有云端环境变量 → 自动开启同步（零配置）
    if (hasCloudSyncEnv()) {
      const cfg = getCloudSyncConfig();
      if (!cfg.enabled) saveCloudSyncConfig({ ...cfg, enabled: true });
      void startCloudSync();
      return;
    }
    // 无环境变量但用户手动配置过 → 照样启动
    const cfg = getCloudSyncConfig();
    if (cfg.enabled) void startCloudSync();
  }, []);
  return null;
}
