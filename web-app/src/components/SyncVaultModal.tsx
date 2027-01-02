// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Cross-Device Personal Workspace Sync Modal (Web, macOS, iOS, Android, Linux, Windows).

import { useState } from "react";
import { Check, Cloud, Copy, Laptop, Link2, RefreshCw, Shield, Smartphone, Unlink, X } from "lucide-react";
import { DEFAULT_COLLAB_SERVER, securityHubURL } from "../services/network";
import {
  buildNativePairingUri,
  buildWebPairingUrl,
  parseSyncPairingInput,
  type SyncVaultConfig,
} from "../services/sync";

interface SyncVaultModalProps {
  config: SyncVaultConfig | null;
  syncing: boolean;
  onCreateVault: (vaultName: string, serverUrl: string) => Promise<void>;
  onConnectVault: (vaultId: string, syncSecret: string, serverUrl: string) => Promise<void>;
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
  onCreateVault,
  onConnectVault,
  onSyncNow,
  onDisconnect,
  onClose,
  onToast,
}: SyncVaultModalProps) {
  const [vaultName, setVaultName] = useState("Personal Research Vault");
  const [serverUrl, setServerUrl] = useState(config?.serverUrl || DEFAULT_COLLAB_SERVER);
  const [pairingInput, setPairingInput] = useState("");
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      await onConnectVault(parsed.vaultId, parsed.syncSecret, parsed.serverUrl || serverUrl);
      setPairingInput("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleCreate = async () => {
    setError(null);
    try {
      await onCreateVault(vaultName, serverUrl);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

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
              <h2 className="text-sm font-semibold text-[var(--ink)]">Cross-Device Sync</h2>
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
              <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      <span className="font-semibold text-[var(--ink)]">{config.vaultName}</span>
                      <span className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                        rev {config.lastRevision}
                      </span>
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
                      disabled={syncing}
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
              </div>

              {/* Pair Another Device */}
              <div className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--surface)] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--ink)]">Pair macOS, iOS, Android, Windows or Linux</span>
                  <span className="font-mono text-[10px] text-[var(--muted)]">Zero-plaintext hashed secret</span>
                </div>
                <p className="text-[11px] text-[var(--muted)]">
                  Paste this pairing URI into Scientifica on any native device (or run{" "}
                  <code className="rounded bg-[var(--surface-alt)] px-1 font-mono text-[10px]">
                    scientifica sync connect "&lt;uri&gt;"
                  </code>{" "}
                  on Linux/Windows/macOS CLI).
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => copyText("native pairing URI", buildNativePairingUri(config))}
                    className="inline-flex h-7 items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 font-mono text-[11px] text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                  >
                    {copiedField === "native pairing URI" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>Copy Native URI (scientifica://sync)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText("web pairing link", buildWebPairingUrl(config))}
                    className="inline-flex h-7 items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[11px] text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                  >
                    {copiedField === "web pairing link" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Link2 className="h-3.5 w-3.5" />}
                    <span>Copy Browser Link</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText("compact sync key", `${config.vaultId}:${config.syncSecret}`)}
                    className="inline-flex h-7 items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[11px] text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                  >
                    {copiedField === "compact sync key" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>Copy Compact Key</span>
                  </button>
                </div>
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
                </div>
                <button
                  type="button"
                  disabled={syncing}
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
                  disabled={syncing || !pairingInput.trim()}
                  onClick={() => void handleConnect()}
                  className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg)] px-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)] disabled:opacity-50"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  <span>{syncing ? "Connecting…" : "Connect & Merge Library"}</span>
                </button>
              </div>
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
