// Room codes keep Nightfall's four letters (no I or O); tokens are 128-bit random and stored only as
// SHA-256 hashes (NFR-SEC-3).
const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function makeCode() {
  let code = '';
  while (code.length < 4) {
    for (const byte of crypto.getRandomValues(new Uint8Array(8))) {
      // 240 = 10 × 24: reject the rest so every letter is equally likely.
      if (byte < 240 && code.length < 4) code += letters[byte % 24];
    }
  }
  return code;
}

export function makeToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function fingerprint(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
