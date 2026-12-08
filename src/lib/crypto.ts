import type { EncryptedPayload } from '../types/comms';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function deriveGroupKey(
  passphrase: string,
  salt: string
): Promise<{ key: CryptoKey; fingerprint: string }> {
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    textEncoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveBits', 'deriveKey']
  );

  const saltBytes = textEncoder.encode(salt);
  const key = await window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );

  const rawBits = await window.crypto.subtle.exportKey('raw', key);
  const digest = await window.crypto.subtle.digest('SHA-256', rawBits);
  const hex = Array.from(new Uint8Array(digest))
    .slice(0, 6)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');

  const fingerprint = `${hex.slice(0, 4)}·${hex.slice(4, 8)}·${hex.slice(8, 12)}`;
  return { key, fingerprint };
}

export async function encryptText(key: CryptoKey, plaintext: string): Promise<EncryptedPayload> {
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    textEncoder.encode(plaintext)
  );
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

export async function decryptText(key: CryptoKey, payload: EncryptedPayload): Promise<string | null> {
  try {
    const iv = base64ToBytes(payload.iv);
    const data = base64ToBytes(payload.ciphertext);
    const decrypted = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      data as BufferSource
    );
    return textDecoder.decode(decrypted);
  } catch {
    return null;
  }
}

export async function encryptAudioFrame(
  key: CryptoKey,
  pcmBytes: Uint8Array
): Promise<{ ivBase64: string; cipherBytes: Uint8Array }> {
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    pcmBytes as BufferSource
  );
  return {
    ivBase64: bytesToBase64(iv),
    cipherBytes: new Uint8Array(encrypted),
  };
}

export async function decryptAudioFrame(
  key: CryptoKey,
  ivBase64: string,
  cipherBytes: Uint8Array
): Promise<Uint8Array | null> {
  try {
    const iv = base64ToBytes(ivBase64);
    const decrypted = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      cipherBytes as BufferSource
    );
    return new Uint8Array(decrypted);
  } catch {
    return null;
  }
}
