"use client";

import { useEffect } from "react";

const reloadKey = "vital-partners-last-version-refresh";
const checkIntervalMs = 30_000;
const retryIntervalMs = 60_000;

export default function DeploymentRefresh({ version }: { version: string }) {
  useEffect(() => {
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState === "hidden") return;
      checking = true;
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
        if (document.querySelector("dialog[open], [role='dialog']")) return;
        const active = document.activeElement;
        if (active instanceof HTMLElement && active.matches("input, textarea, select, [contenteditable='true']")) return;
        sessionStorage.setItem(reloadKey, `${latest}|${Date.now()}`);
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
    const timer = window.setInterval(() => void check(), checkIntervalMs);
    document.addEventListener("visibilitychange", whenVisible);
    window.addEventListener("pageshow", check);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", whenVisible);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
    };
  }, [version]);
  return null;
}
