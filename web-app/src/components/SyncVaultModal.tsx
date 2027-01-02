// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Cross-Device Personal Workspace Sync Modal (Web, macOS, iOS, Android, Linux, Windows).

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Cloud,
  Copy,
  HardDrive,
  Laptop,
  Link2,
  QrCode,
  RefreshCw,
  Shield,
  Smartphone,
  Unlink,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { DEFAULT_COLLAB_SERVER, formatByteSize, securityHubURL } from "../services/network";
import { estimateLocalStorageStats, type LocalStorageStats } from "../services/storage";
import {
  buildNativePairingUri,
  buildWebPairingUrl,
  parseSyncPairingInput,
  type SyncVaultConfig,
} from "../services/sync";
import { renderQrSvg } from "../engines/qrSvg";

interface SyncVaultModalProps {
  config: SyncVaultConfig | null;
  syncing: boolean;
  isOnline: boolean;
  onCreateVault: (vaultName: string, serverUrl: string, e2eeEnabled: boolean) => Promise<void>;
  onConnectVault: (vaultId: string, syncSecret: string, serverUrl: string, e2eeEnabled: boolean) => Promise<void>;
  onToggleAutoSync: (enabled: boolean) => void;
  onSyncNow: () => Promise<void>;
  onDisconnect: () => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const PLATFORM_LABELS: Record<string, string> = {
  web: "Web PWA",
  macos: "macOS",
  ios: "iOS / iPadOS",
  android: "Android",
  linux: "Linux",
  windows: "Windows",
  cli: "CLI",
};

export function SyncVaultModal({
  config,
  syncing,
  isOnline,
  onCreateVault,
  onConnectVault,
  onToggleAutoSync,
  onSyncNow,
  onDisconnect,
  onClose,
  onToast,
}: SyncVaultModalProps) {
  const [vaultName, setVaultName] = useState("Personal Research Vault");
  const [serverUrl, setServerUrl] = useState(config?.serverUrl || DEFAULT_COLLAB_SERVER);
  const [e2eeEnabled, setE2eeEnabled] = useState(true);
  const [pairingInput, setPairingInput] = useState("");
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [qrMode, setQrMode] = useState<"native" | "web">("native");
  const [storageStats, setStorageStats] = useState<LocalStorageStats | null>(null);

  useEffect(() => {
    let active = true;
    estimateLocalStorageStats().then(s => {
      if (active) setStorageStats(s);
    });
    return () => {
      active = false;
    };
  }, []);

  const qrSvgMarkup = useMemo(() => {
    if (!config || !showQr) return null;
    try {
      const payload = qrMode === "native" ? buildNativePairingUri(config) : buildWebPairingUrl(config);
      return renderQrSvg(payload, 3);
    } catch {
      return null;
    }
  }, [config, showQr, qrMode]);

  const copyText = (label: string, val: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedField(label);
    onToast(`Copied ${label}.`);
    setTimeout(() => setCopiedField(null), 1800);
  };

  const handleConnect = async () => {
    setError(null);
    const parsed = parseSyncPairingInput(pairingInput);
    if (!parsed) {
      setError("Paste a scientifica://sync?… pairing URI, web pairing link, or <vaultId>:<SCISYNC-…> key.");
      return;
    }
    try {
      await onConnectVault(parsed.vaultId, parsed.syncSecret, parsed.serverUrl || serverUrl, parsed.e2eeEnabled);
      setPairingInput("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleCreate = async () => {
    setError(null);
    try {
      await onCreateVault(vaultName, serverUrl, e2eeEnabled);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const autoSyncOn = config ? config.autoSyncEnabled !== false : true;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Cross-Device Workspace Sync"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-[var(--accent)]" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[var(--ink)]">Cross-Device Sync &amp; Local Vault</h2>
                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] ${
                    isOnline
                      ? "bg-[var(--ok-subtle)] text-[var(--ok)]"
                      : "bg-[var(--warn-subtle)] text-[var(--warn)]"
                  }`}
                >
                  {isOnline ? <Wifi className="h-2.5 w-2.5" /> : <WifiOff className="h-2.5 w-2.5" />}
                  <span>{isOnline ? "Online" : "Offline"}</span>
                </span>
              </div>
              <p className="font-mono text-[10.5px] text-[var(--muted)]">
                macOS · iOS · Android · Windows · Linux · Web PWA
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Cross-Device Sync"
            className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {error && (
            <div className="rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {config ? (
            <>
              <div className="space-y-3 rounded-md border border-[var(--border)] bg-[var(--surface)] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      <span className="font-semibold text-[var(--ink)]">{config.vaultName}</span>
                      <span className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                        rev {config.lastRevision}
                      </span>
                      {config.e2eeEnabled && (
                        <span
                          title="Zero-Knowledge End-to-End Encrypted with HKDF-SHA256 + AES-256-GCM; server stores ciphertext only"
                          className="inline-flex items-center gap-1 rounded bg-emerald-500/12 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
                        >
                          <Shield className="h-2.5 w-2.5" />
                          <span>E2EE · AES-256-GCM</span>
                        </span>
                      )}
                    </div>
                    <p className="mt-1 font-mono text-[10.5px] text-[var(--muted)]">
                      {config.lastSyncedAt
                        ? `Last synced ${new Date(config.lastSyncedAt).toLocaleTimeString()}`
                        : "Ready to sync"}{" "}
                      · {config.serverUrl.replace(/^https?:\/\//, "")}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={syncing || !isOnline}
                      onClick={() => void onSyncNow()}
                      className="inline-flex h-7 items-center gap-1.5 rounded bg-[var(--accent)] px-2.5 text-[11.5px] font-medium text-white hover:opacity-95 disabled:opacity-60"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                      <span>{syncing ? "Syncing…" : "Sync Now"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onDisconnect}
                      title="Disconnect this browser from the sync vault (local library stays intact)"
                      className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-[11px] text-[var(--muted)] hover:text-[var(--danger)]"
                    >
                      <Unlink className="h-3 w-3" />
                      <span>Disconnect</span>
                    </button>
                  </div>
                </div>

                {/* Background Auto-Sync Toggle */}
                <label className="flex cursor-pointer items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5 text-[11px]">
                  <div>
                    <span className="font-medium text-[var(--ink)]">Automatic Background Sync</span>
                    <p className="text-[10.5px] text-[var(--muted)]">
                      Debounces edits (~3.5s) and automatically reconciles on reconnect or tab refocus.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={autoSyncOn}
                    onChange={e => onToggleAutoSync(e.target.checked)}
                    aria-label="Enable automatic background sync"
                  />
                </label>
              </div>

              {/* Pair Another Device + Offline QR Code */}
              <div className="space-y-2.5 rounded-md border border-[var(--border)] bg-[var(--surface)] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--ink)]">Pair macOS, iOS, Android, Windows or Linux</span>
                  <span className="font-mono text-[10px] text-[var(--muted)]">Zero-plaintext hashed secret</span>
                </div>
                <p className="text-[11px] text-[var(--muted)]">
                  Scan the offline QR code with iOS/Android, or paste the URI into any native app (or run{" "}
                  <code className="rounded bg-[var(--surface-alt)] px-1 font-mono text-[10px]">
                    scientifica sync connect "&lt;uri&gt;"
                  </code>{" "}
                  on Linux/Windows/macOS CLI).
                </p>
                <div className="flex flex-wrap gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setShowQr(v => !v)}
                    className={`inline-flex h-7 items-center gap-1.5 rounded border px-2.5 font-mono text-[11px] transition-colors ${
                      showQr
                        ? "border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)]"
                        : "border-[var(--border-strong)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                    }`}
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    <span>{showQr ? "Hide Pairing QR" : "Show Pairing QR"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText("native pairing URI", buildNativePairingUri(config))}
                    className="inline-flex h-7 items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 font-mono text-[11px] text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                  >
                    {copiedField === "native pairing URI" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>Copy Native URI</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText("web pairing link", buildWebPairingUrl(config))}
                    className="inline-flex h-7 items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[11px] text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                  >
                    {copiedField === "web pairing link" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Link2 className="h-3.5 w-3.5" />}
                    <span>Browser Link</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText("compact sync key", `${config.vaultId}:${config.syncSecret}`)}
                    className="inline-flex h-7 items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[11px] text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                  >
                    {copiedField === "compact sync key" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>Compact Key</span>
                  </button>
                </div>

                {showQr && qrSvgMarkup && (
                  <div className="mt-2 flex flex-col items-center gap-2 rounded border border-[var(--border)] bg-[var(--surface-alt)]/50 p-3 sm:flex-row sm:items-start">
                    <div
                      className="h-40 w-40 shrink-0 overflow-hidden rounded border border-[var(--border)] bg-white p-1"
                      dangerouslySetInnerHTML={{ __html: qrSvgMarkup.svg }}
                    />
                    <div className="space-y-2 text-[11px]">
                      <div className="font-semibold text-[var(--ink)]">
                        Offline Vector QR (v{qrSvgMarkup.version} · {qrSvgMarkup.size}×{qrSvgMarkup.size})
                      </div>
                      <p className="text-[var(--muted)]">
                        Generated 100% locally in your browser — your sync secret never touches a third-party QR service.
                      </p>
                      <div className="inline-flex rounded border border-[var(--border)] bg-[var(--bg)] p-0.5 font-mono text-[10.5px]">
                        <button
                          type="button"
                          onClick={() => setQrMode("native")}
                          className={`rounded px-2 py-0.5 ${
                            qrMode === "native" ? "bg-[var(--accent)] text-white" : "text-[var(--muted)] hover:text-[var(--ink)]"
                          }`}
                        >
                          Native App (scientifica://)
                        </button>
                        <button
                          type="button"
                          onClick={() => setQrMode("web")}
                          className={`rounded px-2 py-0.5 ${
                            qrMode === "web" ? "bg-[var(--accent)] text-white" : "text-[var(--muted)] hover:text-[var(--ink)]"
                          }`}
                        >
                          Mobile Browser (#sync)
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Connected Devices */}
              <div className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--surface)] p-3.5">
                <div className="font-semibold text-[var(--ink)]">
                  Synced Devices ({config.devices?.length || 1})
                </div>
                <div className="divide-y divide-[var(--border)]">
                  {(config.devices && config.devices.length > 0
                    ? config.devices
                    : [
                        {
                          deviceId: config.deviceId,
                          deviceName: config.deviceName,
                          platform: "web",
                          lastSeenAt: config.lastSyncedAt || new Date().toISOString(),
                          lastRevision: config.lastRevision,
                        },
                      ]
                  ).map(d => {
                    const isMobile = d.platform === "ios" || d.platform === "android";
                    return (
                      <div key={d.deviceId} className="flex items-center justify-between py-2">
                        <div className="flex items-center gap-2">
                          {isMobile ? (
                            <Smartphone className="h-3.5 w-3.5 text-[var(--muted)]" />
                          ) : (
                            <Laptop className="h-3.5 w-3.5 text-[var(--muted)]" />
                          )}
                          <div>
                            <div className="font-medium text-[var(--ink)]">{d.deviceName}</div>
                            <div className="font-mono text-[10px] text-[var(--muted)]">
                              {PLATFORM_LABELS[d.platform] || d.platform} · rev {d.lastRevision}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono text-[10px] text-[var(--muted)]">
                          {new Date(d.lastSeenAt).toLocaleDateString()}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col justify-between space-y-2.5 rounded-md border border-[var(--border)] bg-[var(--surface)] p-3.5">
                <div className="space-y-2">
                  <div className="font-semibold text-[var(--ink)]">1. Create Personal Sync Vault</div>
                  <p className="text-[11px] text-[var(--muted)]">
                    Syncs papers, collections, notes, highlights, PRISMA screening, ELN entries &amp; PDF markups offline-first across all 6 OSes. Local PDFs stay private on device.
                  </p>
                  <input
                    value={vaultName}
                    onChange={e => setVaultName(e.target.value)}
                    placeholder="Vault name"
                    className="h-8 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                  />
                  <input
                    value={serverUrl}
                    onChange={e => setServerUrl(e.target.value)}
                    placeholder={DEFAULT_COLLAB_SERVER}
                    className="h-8 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[11px] text-[var(--ink)]"
                  />
                  <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-[11px] text-[var(--ink)]">
                    <input
                      type="checkbox"
                      checked={e2eeEnabled}
                      onChange={e => setE2eeEnabled(e.target.checked)}
                    />
                    <span>Zero-Knowledge E2EE (AES-256-GCM)</span>
                  </label>
                </div>
                <button
                  type="button"
                  disabled={syncing || !isOnline}
                  onClick={() => void handleCreate()}
                  className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded bg-[var(--accent)] px-3 text-xs font-medium text-white hover:opacity-95 disabled:opacity-60"
                >
                  <Cloud className="h-3.5 w-3.5" />
                  <span>{syncing ? "Creating…" : "Create Sync Vault & Push"}</span>
                </button>
              </div>

              <div className="flex flex-col justify-between space-y-2.5 rounded-md border border-[var(--border)] bg-[var(--surface)] p-3.5">
                <div className="space-y-2">
                  <div className="font-semibold text-[var(--ink)]">2. Connect Existing Device</div>
                  <p className="text-[11px] text-[var(--muted)]">
                    Paste a <code className="font-mono text-[10px]">scientifica://sync?…</code> URI or compact sync key copied from macOS, iOS, Android, Linux, Windows, or another browser.
                  </p>
                  <textarea
                    rows={3}
                    value={pairingInput}
                    onChange={e => setPairingInput(e.target.value)}
                    placeholder="scientifica://sync?vault=…&secret=SCISYNC-…"
                    className="w-full rounded border border-[var(--border)] bg-[var(--bg)] p-2 font-mono text-[10.5px] text-[var(--ink)]"
                  />
                </div>
                <button
                  type="button"
                  disabled={syncing || !pairingInput.trim() || !isOnline}
                  onClick={() => void handleConnect()}
                  className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg)] px-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)] disabled:opacity-50"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  <span>{syncing ? "Connecting…" : "Connect & Merge Library"}</span>
                </button>
              </div>
            </div>
          )}

          {/* Local Offline IndexedDB Storage Gauge */}
          {storageStats && (
            <div className="space-y-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] p-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]">
                  <HardDrive className="h-3.5 w-3.5 text-[var(--muted)]" />
                  <span>Offline IndexedDB Storage</span>
                </span>
                <span className="font-mono text-[10.5px] tabular-nums text-[var(--muted)]">
                  {storageStats.pdfCount} local PDF{storageStats.pdfCount === 1 ? "" : "s"} ({formatByteSize(storageStats.pdfBytes)}) · {storageStats.fulltextCount} indexed
                </span>
              </div>
              {storageStats.browserUsageBytes !== null && storageStats.browserQuotaBytes !== null && storageStats.browserQuotaBytes > 0 && (
                <div className="space-y-1">
                  <div className="h-1.5 w-full overflow-hidden rounded-sm bg-[var(--surface-alt)]">
                    <div
                      className="h-full bg-[var(--accent)]"
                      style={{
                        width: `${Math.min(100, Math.max(1, (storageStats.browserUsageBytes / storageStats.browserQuotaBytes) * 100))}%`,
                      }}
                    />
                  </div>
                  <div className="flex justify-between font-mono text-[10px] tabular-nums text-[var(--muted)]">
                    <span>Used: {formatByteSize(storageStats.browserUsageBytes)}</span>
                    <span>Browser Quota: {formatByteSize(storageStats.browserQuotaBytes)}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between rounded border border-[var(--border)] bg-[var(--surface-alt)]/60 px-3 py-2 text-[11px] text-[var(--muted)]">
            <span>Aulenor Account Security &amp; TOTP 2FA</span>
            <a
              href={securityHubURL()}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
            >
              <Shield className="h-3 w-3" />
              <span>Manage 2FA</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
