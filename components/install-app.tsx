"use client";

import { useEffect, useRef, useState } from "react";

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export default function InstallApp() {
  const [visible, setVisible] = useState(false);
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)");
    const navigatorWithStandalone = navigator as Navigator & { standalone?: boolean };
    const updateVisibility = () => {
      const installed = standalone.matches || !!navigatorWithStandalone.standalone;
      setVisible(!installed);
      if (installed) dialog.current?.close();
    };
    const offerInstall = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const installed = () => {
      setVisible(false);
      setPrompt(null);
      dialog.current?.close();
    };

    updateVisibility();
    standalone.addEventListener("change", updateVisibility);
    window.addEventListener("beforeinstallprompt", offerInstall);
    window.addEventListener("appinstalled", installed);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })
        .catch(() => {
          // Browsers can still offer home-screen installation without offline support.
        });
    }
    return () => {
      standalone.removeEventListener("change", updateVisibility);
      window.removeEventListener("beforeinstallprompt", offerInstall);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);

  async function install() {
    if (!prompt || busy) return;
    setBusy(true);
    setStatus("");
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      setStatus(choice.outcome === "accepted"
        ? "Installation requested. Look for Feltroom on your home screen or in your apps."
        : "You can install later using your browser menu.");
    } catch {
      setStatus("Use your browser menu to add Feltroom to your home screen.");
    } finally {
      setPrompt(null);
      setBusy(false);
    }
  }

  if (!visible) return null;

  return (
    <>
      <button
        className="txt installLink"
        onClick={() => {
          setStatus("");
          dialog.current?.showModal();
        }}
      >
        Install app
      </button>
      <dialog
        ref={dialog}
        className="installDialog"
        aria-labelledby="install-title"
        onClick={event => {
          if (event.target === dialog.current) dialog.current.close();
        }}
      >
        <div className="dialogbody">
          <button className="close" aria-label="Close install guide" onClick={() => dialog.current?.close()}>
            ×
          </button>
          <span className="dialogSuit" aria-hidden="true">♠</span>
          <h2 id="install-title">Install Feltroom</h2>
          <p>Add Feltroom to your home screen to open it like an app.</p>
          {prompt && (
            <button className="green wide" disabled={busy} onClick={install}>
              {busy ? "Opening install prompt…" : "Install Feltroom"}
            </button>
          )}
          <ol className="guide">
            <li>
              <b>iPhone or iPad</b>
              <p>Open this link in Safari. Tap Share → Add to Home Screen. Enable Open as Web App if shown, then tap Add.</p>
            </li>
            <li>
              <b>Android</b>
              <p>Open this link in Chrome. Tap the ⋮ menu → Add to Home screen or Install app, then confirm.</p>
            </li>
          </ol>
          <p className="hint">On a computer, use the install option in your browser’s address bar or menu. If you opened this link inside WhatsApp, open it in Safari or Chrome first.</p>
          <div className="note">Connect to the internet to view and update tables. Log in with the same account for your seat and history on every device.</div>
          {status && <p role="status">{status}</p>}
        </div>
      </dialog>
    </>
  );
}
