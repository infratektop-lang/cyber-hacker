// Password strength estimator (zxcvbn-inspired, simplified): dictionary + leet + years + charset entropy.
const COMMON = ['123456', '12345678', '123456789', 'password', 'qwerty', 'abc123', 'letmein', 'iloveyou', 'admin', 'welcome', 'monkey', 'dragon', 'sunshine', 'princess', 'football', 'baseball', 'master', 'shadow', 'qwerty123', 'passw0rd', '111111', '000000', 'login', 'starwars', 'freedom', 'whatever', 'trustno1'];
const WORDS = ['correct', 'horse', 'battery', 'staple', 'troubador', 'summer', 'winter', 'spring', 'autumn', 'security', 'company', 'wolf', 'night', 'hunter', 'fire', 'dark', 'ghost', 'tiger', 'storm', 'blade', 'ninja', 'killer', 'milo', 'dana', 'neon', 'tide', 'aurora', 'nexacorp', 'forum', 'gamer', 'moderator', 'flower', 'coffee', 'secret', 'love', 'hello', 'world', 'cyber', 'hacker', 'matrix', 'apple', 'orange', 'banana', 'computer', 'internet', 'office', 'house', 'garden', 'music', 'family'];
const DICT = [...new Set([...COMMON, ...WORDS])].sort((a, b) => b.length - a.length);
const LEET = { '4': 'a', '@': 'a', '3': 'e', '1': 'i', '!': 'i', '0': 'o', '$': 's', '5': 's', '7': 't' };

export function estimate(pw) {
  if (!pw) return { bits: 0, label: 'empty', score: 0, notes: [] };
  const notes = [];
  let charset = 0;
  if (/[a-z]/.test(pw)) charset += 26;
  if (/[A-Z]/.test(pw)) charset += 26;
  if (/\d/.test(pw)) charset += 10;
  if (/[^a-zA-Z0-9]/.test(pw)) charset += 33;
  const perChar = Math.log2(Math.max(charset, 2));
  const lower = pw.toLowerCase();
  const deleet = [...lower].map((c) => LEET[c] || c).join('');
  let bits = 0;
  let i = 0;
  while (i < pw.length) {
    let matched = null;
    for (const w of DICT) {
      if (w.length < 3) continue;
      if (lower.startsWith(w, i) || deleet.startsWith(w, i)) { matched = w; break; }
    }
    if (matched) {
      const common = COMMON.includes(matched);
      const leet = !lower.startsWith(matched, i);
      const caps = pw.slice(i, i + matched.length) !== matched;
      bits += (common ? 6.6 : 14.3) + (leet ? 1 : 0) + (caps ? 1 : 0);
      notes.push(`"${pw.slice(i, i + matched.length)}" is a ${common ? 'top common password' : 'dictionary word'}${leet ? ' (leetspeak does not help much)' : ''}`);
      i += matched.length;
      continue;
    }
    const year = pw.slice(i).match(/^(19|20)\d{2}/);
    if (year) { bits += 7; notes.push(`"${year[0]}" looks like a year`); i += 4; continue; }
    bits += perChar;
    i++;
  }
  const label = bits < 20 ? 'very weak' : bits < 35 ? 'weak' : bits < 55 ? 'fair' : bits < 80 ? 'strong' : 'very strong';
  const score = Math.min(1, bits / 100);
  if (pw.length < 12) notes.push('shorter than 12 characters');
  return { bits: Math.round(bits * 10) / 10, label, score, notes };
}

export function crackTime(bits) {
  const guesses = 2 ** bits / 2;
  const s = guesses / 1e10; // offline attacker at 10 billion guesses/s
  if (s < 1) return 'instantly';
  const units = [[31536000 * 1e9, 'billion years'], [31536000 * 1e6, 'million years'], [31536000, 'years'], [86400, 'days'], [3600, 'hours'], [60, 'minutes'], [1, 'seconds']];
  for (const [u, n] of units) if (s >= u) return `${Math.round(s / u).toLocaleString()} ${n}`;
  return 'seconds';
}

export const strengthColor = (score) => (score < 0.2 ? 'var(--red)' : score < 0.35 ? 'var(--orange)' : score < 0.55 ? 'var(--yellow)' : 'var(--green)');
