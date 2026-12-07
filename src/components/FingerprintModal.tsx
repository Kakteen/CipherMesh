import React from 'react';
import { ShieldAlert, ShieldCheck, X } from 'lucide-react';
import type { PeerRecord } from '../types/chat';

interface FingerprintModalProps {
  peer: PeerRecord;
  selfAlias: string;
  onToggleVerified: (peerId: string) => void;
  onClose: () => void;
}

export const FingerprintModal: React.FC<FingerprintModalProps> = ({
  peer,
  selfAlias,
  onToggleVerified,
  onClose,
}) => {
  const fp = peer.fingerprint;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fp-modal-title"
    >
      <div className="w-full max-w-md bg-[#11141A] border border-[#222733] rounded-xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="fp-modal-title" className="font-display text-lg font-semibold text-[#F3F4F6]">
              Safety Fingerprint Verification
            </h2>
            <p className="text-xs text-[#9CA3AF] mt-1">
              Between {selfAlias} and {peer.alias}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close verification modal"
            className="p-2 text-[#9CA3AF] hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[#9CA3AF] leading-relaxed">
          Compare these numbers with {peer.alias} over a trusted channel (voice call or in person). If they match identically, no third party is intercepting or substituting keys.
        </p>

        {fp ? (
          <div className="space-y-4">
            {/* 60-digit Safety Number Grid */}
            <div className="p-4 rounded-lg bg-[#090B0E] border border-[#222733]">
              <div className="text-[11px] font-medium text-[#9CA3AF] mb-2.5">
                60-Digit Safety Number
              </div>
              <div className="grid grid-cols-4 gap-x-3 gap-y-2 font-mono text-sm tabular-nums text-[#F3F4F6]">
                {fp.safetyNumberGroups.map((group, idx) => (
                  <span key={`${group}-${idx}`} className="tracking-wider">
                    {group}
                  </span>
                ))}
              </div>
            </div>

            {/* Word & Hex Digest */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 rounded-lg bg-[#090B0E] border border-[#222733]">
                <div className="text-[11px] text-[#9CA3AF] mb-1">Hex Digest</div>
                <div className="font-mono text-xs tabular-nums text-[#D1D5DB]">
                  {fp.hexFingerprint}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#090B0E] border border-[#222733]">
                <div className="text-[11px] text-[#9CA3AF] mb-1">Verification Words</div>
                <div className="font-mono text-xs text-[#D1D5DB]">
                  {fp.wordFingerprint.join(' · ')}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-lg bg-[#090B0E] border border-[#222733] text-xs text-[#9CA3AF]">
            Completing key exchange with peer...
          </div>
        )}

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#222733]">
          <div className="flex items-center gap-1.5 text-xs">
            {peer.verified ? (
              <span className="inline-flex items-center gap-1.5 text-[#10B981] font-medium">
                <ShieldCheck className="w-4 h-4" />
                <span>Verified in this tab</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[#F59E0B] font-medium">
                <ShieldAlert className="w-4 h-4" />
                <span>Not yet verified</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-[#D1D5DB] hover:text-white rounded-lg cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => onToggleVerified(peer.peerId)}
              disabled={!fp}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                peer.verified
                  ? 'bg-[#161A22] border border-[#222733] text-[#F3F4F6] hover:border-[#374151]'
                  : 'bg-[#10B981] text-[#052E16] hover:bg-[#34D399]'
              }`}
            >
              {peer.verified ? 'Clear Verification' : 'Mark Peer Verified'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
