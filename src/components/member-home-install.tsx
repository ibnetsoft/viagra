"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { Check, ChevronRight, Download } from "lucide-react";

type InstallChoice = { outcome: "accepted" | "dismissed" };
type InstallPromptEvent = Event & {
  prompt: () => Promise<InstallChoice | void>;
  userChoice?: Promise<InstallChoice>;
};
type Platform = "ios" | "android" | "desktop";
type InstallState = {
  promptEvent: InstallPromptEvent | null;
  clearPrompt: () => void;
  installed: boolean;
  platform: Platform;
};

const InstallContext = createContext<InstallState | null>(null);

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function MemberInstallProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(
    null,
  );
  const [installed, setInstalled] = useState(false);
  const [platform, setPlatform] = useState<Platform>("desktop");

  useEffect(() => {
    setInstalled(isStandalone());
    const ios =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    setPlatform(
      ios
        ? "ios"
        : /Android/i.test(navigator.userAgent)
          ? "android"
          : "desktop",
    );

    const onPrompt = (event: Event) => {
      event.preventDefault();
      if (!isStandalone()) setPromptEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
    };
    const displayMode = window.matchMedia("(display-mode: standalone)");
    const onDisplayModeChange = () => setInstalled(isStandalone());
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    displayMode.addEventListener("change", onDisplayModeChange);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      displayMode.removeEventListener("change", onDisplayModeChange);
    };
  }, []);

  return (
    <InstallContext.Provider
      value={{
        promptEvent,
        clearPrompt: () => setPromptEvent(null),
        installed,
        platform,
      }}
    >
      {children}
    </InstallContext.Provider>
  );
}

export function MemberHomeInstall() {
  const install = useContext(InstallContext);
  const [guideOpen, setGuideOpen] = useState(false);
  if (!install) return null;

  const showInstall = async () => {
    if (!install.promptEvent) {
      setGuideOpen((open) => !open);
      return;
    }
    const event = install.promptEvent;
    install.clearPrompt();
    try {
      const result = await event.prompt();
      const choice = result || (await event.userChoice);
      setGuideOpen(choice?.outcome === "dismissed");
    } catch {
      setGuideOpen(true);
    }
  };

  return (
    <section className="member-card member-install">
      <button
        type="button"
        className="member-install-action"
        aria-expanded={guideOpen}
        aria-controls={guideOpen ? "member-install-guide" : undefined}
        disabled={install.installed}
        onClick={() => void showInstall()}
      >
        {install.installed ? <Check size={20} /> : <Download size={20} />}
        <span>
          <strong>
            {install.installed ? "홈 화면에 추가됨" : "홈 화면에 추가"}
          </strong>
          <small>활력 파트너스를 앱처럼 바로 열 수 있어요.</small>
        </span>
        {!install.installed && <ChevronRight size={19} />}
      </button>
      {guideOpen && !install.installed && (
        <p
          id="member-install-guide"
          className="member-install-guide"
          role="status"
        >
          {install.platform === "ios"
            ? "iPhone Safari에서 공유 버튼 → 홈 화면에 추가 → 추가를 누르세요."
            : install.platform === "android"
              ? "브라우저 메뉴(⋮)에서 앱 설치 또는 홈 화면에 추가를 선택하세요."
              : "브라우저 주소창의 설치 아이콘 또는 메뉴에서 앱 설치를 선택하세요."}
        </p>
      )}
    </section>
  );
}
