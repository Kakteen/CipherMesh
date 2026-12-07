import { joinRoom, type Room } from 'trystero';
import {
  computeSafetyFingerprint,
  createEphemeralIdentity,
  decryptAesGcm,
  decodeJson,
  deriveRoomKeys,
  encodeJson,
  encryptAesGcm,
  fromBase64Url,
  importPeerPublicKey,
  isSafeRasterImageMime,
  randomId,
  sanitizeAlias,
  sanitizeFileName,
  sha256Hex,
  signPayload,
  toBase64Url,
  verifySignature,
  type EphemeralIdentity,
} from '../crypto/e2ee';
import type {
  ChatMessage,
  EncryptedWireEnvelope,
  IncomingTransferProgress,
  OutgoingTransferProgress,
  PeerRecord,
} from '../types/chat';

export const MAX_ROOM_PARTICIPANTS = 8;
export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB hard cap
const FILE_CHUNK_BYTES = 24 * 1024; // 24 KB raw per encrypted chunk
const MAX_CLOCK_SKEW_MS = 15 * 60 * 1000;
const APP_ID = 'ciphermesh.e2ee.v1';

// Deterministic set of verified, responsive public Nostr relays so all peers share identical signaling relays
const VERIFIED_NOSTR_RELAYS = [
  'wss://relay.primal.net',
  'wss://relay.snort.social',
  'wss://nos.lol',
  'wss://bucket.coracle.social',
  'wss://relay.angor.io',
  'wss://yabu.me',
  'wss://relay.notoshi.win',
];

interface HelloPayload {
  alias: string;
  publicKeySpkiB64: string;
  nonce: string;
  sig: string;
}

interface ChatPayload {
  text: string;
  sig: string;
}

interface FileMetaPayload {
  fileId: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  totalChunks: number;
  sha256Hex: string;
  sig: string;
}

interface FileChunkPayload {
  fileId: string;
  index: number;
  dataB64: string;
  sig: string;
}

interface TypingPayload {
  isTyping: boolean;
  sig: string;
}

interface NukePayload {
  reason: string;
  sig: string;
}

interface PendingFileAssembly {
  fileId: string;
  senderPeerId: string;
  senderAlias: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  totalChunks: number;
  expectedSha256Hex: string;
  chunks: Array<Uint8Array | null>;
  receivedCount: number;
  timestamp: number;
}

export interface RoomControllerCallbacks {
  onPeersChange: (peers: PeerRecord[]) => void;
  onMessage: (message: ChatMessage) => void;
  onIncomingProgress: (transfers: IncomingTransferProgress[]) => void;
  onOutgoingProgress: (transfer: OutgoingTransferProgress | null) => void;
  onRelayNotice: (notice: string | null) => void;
  onNuked: (nukedByAlias: string | null) => void;
  onSelfReady: (selfPeerId: string, selfFingerprintHex: string) => void;
}

export class EncryptedRoomController {
  private room: Room | null = null;
  private roomAesKey: CryptoKey | null = null;
  private identity: EphemeralIdentity | null = null;
  private roomId = '';
  private selfPeerId = '';
  private selfPeerIdReady: Promise<string> | null = null;
  private selfAlias = 'Anonymous';
  private destroyed = false;

  private peers = new Map<string, PeerRecord>();
  private seenEnvelopeIds = new Set<string>();
  private incomingFiles = new Map<string, PendingFileAssembly>();
  private createdBlobUrls = new Set<string>();
  private typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private helloRetryTimers = new Map<string, ReturnType<typeof setTimeout>>();

  private sendEnvelopeAction:
    | ((data: EncryptedWireEnvelope, targetPeerId?: string) => Promise<void>)
    | null = null;

  constructor(private readonly callbacks: RoomControllerCallbacks) {}

  async connect(options: {
    roomId: string;
    urlSecret: string;
    passphrase: string;
    alias: string;
  }): Promise<void> {
    this.roomId = options.roomId;
    this.selfAlias = sanitizeAlias(options.alias);

    const [derived, identity] = await Promise.all([
      deriveRoomKeys(options.roomId, options.urlSecret, options.passphrase),
      createEphemeralIdentity(),
    ]);

    if (this.destroyed) return;

    this.roomAesKey = derived.roomAesKey;
    this.identity = identity;

    const room = joinRoom(
      {
        appId: APP_ID,
        identity: 'none', // Strictly ephemeral per-tab identity; zero browser storage
        maxUsers: MAX_ROOM_PARTICIPANTS,
        password: derived.signalingPassword,
        maxReceiveBytes: 12 * 1024 * 1024,
        relayConfig: {
          urls: VERIFIED_NOSTR_RELAYS,
          redundancy: VERIFIED_NOSTR_RELAYS.length,
          warnOnRelayFailure: false,
        },
        rtcConfig: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:stun2.l.google.com:19302' },
            { urls: 'stun:stun.cloudflare.com:3478' },
          ],
        },
      },
      derived.signalingRoomTopic,
    );

    this.room = room;
    const wire = room.makeAction<EncryptedWireEnvelope>('cm-wire-v1');

    this.sendEnvelopeAction = async (envelope, targetPeerId) => {
      if (this.destroyed || !this.room) return;
      await wire.send(envelope, targetPeerId ? { target: targetPeerId } : undefined);
    };

    const selfInfoPromise = room.getSelf();
    this.selfPeerIdReady = selfInfoPromise.then((info) => {
      this.selfPeerId = info.peerId;
      return info.peerId;
    });

    // Register listeners synchronously before awaiting room.getSelf() so zero early messages/joins are missed
    wire.onMessage((envelope, context) => {
      void this.handleIncomingEnvelope(envelope, context.peerId);
    });

    room.onPeerJoin(({ peerId }) => {
      if (this.destroyed) return;
      if (!this.peers.has(peerId)) {
        this.peers.set(peerId, {
          peerId,
          alias: 'Connecting...',
          publicKey: null,
          publicKeySpkiB64: null,
          fingerprint: null,
          verified: false,
          joinedAt: Date.now(),
          isTyping: false,
          handshakeComplete: false,
        });
        this.emitPeers();
      }
      void this.sendHelloWithRetry(peerId);
    });

    room.onPeerLeave(({ peerId }) => {
      if (this.destroyed) return;
      const existing = this.peers.get(peerId);
      this.peers.delete(peerId);
      const timer = this.typingTimers.get(peerId);
      if (timer) {
        clearTimeout(timer);
        this.typingTimers.delete(peerId);
      }
      const helloTimer = this.helloRetryTimers.get(peerId);
      if (helloTimer) {
        clearTimeout(helloTimer);
        this.helloRetryTimers.delete(peerId);
      }
      // Clean up any partial incoming transfers from this peer
      for (const [fileId, transfer] of this.incomingFiles.entries()) {
        if (transfer.senderPeerId === peerId) {
          for (const chunk of transfer.chunks) {
            chunk?.fill(0);
          }
          this.incomingFiles.delete(fileId);
        }
      }
      this.emitIncomingProgress();
      this.emitPeers();
      if (existing && existing.handshakeComplete) {
        this.callbacks.onMessage({
          id: randomId(12),
          kind: 'system',
          senderPeerId: peerId,
          senderAlias: existing.alias,
          senderVerified: existing.verified,
          isSelf: false,
          timestamp: Date.now(),
          text: `${existing.alias} closed their tab and disconnected.`,
          systemTone: 'neutral',
        });
      }
    });

    room.onError((err) => {
      if (this.destroyed) return;
      if (err.code === 'room-full') {
        this.callbacks.onRelayNotice(
          `Room capacity reached (${MAX_ROOM_PARTICIPANTS} participants maximum).`,
        );
      } else if (err.code === 'decrypt-failed') {
        this.callbacks.onRelayNotice(
          'A peer attempted to join with an incorrect passphrase or invalid room key.',
        );
      } else if (err.code === 'relay-failed') {
        this.callbacks.onRelayNotice(
          'Public WebRTC signaling relays are temporarily unreachable. Retrying...',
        );
      } else if (err.code === 'peer-connect-failed') {
        this.callbacks.onRelayNotice(
          'Direct WebRTC connection blocked by strict NAT/firewall for a peer.',
        );
      }
    });

    await selfInfoPromise;
    if (this.destroyed) {
      await room.leave().catch(() => undefined);
      return;
    }

    const selfHex = (await sha256Hex(identity.publicKeySpki)).slice(0, 12).toUpperCase();
    const formattedSelfHex = selfHex.match(/.{1,2}/g)?.join(':') ?? selfHex;
    this.callbacks.onSelfReady(this.selfPeerId, formattedSelfHex);

    await room.ready;
    if (this.destroyed) return;

    // Greet any peers already connected before or during room.ready
    const currentPeers = Object.keys(room.getPeers());
    for (const peerId of currentPeers) {
      if (!this.peers.has(peerId)) {
        this.peers.set(peerId, {
          peerId,
          alias: 'Connecting...',
          publicKey: null,
          publicKeySpkiB64: null,
          fingerprint: null,
          verified: false,
          joinedAt: Date.now(),
          isTyping: false,
          handshakeComplete: false,
        });
      }
      void this.sendHelloWithRetry(peerId);
    }
    this.emitPeers();
  }

  togglePeerVerified(peerId: string): void {
    const peer = this.peers.get(peerId);
    if (!peer || !peer.handshakeComplete) return;
    peer.verified = !peer.verified;
    this.emitPeers();
    this.callbacks.onMessage({
      id: randomId(12),
      kind: 'system',
      senderPeerId: peerId,
      senderAlias: peer.alias,
      senderVerified: peer.verified,
      isSelf: false,
      timestamp: Date.now(),
      text: peer.verified
        ? `Safety fingerprint verified for ${peer.alias} for this tab session.`
        : `Verification cleared for ${peer.alias}.`,
      systemTone: 'security',
    });
  }

  async sendTextMessage(rawText: string): Promise<void> {
    if (this.destroyed || !this.roomAesKey || !this.identity) return;
    const text = rawText.trim();
    if (!text) return;

    const id = randomId(12);
    const ts = Date.now();
    const sigInput = new TextEncoder().encode(
      `chat|${this.roomId}|${this.selfPeerId}|${id}|${ts}|${text}`,
    );
    const sig = await signPayload(this.identity.keyPair.privateKey, sigInput);

    const payload: ChatPayload = { text, sig };
    const envelope = await this.sealEnvelope('chat', id, ts, payload);
    await this.sendEnvelopeAction?.(envelope);

    this.callbacks.onMessage({
      id,
      kind: 'chat',
      senderPeerId: this.selfPeerId,
      senderAlias: this.selfAlias,
      senderVerified: true,
      isSelf: true,
      timestamp: ts,
      text,
    });
  }

  async sendTyping(isTyping: boolean): Promise<void> {
    if (this.destroyed || !this.roomAesKey || !this.identity || this.peers.size === 0) return;
    const id = randomId(10);
    const ts = Date.now();
    const sigInput = new TextEncoder().encode(
      `typing|${this.roomId}|${this.selfPeerId}|${id}|${ts}|${isTyping ? '1' : '0'}`,
    );
    const sig = await signPayload(this.identity.keyPair.privateKey, sigInput);
    const envelope = await this.sealEnvelope('typing', id, ts, { isTyping, sig } satisfies TypingPayload);
    await this.sendEnvelopeAction?.(envelope).catch(() => undefined);
  }

  async sendFile(file: File): Promise<void> {
    if (this.destroyed || !this.roomAesKey || !this.identity) return;
    if (file.size > MAX_FILE_BYTES) {
      throw new Error(`File exceeds the 10 MB ephemeral transfer limit.`);
    }
    if (file.size === 0) {
      throw new Error('Cannot send an empty file.');
    }

    const fileId = randomId(12);
    const fileName = sanitizeFileName(file.name);
    const mimeType = (file.type || 'application/octet-stream').toLowerCase().split(';')[0].trim();
    const arrayBuffer = await file.arrayBuffer();
    const rawBytes = new Uint8Array(arrayBuffer);
    const fileHashHex = await sha256Hex(rawBytes);
    const totalChunks = Math.ceil(rawBytes.byteLength / FILE_CHUNK_BYTES);

    const metaId = randomId(12);
    const metaTs = Date.now();
    const metaSigInput = new TextEncoder().encode(
      `file-meta|${this.roomId}|${this.selfPeerId}|${metaId}|${metaTs}|${fileId}|${fileName}|${mimeType}|${rawBytes.byteLength}|${totalChunks}|${fileHashHex}`,
    );
    const metaSig = await signPayload(this.identity.keyPair.privateKey, metaSigInput);

    const metaPayload: FileMetaPayload = {
      fileId,
      fileName,
      mimeType,
      byteSize: rawBytes.byteLength,
      totalChunks,
      sha256Hex: fileHashHex,
      sig: metaSig,
    };

    this.callbacks.onOutgoingProgress({
      fileId,
      fileName,
      sentChunks: 0,
      totalChunks,
    });

    try {
      const metaEnvelope = await this.sealEnvelope('file-meta', metaId, metaTs, metaPayload);
      await this.sendEnvelopeAction?.(metaEnvelope);

      for (let index = 0; index < totalChunks; index++) {
        if (this.destroyed) return;
        const start = index * FILE_CHUNK_BYTES;
        const end = Math.min(start + FILE_CHUNK_BYTES, rawBytes.byteLength);
        const slice = rawBytes.subarray(start, end);
        const dataB64 = toBase64Url(slice);

        const chunkId = randomId(12);
        const chunkTs = Date.now();
        const chunkSigInput = new TextEncoder().encode(
          `file-chunk|${this.roomId}|${this.selfPeerId}|${chunkId}|${chunkTs}|${fileId}|${index}|${dataB64}`,
        );
        const chunkSig = await signPayload(this.identity.keyPair.privateKey, chunkSigInput);
        const chunkPayload: FileChunkPayload = {
          fileId,
          index,
          dataB64,
          sig: chunkSig,
        };
        const chunkEnvelope = await this.sealEnvelope('file-chunk', chunkId, chunkTs, chunkPayload);
        await this.sendEnvelopeAction?.(chunkEnvelope);

        this.callbacks.onOutgoingProgress({
          fileId,
          fileName,
          sentChunks: index + 1,
          totalChunks,
        });
      }

      // Render locally from safe ephemeral memory Blob URL
      const localBlob = new Blob([rawBytes], { type: mimeType });
      const blobUrl = URL.createObjectURL(localBlob);
      this.createdBlobUrls.add(blobUrl);

      this.callbacks.onMessage({
        id: fileId,
        kind: 'file',
        senderPeerId: this.selfPeerId,
        senderAlias: this.selfAlias,
        senderVerified: true,
        isSelf: true,
        timestamp: Date.now(),
        text: '',
        attachment: {
          fileId,
          fileName,
          mimeType,
          byteSize: rawBytes.byteLength,
          blobUrl,
          isSafeRasterImage: isSafeRasterImageMime(mimeType),
          sha256Hex: fileHashHex,
        },
      });
    } finally {
      rawBytes.fill(0);
      this.callbacks.onOutgoingProgress(null);
    }
  }

  async nukeRoomForAll(): Promise<void> {
    if (this.destroyed) return;
    if (this.roomAesKey && this.identity && this.sendEnvelopeAction) {
      try {
        const id = randomId(12);
        const ts = Date.now();
        const reason = 'participant-nuked';
        const sigInput = new TextEncoder().encode(
          `nuke|${this.roomId}|${this.selfPeerId}|${id}|${ts}|${reason}`,
        );
        const sig = await signPayload(this.identity.keyPair.privateKey, sigInput);
        const envelope = await this.sealEnvelope('nuke', id, ts, { reason, sig } satisfies NukePayload);
        await this.sendEnvelopeAction(envelope);
        // Short flush so open WebRTC DataChannels transmit before disconnect
        await new Promise((resolve) => setTimeout(resolve, 140));
      } catch {
        // Proceed with local destruction even if network send fails
      }
    }
    await this.destroy();
    this.callbacks.onNuked(this.selfAlias);
  }

  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;

    for (const timer of this.typingTimers.values()) {
      clearTimeout(timer);
    }
    this.typingTimers.clear();

    for (const timer of this.helloRetryTimers.values()) {
      clearTimeout(timer);
    }
    this.helloRetryTimers.clear();

    for (const url of this.createdBlobUrls) {
      URL.revokeObjectURL(url);
    }
    this.createdBlobUrls.clear();

    for (const transfer of this.incomingFiles.values()) {
      for (const chunk of transfer.chunks) {
        chunk?.fill(0);
      }
    }
    this.incomingFiles.clear();

    this.peers.clear();
    this.seenEnvelopeIds.clear();
    this.roomAesKey = null;
    this.identity = null;
    this.selfPeerIdReady = null;
    this.sendEnvelopeAction = null;

    if (this.room) {
      const activeRoom = this.room;
      this.room = null;
      await activeRoom.leave().catch(() => undefined);
    }
  }

  private async sendHelloWithRetry(targetPeerId: string): Promise<void> {
    if (this.destroyed) return;
    if (!this.selfPeerId && this.selfPeerIdReady) {
      await this.selfPeerIdReady.catch(() => '');
    }
    await this.sendHello(targetPeerId);

    const existingTimer = this.helloRetryTimers.get(targetPeerId);
    if (existingTimer) clearTimeout(existingTimer);

    const retryTimer = setTimeout(() => {
      this.helloRetryTimers.delete(targetPeerId);
      if (this.destroyed) return;
      const peer = this.peers.get(targetPeerId);
      if (peer && !peer.handshakeComplete) {
        void this.sendHello(targetPeerId);
      }
    }, 1500);
    this.helloRetryTimers.set(targetPeerId, retryTimer);
  }

  private async sendHello(targetPeerId: string): Promise<void> {
    if (this.destroyed || !this.roomAesKey || !this.identity || !this.selfPeerId) return;
    const id = randomId(12);
    const ts = Date.now();
    const nonce = randomId(12);
    const sigInput = new TextEncoder().encode(
      `hello|${this.roomId}|${this.selfPeerId}|${id}|${ts}|${this.selfAlias}|${this.identity.publicKeySpkiB64}|${nonce}`,
    );
    const sig = await signPayload(this.identity.keyPair.privateKey, sigInput);

    const payload: HelloPayload = {
      alias: this.selfAlias,
      publicKeySpkiB64: this.identity.publicKeySpkiB64,
      nonce,
      sig,
    };

    const envelope = await this.sealEnvelope('hello', id, ts, payload);
    await this.sendEnvelopeAction?.(envelope, targetPeerId).catch(() => undefined);
  }

  private async sealEnvelope(
    t: EncryptedWireEnvelope['t'],
    id: string,
    ts: number,
    payload: unknown,
  ): Promise<EncryptedWireEnvelope> {
    if (!this.roomAesKey) {
      throw new Error('Room encryption key unavailable');
    }
    const aad = `${this.roomId}|${this.selfPeerId}|${t}|${id}|${ts}`;
    const plaintext = encodeJson(payload);
    const { ivB64, ctB64 } = await encryptAesGcm(this.roomAesKey, plaintext, aad);
    plaintext.fill(0);

    return {
      v: 1,
      t,
      id,
      ts,
      iv: ivB64,
      ct: ctB64,
    };
  }

  private async handleIncomingEnvelope(
    envelope: EncryptedWireEnvelope,
    senderPeerId: string,
  ): Promise<void> {
    if (this.destroyed || !this.roomAesKey || !this.identity) return;
    if (!envelope || envelope.v !== 1 || typeof envelope.id !== 'string') return;

    // Replay & clock skew defense
    const replayKey = `${senderPeerId}:${envelope.id}`;
    if (this.seenEnvelopeIds.has(replayKey)) return;
    if (Math.abs(Date.now() - envelope.ts) > MAX_CLOCK_SKEW_MS) return;

    const aad = `${this.roomId}|${senderPeerId}|${envelope.t}|${envelope.id}|${envelope.ts}`;
    let plaintext: Uint8Array;
    try {
      plaintext = await decryptAesGcm(this.roomAesKey, envelope.iv, envelope.ct, aad);
    } catch {
      // Wrong key / tampered ciphertext or AAD mismatch — silently drop
      return;
    }

    this.seenEnvelopeIds.add(replayKey);
    if (this.seenEnvelopeIds.size > 5000) {
      const first = this.seenEnvelopeIds.values().next().value;
      if (first) this.seenEnvelopeIds.delete(first);
    }

    try {
      if (envelope.t === 'hello') {
        const hello = decodeJson<HelloPayload>(plaintext);
        await this.handleHello(senderPeerId, envelope.id, envelope.ts, hello);
        return;
      }

      const peer = this.peers.get(senderPeerId);
      if (!peer || !peer.publicKey || !peer.handshakeComplete) {
        // Ignore application frames from peers that have not completed ECDSA identity binding
        return;
      }

      if (envelope.t === 'chat') {
        const chat = decodeJson<ChatPayload>(plaintext);
        if (typeof chat.text !== 'string' || chat.text.length > 8000) return;
        const sigInput = new TextEncoder().encode(
          `chat|${this.roomId}|${senderPeerId}|${envelope.id}|${envelope.ts}|${chat.text}`,
        );
        const valid = await verifySignature(peer.publicKey, chat.sig, sigInput);
        if (!valid) return;

        peer.isTyping = false;
        this.emitPeers();

        this.callbacks.onMessage({
          id: envelope.id,
          kind: 'chat',
          senderPeerId,
          senderAlias: peer.alias,
          senderVerified: peer.verified,
          isSelf: false,
          timestamp: envelope.ts,
          text: chat.text,
        });
      } else if (envelope.t === 'typing') {
        const typing = decodeJson<TypingPayload>(plaintext);
        const sigInput = new TextEncoder().encode(
          `typing|${this.roomId}|${senderPeerId}|${envelope.id}|${envelope.ts}|${typing.isTyping ? '1' : '0'}`,
        );
        const valid = await verifySignature(peer.publicKey, typing.sig, sigInput);
        if (!valid) return;

        peer.isTyping = Boolean(typing.isTyping);
        const existingTimer = this.typingTimers.get(senderPeerId);
        if (existingTimer) clearTimeout(existingTimer);
        if (peer.isTyping) {
          this.typingTimers.set(
            senderPeerId,
            setTimeout(() => {
              const current = this.peers.get(senderPeerId);
              if (current) {
                current.isTyping = false;
                this.emitPeers();
              }
            }, 3500),
          );
        }
        this.emitPeers();
      } else if (envelope.t === 'file-meta') {
        const meta = decodeJson<FileMetaPayload>(plaintext);
        if (
          meta.byteSize <= 0 ||
          meta.byteSize > MAX_FILE_BYTES ||
          meta.totalChunks <= 0 ||
          meta.totalChunks > Math.ceil(MAX_FILE_BYTES / FILE_CHUNK_BYTES) + 1
        ) {
          return;
        }
        const safeName = sanitizeFileName(meta.fileName);
        const safeMime = (meta.mimeType || 'application/octet-stream')
          .toLowerCase()
          .split(';')[0]
          .trim();
        const sigInput = new TextEncoder().encode(
          `file-meta|${this.roomId}|${senderPeerId}|${envelope.id}|${envelope.ts}|${meta.fileId}|${meta.fileName}|${meta.mimeType}|${meta.byteSize}|${meta.totalChunks}|${meta.sha256Hex}`,
        );
        const valid = await verifySignature(peer.publicKey, meta.sig, sigInput);
        if (!valid) return;

        this.incomingFiles.set(meta.fileId, {
          fileId: meta.fileId,
          senderPeerId,
          senderAlias: peer.alias,
          fileName: safeName,
          mimeType: safeMime,
          byteSize: meta.byteSize,
          totalChunks: meta.totalChunks,
          expectedSha256Hex: meta.sha256Hex,
          chunks: new Array<Uint8Array | null>(meta.totalChunks).fill(null),
          receivedCount: 0,
          timestamp: envelope.ts,
        });
        this.emitIncomingProgress();
      } else if (envelope.t === 'file-chunk') {
        const chunk = decodeJson<FileChunkPayload>(plaintext);
        const transfer = this.incomingFiles.get(chunk.fileId);
        if (!transfer || transfer.senderPeerId !== senderPeerId) return;
        if (chunk.index < 0 || chunk.index >= transfer.totalChunks) return;
        if (transfer.chunks[chunk.index] !== null) return;

        const sigInput = new TextEncoder().encode(
          `file-chunk|${this.roomId}|${senderPeerId}|${envelope.id}|${envelope.ts}|${chunk.fileId}|${chunk.index}|${chunk.dataB64}`,
        );
        const valid = await verifySignature(peer.publicKey, chunk.sig, sigInput);
        if (!valid) return;

        const decodedChunk = fromBase64Url(chunk.dataB64);
        transfer.chunks[chunk.index] = decodedChunk;
        transfer.receivedCount += 1;
        this.emitIncomingProgress();

        if (transfer.receivedCount === transfer.totalChunks) {
          await this.finalizeIncomingFile(transfer, peer.verified);
        }
      } else if (envelope.t === 'nuke') {
        const nuke = decodeJson<NukePayload>(plaintext);
        const sigInput = new TextEncoder().encode(
          `nuke|${this.roomId}|${senderPeerId}|${envelope.id}|${envelope.ts}|${nuke.reason}`,
        );
        const valid = await verifySignature(peer.publicKey, nuke.sig, sigInput);
        if (!valid) return;

        const nukerAlias = peer.alias;
        await this.destroy();
        this.callbacks.onNuked(nukerAlias);
      }
    } finally {
      plaintext.fill(0);
    }
  }

  private async handleHello(
    senderPeerId: string,
    id: string,
    ts: number,
    hello: HelloPayload,
  ): Promise<void> {
    if (!this.identity) return;
    const alias = sanitizeAlias(hello.alias);
    const { publicKey } = await importPeerPublicKey(hello.publicKeySpkiB64);

    const sigInput = new TextEncoder().encode(
      `hello|${this.roomId}|${senderPeerId}|${id}|${ts}|${hello.alias}|${hello.publicKeySpkiB64}|${hello.nonce}`,
    );
    const valid = await verifySignature(publicKey, hello.sig, sigInput);
    if (!valid) return;

    const fingerprint = await computeSafetyFingerprint(
      this.roomId,
      this.identity.publicKeySpkiB64,
      hello.publicKeySpkiB64,
    );

    const existing = this.peers.get(senderPeerId);
    const alreadyHandshaken = existing?.handshakeComplete ?? false;

    // If a peer's public key suddenly changes mid-session, reset verification
    const keyChanged =
      existing?.publicKeySpkiB64 &&
      existing.publicKeySpkiB64 !== hello.publicKeySpkiB64;

    this.peers.set(senderPeerId, {
      peerId: senderPeerId,
      alias,
      publicKey,
      publicKeySpkiB64: hello.publicKeySpkiB64,
      fingerprint,
      verified: keyChanged ? false : (existing?.verified ?? false),
      joinedAt: existing?.joinedAt ?? Date.now(),
      isTyping: false,
      handshakeComplete: true,
    });

    const existingTimer = this.helloRetryTimers.get(senderPeerId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.helloRetryTimers.delete(senderPeerId);
    }

    this.emitPeers();

    if (!alreadyHandshaken) {
      this.callbacks.onMessage({
        id: randomId(12),
        kind: 'system',
        senderPeerId,
        senderAlias: alias,
        senderVerified: false,
        isSelf: false,
        timestamp: Date.now(),
        text: `${alias} joined the encrypted mesh.`,
        systemTone: 'security',
      });
    }
  }

  private async finalizeIncomingFile(
    transfer: PendingFileAssembly,
    senderVerified: boolean,
  ): Promise<void> {
    this.incomingFiles.delete(transfer.fileId);
    this.emitIncomingProgress();

    const totalLen = transfer.chunks.reduce((sum, c) => sum + (c?.byteLength ?? 0), 0);
    if (totalLen !== transfer.byteSize || totalLen > MAX_FILE_BYTES) {
      for (const c of transfer.chunks) c?.fill(0);
      return;
    }

    const assembled = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of transfer.chunks) {
      if (!chunk) {
        assembled.fill(0);
        return;
      }
      assembled.set(chunk, offset);
      offset += chunk.byteLength;
      chunk.fill(0);
    }

    const actualSha = await sha256Hex(assembled);
    if (actualSha !== transfer.expectedSha256Hex) {
      assembled.fill(0);
      return;
    }

    const blob = new Blob([assembled], { type: transfer.mimeType });
    const blobUrl = URL.createObjectURL(blob);
    this.createdBlobUrls.add(blobUrl);
    assembled.fill(0);

    this.callbacks.onMessage({
      id: transfer.fileId,
      kind: 'file',
      senderPeerId: transfer.senderPeerId,
      senderAlias: transfer.senderAlias,
      senderVerified,
      isSelf: false,
      timestamp: transfer.timestamp,
      text: '',
      attachment: {
        fileId: transfer.fileId,
        fileName: transfer.fileName,
        mimeType: transfer.mimeType,
        byteSize: transfer.byteSize,
        blobUrl,
        isSafeRasterImage: isSafeRasterImageMime(transfer.mimeType),
        sha256Hex: actualSha,
      },
    });
  }

  private emitPeers(): void {
    this.callbacks.onPeersChange(
      Array.from(this.peers.values()).sort((a, b) => a.joinedAt - b.joinedAt),
    );
  }

  private emitIncomingProgress(): void {
    const list: IncomingTransferProgress[] = Array.from(this.incomingFiles.values()).map((t) => ({
      fileId: t.fileId,
      senderPeerId: t.senderPeerId,
      senderAlias: t.senderAlias,
      fileName: t.fileName,
      byteSize: t.byteSize,
      receivedChunks: t.receivedCount,
      totalChunks: t.totalChunks,
    }));
    this.callbacks.onIncomingProgress(list);
  }
}
