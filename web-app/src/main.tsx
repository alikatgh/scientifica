import { Component, StrictMode, type ErrorInfo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

class WorkbenchErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Unexpected rendering error" };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Scientifica ErrorBoundary:", error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#f6f5f0] p-6 text-[#12161d] dark:bg-[#12151b] dark:text-[#f2f5f8]">
          <div className="max-w-md space-y-3 rounded-lg border border-[#d4d0c5] bg-white p-6 dark:border-[#333b49] dark:bg-[#181c24]">
            <h1 className="text-base font-semibold">Scientifica recovered from a workspace error</h1>
            <p className="font-mono text-xs text-[#5c636e] dark:text-[#8e98a8]">{this.state.message}</p>
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => window.location.reload()}
                className="rounded-md bg-[#12161d] px-3 py-1.5 text-xs font-medium text-[#f6f5f0] dark:bg-[#f2f5f8] dark:text-[#12151b]"
              >
                Reload Workbench
              </button>
              <button
                onClick={() => {
                  const req = indexedDB.deleteDatabase("scientifica-browser-db");
                  const finish = () => window.location.reload();
                  req.onsuccess = finish;
                  req.onerror = finish;
                  req.onblocked = finish;
                }}
                className="rounded-md border border-[#d4d0c5] px-3 py-1.5 text-xs font-medium dark:border-[#333b49]"
              >
                Reset Local Cache
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => reg.update().catch(() => {}))
      .catch(() => {});
  });
}

try {
  sessionStorage.removeItem("scientifica_asset_recover");
} catch {
  // ignore storage errors
}

// Auto-recover if a code-split lazy chunk hash was superseded by a fresh Cloudflare deploy
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  try {
    const last = Number(sessionStorage.getItem("scientifica_chunk_recover") ?? "0");
    if (Number.isFinite(last) && Date.now() - last < 15_000) return;
    sessionStorage.setItem("scientifica_chunk_recover", String(Date.now()));
  } catch {
    // ignore storage errors
  }
  window.location.reload();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WorkbenchErrorBoundary>
      <App />
    </WorkbenchErrorBoundary>
  </StrictMode>
);
