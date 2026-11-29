// Deterministic traffic generator + scorer for Firewall Defense.
// The server regenerates the exact same traffic from the session seed and re-scores the
// player's decisions, so the score cannot be forged by the client.
import { mulberry32, pick, randInt } from './rng.js';

const COUNTRIES = ['NL', 'US', 'SG', 'DE', 'BR', 'JP', 'FR', 'IN', 'ZA', 'CA'];

const BENIGN = [
  (r) => ({ port: 443, proto: 'TCP', flags: 'ACK', rps: randInt(r, 1, 12), desc: 'HTTPS web request',
    payload: pick(r, ['GET /index.html', 'GET /products?page=2', 'POST /api/cart', 'GET /static/app.js', 'GET /images/logo.png']) }),
  (r) => ({ port: 80, proto: 'TCP', flags: 'ACK', rps: randInt(r, 1, 10), desc: 'HTTP web request',
    payload: pick(r, ['GET /', 'GET /about', 'GET /blog/security-tips', 'GET /contact']) }),
  (r) => ({ port: 53, proto: 'UDP', flags: '-', rps: randInt(r, 2, 25), desc: 'DNS lookup',
    payload: 'DNS A? ' + pick(r, ['cdn.nexacorp.sim', 'mail.nexacorp.sim', 'www.nexacorp.sim']) }),
  (r) => ({ port: 25, proto: 'TCP', flags: 'PSH', rps: randInt(r, 1, 4), desc: 'Inbound e-mail',
    payload: 'SMTP MAIL FROM:<partner@supplier.sim>' }),
  (r) => ({ port: 1194, proto: 'UDP', flags: '-', rps: randInt(r, 1, 4), desc: 'Employee VPN',
    payload: 'VPN handshake (employee cert)' }),
  (r) => ({ port: 123, proto: 'UDP', flags: '-', rps: 1, desc: 'Time sync', payload: 'NTP time sync' }),
];

const ATTACKS = {
  bruteforce: (r) => ({ port: pick(r, [22, 23, 3389]), proto: 'TCP', flags: 'PSH', rps: randInt(r, 20, 60), damage: 12, kind: 'Brute force',
    payload: pick(r, ['login root / 123456', 'login admin / admin', 'login root / toor', 'RDP auth failed x14']) }),
  portscan: (r) => ({ port: randInt(r, 1, 1024), proto: 'TCP', flags: 'SYN', rps: randInt(r, 80, 200), damage: 6, kind: 'Port scan',
    payload: '(no payload) half-open probe' }),
  synflood: (r) => ({ port: 443, proto: 'TCP', flags: 'SYN', rps: randInt(r, 800, 5000), damage: 10, kind: 'SYN flood',
    payload: '(no payload) SYN' }),
  sqli: (r) => ({ port: pick(r, [80, 443]), proto: 'TCP', flags: 'PSH', rps: randInt(r, 1, 10), damage: 18, kind: 'SQL injection',
    payload: pick(r, ["GET /login?user=admin'--", 'GET /item?id=1 UNION SELECT password FROM users', "POST /search q=' OR '1'='1"]) }),
  xss: (r) => ({ port: pick(r, [80, 443]), proto: 'TCP', flags: 'PSH', rps: randInt(r, 1, 8), damage: 12, kind: 'XSS',
    payload: pick(r, ['POST /comment <script>document.cookie</script>', 'GET /search?q=<img src=x onerror=alert(1)>']) }),
  c2: (r) => ({ port: pick(r, [4444, 6667, 8443]), proto: 'TCP', flags: 'PSH', rps: randInt(r, 1, 3), damage: 20, kind: 'C2 callback',
    payload: pick(r, ['beacon id=7f3a sleep=60', 'IRC JOIN #botnet', 'reverse shell handshake']) }),
  malware: (r) => ({ port: 80, proto: 'TCP', flags: 'PSH', rps: randInt(r, 1, 4), damage: 16, kind: 'Malware delivery',
    payload: pick(r, ['GET /payload/update.exe', 'GET /dl/invoice.pdf.exe']) }),
};

export const ATTACK_TYPES = Object.keys(ATTACKS);

function benignIp(r) {
  return r() < 0.5 ? `192.0.2.${randInt(r, 2, 254)}` : `100.64.${randInt(r, 0, 255)}.${randInt(r, 1, 254)}`;
}

/**
 * cfg: { duration (s), rate (conn/s), attackRatio, attackTypes[], travel (ms),
 *        threatIntel ['198.51.100.0/24'], cleanAttackRatio }
 */
export function generateTraffic(seed, cfg) {
  const r = mulberry32(seed);
  const count = Math.round(cfg.duration * cfg.rate);
  const intel = (cfg.threatIntel || ['198.51.100.0/24']).map((c) => c.split('.').slice(0, 3).join('.') + '.');
  const types = cfg.attackTypes?.length ? cfg.attackTypes : ['bruteforce'];
  const maxT = cfg.duration * 1000 - cfg.travel;
  const conns = [];
  let scanner = null; // port scans come from a single IP for realism
  for (let i = 0; i < count; i++) {
    const t = Math.round(500 + r() * (maxT - 500));
    const isAttack = r() < cfg.attackRatio;
    let c;
    if (isAttack) {
      const type = pick(r, types);
      c = { ...ATTACKS[type](r), label: 'attack', type };
      if (type === 'portscan') {
        scanner = scanner || `${pick(r, intel)}${randInt(r, 2, 254)}`;
        c.src = scanner;
      } else {
        c.src = r() < (cfg.cleanAttackRatio || 0) ? benignIp(r) : `${pick(r, intel)}${randInt(r, 2, 254)}`;
      }
      c.desc = c.kind;
    } else {
      c = { ...pick(r, BENIGN)(r), label: 'benign', damage: 0, kind: 'Legitimate' };
      c.src = benignIp(r);
    }
    c.country = pick(r, COUNTRIES);
    c.t = t;
    conns.push(c);
  }
  conns.sort((a, b) => a.t - b.t);
  conns.forEach((c, i) => { c.id = i; });
  return conns;
}

export function scoreFirewall(conns, decisions, maxHp) {
  let hp = maxHp;
  let blocked = 0, missed = 0, falseBlocks = 0, allowed = 0, attacks = 0;
  for (const c of conns) {
    const block = decisions?.[c.id] === 'block';
    if (c.label === 'attack') {
      attacks++;
      if (block) blocked++;
      else { missed++; hp -= c.damage; }
    } else if (block) falseBlocks++;
    else allowed++;
  }
  const total = conns.length || 1;
  return {
    hp: Math.max(0, hp), maxHp, blocked, missed, falseBlocks, allowed, attacks, total,
    accuracy: (blocked + allowed) / total,
  };
}
