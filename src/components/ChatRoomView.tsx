import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileText,
  Flame,
  LogOut,
  Paperclip,
  Send,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { formatBytes } from '../crypto/e2ee';
import { MAX_FILE_BYTES, MAX_ROOM_PARTICIPANTS } from '../network/p2pRoom';
import type {
  ChatMessage,
  DecryptedAttachment,
  IncomingTransferProgress,
  OutgoingTransferProgress,
  PeerRecord,
} from '../types/chat';
import { FingerprintModal } from './FingerprintModal';
import { NukeConfirmModal } from './NukeConfirmModal';
import { PeerSidebar } from './PeerSidebar';

interface ChatRoomViewProps {
  roomIdShort: string;
  inviteUrl: string;
  selfAlias: string;
  selfFingerprintHex: string;
  requiresPassphrase: boolean;
  peers: PeerRecord[];
  messages: ChatMessage[];
  incomingTransfers: IncomingTransferProgress[];
  outgoingTransfer: OutgoingTransferProgress | null;
  relayNotice: string | null;
  copiedInvite: boolean;
  onCopyInvite: () => void;
  onSendMessage: (text: string) => Promise<void>;
  onSendFile: (file: File) => Promise<void>;
  onTypingChange: (isTyping: boolean) => void;
  onTogglePeerVerified: (peerId: string) => void;
  onNukeRoom: () => Promise<void>;
  onLeaveRoom: () => void;
  onDismissNotice: () => void;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export const ChatRoomView: React.FC<ChatRoomViewProps> = ({
  roomIdShort,
  inviteUrl,
  selfAlias,
  selfFingerprintHex,
  requiresPassphrase,
  peers,
  messages,
  incomingTransfers,
  outgoingTransfer,
  relayNotice,
  copiedInvite,
  onCopyInvite,
  onSendMessage,
  onSendFile,
  onTypingChange,
  onTogglePeerVerified,
  onNukeRoom,
  onLeaveRoom,
  onDismissNotice,
}) => {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [nukeModalOpen, setNukeModalOpen] = useState(false);
  const [isNuking, setIsNuking] = useState(false);
  const [lightboxAttachment, setLightboxAttachment] = useState<DecryptedAttachment | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentRef = useRef<boolean>(false);

  const peerMap = useMemo(() => {
    const map = new Map<string, PeerRecord>();
    for (const peer of peers) {
      map.set(peer.peerId, peer);
    }
    return map;
  }, [peers]);

  const selectedPeer = selectedPeerId ? (peerMap.get(selectedPeerId) ?? null) : null;

  const typingPeers = useMemo(
    () => peers.filter((p) => p.isTyping).map((p) => p.alias),
    [peers],
  );

  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, incomingTransfers.length]);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
    };
  }, []);

  const handleDraftChange = (value: string) => {
    setDraft(value);
    const hasText = value.trim().length > 0;
    if (hasText && !lastTypingSentRef.current) {
      lastTypingSentRef.current = true;
      onTypingChange(true);
    }
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    if (hasText) {
      typingTimeoutRef.current = setTimeout(() => {
        if (lastTypingSentRef.current) {
          lastTypingSentRef.current = false;
          onTypingChange(false);
        }
      }, 2200);
    } else if (lastTypingSentRef.current) {
      lastTypingSentRef.current = false;
      onTypingChange(false);
    }
  };

  const handleSubmitText = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || sending) return;

    setSending(true);
    setDraft('');
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    lastTypingSentRef.current = false;
    onTypingChange(false);

    try {
      await onSendMessage(trimmed);
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmitText();
    }
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setFileError(null);
    const file = files[0];
    if (file.size > MAX_FILE_BYTES) {
      setFileError(
        `"${file.name}" is ${formatBytes(file.size)}. Maximum encrypted attachment size is 10 MB.`,
      );
      return;
    }
    try {
      await onSendFile(file);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Failed to encrypt and send file.');
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    void handleFilesSelected(e.dataTransfer.files);
  };

  const handleConfirmNuke = async () => {
    setIsNuking(true);
    try {
      await onNukeRoom();
    } finally {
      setIsNuking(false);
      setNukeModalOpen(false);
    }
  };

  return (
    <div className="h-dvh flex flex-col bg-[#090B0E] text-[#F3F4F6] overflow-hidden">
      {/* Single-row 3-Zone Top Bar */}
      <header className="h-14 shrink-0 border-b border-[#222733] bg-[#11141A] px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Open participants panel"
            className="md:hidden h-9 px-2.5 rounded-lg bg-[#161A22] border border-[#222733] text-xs font-mono tabular-nums text-[#D1D5DB] flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Users className="w-3.5 h-3.5 text-[#10B981]" />
            <span>{1 + peers.length}</span>
          </button>
          <span className="font-display text-base sm:text-lg font-semibold tracking-tight text-[#F3F4F6] whitespace-nowrap shrink-0">
            CipherMesh
          </span>
        </div>

        <div className="hidden lg:flex items-center gap-2.5 text-xs text-[#9CA3AF] truncate">
          <span className="font-mono tabular-nums text-[#D1D5DB]">Room #{roomIdShort}</span>
          <span aria-hidden="true" className="text-[#374151]">·</span>
          <span className="tabular-nums">
            {1 + peers.length} of {MAX_ROOM_PARTICIPANTS} participants
          </span>
          <span aria-hidden="true" className="text-[#374151]">·</span>
          <span>AES-256-GCM + ECDSA</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onCopyInvite}
            className="h-9 px-3 sm:px-3.5 rounded-lg bg-[#161A22] border border-[#222733] hover:border-[#10B981]/60 text-xs font-medium text-[#F3F4F6] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {copiedInvite ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#10B981]" />
                <span className="text-[#10B981]">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-[#9CA3AF]" />
                <span className="hidden sm:inline">Copy Invite Link</span>
                <span className="sm:hidden">Invite</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setNukeModalOpen(true)}
            className="h-9 px-3 sm:px-3.5 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 hover:bg-[#EF4444] hover:text-white text-xs font-semibold text-[#FCA5A5] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Flame className="w-3.5 h-3.5" />
            <span>Nuke Room</span>
          </button>

          <button
            type="button"
            onClick={onLeaveRoom}
            title="Leave room and wipe local tab memory"
            aria-label="Leave room"
            className="h-9 w-9 rounded-lg bg-[#161A22] border border-[#222733] hover:border-[#374151] text-[#9CA3AF] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main 2-Column Workspace */}
      <div className="flex-1 min-h-0 flex">
        {/* Desktop Sidebar */}
        <aside className="hidden md:block w-[280px] shrink-0 border-r border-[#222733]">
          <PeerSidebar
            roomIdShort={roomIdShort}
            inviteUrl={inviteUrl}
            selfAlias={selfAlias}
            selfFingerprintHex={selfFingerprintHex}
            requiresPassphrase={requiresPassphrase}
            peers={peers}
            copiedInvite={copiedInvite}
            onCopyInvite={onCopyInvite}
            onSelectPeer={(peer) => setSelectedPeerId(peer.peerId)}
          />
        </aside>

        {/* Mobile Drawer */}
        {mobileDrawerOpen && (
          <div className="fixed inset-0 z-40 md:hidden flex">
            <div
              className="fixed inset-0 bg-black/70"
              onClick={() => setMobileDrawerOpen(false)}
            />
            <div className="relative w-72 max-w-[85vw] h-full border-r border-[#222733] z-10">
              <PeerSidebar
                roomIdShort={roomIdShort}
                inviteUrl={inviteUrl}
                selfAlias={selfAlias}
                selfFingerprintHex={selfFingerprintHex}
                requiresPassphrase={requiresPassphrase}
                peers={peers}
                copiedInvite={copiedInvite}
                onCopyInvite={onCopyInvite}
                onSelectPeer={(peer) => {
                  setMobileDrawerOpen(false);
                  setSelectedPeerId(peer.peerId);
                }}
                onCloseMobile={() => setMobileDrawerOpen(false)}
              />
            </div>
          </div>
        )}

        {/* Chat Stream + Composer Column */}
        <main
          className="flex-1 min-w-0 flex flex-col relative"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) {
              setIsDragging(false);
            }
          }}
          onDrop={handleDrop}
        >
          {/* Relay or File Error Notices */}
          {(relayNotice || fileError) && (
            <div className="shrink-0 px-4 sm:px-6 py-2.5 bg-[#F59E0B]/10 border-b border-[#F59E0B]/30 flex items-center justify-between gap-3 text-xs text-[#FCD34D]">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{fileError ?? relayNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFileError(null);
                  onDismissNotice();
                }}
                aria-label="Dismiss notice"
                className="p-1 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Drag-and-Drop Overlay */}
          {isDragging && (
            <div className="absolute inset-0 z-30 bg-[#090B0E]/90 border-2 border-dashed border-[#10B981] m-3 rounded-xl flex items-center justify-center pointer-events-none">
              <div className="text-center space-y-1.5">
                <Paperclip className="w-7 h-7 text-[#10B981] mx-auto" />
                <p className="font-display text-base font-semibold text-[#F3F4F6]">
                  Drop to encrypt and send
                </p>
                <p className="text-xs text-[#9CA3AF]">
                  Files up to 10 MB are chunked and encrypted with AES-256-GCM
                </p>
              </div>
            </div>
          )}

          {/* Message Stream */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
            <div className="max-w-3xl mx-auto space-y-5">
              {/* Empty / Waiting State */}
              {messages.length === 0 && peers.length === 0 && (
                <div className="my-10 p-6 rounded-xl bg-[#11141A] border border-[#222733] space-y-4">
                  <div className="space-y-1.5">
                    <h2 className="font-display text-lg font-semibold text-[#F3F4F6]">
                      Encrypted Room Ready
                    </h2>
                    <p className="text-sm text-[#9CA3AF] leading-relaxed">
                      Share your invite link with up to 7 other people. No message history is buffered on any server—new messages appear live once peers connect.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <input
                      type="text"
                      readOnly
                      value={inviteUrl}
                      aria-label="Room invite link"
                      onFocus={(e) => e.currentTarget.select()}
                      onClick={(e) => e.currentTarget.select()}
                      className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-[#090B0E] border border-[#222733] font-mono text-xs text-[#D1D5DB] focus:outline-none focus:border-[#10B981] truncate"
                    />
                    <button
                      type="button"
                      onClick={onCopyInvite}
                      className="h-10 px-4 rounded-lg bg-[#10B981] text-[#052E16] text-xs font-semibold flex items-center justify-center gap-2 hover:bg-[#34D399] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedInvite ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      <span>{copiedInvite ? 'Invite Link Copied' : 'Copy Invite Link'}</span>
                    </button>
                  </div>
                  <p className="text-xs text-[#6B7280]">
                    Key stays strictly in URL <code className="font-mono text-[#9CA3AF]">#fragment</code>
                  </p>
                </div>
              )}

              {/* Messages */}
              {messages.map((msg) => {
                if (msg.kind === 'system') {
                  return (
                    <div
                      key={msg.id}
                      className="flex items-center gap-3 py-1 text-xs text-[#9CA3AF]"
                    >
                      <div className="flex-1 h-px bg-[#222733]" />
                      <span className="font-mono tabular-nums text-[11px] text-[#6B7280]">
                        {formatTime(msg.timestamp)}
                      </span>
                      <span
                        className={
                          msg.systemTone === 'security'
                            ? 'text-[#10B981]'
                            : msg.systemTone === 'warning'
                              ? 'text-[#F59E0B]'
                              : 'text-[#9CA3AF]'
                        }
                      >
                        {msg.text}
                      </span>
                      <div className="flex-1 h-px bg-[#222733]" />
                    </div>
                  );
                }

                const livePeer = !msg.isSelf ? peerMap.get(msg.senderPeerId) : null;
                const isVerified = msg.isSelf ? true : (livePeer?.verified ?? msg.senderVerified);

                return (
                  <article
                    key={msg.id}
                    className={`flex flex-col ${msg.isSelf ? 'items-end' : 'items-start'}`}
                  >
                    {/* Unboxed Metadata Header */}
                    <div className="flex items-center gap-2 mb-1.5 text-xs">
                      <span className="font-medium text-[#E5E7EB]">
                        {msg.isSelf ? `${msg.senderAlias} (You)` : msg.senderAlias}
                      </span>
                      {!msg.isSelf && (
                        <>
                          <span aria-hidden="true" className="text-[#374151]">·</span>
                          {isVerified ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[#10B981]">
                              <ShieldCheck className="w-3 h-3" />
                              <span>Verified</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                if (livePeer) setSelectedPeerId(livePeer.peerId);
                              }}
                              className="inline-flex items-center gap-1 text-[11px] text-[#F59E0B] hover:underline cursor-pointer"
                            >
                              <ShieldAlert className="w-3 h-3" />
                              <span>Unverified</span>
                            </button>
                          )}
                        </>
                      )}
                      <span aria-hidden="true" className="text-[#374151]">·</span>
                      <span className="font-mono tabular-nums text-[11px] text-[#6B7280]">
                        {formatTime(msg.timestamp)}
                      </span>
                    </div>

                    {/* Message Bubble Surface */}
                    <div
                      className={`max-w-[85%] sm:max-w-[75%] rounded-xl px-4 py-3 border text-sm leading-relaxed ${
                        msg.isSelf
                          ? 'bg-[#10B981]/10 border-[#10B981]/30 text-[#ECFDF5]'
                          : 'bg-[#161A22] border-[#222733] text-[#F3F4F6]'
                      }`}
                    >
                      {msg.kind === 'chat' && (
                        <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                      )}

                      {msg.kind === 'file' && msg.attachment && (
                        <div className="space-y-2.5">
                          {msg.attachment.isSafeRasterImage && (
                            <button
                              type="button"
                              onClick={() => setLightboxAttachment(msg.attachment ?? null)}
                              className="block rounded-lg overflow-hidden border border-[#222733] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                            >
                              <img
                                src={msg.attachment.blobUrl}
                                alt={msg.attachment.fileName}
                                referrerPolicy="no-referrer"
                                className="max-h-72 w-auto object-contain bg-[#090B0E]"
                              />
                            </button>
                          )}

                          <div className="flex items-center justify-between gap-4 pt-0.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <FileText className="w-4 h-4 text-[#10B981] shrink-0" />
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-[#F3F4F6] truncate">
                                  {msg.attachment.fileName}
                                </div>
                                <div className="text-[11px] font-mono tabular-nums text-[#9CA3AF]">
                                  {formatBytes(msg.attachment.byteSize)} · SHA256{' '}
                                  {msg.attachment.sha256Hex.slice(0, 8)}
                                </div>
                              </div>
                            </div>

                            <a
                              href={msg.attachment.blobUrl}
                              download={msg.attachment.fileName}
                              className="h-8 px-2.5 rounded-md bg-[#090B0E] border border-[#222733] hover:border-[#10B981] text-xs font-medium text-[#D1D5DB] hover:text-white flex items-center gap-1.5 shrink-0 transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Save</span>
                            </a>
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}

              {/* Active File Transfer Progress */}
              {outgoingTransfer && (
                <div className="p-3 rounded-lg bg-[#161A22] border border-[#222733] text-xs space-y-1.5">
                  <div className="flex items-center justify-between text-[#D1D5DB]">
                    <span>Encrypting & sending {outgoingTransfer.fileName}</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(
                        (outgoingTransfer.sentChunks / outgoingTransfer.totalChunks) * 100,
                      )}
                      %
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#090B0E] overflow-hidden">
                    <div
                      className="h-full bg-[#10B981] transition-all"
                      style={{
                        width: `${Math.round(
                          (outgoingTransfer.sentChunks / outgoingTransfer.totalChunks) * 100,
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {incomingTransfers.map((tr) => (
                <div
                  key={tr.fileId}
                  className="p-3 rounded-lg bg-[#161A22] border border-[#222733] text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[#D1D5DB]">
                    <span>
                      Receiving encrypted file {tr.fileName} from {tr.senderAlias}
                    </span>
                    <span className="font-mono tabular-nums">
                      {Math.round((tr.receivedChunks / tr.totalChunks) * 100)}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#090B0E] overflow-hidden">
                    <div
                      className="h-full bg-[#10B981] transition-all"
                      style={{
                        width: `${Math.round((tr.receivedChunks / tr.totalChunks) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              ))}

              <div ref={streamEndRef} />
            </div>
          </div>

          {/* Typing Indicator */}
          <div className="h-6 px-4 sm:px-6 flex items-center max-w-3xl w-full mx-auto text-xs text-[#9CA3AF]">
            {typingPeers.length > 0 && (
              <span>
                {typingPeers.join(', ')} {typingPeers.length === 1 ? 'is' : 'are'} typing...
              </span>
            )}
          </div>

          {/* Composer */}
          <footer className="shrink-0 border-t border-[#222733] bg-[#11141A] px-4 sm:px-6 py-3">
            <form
              onSubmit={handleSubmitText}
              className="max-w-3xl mx-auto flex items-end gap-2.5"
            >
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  void handleFilesSelected(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={Boolean(outgoingTransfer) || peers.length === 0}
                title={
                  peers.length === 0
                    ? 'Wait for a peer to connect before sending files'
                    : 'Attach encrypted image or file (up to 10 MB)'
                }
                aria-label="Attach encrypted file"
                className="h-11 w-11 shrink-0 rounded-lg bg-[#161A22] border border-[#222733] hover:border-[#374151] text-[#9CA3AF] hover:text-white disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
              >
                <Paperclip className="w-4 h-4" />
              </button>

              <textarea
                rows={1}
                value={draft}
                onChange={(e) => handleDraftChange(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  peers.length === 0
                    ? 'Share invite link first, or draft a message...'
                    : 'Write an end-to-end encrypted message...'
                }
                className="flex-1 min-h-[44px] max-h-36 px-3.5 py-2.5 rounded-lg bg-[#090B0E] border border-[#222733] text-sm text-[#F3F4F6] placeholder-[#6B7280] resize-none focus:outline-none focus:border-[#10B981] focus:ring-1 focus:ring-[#10B981]"
              />

              <button
                type="submit"
                disabled={!draft.trim() || sending || peers.length === 0}
                title={
                  peers.length === 0
                    ? 'Wait for at least one peer to connect'
                    : 'Send encrypted message'
                }
                aria-label="Send message"
                className="h-11 px-4 shrink-0 rounded-lg bg-[#10B981] text-[#052E16] font-semibold text-sm hover:bg-[#34D399] disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </footer>
        </main>
      </div>

      {/* Modals */}
      {selectedPeer && (
        <FingerprintModal
          peer={selectedPeer}
          selfAlias={selfAlias}
          onToggleVerified={onTogglePeerVerified}
          onClose={() => setSelectedPeerId(null)}
        />
      )}

      {nukeModalOpen && (
        <NukeConfirmModal
          peerCount={peers.length}
          isNuking={isNuking}
          onConfirm={() => void handleConfirmNuke()}
          onCancel={() => setNukeModalOpen(false)}
        />
      )}

      {lightboxAttachment && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90"
          onClick={() => setLightboxAttachment(null)}
        >
          <div
            className="max-w-4xl max-h-[90vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxAttachment.blobUrl}
              alt={lightboxAttachment.fileName}
              referrerPolicy="no-referrer"
              className="max-h-[80vh] max-w-full rounded-lg border border-[#222733] object-contain"
            />
            <div className="flex items-center gap-4 text-xs text-[#D1D5DB]">
              <span className="font-mono">{lightboxAttachment.fileName}</span>
              <a
                href={lightboxAttachment.blobUrl}
                download={lightboxAttachment.fileName}
                className="px-3 py-1.5 rounded-md bg-[#10B981] text-[#052E16] font-semibold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </a>
              <button
                type="button"
                onClick={() => setLightboxAttachment(null)}
                className="px-3 py-1.5 rounded-md bg-[#161A22] border border-[#222733] text-[#F3F4F6] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
