import React from 'react';
import { Check, Copy, Lock, ShieldAlert, ShieldCheck, Users, X } from 'lucide-react';
import { MAX_ROOM_PARTICIPANTS } from '../network/p2pRoom';
import type { PeerRecord } from '../types/chat';

interface PeerSidebarProps {
  roomIdShort: string;
  inviteUrl: string;
  selfAlias: string;
  selfFingerprintHex: string;
  requiresPassphrase: boolean;
  peers: PeerRecord[];
  copiedInvite: boolean;
  onCopyInvite: () => void;
  onSelectPeer: (peer: PeerRecord) => void;
  onCloseMobile?: () => void;
}

export const PeerSidebar: React.FC<PeerSidebarProps> = ({
  roomIdShort,
  inviteUrl,
  selfAlias,
  selfFingerprintHex,
  requiresPassphrase,
  peers,
  copiedInvite,
  onCopyInvite,
  onSelectPeer,
  onCloseMobile,
}) => {
  const totalCount = 1 + peers.length;

  return (
    <div className="h-full flex flex-col bg-[#11141A] text-[#F3F4F6]">
      {/* Mobile Drawer Header */}
      {onCloseMobile && (
        <div className="h-14 px-4 border-b border-[#222733] flex items-center justify-between md:hidden">
          <span className="font-display text-sm font-semibold">Room & Peers</span>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close peers panel"
            className="p-2 text-[#9CA3AF] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Session Security Summary */}
      <div className="p-4 border-b border-[#222733] space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[#9CA3AF]">Active Room</span>
          <span className="text-xs font-mono tabular-nums text-[#D1D5DB]">
            #{roomIdShort}
          </span>
        </div>

        <input
          type="text"
          readOnly
          value={inviteUrl}
          aria-label="Shareable invite link"
          onFocus={(e) => e.currentTarget.select()}
          onClick={(e) => e.currentTarget.select()}
          className="w-full h-9 px-2.5 rounded-lg bg-[#090B0E] border border-[#222733] font-mono text-[11px] text-[#9CA3AF] focus:outline-none focus:border-[#10B981] focus:text-[#F3F4F6] truncate"
        />

        <button
          type="button"
          onClick={onCopyInvite}
          className="w-full h-10 px-3 rounded-lg bg-[#161A22] border border-[#222733] hover:border-[#10B981]/60 text-xs font-medium text-[#F3F4F6] flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          {copiedInvite ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#10B981]" />
              <span className="text-[#10B981]">Invite Link Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 text-[#9CA3AF]" />
              <span>Copy Invite Link</span>
            </>
          )}
        </button>

        <div className="flex items-center gap-1.5 text-xs text-[#9CA3AF]">
          <Lock className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
          <span className="truncate">
            {requiresPassphrase ? 'URL key + Passphrase' : 'URL-fragment key only'}
          </span>
        </div>
      </div>

      {/* Self Identity */}
      <div className="px-4 py-3 border-b border-[#222733]">
        <div className="text-xs text-[#9CA3AF] mb-1">You (this tab)</div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-[#F3F4F6] truncate">{selfAlias}</span>
          <span className="text-[11px] font-mono tabular-nums text-[#6B7280] shrink-0">
            {selfFingerprintHex || '...'}
          </span>
        </div>
      </div>

      {/* Connected Peers List */}
      <div className="flex-1 overflow-y-auto px-4 py-3">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-medium text-[#9CA3AF] flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" />
            <span>Participants</span>
          </span>
          <span className="text-xs font-mono tabular-nums text-[#9CA3AF]">
            {totalCount} / {MAX_ROOM_PARTICIPANTS}
          </span>
        </div>

        {peers.length === 0 ? (
          <div className="py-6 text-xs text-[#6B7280] leading-relaxed">
            Waiting for another participant to open your invite link. Messages start flowing once at least one peer connects.
          </div>
        ) : (
          <ul className="space-y-1.5">
            {peers.map((peer) => (
              <li key={peer.peerId}>
                <button
                  type="button"
                  onClick={() => onSelectPeer(peer)}
                  disabled={!peer.handshakeComplete}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#161A22]/60 hover:bg-[#161A22] border border-[#222733] text-left transition-colors disabled:opacity-60 cursor-pointer disabled:cursor-default"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-[#F3F4F6] truncate">
                      {peer.alias}
                    </span>
                    {peer.handshakeComplete ? (
                      peer.verified ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#10B981] shrink-0">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Verified</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#F59E0B] shrink-0">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Unverified</span>
                        </span>
                      )
                    ) : (
                      <span className="text-[11px] text-[#9CA3AF] shrink-0">
                        Handshaking...
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] text-[#6B7280]">
                    <span className="font-mono tabular-nums truncate">
                      {peer.fingerprint?.hexFingerprint ?? 'Deriving key...'}
                    </span>
                    {peer.isTyping && (
                      <span className="text-[#10B981] shrink-0 ml-2">typing...</span>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Zero Storage Notice */}
      <div className="p-4 border-t border-[#222733] text-xs text-[#6B7280] leading-relaxed">
        Zero disk persistence. Closing all tabs deletes every message, key, and file from existence.
      </div>
    </div>
  );
};
