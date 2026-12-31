"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

const reloadKey = "vital-partners-last-version-refresh";
const retryIntervalMs = 60_000;

export default function DeploymentRefresh({ version }: { version: string }) {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname !== "/login" && pathname !== "/admin/login") return;
    const check = async () => {
      try {
        const response = await fetch(`/api/version?check=${Date.now()}`, { cache: "no-store" });
        if (!response.ok) return;
        const latest = (await response.json()).version;
        if (typeof latest !== "string" || !latest) return;
        if (latest === version) {
          sessionStorage.removeItem(reloadKey);
          return;
        }
        // Retry a stale edge response later without entering a reload loop.
        const [attemptedVersion, attemptedAt] = (sessionStorage.getItem(reloadKey) ?? "").split("|");
        if (attemptedVersion === latest && Date.now() - Number(attemptedAt) < retryIntervalMs) return;
        sessionStorage.setItem(reloadKey, `${latest}|${Date.now()}`);
        const url = new URL(window.location.href);
        url.searchParams.set("_appv", latest.slice(0, 12));
        window.location.replace(url.href);
      } catch {
        // Login stays available when the version endpoint is offline.
      }
    };
    void check();
  }, [pathname, version]);
  return null;
}
