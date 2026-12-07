import { useCallback, useEffect, useRef, useState } from 'react';
import { Flame, RotateCcw, ShieldCheck } from 'lucide-react';
import { ChatRoomView } from './components/ChatRoomView';
import { LobbyView } from './components/LobbyView';
import {
  buildInviteUrl,
  clearUrlFragment,
  copyTextWithFallback,
  createInviteParams,
  parseInviteFromHash,
  sanitizeAlias,
  setUrlFragment,
} from './crypto/e2ee';
import { EncryptedRoomController } from './network/p2pRoom';
import type {
  ChatMessage,
  IncomingTransferProgress,
  InviteParams,
  OutgoingTransferProgress,
  PeerRecord,
  SessionLifecycle,
} from './types/chat';

export default function App() {
  const [lifecycle, setLifecycle] = useState<SessionLifecycle>('lobby');
  const [inviteParams, setInviteParams] = useState<InviteParams | null>(() =>
    parseInviteFromHash(window.location.hash),
  );
  const [activeInvite, setActiveInvite] = useState<InviteParams | null>(null);
  const [selfAlias, setSelfAlias] = useState('Anonymous');
  const [selfFingerprintHex, setSelfFingerprintHex] = useState('');
  const [peers, setPeers] = useState<PeerRecord[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [incomingTransfers, setIncomingTransfers] = useState<IncomingTransferProgress[]>([]);
  const [outgoingTransfer, setOutgoingTransfer] = useState<OutgoingTransferProgress | null>(null);
  const [relayNotice, setRelayNotice] = useState<string | null>(null);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [nukedByAlias, setNukedByAlias] = useState<string | null>(null);

  const controllerRef = useRef<EncryptedRoomController | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const wipeVolatileState = useCallback(() => {
    setPeers([]);
    setMessages([]);
    setIncomingTransfers([]);
    setOutgoingTransfer(null);
    setRelayNotice(null);
    setSelfFingerprintHex('');
    setActiveInvite(null);
    setCopiedInvite(false);
  }, []);

  const teardownController = useCallback(async () => {
    const existing = controllerRef.current;
    controllerRef.current = null;
    if (existing) {
      await existing.destroy();
    }
    wipeVolatileState();
  }, [wipeVolatileState]);

  // Listen for URL hash changes across states so pasting a new invite link works cleanly
  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseInviteFromHash(window.location.hash);
      if (parsed) {
        if (parsed.roomId !== activeInvite?.roomId) {
          void teardownController();
          setInviteParams(parsed);
          setLobbyError(null);
          setNukedByAlias(null);
          setLifecycle('lobby');
        }
      } else if (lifecycle === 'lobby') {
        setInviteParams(null);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [activeInvite?.roomId, lifecycle, teardownController]);

  // Guarantee immediate cleanup on tab close / navigation away
  useEffect(() => {
    const handleUnload = () => {
      const existing = controllerRef.current;
      controllerRef.current = null;
      if (existing) {
        void existing.destroy();
      }
    };
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      handleUnload();
    };
  }, []);

  const connectToRoom = useCallback(
    async (params: InviteParams, rawAlias: string, passphrase: string) => {
      await teardownController();
      setLobbyError(null);
      setNukedByAlias(null);
      setLifecycle('joining');

      const cleanAlias = sanitizeAlias(rawAlias);
      setSelfAlias(cleanAlias);
      setActiveInvite(params);
      setUrlFragment(params);

      const controller = new EncryptedRoomController({
        onPeersChange: (nextPeers) => setPeers(nextPeers),
        onMessage: (msg) => setMessages((prev) => [...prev, msg]),
        onIncomingProgress: (list) => setIncomingTransfers(list),
        onOutgoingProgress: (tr) => setOutgoingTransfer(tr),
        onRelayNotice: (notice) => setRelayNotice(notice),
        onSelfReady: (_peerId, hex) => setSelfFingerprintHex(hex),
        onNuked: (nukerAlias) => {
          controllerRef.current = null;
          clearUrlFragment();
          setInviteParams(null);
          wipeVolatileState();
          setNukedByAlias(nukerAlias);
          setLifecycle('nuked');
        },
      });

      controllerRef.current = controller;

      try {
        await controller.connect({
          roomId: params.roomId,
          urlSecret: params.urlSecret,
          passphrase,
          alias: cleanAlias,
        });
        if (controllerRef.current === controller) {
          setLifecycle('active');
        }
      } catch (err) {
        await controller.destroy();
        if (controllerRef.current === controller) {
          controllerRef.current = null;
        }
        wipeVolatileState();
        setLobbyError(
          err instanceof Error
            ? err.message
            : 'Unable to initialize cryptographic room session.',
        );
        setLifecycle('lobby');
      }
    },
    [teardownController, wipeVolatileState],
  );

  const handleCreateRoom = (alias: string, passphrase: string) => {
    const params = createInviteParams(Boolean(passphrase.trim()));
    void connectToRoom(params, alias, passphrase);
  };

  const handleJoinInvite = (
    alias: string,
    passphrase: string,
    overrideParams?: InviteParams,
  ) => {
    const target = overrideParams ?? inviteParams;
    if (!target) return;
    void connectToRoom(target, alias, passphrase);
  };

  const handleResetInvite = () => {
    clearUrlFragment();
    setInviteParams(null);
    setLobbyError(null);
  };

  const handleCopyInvite = async () => {
    if (!activeInvite) return;
    const url = buildInviteUrl(activeInvite);
    const ok = await copyTextWithFallback(url);
    if (ok) {
      setCopiedInvite(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedInvite(false), 2400);
    } else {
      setRelayNotice(
        'Clipboard access was blocked by the browser. Select and copy the invite link directly from the sidebar box.',
      );
    }
  };

  const handleLeaveRoom = () => {
    void teardownController();
    clearUrlFragment();
    setInviteParams(null);
    setLifecycle('lobby');
  };

  const handleNukeRoom = async () => {
    const existing = controllerRef.current;
    if (existing) {
      await existing.nukeRoomForAll();
    } else {
      clearUrlFragment();
      setInviteParams(null);
      wipeVolatileState();
      setLifecycle('nuked');
    }
  };

  if (lifecycle === 'nuked') {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#090B0E] text-[#F3F4F6] px-6">
        <div className="max-w-md w-full bg-[#11141A] border border-[#222733] rounded-xl p-8 text-center space-y-6">
          <div className="w-12 h-12 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/30 text-[#EF4444] flex items-center justify-center mx-auto">
            <Flame className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-semibold text-[#F3F4F6]">
              Session Destroyed
            </h1>
            <p className="text-sm text-[#9CA3AF] leading-relaxed">
              {nukedByAlias
                ? `${nukedByAlias} triggered an emergency room wipe. All messages, decrypted files, ephemeral keys, and the URL invite key have been purged from memory.`
                : 'All messages, decrypted files, ephemeral keys, and the URL invite key have been purged from memory.'}
            </p>
          </div>
          <div className="py-3 px-4 rounded-lg bg-[#090B0E] border border-[#222733] flex items-center justify-center gap-2 text-xs text-[#10B981]">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Zero storage artifacts remain on this device</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setNukedByAlias(null);
              setLifecycle('lobby');
            }}
            className="w-full h-11 px-4 rounded-lg bg-[#10B981] text-[#052E16] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#34D399] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Start a Fresh Room</span>
          </button>
        </div>
      </div>
    );
  }

  if (lifecycle === 'active' && activeInvite) {
    const inviteUrl = buildInviteUrl(activeInvite);
    return (
      <ChatRoomView
        roomIdShort={activeInvite.roomId.slice(0, 6).toUpperCase()}
        inviteUrl={inviteUrl}
        selfAlias={selfAlias}
        selfFingerprintHex={selfFingerprintHex}
        requiresPassphrase={activeInvite.requiresPassphrase}
        peers={peers}
        messages={messages}
        incomingTransfers={incomingTransfers}
        outgoingTransfer={outgoingTransfer}
        relayNotice={relayNotice}
        copiedInvite={copiedInvite}
        onCopyInvite={() => void handleCopyInvite()}
        onSendMessage={async (text) => {
          await controllerRef.current?.sendTextMessage(text);
        }}
        onSendFile={async (file) => {
          await controllerRef.current?.sendFile(file);
        }}
        onTypingChange={(isTyping) => {
          void controllerRef.current?.sendTyping(isTyping);
        }}
        onTogglePeerVerified={(peerId) => {
          controllerRef.current?.togglePeerVerified(peerId);
        }}
        onNukeRoom={handleNukeRoom}
        onLeaveRoom={handleLeaveRoom}
        onDismissNotice={() => setRelayNotice(null)}
      />
    );
  }

  return (
    <LobbyView
      inviteParams={inviteParams}
      isJoining={lifecycle === 'joining'}
      errorMessage={lobbyError}
      onCreateRoom={handleCreateRoom}
      onJoinInvite={handleJoinInvite}
      onResetInvite={handleResetInvite}
    />
  );
}
