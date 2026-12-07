import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Link2, Lock, ShieldCheck, Trash2, Users, ArrowRight } from 'lucide-react';
import { parseInviteFromHash } from '../crypto/e2ee';
import type { InviteParams } from '../types/chat';

interface LobbyViewProps {
  inviteParams: InviteParams | null;
  isJoining: boolean;
  errorMessage: string | null;
  onCreateRoom: (alias: string, passphrase: string) => void;
  onJoinInvite: (alias: string, passphrase: string, overrideParams?: InviteParams) => void;
  onResetInvite: () => void;
}

export const LobbyView: React.FC<LobbyViewProps> = ({
  inviteParams,
  isJoining,
  errorMessage,
  onCreateRoom,
  onJoinInvite,
  onResetInvite,
}) => {
  const [alias, setAlias] = useState('');
  const [mode, setMode] = useState<'create' | 'join-link'>('create');
  const [pastedInvite, setPastedInvite] = useState('');
  const [usePassphrase, setUsePassphrase] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);

  const parsedPastedInvite = pastedInvite.trim() ? parseInviteFromHash(pastedInvite) : null;
  const effectiveInvite = inviteParams ?? (mode === 'join-link' ? parsedPastedInvite : null);
  const isUrlInviteMode = inviteParams !== null;
  const isJoinTab = isUrlInviteMode || mode === 'join-link';

  const needsPassphrase = isJoinTab
    ? Boolean(effectiveInvite?.requiresPassphrase)
    : usePassphrase;

  const invalidPastedLink =
    !isUrlInviteMode && mode === 'join-link' && pastedInvite.trim().length > 0 && !parsedPastedInvite;

  const canSubmit =
    !isJoining &&
    (!needsPassphrase || Boolean(passphrase.trim())) &&
    (!isJoinTab || effectiveInvite !== null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    if (isJoinTab && effectiveInvite) {
      onJoinInvite(alias, passphrase, isUrlInviteMode ? undefined : effectiveInvite);
    } else {
      onCreateRoom(alias, usePassphrase ? passphrase : '');
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[#090B0E] text-[#F3F4F6]">
      {/* 3-Zone Top Bar */}
      <header className="border-b border-[#222733] bg-[#11141A]">
        <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-semibold tracking-tight text-[#F3F4F6] whitespace-nowrap shrink-0">
            CipherMesh
          </span>
          <nav className="hidden sm:flex items-center gap-6 text-sm text-[#9CA3AF]">
            <span className="whitespace-nowrap shrink-0">Zero-backend WebRTC</span>
            <span aria-hidden="true" className="text-[#374151]">·</span>
            <span className="whitespace-nowrap shrink-0">AES-256-GCM</span>
            <span aria-hidden="true" className="text-[#374151]">·</span>
            <span className="whitespace-nowrap shrink-0">Memory-only tabs</span>
          </nav>
          <div className="shrink-0">
            {isUrlInviteMode ? (
              <button
                type="button"
                onClick={onResetInvite}
                className="px-4 py-2 text-xs font-medium text-[#D1D5DB] bg-[#161A22] border border-[#222733] rounded-lg hover:border-[#374151] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                New Room Instead
              </button>
            ) : (
              <span className="text-xs font-mono tabular-nums text-[#9CA3AF] whitespace-nowrap shrink-0">
                Up to 8 peers
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="flex-1 flex items-center justify-center px-6 py-10 lg:py-16">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          {/* Left Column: Primary Entry Form */}
          <section className="lg:col-span-6 bg-[#11141A] border border-[#222733] rounded-xl p-6 sm:p-8 flex flex-col justify-between">
            <div>
              {!isUrlInviteMode && (
                <div className="flex items-center gap-1 p-1 bg-[#090B0E] border border-[#222733] rounded-lg mb-6">
                  <button
                    type="button"
                    onClick={() => setMode('create')}
                    className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      mode === 'create'
                        ? 'bg-[#161A22] text-[#F3F4F6] border border-[#222733]'
                        : 'text-[#9CA3AF] hover:text-[#F3F4F6]'
                    }`}
                  >
                    Create Room
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('join-link')}
                    className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      mode === 'join-link'
                        ? 'bg-[#161A22] text-[#F3F4F6] border border-[#222733]'
                        : 'text-[#9CA3AF] hover:text-[#F3F4F6]'
                    }`}
                  >
                    Join with Invite Link
                  </button>
                </div>
              )}

              <p className="text-xs font-mono text-[#10B981] mb-2">
                {isUrlInviteMode
                  ? 'Invite Link Detected'
                  : mode === 'join-link'
                    ? 'Join Existing Session'
                    : 'Disposable Group Session'}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#F3F4F6] mb-3">
                {isJoinTab
                  ? 'Join Encrypted Room'
                  : 'Start an Ephemeral Chatroom'}
              </h1>
              <p className="text-sm text-[#9CA3AF] leading-relaxed mb-6">
                {isUrlInviteMode
                  ? `Room ${inviteParams.roomId.slice(0, 8)} is keyed directly from your URL fragment. Enter a temporary alias to establish a direct peer-to-peer connection.`
                  : mode === 'join-link'
                    ? 'Paste a CipherMesh invite link or #r=... fragment below. Keys stay locally in browser memory.'
                    : 'Create a private room with a single invite link. Everything lives strictly in open tab memory and vanishes the moment participants close their tabs.'}
              </p>

              {errorMessage && (
                <div
                  role="alert"
                  className="mb-5 p-3.5 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/30 text-sm text-[#FCA5A5]"
                >
                  {errorMessage}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-5">
                {!isUrlInviteMode && mode === 'join-link' && (
                  <div>
                    <label
                      htmlFor="invite-link-input"
                      className="block text-xs font-medium text-[#D1D5DB] mb-2"
                    >
                      Invite Link or Fragment
                    </label>
                    <div className="relative">
                      <Link2 className="w-4 h-4 text-[#6B7280] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="invite-link-input"
                        type="text"
                        autoFocus
                        value={pastedInvite}
                        onChange={(e) => setPastedInvite(e.target.value)}
                        placeholder="https://.../#r=...&k=..."
                        className="w-full h-11 pl-10 pr-3.5 rounded-lg bg-[#090B0E] border border-[#222733] font-mono text-xs text-[#F3F4F6] placeholder-[#6B7280] focus:outline-none focus:border-[#10B981] focus:ring-1 focus:ring-[#10B981] transition-colors"
                      />
                    </div>
                    {invalidPastedLink && (
                      <p className="mt-1.5 text-xs text-[#FCA5A5]">
                        Invalid invite format. Paste the full invite link containing #r=... and k=...
                      </p>
                    )}
                    {parsedPastedInvite && (
                      <p className="mt-1.5 text-xs text-[#10B981] font-mono">
                        Room #{parsedPastedInvite.roomId.slice(0, 6).toUpperCase()} detected
                        {parsedPastedInvite.requiresPassphrase ? ' · Passphrase required' : ''}
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="alias-input"
                    className="block text-xs font-medium text-[#D1D5DB] mb-2"
                  >
                    Temporary Display Alias
                  </label>
                  <input
                    id="alias-input"
                    type="text"
                    maxLength={24}
                    autoFocus={isUrlInviteMode || mode === 'create'}
                    value={alias}
                    onChange={(e) => setAlias(e.target.value)}
                    placeholder="e.g. Kestrel, Alice, Operator"
                    className="w-full h-11 px-3.5 rounded-lg bg-[#090B0E] border border-[#222733] text-sm text-[#F3F4F6] placeholder-[#6B7280] focus:outline-none focus:border-[#10B981] focus:ring-1 focus:ring-[#10B981] transition-colors"
                  />
                  <p className="mt-1.5 text-xs text-[#6B7280]">
                    Leave blank to join as Anonymous. Never saved to disk.
                  </p>
                </div>

                {!isJoinTab && (
                  <div className="pt-1">
                    <label className="flex items-start gap-3 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={usePassphrase}
                        onChange={(e) => setUsePassphrase(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-[#374151] bg-[#090B0E] accent-[#10B981] cursor-pointer"
                      />
                      <span>
                        <span className="block text-sm font-medium text-[#E5E7EB]">
                          Require shared room passphrase
                        </span>
                        <span className="block text-xs text-[#9CA3AF] mt-0.5">
                          Adds a second secret factor not stored inside the invite link.
                        </span>
                      </span>
                    </label>
                  </div>
                )}

                {needsPassphrase && (
                  <div>
                    <label
                      htmlFor="passphrase-input"
                      className="block text-xs font-medium text-[#D1D5DB] mb-2"
                    >
                      {isJoinTab ? 'Room Passphrase Required' : 'Shared Room Passphrase'}
                    </label>
                    <div className="relative">
                      <input
                        id="passphrase-input"
                        type={showPassphrase ? 'text' : 'password'}
                        required
                        value={passphrase}
                        onChange={(e) => setPassphrase(e.target.value)}
                        placeholder="Enter shared passphrase"
                        className="w-full h-11 pl-3.5 pr-11 rounded-lg bg-[#090B0E] border border-[#222733] text-sm text-[#F3F4F6] placeholder-[#6B7280] focus:outline-none focus:border-[#10B981] focus:ring-1 focus:ring-[#10B981] transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassphrase((v) => !v)}
                        aria-label={showPassphrase ? 'Hide passphrase' : 'Show passphrase'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-[#9CA3AF] hover:text-[#F3F4F6] transition-colors cursor-pointer"
                      >
                        {showPassphrase ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={!canSubmit}
                  className="w-full h-11 px-4 rounded-lg bg-[#10B981] text-[#052E16] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#34D399] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>
                    {isJoining
                      ? 'Deriving Keys & Connecting...'
                      : isJoinTab
                        ? 'Join Encrypted Room'
                        : 'Create Encrypted Room'}
                  </span>
                  {!isJoining && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>
            </div>

            <div className="mt-6 pt-5 border-t border-[#222733] flex items-center justify-between text-xs text-[#9CA3AF]">
              <span>PBKDF2-SHA-256 (250k rounds)</span>
              <span className="font-mono tabular-nums">No accounts · No logs</span>
            </div>
          </section>

          {/* Right Column: Security Guarantees */}
          <section className="lg:col-span-6 flex flex-col justify-between py-2">
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#F3F4F6]">
                  Cryptographic & Ephemeral Guarantees
                </h2>
                <p className="text-sm text-[#9CA3AF] mt-1">
                  Built for static GitHub Pages hosting with zero backend databases or message relays.
                </p>
              </div>

              <div className="divide-y divide-[#222733] border-y border-[#222733]">
                <div className="py-4 flex items-start gap-3.5">
                  <KeyRound className="w-5 h-5 text-[#10B981] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-medium text-[#F3F4F6]">
                      URL-Fragment Keying
                    </h3>
                    <p className="text-xs text-[#9CA3AF] leading-relaxed mt-1">
                      The 256-bit room secret stays strictly after the <code className="font-mono text-[#D1D5DB]">#</code> fragment. Browsers never transmit URL fragments in HTTP requests or referrer headers.
                    </p>
                  </div>
                </div>

                <div className="py-4 flex items-start gap-3.5">
                  <Lock className="w-5 h-5 text-[#10B981] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-medium text-[#F3F4F6]">
                      Double-Layer End-to-End Encryption
                    </h3>
                    <p className="text-xs text-[#9CA3AF] leading-relaxed mt-1">
                      Messages and chunked files are encrypted in-browser with AES-256-GCM, signed per tab with ephemeral ECDSA P-256 keys, and transported over WebRTC DTLS.
                    </p>
                  </div>
                </div>

                <div className="py-4 flex items-start gap-3.5">
                  <ShieldCheck className="w-5 h-5 text-[#10B981] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-medium text-[#F3F4F6]">
                      Out-of-Band Safety Fingerprints
                    </h3>
                    <p className="text-xs text-[#9CA3AF] leading-relaxed mt-1">
                      Compare 60-digit Safety Numbers or verification words with each peer to confirm direct key authenticity and rule out interception.
                    </p>
                  </div>
                </div>

                <div className="py-4 flex items-start gap-3.5">
                  <Trash2 className="w-5 h-5 text-[#10B981] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-medium text-[#F3F4F6]">
                      Volatile Memory Only & Instant Nuke
                    </h3>
                    <p className="text-xs text-[#9CA3AF] leading-relaxed mt-1">
                      Zero localStorage, sessionStorage, cookies, or IndexedDB. Closing every tab leaves no trace; triggering Nuke Room purges all open tabs simultaneously.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center gap-2.5 text-xs text-[#9CA3AF]">
              <Users className="w-4 h-4 text-[#6B7280] shrink-0" />
              <span>
                Public Nostr/STUN relays coordinate the initial WebRTC handshake using hashed topics and encrypted offers; once connected, chat flows peer-to-peer.
              </span>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
