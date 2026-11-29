// Helpers to build realistic (but 100% fictional) puzzle data for missions.
import { mulberry32, pick, randInt } from '../shared/rng.js';
import { hexEnc } from '../shared/codec.js';

/** Returns a formatter: sec offset -> "YYYY-MM-DD HH:MM:SS" relative to baseISO (UTC). */
export function clock(baseISO) {
  const base = Date.parse(baseISO + 'Z');
  return (sec) => new Date(base + sec * 1000).toISOString().replace('T', ' ').slice(0, 19);
}

/** Build a log from [sec, text] entries + noise generators, sorted by time. */
export function buildLog(baseISO, events, noise = { count: 0 }, seed = 1) {
  const fmt = clock(baseISO);
  const r = mulberry32(seed);
  const all = [...events];
  for (let i = 0; i < (noise.count || 0); i++) {
    const sec = randInt(r, noise.from ?? 0, noise.to ?? 3600);
    all.push([sec, noise.make(r)]);
  }
  all.sort((a, b) => a[0] - b[0]);
  return all.map(([sec, text]) => `${fmt(sec)} ${text}`);
}

export const authNoise = (host, users, ips) => (r) => {
  const u = pick(r, users);
  const ip = pick(r, ips);
  return pick(r, [
    `${host} sshd[${randInt(r, 1000, 9999)}]: Accepted publickey for ${u} from ${ip} port ${randInt(r, 40000, 65000)} ssh2`,
    `${host} sshd[${randInt(r, 1000, 9999)}]: pam_unix(sshd:session): session closed for user ${u}`,
    `${host} CRON[${randInt(r, 1000, 9999)}]: (root) CMD (/usr/local/bin/backup.sh)`,
    `${host} systemd[1]: Started Daily apt download activities.`,
  ]);
};

export const webNoise = (ips) => (r) => {
  const ip = pick(r, ips);
  const path = pick(r, ['/', '/index.php', '/products.php?id=' + randInt(r, 1, 40), '/about.php', '/contact.php', '/static/style.css', '/images/banner.jpg']);
  return `${ip} "GET ${path} HTTP/1.1" 200 ${randInt(r, 400, 9000)} "Mozilla/5.0"`;
};

/** Classic hex dump (offset | 16 bytes | ascii) from a byte array. */
export function hexDump(bytes) {
  const lines = [];
  for (let off = 0; off < bytes.length; off += 16) {
    const chunk = bytes.slice(off, off + 16);
    const hex = chunk.map((b) => b.toString(16).padStart(2, '0')).join(' ').padEnd(47, ' ');
    const ascii = chunk.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('');
    lines.push(`${off.toString(16).padStart(8, '0')}  ${hex}  |${ascii}|`);
  }
  return lines.join('\n');
}

export const strBytes = (s) => [...s].map((c) => c.charCodeAt(0));

/** DNS-exfiltration packet table: flag hex split into labelled chunks hidden among noise. */
export function dnsExfilPackets(flag, seed) {
  const r = mulberry32(seed);
  const hex = hexEnc(flag);
  const chunks = hex.match(/.{1,8}/g);
  const rows = [];
  let t = 0;
  const noise = () => {
    t += r() * 0.8;
    const kind = randInt(r, 0, 3);
    if (kind === 0) return [t, '10.40.3.21', '10.40.0.53', 'DNS', randInt(r, 60, 90), `Standard query A ${pick(r, ['www.nexacorp.sim', 'cdn.nexacorp.sim', 'updates.osvendor.sim'])}`];
    if (kind === 1) return [t, '10.40.3.' + randInt(r, 10, 99), '192.0.2.' + randInt(r, 2, 200), 'TLSv1.3', randInt(r, 200, 1400), 'Application Data'];
    if (kind === 2) return [t, '10.40.3.1', 'ff:ff:ff:ff:ff:ff', 'ARP', 42, `Who has 10.40.3.${randInt(r, 2, 99)}? Tell 10.40.3.1`];
    return [t, '10.40.3.' + randInt(r, 10, 99), '10.40.0.10', 'TCP', 66, `${randInt(r, 40000, 65000)} → 445 [ACK]`];
  };
  for (let i = 0; i < chunks.length; i++) {
    for (let k = 0; k < randInt(r, 1, 3); k++) rows.push(noise());
    t += r() * 0.5;
    rows.push([t, '10.40.3.77', '10.40.0.53', 'DNS', 70 + chunks[i].length, `Standard query TXT ${i}-${chunks[i]}.x.badcdn.sim`]);
  }
  for (let k = 0; k < 4; k++) rows.push(noise());
  return rows.map((row, i) => ({ no: i + 1, time: row[0].toFixed(3), src: row[1], dst: row[2], proto: row[3], len: row[4], info: row[5] }));
}
