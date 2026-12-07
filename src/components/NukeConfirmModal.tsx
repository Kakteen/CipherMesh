import React from 'react';
import { Flame, X } from 'lucide-react';

interface NukeConfirmModalProps {
  peerCount: number;
  isNuking: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const NukeConfirmModal: React.FC<NukeConfirmModalProps> = ({
  peerCount,
  isNuking,
  onConfirm,
  onCancel,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nuke-modal-title"
    >
      <div className="w-full max-w-md bg-[#11141A] border border-[#EF4444]/40 rounded-xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5 text-[#EF4444]">
            <Flame className="w-5 h-5 shrink-0" />
            <h2 id="nuke-modal-title" className="font-display text-lg font-semibold text-[#F3F4F6]">
              Nuke Room for Everyone?
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isNuking}
            aria-label="Cancel nuke"
            className="p-2 text-[#9CA3AF] hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-[#D1D5DB] leading-relaxed">
          This immediately broadcasts an authenticated wipe command to all {peerCount} connected {peerCount === 1 ? 'participant' : 'participants'}, erases every message and file from memory, disconnects WebRTC channels, and removes the invite key from the URL bar.
        </p>

        <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#222733]">
          <button
            type="button"
            onClick={onCancel}
            disabled={isNuking}
            className="px-4 py-2 text-xs font-medium text-[#D1D5DB] bg-[#161A22] border border-[#222733] rounded-lg hover:text-white transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isNuking}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#EF4444] hover:bg-[#DC2626] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            {isNuking ? 'Wiping All Tabs...' : 'Destroy Room Now'}
          </button>
        </div>
      </div>
    </div>
  );
};
