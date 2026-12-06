export interface IdentityKeyPair {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  publicKeyJwk: JsonWebKey;
  fingerprint: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function toHexPreview(bytes: Uint8Array, maxBytes = 8): string {
  return Array.from(bytes.subarray(0, maxBytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function generateIdentityKeyPair(): Promise<IdentityKeyPair> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey', 'deriveBits']
  );

  const publicKeyJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const fingerprint = await computePublicKeyFingerprint(publicKeyJwk);

  return {
    privateKey: pair.privateKey,
    publicKey: pair.publicKey,
    publicKeyJwk,
    fingerprint,
  };
}

export async function computePublicKeyFingerprint(jwk: JsonWebKey): Promise<string> {
  const canonical = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  const hex = toHexPreview(new Uint8Array(digest), 8).toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

export async function computePairwiseFingerprint(
  localJwk: JsonWebKey,
  remoteJwk: JsonWebKey
): Promise<string> {
  const a = `${localJwk.x ?? ''}:${localJwk.y ?? ''}`;
  const b = `${remoteJwk.x ?? ''}:${remoteJwk.y ?? ''}`;
  const ordered = a < b ? `${a}|${b}` : `${b}|${a}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ordered));
  const hex = toHexPreview(new Uint8Array(digest), 8).toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

export async function derivePairwiseAesKey(
  localPrivateKey: CryptoKey,
  remotePublicKeyJwk: JsonWebKey
): Promise<CryptoKey> {
  const remotePublicKey = await crypto.subtle.importKey(
    'jwk',
    remotePublicKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  return crypto.subtle.deriveKey(
    { name: 'ECDH', public: remotePublicKey },
    localPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function deriveChannelAesKey(
  channelCode: string,
  passphrase: string
): Promise<{ key: CryptoKey; keyFingerprint: string }> {
  const secretInput = passphrase.trim()
    ? `speakx-secret:${channelCode}:${passphrase.trim()}`
    : `speakx-open-channel:${channelCode}`;
  const encoder = new TextEncoder();

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secretInput),
    'PBKDF2',
    false,
    ['deriveKey', 'deriveBits']
  );

  const salt = encoder.encode(`speakx-salt-v1:${channelCode}`);
  const key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  const fpDigest = await crypto.subtle.digest('SHA-256', encoder.encode(`fp:${secretInput}`));
  const fpHex = toHexPreview(new Uint8Array(fpDigest), 6).toUpperCase();
  const keyFingerprint = `${fpHex.slice(0, 4)}-${fpHex.slice(4, 8)}-${fpHex.slice(8, 12)}`;

  return { key, keyFingerprint };
}

export async function encryptPcmFrame(
  aesKey: CryptoKey,
  pcm: Int16Array,
  aadContext: string
): Promise<{
  ivBase64: string;
  ciphertextBase64: string;
  ivHex: string;
  cipherPreviewHex: string;
  bytes: number;
}> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new Uint8Array(pcm.byteLength);
  plaintext.set(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength));
  const aad = new TextEncoder().encode(aadContext);

  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    aesKey,
    plaintext
  );

  const cipherBytes = new Uint8Array(encrypted);
  return {
    ivBase64: toBase64(iv),
    ciphertextBase64: toBase64(cipherBytes),
    ivHex: toHexPreview(iv, 12),
    cipherPreviewHex: toHexPreview(cipherBytes, 10),
    bytes: cipherBytes.byteLength,
  };
}

export async function decryptPcmFrame(
  aesKey: CryptoKey,
  ivBase64: string,
  ciphertextBase64: string,
  aadContext: string
): Promise<Int16Array | null> {
  try {
    const iv = fromBase64(ivBase64);
    const cipherBytes = fromBase64(ciphertextBase64);
    const aad = new TextEncoder().encode(aadContext);

    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(iv), additionalData: aad },
      aesKey,
      new Uint8Array(cipherBytes)
    );

    return new Int16Array(decrypted);
  } catch {
    return null;
  }
}
