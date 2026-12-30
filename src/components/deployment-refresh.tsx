"use client";

import { useEffect } from "react";

const reloadKey = "vital-partners-last-version-refresh";

export default function DeploymentRefresh({ version }: { version: string }) {
  useEffect(() => {
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState === "hidden") return;
      checking = true;
      try {
        const response = await fetch("/api/version", { cache: "no-store" });
        if (!response.ok) return;
        const latest = (await response.json()).version;
        if (typeof latest !== "string" || !latest) return;
        if (latest === version) {
          sessionStorage.removeItem(reloadKey);
          return;
        }
        // A stale browser cache must not cause an endless refresh loop.
        if (sessionStorage.getItem(reloadKey) === latest) return;
        sessionStorage.setItem(reloadKey, latest);
        const url = new URL(window.location.href);
        url.searchParams.set("_appv", latest.slice(0, 12));
        window.location.replace(url.href);
      } catch {
        // An offline page stays usable and checks again when it becomes active.
      } finally {
        checking = false;
      }
    };
    const whenVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    void check();
    document.addEventListener("visibilitychange", whenVisible);
    window.addEventListener("pageshow", check);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    return () => {
      document.removeEventListener("visibilitychange", whenVisible);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
    };
  }, [version]);
  return null;
}
