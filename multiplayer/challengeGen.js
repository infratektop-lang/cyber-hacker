// Procedural multiplayer challenges. Generated + validated on the server only.
import crypto from 'node:crypto';
import { caesar, rot13, b64enc, hexEnc, binEnc, reverse, vigenere, xorToHex } from '../shared/codec.js';
import { simHash } from '../shared/simhash.js';

const WORDS = ['ACCESS', 'BREACH', 'CIPHER', 'DAEMON', 'EXPLOIT', 'FIREWALL', 'GATEWAY', 'KERNEL', 'MALWARE', 'NETWORK',
  'PAYLOAD', 'PROXY', 'ROOTKIT', 'SANDBOX', 'SHELL', 'SOCKET', 'TOKEN', 'TROJAN', 'VECTOR', 'PACKET', 'SERVER',
  'BACKDOOR', 'PHANTOM', 'SIGNAL', 'MATRIX', 'GHOST', 'NEON', 'CYBER', 'ZERO', 'BINARY'];

const PORTS = [[21, 'FTP'], [22, 'SSH'], [23, 'Telnet'], [25, 'SMTP'], [53, 'DNS'], [80, 'HTTP'], [110, 'POP3'], [143, 'IMAP'],
  [443, 'HTTPS'], [445, 'SMB'], [3306, 'MySQL'], [3389, 'RDP'], [5432, 'PostgreSQL'], [6379, 'Redis']];

const QUIZ = [
  ['What does the "S" in HTTPS stand for?', ['Secure', 'Simple', 'Server', 'Session'], 0],
  ['Which attack floods a target with traffic from many machines?', ['Phishing', 'DDoS', 'SQL injection', 'Keylogging'], 1],
  ['What is the main purpose of a firewall?', ['Speed up internet', 'Filter network traffic', 'Store passwords', 'Encrypt disks'], 1],
  ['Which is the best second factor for MFA?', ['Security question', 'Authenticator app code', 'Birthday', 'Username'], 1],
  ['Phishing mainly targets…', ['Hardware', 'People', 'Cables', 'Compilers'], 1],
  ['What does a hash function produce?', ['A reversible ciphertext', 'A fixed-length digest', 'A private key', 'A certificate'], 1],
  ['Ransomware typically…', ['Shows ads', 'Encrypts files and demands payment', 'Speeds up the PC', 'Mines email'], 1],
  ['Least privilege means…', ['Give everyone admin', 'Grant only the access needed', 'Disable logging', 'Use short passwords'], 1],
  ['Which protocol sends data in plaintext?', ['SSH', 'Telnet', 'HTTPS', 'SFTP'], 1],
  ['A SIEM is used to…', ['Collect and correlate security logs', 'Host websites', 'Write code', 'Design logos'], 0],
  ['What is a zero-day?', ['A patched bug', 'A vulnerability unknown to the vendor', 'A backup type', 'A firewall rule'], 1],
  ['Which is an example of social engineering?', ['Port scan', 'Pretexting phone call', 'SYN flood', 'Packet capture'], 1],
  ['Salting passwords helps defeat…', ['Rainbow tables', 'Firewalls', 'Antivirus', 'VPNs'], 0],
  ['Blue team members are…', ['Attackers', 'Defenders', 'Auditors only', 'Developers only'], 1],
  ['Which file permission is most dangerous on a web server config?', ['Owner read', 'World writable', 'Group read', 'Owner execute'], 1],
];

const PASSWORDS = [
  ['password1', 'qwerty123', 'Summer2024', 'v9#Lq!2xR@7mPz'],
  ['letmein', 'dragon99', 'Tr0ub4dor', 'kX8$wq2!Nf6@Lp'],
  ['123456789', 'iloveyou', 'P@ssw0rd!', 'm4#Qz9!tB2&vYc'],
];

const pickR = (arr) => arr[crypto.randomInt(0, arr.length)];
const intR = (a, b) => crypto.randomInt(a, b + 1);
const shuffle = (a) => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = crypto.randomInt(0, i + 1); [x[i], x[j]] = [x[j], x[i]]; } return x; };
const phrase = (n = 2) => Array.from({ length: n }, () => pickR(WORDS)).join(' ');

function choiceQ(base, correct, options) {
  const choices = shuffle(options);
  return { ...base, type: 'choice', choices, answer: String(choices.indexOf(correct)) };
}

const GENERATORS = {
  caesar: () => { const p = phrase(2); const k = intR(1, 25); return { category: 'Crypto', title: 'Caesar cipher', difficulty: 1, prompt: `Decrypt this Caesar cipher (shift ${k}):`, data: caesar(p, k), type: 'text', answer: p }; },
  rot13: () => { const p = phrase(2); return { category: 'Crypto', title: 'ROT13', difficulty: 1, prompt: 'Decode this ROT13 text:', data: rot13(p), type: 'text', answer: p }; },
  base64: () => { const p = phrase(2); return { category: 'Encoding', title: 'Base64', difficulty: 1, prompt: 'Decode this Base64 string:', data: b64enc(p), type: 'text', answer: p }; },
  hex: () => { const p = pickR(WORDS); return { category: 'Encoding', title: 'Hexadecimal', difficulty: 1, prompt: 'Decode this hex string to ASCII:', data: hexEnc(p), type: 'text', answer: p }; },
  binary: () => { const p = pickR(WORDS).slice(0, 5); return { category: 'Encoding', title: 'Binary', difficulty: 2, prompt: 'Decode this 8-bit binary to ASCII:', data: binEnc(p), type: 'text', answer: p }; },
  reverse64: () => { const p = phrase(2); return { category: 'Encoding', title: 'Double trouble', difficulty: 3, prompt: 'Base64-decode, then reverse the text:', data: b64enc(reverse(p)), type: 'text', answer: p }; },
  vigenere: () => { const p = phrase(2); const k = pickR(['KEY', 'NEON', 'GHOST', 'ZERO']); return { category: 'Crypto', title: 'Vigenère', difficulty: 3, prompt: `Decrypt this Vigenère cipher (key: ${k}):`, data: vigenere(p, k), type: 'text', answer: p }; },
  xor: () => { const p = pickR(WORDS); const k = intR(1, 120); return { category: 'Crypto', title: 'XOR', difficulty: 3, prompt: `Hex bytes XORed with key ${k} (decimal). Recover the word:`, data: xorToHex(p, k), type: 'text', answer: p }; },
  port: () => { const [port, svc] = pickR(PORTS); const others = shuffle(PORTS.filter((x) => x[1] !== svc)).slice(0, 3).map((x) => x[1]); return choiceQ({ category: 'Network', title: 'Port knowledge', difficulty: 1, prompt: `Which service runs on TCP port ${port} by default?`, data: '' }, svc, [svc, ...others]); },
  subnet: () => { const cidr = intR(22, 30); const hosts = 2 ** (32 - cidr) - 2; return { category: 'Network', title: 'Subnetting', difficulty: 2, prompt: `How many usable host addresses are in a /${cidr} IPv4 subnet?`, data: `10.${intR(0, 255)}.${intR(0, 255)}.0/${cidr}`, type: 'text', answer: String(hosts) }; },
  logip: () => {
    const attacker = `203.0.113.${intR(2, 250)}`;
    const lines = [];
    for (let i = 0; i < 4; i++) lines.push(`Failed password for root from ${attacker} port ${intR(40000, 60000)}`);
    for (let i = 0; i < 4; i++) lines.push(`Accepted publickey for ${pickR(['alice', 'bob', 'deploy'])} from 10.0.0.${intR(2, 99)} port ${intR(40000, 60000)}`);
    lines.push(`Failed password for alice from 10.0.0.${intR(2, 99)} port ${intR(40000, 60000)}`);
    return { category: 'Forensics', title: 'Log hunt', difficulty: 2, prompt: 'Which IP is brute-forcing this server?', data: shuffle(lines).join('\n'), type: 'text', answer: attacker };
  },
  hash: () => {
    const opts = shuffle(WORDS).slice(0, 4).map((w) => w.toLowerCase());
    const correct = opts[0];
    return choiceQ({ category: 'Password', title: 'Hash match', difficulty: 2, prompt: 'Which candidate produces this SIMHASH? (use the hash tool)', data: 'SIMHASH: ' + simHash(correct) }, correct, opts);
  },
  quiz: () => { const [q, opts, i] = pickR(QUIZ); return choiceQ({ category: 'Security', title: 'Security quiz', difficulty: 1, prompt: q, data: '' }, opts[i], opts); },
  strongest: () => { const set = pickR(PASSWORDS); return choiceQ({ category: 'Password', title: 'Strongest password', difficulty: 1, prompt: 'Which password is the strongest?', data: '' }, set[3], set); },
};

const RED = ['caesar', 'base64', 'hex', 'hash', 'xor', 'subnet', 'reverse64', 'vigenere'];
const BLUE = ['logip', 'quiz', 'port', 'strongest', 'binary', 'rot13'];
const EASY = ['caesar', 'rot13', 'base64', 'hex', 'port', 'quiz', 'strongest'];
const ALL = Object.keys(GENERATORS);

export function generate(kind) {
  const c = GENERATORS[kind]();
  return { id: crypto.randomUUID().slice(0, 8), kind, ...c };
}
export const randomChallenge = (side) => generate(pickR(side === 'red' ? RED : side === 'blue' ? BLUE : ALL));
export const easyChallenge = () => generate(pickR(EASY));

/** A CTF board with a spread of difficulties. */
export function ctfBoard(n = 8) {
  const kinds = shuffle(ALL).slice(0, n);
  return kinds.map((k) => {
    const c = generate(k);
    return { ...c, points: c.difficulty * 100 };
  });
}

export const publicChallenge = (c) => ({
  id: c.id, category: c.category, title: c.title, prompt: c.prompt, data: c.data, type: c.type,
  choices: c.choices, difficulty: c.difficulty, points: c.points,
});

export function checkAnswer(c, answer) {
  if (typeof answer !== 'string' || answer.length > 200) return false;
  const n = (s) => String(s).trim().toUpperCase().replace(/\s+/g, ' ');
  return n(answer) === n(c.answer);
}
