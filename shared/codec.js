// Encoding / classic-cipher helpers used by puzzles, the decoder toolkit and the server.
// All functions work on ASCII text and run identically in Node and the browser.

export function caesar(text, shift) {
  const k = ((shift % 26) + 26) % 26;
  return String(text).replace(/[a-z]/gi, (ch) => {
    const base = ch <= 'Z' ? 65 : 97;
    return String.fromCharCode(((ch.charCodeAt(0) - base + k) % 26) + base);
  });
}
export const rot13 = (t) => caesar(t, 13);
export const reverse = (t) => [...String(t)].reverse().join('');

export function b64enc(text) {
  return btoa(String(text));
}
export function b64dec(text) {
  return atob(String(text).trim().replace(/\s+/g, ''));
}

export function hexEnc(text) {
  return [...String(text)].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
}
export function hexDec(hex) {
  const clean = String(hex).replace(/0x/gi, '').replace(/[^0-9a-f]/gi, '');
  const pairs = clean.match(/../g) || [];
  return pairs.map((p) => String.fromCharCode(parseInt(p, 16))).join('');
}

export function binEnc(text) {
  return [...String(text)].map((c) => c.charCodeAt(0).toString(2).padStart(8, '0')).join(' ');
}
export function binDec(bin) {
  const groups = String(bin).replace(/[^01]/g, '').match(/.{8}/g) || [];
  return groups.map((g) => String.fromCharCode(parseInt(g, 2))).join('');
}

export function vigenere(text, key, decrypt = false) {
  const k = String(key).toUpperCase().replace(/[^A-Z]/g, '');
  if (!k) return String(text);
  let i = 0;
  return String(text).replace(/[a-z]/gi, (ch) => {
    const shift = k.charCodeAt(i++ % k.length) - 65;
    return caesar(ch, decrypt ? -shift : shift);
  });
}

export function xorToHex(text, key) {
  return [...String(text)].map((c) => ((c.charCodeAt(0) ^ key) & 0xff).toString(16).padStart(2, '0')).join('');
}
export function xorFromHex(hex, key) {
  const clean = String(hex).replace(/[^0-9a-f]/gi, '');
  const pairs = clean.match(/../g) || [];
  return pairs.map((p) => String.fromCharCode(parseInt(p, 16) ^ (key & 0xff))).join('');
}

export function urlDec(t) {
  try { return decodeURIComponent(String(t)); } catch { return String(t); }
}
