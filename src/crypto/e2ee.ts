import type { InviteParams, PeerSafetyFingerprint } from '../types/chat';

const PBKDF2_ITERATIONS = 250_000;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

const SAFE_RASTER_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
]);

// Compact phonetic verification word list (64 distinct, unambiguous words)
const VERIFICATION_WORDS = [
  'amber', 'anchor', 'anvil', 'apollo', 'arctic', 'aspen', 'atlas', 'aurora',
  'beacon', 'bison', 'blizzard', 'boulder', 'bramble', 'bronze', 'canyon', 'cedar',
  'cipher', 'citadel', 'cobalt', 'compass', 'copper', 'coral', 'crescent', 'cypress',
  'delta', 'drift', 'dynamo', 'eclipse', 'emerald', 'enigma', 'falcon', 'flint',
  'forest', 'forge', 'fossil', 'frost', 'galileo', 'garnet', 'geyser', 'glacier',
  'granite', 'harbor', 'horizon', 'indigo', 'ivory', 'jasper', 'juniper', 'kestrel',
  'lantern', 'laurel', 'lithium', 'lotus', 'magnet', 'marble', 'mercury', 'mirage',
  'monolith', 'nebula', 'nomad', 'obsidian', 'onyx', 'orbit', 'osprey', 'quartz',
];

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(value: string): Uint8Array {
  if (!value || !BASE64URL_RE.test(value)) {
    throw new Error('Invalid base64url encoding');
  }
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function randomId(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export function createInviteParams(requiresPassphrase: boolean): InviteParams {
  const roomBytes = new Uint8Array(16); // 128-bit room identifier
  const secretBytes = new Uint8Array(32); // 256-bit encryption entropy
  crypto.getRandomValues(roomBytes);
  crypto.getRandomValues(secretBytes);

  return {
    roomId: toBase64Url(roomBytes),
    urlSecret: toBase64Url(secretBytes),
    requiresPassphrase,
  };
}

export function buildInviteUrl(params: InviteParams): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  const p = params.requiresPassphrase ? '1' : '0';
  return `${base}#r=${encodeURIComponent(params.roomId)}&k=${encodeURIComponent(params.urlSecret)}&p=${p}`;
}

export function parseInviteFromHash(input: string): InviteParams | null {
  if (!input) {
    return null;
  }
  let fragment = input.trim().replace(/&amp;/g, '&');
  const hashIdx = fragment.indexOf('#');
  if (hashIdx !== -1) {
    fragment = fragment.slice(hashIdx + 1);
  }
  fragment = fragment.replace(/^\/+/, '');
  if (!fragment) {
    return null;
  }
  const search = new URLSearchParams(fragment);
  const roomId = (search.get('r') ?? '').trim();
  const urlSecret = (search.get('k') ?? '').trim();
  const p = search.get('p');

  if (
    !BASE64URL_RE.test(roomId) ||
    !BASE64URL_RE.test(urlSecret) ||
    roomId.length < 16 ||
    roomId.length > 64 ||
    urlSecret.length < 32 ||
    urlSecret.length > 128
  ) {
    return null;
  }

  return {
    roomId,
    urlSecret,
    requiresPassphrase: p === '1',
  };
}

export async function copyTextWithFallback(text: string): Promise<boolean> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback for sandboxed iframes
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export function clearUrlFragment(): void {
  try {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  } catch {
    // Ignore history restrictions if any
  }
}

export function setUrlFragment(params: InviteParams): void {
  const p = params.requiresPassphrase ? '1' : '0';
  const nextHash = `#r=${encodeURIComponent(params.roomId)}&k=${encodeURIComponent(params.urlSecret)}&p=${p}`;
  try {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${nextHash}`);
  } catch {
    window.location.hash = nextHash;
  }
}

export interface DerivedRoomKeys {
  roomAesKey: CryptoKey;
  signalingPassword: string;
  signalingRoomTopic: string;
}

export async function deriveRoomKeys(
  roomId: string,
  urlSecret: string,
  passphrase: string,
): Promise<DerivedRoomKeys> {
  const normalizedPass = passphrase.trim().normalize('NFKC');
  const combinedMaterial = normalizedPass ? `${urlSecret}\n${normalizedPass}` : urlSecret;
  const materialBytes = textEncoder.encode(combinedMaterial);

  const baseKey = await crypto.subtle.importKey(
    'raw',
    materialBytes,
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );

  // Zero out temporary secret buffer
  materialBytes.fill(0);

  const salt = textEncoder.encode(`CipherMesh-v1:${roomId}`);
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    512, // 64 bytes: 32 for app AES-256-GCM + 32 for Trystero signaling encryption
  );

  const fullBytes = new Uint8Array(derivedBits);
  const appKeyBytes = fullBytes.slice(0, 32);
  const sigKeyBytes = fullBytes.slice(32, 64);

  const roomAesKey = await crypto.subtle.importKey(
    'raw',
    appKeyBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );

  const signalingPassword = toBase64Url(sigKeyBytes);

  // Hash roomId + urlSecret so public signaling relays never observe the raw roomId
  const topicDigest = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(`CipherMesh-topic-v1:${roomId}:${urlSecret}`),
  );
  const signalingRoomTopic = toBase64Url(new Uint8Array(topicDigest));

  appKeyBytes.fill(0);
  sigKeyBytes.fill(0);
  fullBytes.fill(0);

  return {
    roomAesKey,
    signalingPassword,
    signalingRoomTopic,
  };
}

export interface EphemeralIdentity {
  keyPair: CryptoKeyPair;
  publicKeySpki: Uint8Array;
  publicKeySpkiB64: string;
}

export async function createEphemeralIdentity(): Promise<EphemeralIdentity> {
  // Private key is non-extractable and lives solely in RAM for this tab session
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'ECDSA',
      namedCurve: 'P-256',
    },
    false,
    ['sign', 'verify'],
  );

  const spkiBuffer = await crypto.subtle.exportKey('spki', keyPair.publicKey);
  const publicKeySpki = new Uint8Array(spkiBuffer);

  return {
    keyPair,
    publicKeySpki,
    publicKeySpkiB64: toBase64Url(publicKeySpki),
  };
}

export async function importPeerPublicKey(spkiB64: string): Promise<{
  publicKey: CryptoKey;
  spkiBytes: Uint8Array;
}> {
  const spkiBytes = fromBase64Url(spkiB64);
  if (spkiBytes.byteLength < 64 || spkiBytes.byteLength > 256) {
    throw new Error('Invalid peer public key length');
  }
  const copiedBuffer = new ArrayBuffer(spkiBytes.byteLength);
  new Uint8Array(copiedBuffer).set(spkiBytes);
  const publicKey = await crypto.subtle.importKey(
    'spki',
    copiedBuffer,
    {
      name: 'ECDSA',
      namedCurve: 'P-256',
    },
    false,
    ['verify'],
  );
  return { publicKey, spkiBytes };
}

export async function signPayload(
  privateKey: CryptoKey,
  data: Uint8Array,
): Promise<string> {
  const copiedBuffer = new ArrayBuffer(data.byteLength);
  new Uint8Array(copiedBuffer).set(data);
  const sigBuffer = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    copiedBuffer,
  );
  return toBase64Url(new Uint8Array(sigBuffer));
}

export async function verifySignature(
  publicKey: CryptoKey,
  signatureB64: string,
  data: Uint8Array,
): Promise<boolean> {
  try {
    const sigBytes = fromBase64Url(signatureB64);
    const sigBuffer = new ArrayBuffer(sigBytes.byteLength);
    new Uint8Array(sigBuffer).set(sigBytes);
    const dataBuffer = new ArrayBuffer(data.byteLength);
    new Uint8Array(dataBuffer).set(data);
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      sigBuffer,
      dataBuffer,
    );
  } catch {
    return false;
  }
}

export async function encryptAesGcm(
  key: CryptoKey,
  plaintext: Uint8Array,
  aadText: string,
): Promise<{ ivB64: string; ctB64: string }> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const aad = textEncoder.encode(aadText);

  const ptBuffer = new ArrayBuffer(plaintext.byteLength);
  new Uint8Array(ptBuffer).set(plaintext);

  const ctBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: aad,
      tagLength: 128,
    },
    key,
    ptBuffer,
  );

  return {
    ivB64: toBase64Url(iv),
    ctB64: toBase64Url(new Uint8Array(ctBuffer)),
  };
}

export async function decryptAesGcm(
  key: CryptoKey,
  ivB64: string,
  ctB64: string,
  aadText: string,
): Promise<Uint8Array> {
  const iv = fromBase64Url(ivB64);
  if (iv.byteLength !== 12) {
    throw new Error('Invalid AES-GCM IV length');
  }
  const ct = fromBase64Url(ctB64);
  const aad = textEncoder.encode(aadText);

  const ivBuffer = new ArrayBuffer(12);
  new Uint8Array(ivBuffer).set(iv);
  const ctBuffer = new ArrayBuffer(ct.byteLength);
  new Uint8Array(ctBuffer).set(ct);

  const ptBuffer = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: ivBuffer,
      additionalData: aad,
      tagLength: 128,
    },
    key,
    ctBuffer,
  );

  return new Uint8Array(ptBuffer);
}

export async function sha256Bytes(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return new Uint8Array(digest);
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  return bytesToHex(await sha256Bytes(bytes));
}

export async function computeSafetyFingerprint(
  roomId: string,
  keyAB64: string,
  keyBB64: string,
): Promise<PeerSafetyFingerprint> {
  // Deterministic lexicographical ordering so both peers always derive identical numbers
  const [first, second] = [keyAB64, keyBB64].sort();
  const seed = textEncoder.encode(`CipherMesh-safety-v1:${roomId}|${first}|${second}`);

  const digest1 = await sha256Bytes(seed);
  const digest2 = await sha256Bytes(digest1);
  const combined = new Uint8Array(64);
  combined.set(digest1, 0);
  combined.set(digest2, 32);

  // 12 groups of 5 digits (60 digits total, Signal-style)
  const safetyNumberGroups: string[] = [];
  for (let i = 0; i < 12; i++) {
    const offset = i * 5;
    const val =
      ((combined[offset] << 24) >>> 0) +
      (combined[offset + 1] << 16) +
      (combined[offset + 2] << 8) +
      combined[offset + 3] +
      combined[offset + 4];
    const fiveDigits = (val % 100000).toString().padStart(5, '0');
    safetyNumberGroups.push(fiveDigits);
  }

  // 6-byte hex digest formatted as AA:BB:CC:DD:EE:FF
  const hexFingerprint = Array.from(digest1.slice(0, 6))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(':');

  // 4 readable words mapped from bytes 6..9
  const wordFingerprint = [
    VERIFICATION_WORDS[digest1[6] % VERIFICATION_WORDS.length],
    VERIFICATION_WORDS[digest1[7] % VERIFICATION_WORDS.length],
    VERIFICATION_WORDS[digest1[8] % VERIFICATION_WORDS.length],
    VERIFICATION_WORDS[digest1[9] % VERIFICATION_WORDS.length],
  ];

  return {
    safetyNumberGroups,
    hexFingerprint,
    wordFingerprint,
  };
}

export function sanitizeAlias(raw: string): string {
  const cleaned = raw.replace(/[\u0000-\u001F\u007F-\u009F]/g, '').trim();
  return cleaned.slice(0, 24) || 'Anonymous';
}

export function sanitizeFileName(raw: string): string {
  const base = raw.split(/[/\\]/).pop() ?? 'attachment';
  const cleaned = base
    .replace(/[\u0000-\u001F\u007F-\u009F<>:"|?*]/g, '_')
    .replace(/^\.+/, '')
    .trim();
  return (cleaned || 'attachment').slice(0, 80);
}

export function isSafeRasterImageMime(mimeType: string): boolean {
  return SAFE_RASTER_IMAGE_MIMES.has(mimeType.toLowerCase().split(';')[0].trim());
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function encodeJson(obj: unknown): Uint8Array {
  return textEncoder.encode(JSON.stringify(obj));
}

export function decodeJson<T>(bytes: Uint8Array): T {
  return JSON.parse(textDecoder.decode(bytes)) as T;
}
