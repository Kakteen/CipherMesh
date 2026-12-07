export type SessionLifecycle = 'lobby' | 'joining' | 'active' | 'nuked';

export interface InviteParams {
  roomId: string;
  urlSecret: string;
  requiresPassphrase: boolean;
}

export interface PeerSafetyFingerprint {
  safetyNumberGroups: string[]; // 12 groups of 5 digits (60 digits total)
  hexFingerprint: string; // e.g. "4A:9E:12:C8:7B:03"
  wordFingerprint: string[]; // 4 verification words
}

export interface PeerRecord {
  peerId: string;
  alias: string;
  publicKey: CryptoKey | null;
  publicKeySpkiB64: string | null;
  fingerprint: PeerSafetyFingerprint | null;
  verified: boolean;
  joinedAt: number;
  isTyping: boolean;
  handshakeComplete: boolean;
}

export interface DecryptedAttachment {
  fileId: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  blobUrl: string;
  isSafeRasterImage: boolean;
  sha256Hex: string;
}

export interface ChatMessage {
  id: string;
  kind: 'chat' | 'file' | 'system';
  senderPeerId: string;
  senderAlias: string;
  senderVerified: boolean;
  isSelf: boolean;
  timestamp: number;
  text: string;
  attachment?: DecryptedAttachment;
  systemTone?: 'neutral' | 'security' | 'warning';
}

export interface IncomingTransferProgress {
  fileId: string;
  senderPeerId: string;
  senderAlias: string;
  fileName: string;
  byteSize: number;
  receivedChunks: number;
  totalChunks: number;
}

export interface OutgoingTransferProgress {
  fileId: string;
  fileName: string;
  sentChunks: number;
  totalChunks: number;
}

export type EncryptedWireEnvelope = {
  v: 1;
  t: 'hello' | 'chat' | 'file-meta' | 'file-chunk' | 'typing' | 'nuke';
  id: string;
  ts: number;
  iv: string; // base64url 12-byte IV
  ct: string; // base64url AES-256-GCM ciphertext
};
