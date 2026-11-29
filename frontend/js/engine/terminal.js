// Hacker Terminal Simulator. Everything here operates on an in-memory FICTIONAL network.
// No command ever touches the real network, file system or any real host.
import { h } from '../core/ui.js';
import { sfx } from '../audio/sfx.js';
import { b64dec, b64enc, hexDec, hexEnc, binDec, binEnc, rot13, reverse, caesar, xorFromHex, urlDec } from '/shared/codec.js';
import { simHash } from '/shared/simhash.js';
import { fnv1a } from '/shared/rng.js';

const IP_RE = /^\d{1,3}(\.\d{1,3}){3}$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DEFAULT_PROCS = [[1, 'root', '/sbin/init'], [213, 'root', '/usr/sbin/sshd -D'], [388, 'root', '/usr/sbin/cron -f'], [512, 'syslog', '/usr/sbin/rsyslogd -n']];

function macFor(ip) {
  const n = fnv1a(ip);
  return ['02', ...[24, 16, 8, 0, 4].map((s) => ((n >>> s) & 0xff).toString(16).padStart(2, '0'))].join(':');
}

function normalizeHost(ip, host, defaultUser) {
  const hostname = host.hostname || 'host-' + ip.split('.').pop();
  const fs = { '/etc/hostname': hostname, '/etc/os-release': `NAME="${host.os || 'CyberOS'}"\nVERSION="5.2 LTS (simulated)"`, '/etc/passwd': 'root:x:0:0:root:/root:/bin/bash\nwww-data:x:33:33::/var/www:/usr/sbin/nologin', '/var/log/syslog': `${hostname} systemd[1]: Started simulated services.`, '/tmp/': '', ...(host.fs || {}) };
  const users = { ...(host.users || {}) };
  for (const u of Object.keys(users)) if (!Object.keys(fs).some((k) => k.startsWith(`/home/${u}/`))) fs[`/home/${u}/`] = '';
  if (host.home && !Object.keys(fs).some((k) => k.startsWith(host.home + '/'))) fs[host.home + '/'] = '';
  return {
    ip, hostname, os: host.os || 'CyberOS 5.2 LTS (simulated)', mac: host.mac || macFor(ip),
    ports: host.ports || [], users, fs, ftpFs: host.ftpFs || null, ftpAnon: !!host.ftpAnon, http: host.http || null,
    processes: [...(host.processes || DEFAULT_PROCS)], malicious: host.malicious || [],
    connections: host.connections || [['tcp', `${ip}:22`, '0.0.0.0:*', 'LISTEN', 'sshd']],
    from: host.from || null, home: host.home || null, defaultUser,
  };
}

// ---------- virtual file system helpers ----------
function resolvePath(cwd, p, home) {
  if (!p || p === '.') return cwd;
  if (p === '~' || p.startsWith('~/')) p = home + p.slice(1);
  const parts = (p.startsWith('/') ? p : cwd + '/' + p).split('/');
  const out = [];
  for (const s of parts) {
    if (!s || s === '.') continue;
    if (s === '..') out.pop();
    else out.push(s);
  }
  return '/' + out.join('/');
}
const isDir = (fs, p) => p === '/' || Object.keys(fs).some((k) => k.startsWith(p + '/'));
const isFile = (fs, p) => !p.endsWith('/') && Object.prototype.hasOwnProperty.call(fs, p) && !isDir(fs, p);
function listDir(fs, p) {
  const prefix = p === '/' ? '/' : p + '/';
  const entries = new Map();
  for (const k of Object.keys(fs)) {
    if (!k.startsWith(prefix)) continue;
    const rest = k.slice(prefix.length);
    if (!rest) continue;
    const [name, ...more] = rest.split('/');
    if (!name) continue;
    const dir = more.length > 0;
    entries.set(name, entries.get(name) || dir);
  }
  return [...entries.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

export class Terminal {
  /**
   * opts: { scenario, mission?, onSubmit?(text), onHint?(), onTrack?(tracks), has?(item), welcome? }
   */
  constructor(root, opts) {
    this.opts = opts;
    const s = opts.scenario;
    this.user0 = s.user || 'operator';
    this.hosts = {};
    for (const [ip, host] of Object.entries(s.hosts)) this.hosts[ip] = normalizeHost(ip, host, this.user0);
    const start = this.hosts[s.start];
    const home = start.home || `/home/${this.user0}`;
    this.stack = [{ ip: s.start, user: this.user0, cwd: home, home, mode: 'shell' }];
    this.tracks = (s.tracks || []).map((t) => ({ ...t, done: false }));
    this.history = [];
    this.hIdx = 0;
    this.busy = false;
    this.pending = null;
    this.fw = {};
    this.cmdCount = 0;
    this.build(root);
    this.banner(s.intro);
  }

  // ---------- DOM ----------
  build(root) {
    this.out = h('div.term-out', { role: 'log', 'aria-live': 'polite' });
    this.promptEl = h('span.prompt');
    this.input = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Terminal input' });
    const chips = ['help', 'ls', 'scan', 'nmap ', 'netstat', 'status', 'objectives', 'clear'].map((c) => h('button', {
      type: 'button', onclick: () => { if (c.endsWith(' ')) { this.input.value = c; this.input.focus(); } else this.run(c); },
    }, c.trim()));
    chips.push(h('button', { type: 'button', onclick: () => this.complete() }, 'TAB'), h('button', { type: 'button', onclick: () => this.histNav(-1) }, '↑'));
    this.el = h('div.term', this.out, h('div.term-in', this.promptEl, this.input), h('div.term-chips', chips));
    this.el.addEventListener('click', (e) => { if (!e.target.closest('button') && !window.getSelection()?.toString()) this.input.focus(); });
    this.input.addEventListener('keydown', (e) => this.onKey(e));
    root.appendChild(this.el);
    this.updatePrompt();
    setTimeout(() => this.input.focus(), 50);
  }

  print(text = '', cls = '') {
    for (const line of String(text).split('\n')) this.out.appendChild(h('div.ln' + (cls ? '.' + cls : ''), line || ' '));
    while (this.out.children.length > 1200) this.out.firstChild.remove();
    this.out.scrollTop = this.out.scrollHeight;
  }
  printParts(parts) {
    const ln = h('div.ln', parts.map(([t, c]) => h('span' + (c ? '.' + c : ''), t)));
    this.out.appendChild(ln);
    this.out.scrollTop = this.out.scrollHeight;
  }

  banner(intro) {
    this.print('CyberOS 5.2 LTS (simulated) — CYBER HACKER training environment', 'accent');
    this.print('All hosts, users and IP addresses below are fictional. Nothing leaves this sandbox.', 'dim');
    if (intro) this.print(intro, 'hl');
    this.print('Type "help" for commands.\n', 'dim');
  }

  get ctx() { return this.stack[this.stack.length - 1]; }
  get host() { return this.hosts[this.ctx.ip]; }
  get fs() { return this.ctx.mode === 'ftp' ? this.host.ftpFs : this.host.fs; }

  updatePrompt() {
    const c = this.ctx;
    if (this.pending) { this.promptEl.textContent = this.pending.label; return; }
    if (c.mode === 'ftp') { this.promptEl.textContent = 'ftp> '; return; }
    const cwd = c.cwd.startsWith(c.home) ? '~' + c.cwd.slice(c.home.length) : c.cwd;
    this.promptEl.textContent = `${c.user}@${this.host.hostname}:${cwd}${c.user === 'root' ? '#' : '$'} `;
  }

  ask(label, secret = false) {
    return new Promise((resolve) => {
      this.pending = { label, resolve, secret };
      this.input.type = secret ? 'password' : 'text';
      this.input.disabled = false;
      this.updatePrompt();
      this.input.focus();
    });
  }

  onKey(e) {
    if (e.key.length === 1 || e.key === 'Backspace') sfx.play('key');
    if (e.key === 'Enter') {
      e.preventDefault();
      const v = this.input.value;
      this.input.value = '';
      sfx.play('enter');
      if (this.pending) {
        const p = this.pending;
        this.pending = null;
        this.input.type = 'text';
        this.print(p.label + (p.secret ? '' : v), 'dim');
        this.updatePrompt();
        p.resolve(v);
        return;
      }
      this.run(v);
    } else if (e.key === 'ArrowUp') { e.preventDefault(); this.histNav(-1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); this.histNav(1); }
    else if (e.key === 'Tab') { e.preventDefault(); this.complete(); }
    else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); this.out.replaceChildren(); }
    else if (e.key === 'c' && e.ctrlKey && !window.getSelection()?.toString()) { this.print('^C', 'dim'); this.input.value = ''; }
  }

  histNav(dir) {
    if (!this.history.length) return;
    this.hIdx = Math.max(0, Math.min(this.history.length, this.hIdx + dir));
    this.input.value = this.history[this.hIdx] || '';
    this.input.focus();
  }

  complete() {
    const v = this.input.value;
    const parts = v.split(/\s+/);
    const last = parts[parts.length - 1] || '';
    let options;
    if (parts.length <= 1) options = Object.keys(COMMANDS).filter((c) => c.startsWith(last));
    else {
      const dirPart = last.includes('/') ? last.slice(0, last.lastIndexOf('/') + 1) : '';
      const base = resolvePath(this.ctx.cwd, dirPart || '.', this.ctx.home);
      options = listDir(this.fs, base).map(([n, d]) => dirPart + n + (d ? '/' : '')).filter((n) => n.startsWith(last));
      if (!options.length) options = Object.values(this.hosts).flatMap((x) => [x.ip, x.hostname]).filter((n) => n.startsWith(last));
    }
    if (options.length === 1) { parts[parts.length - 1] = options[0]; this.input.value = parts.join(' ') + (options[0].endsWith('/') ? '' : ' '); }
    else if (options.length > 1) this.print(options.join('   '), 'dim');
    this.input.focus();
  }

  async run(line) {
    line = line.trim();
    if (this.busy) return;
    this.printParts([[this.promptEl.textContent, 'accent'], [line, 'hl']]);
    if (!line) return;
    this.history.push(line);
    this.hIdx = this.history.length;
    this.cmdCount++;
    const [name, ...args] = line.match(/"[^"]*"|'[^']*'|\S+/g).map((t) => t.replace(/^["']|["']$/g, ''));
    const cmd = COMMANDS[name.toLowerCase()];
    if (!cmd) {
      this.print(`${name}: command not found. Type "help".`, 'err');
      sfx.play('error');
      return;
    }
    this.busy = true;
    this.input.disabled = !this.pending;
    try {
      const ok = await cmd.run.call(this, args, line);
      if (ok !== false) this.track(name.toLowerCase(), args.join(' '));
    } catch (err) {
      console.error(err);
      this.print('Segmentation fault (simulated): ' + err.message, 'err');
    } finally {
      this.busy = false;
      this.input.disabled = false;
      this.updatePrompt();
      this.input.focus();
    }
  }

  track(name, args) {
    let changed = false;
    for (const t of this.tracks) {
      if (t.done) continue;
      if (t.cmd === name && (!t.arg || args.includes(t.arg))) { t.done = true; changed = true; this.print(`[✔ objective] ${t.text}`, 'ok'); sfx.play('beep'); }
    }
    if (changed) this.opts.onTrack?.(this.tracks);
  }

  // ---------- network helpers ----------
  resolveHost(target) {
    if (!target) return null;
    if (this.hosts[target]) return this.hosts[target];
    return Object.values(this.hosts).find((x) => x.hostname === target) || null;
  }
  reach(target, { quiet = false } = {}) {
    const host = this.resolveHost(target);
    if (!host) {
      if (!quiet) {
        if (IP_RE.test(target)) this.print(`${target}: Destination unreachable (outside the simulation sandbox — only fictional hosts exist here).`, 'warn');
        else this.print(`${target}: Name or service not known`, 'err');
      }
      return null;
    }
    if (host.ip === this.ctx.ip) return host;
    if (host.from && !host.from.includes(this.ctx.ip)) {
      if (!quiet) this.print(`connect to ${host.ip}: No route to host (try from another machine)`, 'err');
      return null;
    }
    if (this.fw[this.ctx.ip]?.has(host.ip)) {
      if (!quiet) this.print(`${host.ip}: filtered by local firewall rule`, 'warn');
      return null;
    }
    return host;
  }
  hasPort(host, port) { return host.ports.some((p) => p[0] === port); }
  reachableHosts() {
    return Object.values(this.hosts).filter((x) => x.ip === this.ctx.ip || ((!x.from || x.from.includes(this.ctx.ip)) && !this.fw[this.ctx.ip]?.has(x.ip)));
  }
}

// ======================= COMMANDS =======================
const COMMANDS = {
  help: {
    desc: 'List commands (help <cmd> for details)',
    run(args) {
      if (args[0] && COMMANDS[args[0]]) { this.print(`${args[0]} — ${COMMANDS[args[0]].desc}`, 'accent'); if (COMMANDS[args[0]].usage) this.print('usage: ' + COMMANDS[args[0]].usage, 'dim'); return; }
      const groups = {
        'System': ['whoami', 'hostname', 'id', 'pwd', 'date', 'uname', 'status', 'ps', 'kill', 'history', 'clear'],
        'Files': ['ls', 'cd', 'cat', 'grep', 'find', 'echo'],
        'Network': ['ipconfig', 'ping', 'traceroute', 'scan', 'nmap', 'netstat', 'firewall', 'curl'],
        'Remote access': ['ssh', 'ftp', 'telnet', 'exit'],
        'Crypto': ['decode', 'encode', 'xor', 'hash'],
        'Mission': ['objectives', 'hint', 'submit'],
      };
      for (const [g, cmds] of Object.entries(groups)) {
        this.print(`\n[ ${g} ]`, 'yellow');
        for (const c of cmds) this.print(`  ${c.padEnd(11)} ${COMMANDS[c].desc}`);
      }
      this.print('\nTips: ↑/↓ history · TAB autocomplete · Ctrl+L clear', 'dim');
    },
  },
  man: { desc: 'Alias of help', run(args) { return COMMANDS.help.run.call(this, args); } },
  whoami: { desc: 'Print current user', run() { this.print(this.ctx.user); } },
  id: { desc: 'Print user identity', run() { const u = this.ctx.user; this.print(u === 'root' ? 'uid=0(root) gid=0(root) groups=0(root)' : `uid=1000(${u}) gid=1000(${u}) groups=1000(${u}),27(sudo-sim)`); } },
  hostname: { desc: 'Print host name', run() { this.print(this.host.hostname); } },
  pwd: { desc: 'Print working directory', run() { this.print(this.ctx.cwd); } },
  date: { desc: 'Print date/time', run() { this.print(new Date().toUTCString()); } },
  uname: { desc: 'System information', usage: 'uname [-a]', run(args) { this.print(args[0] === '-a' ? `CyberOS ${this.host.hostname} 6.1.0-sim #1 SMP x86_64 GNU/Linux (simulated)` : 'CyberOS'); } },
  clear: { desc: 'Clear the screen', run() { this.out.replaceChildren(); } },
  history: { desc: 'Command history', run() { this.history.forEach((c, i) => this.print(`${String(i + 1).padStart(4)}  ${c}`)); } },
  echo: { desc: 'Print text', run(args) { this.print(args.join(' ')); } },

  ls: {
    desc: 'List directory', usage: 'ls [-la] [path]',
    run(args) {
      const flags = args.filter((a) => a.startsWith('-')).join('');
      const target = args.find((a) => !a.startsWith('-'));
      const p = resolvePath(this.ctx.cwd, target, this.ctx.home);
      if (isFile(this.fs, p)) { this.print(target); return; }
      if (!isDir(this.fs, p)) { this.print(`ls: cannot access '${target}': No such file or directory`, 'err'); return false; }
      const all = flags.includes('a');
      const entries = listDir(this.fs, p).filter(([n]) => all || !n.startsWith('.'));
      if (flags.includes('l')) {
        this.print(`total ${entries.length * 4}`);
        for (const [n, d] of entries) {
          const size = d ? 4096 : String(this.fs[p === '/' ? '/' + n : p + '/' + n] || '').length;
          this.printParts([[`${d ? 'drwxr-xr-x' : '-rw-r--r--'} 1 ${this.ctx.user.padEnd(9)} ${String(size).padStart(6)} Nov 29 03:34 `, ''], [n, d ? 'dir' : '']]);
        }
      } else if (entries.length) {
        this.printParts(entries.flatMap(([n, d]) => [[n + (d ? '/' : ''), d ? 'dir' : ''], ['   ', '']]));
      }
    },
  },
  dir: { desc: 'Alias of ls', run(args) { return COMMANDS.ls.run.call(this, args); } },
  cd: {
    desc: 'Change directory', usage: 'cd <path>',
    run(args) {
      const p = resolvePath(this.ctx.cwd, args[0] || this.ctx.home, this.ctx.home);
      if (!isDir(this.fs, p)) { this.print(`cd: ${args[0]}: No such directory`, 'err'); return false; }
      this.ctx.cwd = p;
    },
  },
  cat: {
    desc: 'Print file contents', usage: 'cat <file>',
    run(args) {
      if (!args.length) { this.print('usage: cat <file>', 'err'); return false; }
      let ok = true;
      for (const a of args) {
        const p = resolvePath(this.ctx.cwd, a, this.ctx.home);
        if (isFile(this.fs, p)) this.print(this.fs[p]);
        else if (isDir(this.fs, p)) { this.print(`cat: ${a}: Is a directory`, 'err'); ok = false; }
        else { this.print(`cat: ${a}: No such file or directory`, 'err'); ok = false; }
      }
      return ok;
    },
  },
  get: { desc: 'Download file (FTP) — prints it', run(args) { if (this.ctx.mode === 'ftp') this.print('200 PORT command successful.\n150 Opening BINARY mode data connection.', 'dim'); const r = COMMANDS.cat.run.call(this, args); if (this.ctx.mode === 'ftp' && r !== false) this.print('226 Transfer complete.', 'dim'); return r; } },
  grep: {
    desc: 'Search text in a file', usage: 'grep <pattern> <file>',
    run(args) {
      const [pat, file] = args;
      if (!pat || !file) { this.print('usage: grep <pattern> <file>', 'err'); return false; }
      const p = resolvePath(this.ctx.cwd, file, this.ctx.home);
      if (!isFile(this.fs, p)) { this.print(`grep: ${file}: No such file`, 'err'); return false; }
      const lines = String(this.fs[p]).split('\n').filter((l) => l.toLowerCase().includes(pat.toLowerCase()));
      lines.forEach((l) => this.print(l, 'yellow'));
      if (!lines.length) this.print('(no matches)', 'dim');
    },
  },
  find: {
    desc: 'Find files by name', usage: 'find [path] -name <text>',
    run(args) {
      const i = args.indexOf('-name');
      const pat = (i >= 0 ? args[i + 1] : args[args.length - 1] || '').replace(/\*/g, '').toLowerCase();
      const base = resolvePath(this.ctx.cwd, i > 0 ? args[0] : '/', this.ctx.home);
      const hits = Object.keys(this.fs).filter((k) => k.startsWith(base === '/' ? '/' : base + '/') && !k.endsWith('/') && k.split('/').pop().toLowerCase().includes(pat));
      hits.forEach((k) => this.print(k));
      if (!hits.length) this.print('(nothing found)', 'dim');
    },
  },

  ipconfig: {
    desc: 'Show network interface',
    run() {
      const ip = this.ctx.ip;
      const gw = ip.split('.').slice(0, 3).join('.') + '.1';
      this.print(`eth0: flags=4163<UP,BROADCAST,RUNNING,MULTICAST>  mtu 1500\n      inet ${ip}  netmask 255.255.255.0  broadcast ${gw.replace(/\.1$/, '.255')}\n      ether ${this.host.mac}\n      gateway ${gw}  (virtual interface)`);
    },
  },
  ifconfig: { desc: 'Alias of ipconfig', run() { return COMMANDS.ipconfig.run.call(this); } },
  ping: {
    desc: 'ICMP echo to a host', usage: 'ping <host> [-c n]',
    async run(args) {
      const target = args.find((a) => !a.startsWith('-') && !/^\d+$/.test(a) || IP_RE.test(a));
      const ci = args.indexOf('-c');
      const n = Math.min(10, ci >= 0 ? Number(args[ci + 1]) || 4 : 4);
      if (!target) { this.print('usage: ping <host>', 'err'); return false; }
      const host = this.reach(target);
      if (!host) return false;
      this.print(`PING ${host.hostname} (${host.ip}) 56(84) bytes of data.`);
      const base = host.from ? 4 : 0.4;
      for (let i = 1; i <= n; i++) {
        await sleep(350);
        this.print(`64 bytes from ${host.ip}: icmp_seq=${i} ttl=64 time=${(base + Math.random() * 1.5).toFixed(2)} ms`);
      }
      this.print(`--- ${host.ip} ping statistics ---\n${n} packets transmitted, ${n} received, 0% packet loss`, 'ok');
    },
  },
  traceroute: {
    desc: 'Trace route to a host', usage: 'traceroute <host>',
    async run(args) {
      const host = this.reach(args[0]);
      if (!host) return false;
      const mine = this.ctx.ip.split('.').slice(0, 3).join('.');
      const theirs = host.ip.split('.').slice(0, 3).join('.');
      const hops = mine === theirs ? [host.ip] : [mine + '.1', theirs + '.1', host.ip];
      this.print(`traceroute to ${host.hostname} (${host.ip}), 30 hops max`);
      for (let i = 0; i < hops.length; i++) {
        await sleep(300);
        const hh = this.hosts[hops[i]];
        this.print(` ${i + 1}  ${hh ? hh.hostname : 'gateway'} (${hops[i]})  ${(0.5 + i * 1.3 + Math.random()).toFixed(3)} ms`);
      }
    },
  },
  scan: {
    desc: 'Quick ARP sweep of the local /24',
    async run() {
      const net = this.ctx.ip.split('.').slice(0, 3).join('.');
      this.print(`Scanning ${net}.0/24 (ARP sweep, simulated)...`, 'dim');
      sfx.play('scan');
      const found = this.reachableHosts().filter((x) => x.ip.startsWith(net + '.'));
      for (const x of found) { await sleep(180); this.print(`  ${x.ip.padEnd(16)} ${x.mac}   ${x.hostname}`); }
      this.print(`${found.length} hosts up.`, 'ok');
    },
  },
  nmap: {
    desc: 'Port scanner (simulated)', usage: 'nmap [-sV] [-sn] [-p ports] <ip|host|x.x.x.0/24>',
    async run(args) {
      const target = args.find((a, i) => !a.startsWith('-') && args[i - 1] !== '-p');
      if (!target) { this.print('usage: nmap [-sV] [-sn] [-p 22,80] <target>', 'err'); return false; }
      const sV = args.includes('-sV') || args.includes('-A') || this.opts.has?.('virtual_scanner');
      const sn = args.includes('-sn');
      const pi = args.indexOf('-p');
      const portFilter = pi >= 0 ? (args[pi + 1] || '').split(',').map(Number).filter(Boolean) : null;
      let targets;
      if (target.includes('/')) {
        const [net, bits] = target.split('/');
        const keep = Number(bits) >= 24 ? 3 : Number(bits) >= 16 ? 2 : 1;
        const prefix = net.split('.').slice(0, keep).join('.') + '.';
        targets = this.reachableHosts().filter((x) => x.ip.startsWith(prefix));
        if (!Object.values(this.hosts).some((x) => x.ip.startsWith(prefix))) this.print(`Note: ${target} is outside the simulation range.`, 'warn');
      } else {
        const host = this.reach(target);
        if (!host) return false;
        targets = [host];
      }
      const fast = this.opts.has?.('virtual_scanner');
      this.print(`Starting Nmap-sim 7.94 ( simulated ) at ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`, 'dim');
      sfx.play('scan');
      const t0 = Date.now();
      for (const x of targets) {
        await sleep(fast ? 120 : 380);
        this.print(`\nNmap scan report for ${x.hostname} (${x.ip})`, 'accent');
        this.print(`Host is up (0.00${Math.floor(Math.random() * 90 + 10)}s latency).`);
        if (sn) continue;
        const ports = x.ports.filter((p) => !portFilter || portFilter.includes(p[0]));
        if (!ports.length) { this.print('All 1000 scanned ports on this host are closed', 'dim'); continue; }
        this.print('PORT       STATE  SERVICE        ' + (sV ? 'VERSION' : ''), 'dim');
        for (const [port, svc, ver] of ports) this.print(`${(port + '/tcp').padEnd(10)} open   ${svc.padEnd(14)} ${sV ? ver || '' : ''}`);
        this.print(`MAC Address: ${x.mac}`, 'dim');
      }
      this.print(`\nNmap done: ${targets.length} IP address(es) (${targets.length} host(s) up) scanned in ${((Date.now() - t0) / 1000).toFixed(2)} seconds`, 'ok');
      if (!sV && !sn) this.print('Tip: add -sV to detect service versions.', 'dim');
    },
  },
  netstat: {
    desc: 'Show network connections', usage: 'netstat [-an]',
    run() {
      this.print('Proto  Local Address           Foreign Address         State        PID/Program', 'dim');
      for (const [proto, l, f, st, prog] of this.host.connections) {
        const pid = parseInt(String(prog), 10);
        if (pid && this.fwKilled?.has(this.ctx.ip + ':' + pid)) continue;
        this.print(`${proto.padEnd(6)} ${l.padEnd(23)} ${f.padEnd(23)} ${st.padEnd(12)} ${prog}`, /4444|8443|6667/.test(f) ? 'warn' : '');
      }
    },
  },
  ps: {
    desc: 'List processes',
    run() {
      this.print('  PID USER       COMMAND', 'dim');
      for (const [pid, user, cmd] of this.host.processes) this.print(`${String(pid).padStart(5)} ${user.padEnd(10)} ${cmd}`, /\/dev\/shm|\/tmp\//.test(cmd) ? 'warn' : '');
    },
  },
  kill: {
    desc: 'Terminate a process', usage: 'kill [-9] <pid>',
    run(args) {
      const pid = Number(args.find((a) => /^\d+$/.test(a)));
      const i = this.host.processes.findIndex((p) => p[0] === pid);
      if (i < 0) { this.print(`kill: (${args.join(' ')}) - No such process`, 'err'); return false; }
      if (this.ctx.user !== 'root' && !this.ctx.user.startsWith('ir_') && this.host.processes[i][1] !== this.ctx.user) { this.print('kill: Operation not permitted', 'err'); return false; }
      if (pid === 1) { this.print('kill: refusing to kill init (that would end the simulation 😉)', 'warn'); return false; }
      const [, , cmd] = this.host.processes.splice(i, 1)[0];
      this.fwKilled = this.fwKilled || new Set();
      this.fwKilled.add(this.ctx.ip + ':' + pid);
      this.print(`[${pid}] terminated: ${cmd}`, this.host.malicious.includes(pid) ? 'ok' : '');
      if (this.host.malicious.includes(pid)) this.print('✔ Malicious implant terminated. Outbound beacon stopped.', 'ok');
    },
  },
  firewall: {
    desc: 'Local firewall (status|list|block <ip>|allow <ip>)', usage: 'firewall status|list|block <ip>|allow <ip>',
    run(args) {
      const set = this.fw[this.ctx.ip] = this.fw[this.ctx.ip] || new Set();
      const [sub, ip] = args;
      if (!sub || sub === 'status') { this.print(`Firewall: ACTIVE (simulated) · default policy: allow outbound · ${set.size} block rule(s)`); return; }
      if (sub === 'list') { if (!set.size) this.print('(no rules)', 'dim'); set.forEach((x) => this.print(`DROP  all  --  ${x}  0.0.0.0/0`)); return; }
      if (sub === 'block' && ip) { set.add(ip); this.print(`Rule added: DROP all from/to ${ip}`, 'ok'); return; }
      if (sub === 'allow' && ip) { set.delete(ip); this.print(`Rule removed for ${ip}`, 'ok'); return; }
      this.print('usage: firewall status|list|block <ip>|allow <ip>', 'err');
      return false;
    },
  },
  status: {
    desc: 'System & mission status',
    run() {
      const c = this.ctx;
      this.print('══════ SYSTEM STATUS ══════', 'accent');
      this.print(`Host      : ${this.host.hostname} (${c.ip})\nUser      : ${c.user}\nSession   : ${this.stack.length > 1 ? 'remote (depth ' + (this.stack.length - 1) + ')' : 'local'}\nCPU / MEM : ${(5 + Math.random() * 30).toFixed(0)}% / ${(30 + Math.random() * 40).toFixed(0)}%\nCommands  : ${this.cmdCount}`);
      if (this.opts.mission) {
        this.print(`Mission   : ${this.opts.mission.id} · ${this.opts.mission.title}`, 'yellow');
        COMMANDS.objectives.run.call(this);
      } else this.print('Mission   : none (free-play sandbox)', 'dim');
    },
  },
  objectives: {
    desc: 'Show mission objectives',
    run() {
      if (!this.tracks.length) { this.print('No tracked objectives (free-play).', 'dim'); return; }
      for (const t of this.tracks) this.print(`  [${t.done ? '✔' : ' '}] ${t.text}`, t.done ? 'ok' : '');
      this.print('  [ ] Submit the flag: submit FLAG{...}');
    },
  },

  ssh: {
    desc: 'Secure shell to a host', usage: 'ssh user@host',
    async run(args) {
      if (!args[0]) { this.print('usage: ssh user@host', 'err'); return false; }
      const [user, target] = args[0].includes('@') ? args[0].split('@') : [this.ctx.user, args[0]];
      const host = this.reach(target);
      if (!host) return false;
      if (!this.hasPort(host, 22)) { this.print(`ssh: connect to host ${host.ip} port 22: Connection refused`, 'err'); return false; }
      this.print(`Connecting to ${host.ip}:22 ...`, 'dim');
      await sleep(400);
      for (let attempt = 0; attempt < 3; attempt++) {
        const pw = await this.ask(`${user}@${host.ip}'s password: `, true);
        await sleep(300);
        if (host.users[user] !== undefined && host.users[user] === pw) {
          const home = user === 'root' ? '/root' : `/home/${user}`;
          this.stack.push({ ip: host.ip, user, cwd: isDir(host.fs, home) ? home : '/', home, mode: 'shell' });
          this.print(`Welcome to ${host.os} — ${host.hostname}\nLast login: ${new Date(Date.now() - 86400000).toUTCString()} from 10.0.0.2\n(type "exit" to disconnect)`, 'ok');
          sfx.play('success');
          return;
        }
        this.print('Permission denied, please try again.', 'err');
        sfx.play('error');
      }
      this.print(`${user}@${host.ip}: Permission denied (publickey,password).`, 'err');
      return false;
    },
  },
  ftp: {
    desc: 'FTP client', usage: 'ftp <host>',
    async run(args) {
      const host = this.reach(args[0]);
      if (!host) return false;
      if (!this.hasPort(host, 21) || !host.ftpFs) { this.print(`ftp: connect: Connection refused`, 'err'); return false; }
      this.print(`Connected to ${host.ip}.\n220 (${host.ports.find((p) => p[0] === 21)?.[2] || 'ftpd'})`);
      const name = (await this.ask(`Name (${host.ip}:${this.ctx.user}): `)).trim();
      const pw = await this.ask('Password: ', true);
      await sleep(300);
      const anon = host.ftpAnon && ['anonymous', 'ftp'].includes(name.toLowerCase());
      if (anon || (host.users[name] !== undefined && host.users[name] === pw)) {
        this.stack.push({ ip: host.ip, user: name || 'ftp', cwd: '/', home: '/', mode: 'ftp' });
        this.print('230 Login successful.\nRemote system type is UNIX. Commands: ls, cd, pwd, get <file>, cat <file>, bye', 'ok');
        return;
      }
      this.print('530 Login incorrect.', 'err');
      return false;
    },
  },
  telnet: {
    desc: 'Telnet client (plaintext!)', usage: 'telnet <host>',
    async run(args) {
      const host = this.reach(args[0]);
      if (!host) return false;
      if (!this.hasPort(host, 23)) { this.print(`telnet: Unable to connect to remote host: Connection refused`, 'err'); return false; }
      this.print(`Trying ${host.ip}...\nConnected to ${host.hostname}.\n⚠ Telnet sends everything in plaintext.`, 'warn');
      const user = (await this.ask('login: ')).trim();
      const pw = await this.ask('Password: ', true);
      if (host.users[user] !== undefined && host.users[user] === pw) {
        this.stack.push({ ip: host.ip, user, cwd: '/', home: '/', mode: 'shell' });
        this.print(`BusyBox built-in shell. Welcome ${user}.`, 'ok');
        return;
      }
      this.print('Login incorrect', 'err');
      return false;
    },
  },
  curl: {
    desc: 'HTTP client', usage: 'curl http://host[:port]/path',
    async run(args) {
      const url = args.find((a) => !a.startsWith('-'));
      if (!url) { this.print('usage: curl http://host/path', 'err'); return false; }
      const m = url.match(/^(https?:\/\/)?([^/:]+)(?::(\d+))?(\/.*)?$/);
      if (!m) { this.print('curl: (3) URL malformed', 'err'); return false; }
      const host = this.reach(m[2]);
      if (!host) return false;
      const port = Number(m[3]) || (m[1] === 'https://' ? 443 : 80);
      await sleep(250);
      if (!this.hasPort(host, port) || !host.http) { this.print(`curl: (7) Failed to connect to ${host.ip} port ${port}: Connection refused`, 'err'); return false; }
      const path = m[4] || '/';
      const body = host.http[path];
      if (body === undefined) { this.print('<html><h1>404 Not Found</h1></html>', 'warn'); return true; }
      this.print(body);
    },
  },
  exit: {
    desc: 'Close remote session',
    run() {
      if (this.stack.length > 1) {
        const c = this.stack.pop();
        this.print(c.mode === 'ftp' ? '221 Goodbye.' : `Connection to ${c.ip} closed.`, 'dim');
      } else this.print(this.opts.mission ? 'Local shell. Use the Abort button to leave the mission.' : 'This is your local shell. Navigate with the top menu to leave.', 'dim');
    },
  },
  logout: { desc: 'Alias of exit', run() { return COMMANDS.exit.run.call(this); } },
  bye: { desc: 'Alias of exit (FTP)', run() { return COMMANDS.exit.run.call(this); } },

  decode: {
    desc: 'Decode: base64|hex|bin|rot13|reverse|url|caesar <n>', usage: 'decode <scheme> <text>',
    run(args) {
      let [scheme, ...rest] = args;
      let shift = 0;
      if (scheme === 'caesar') { shift = Number(rest.shift()) || 0; }
      const text = rest.join(' ');
      if (!scheme || !text) { this.print('usage: decode base64|hex|bin|rot13|reverse|url|caesar <n> <text>', 'err'); return false; }
      const map = { base64: b64dec, b64: b64dec, hex: hexDec, bin: binDec, binary: binDec, rot13, reverse, rev: reverse, url: urlDec, caesar: (t) => caesar(t, -shift) };
      const fn = map[scheme.toLowerCase()];
      if (!fn) { this.print(`decode: unknown scheme "${scheme}"`, 'err'); return false; }
      try { this.print(fn(text), 'ok'); } catch { this.print('decode: invalid input', 'err'); return false; }
    },
  },
  encode: {
    desc: 'Encode: base64|hex|bin|rot13|reverse', usage: 'encode <scheme> <text>',
    run(args) {
      const [scheme, ...rest] = args;
      const map = { base64: b64enc, b64: b64enc, hex: hexEnc, bin: binEnc, binary: binEnc, rot13, reverse };
      const fn = map[scheme?.toLowerCase()];
      if (!fn || !rest.length) { this.print('usage: encode base64|hex|bin|rot13|reverse <text>', 'err'); return false; }
      try { this.print(fn(rest.join(' ')), 'ok'); } catch { this.print('encode: ASCII text only', 'err'); return false; }
    },
  },
  xor: {
    desc: 'XOR-decode hex bytes with a 1-byte key', usage: 'xor <hex> <key (e.g. 0x5A or 90)>',
    run(args) {
      const [hex, key] = args;
      const k = key?.toLowerCase().startsWith('0x') ? parseInt(key, 16) : Number(key);
      if (!hex || Number.isNaN(k)) { this.print('usage: xor <hex> <key>', 'err'); return false; }
      this.print(xorFromHex(hex, k), 'ok');
    },
  },
  hash: { desc: 'Compute fictional SIMHASH-64 of text', usage: 'hash <text>', run(args) { this.print(`SIMHASH-64: ${simHash(args.join(' '))}`); } },
  sudo: {
    desc: 'Run as root (good luck)',
    async run() {
      await this.ask(`[sudo] password for ${this.ctx.user}: `, true);
      await sleep(500);
      this.print(`${this.ctx.user} is not in the sudoers file. This incident will be reported. 😈`, 'err');
      return false;
    },
  },
  matrix: { desc: 'Follow the white rabbit', run() { window.matrixFx?.burst(); this.print('Wake up, operator... 🐇', 'ok'); } },
  hint: {
    desc: 'Request a mission hint (costs score)',
    async run() {
      if (!this.opts.onHint) { this.print('No active mission.', 'dim'); return; }
      const r = await this.opts.onHint();
      if (r?.hint) this.print('💡 ' + r.hint, 'yellow');
    },
  },
  submit: {
    desc: 'Submit a flag to mission control', usage: 'submit FLAG{...}',
    async run(args) {
      const flag = args.join(' ').trim();
      if (!flag) { this.print('usage: submit FLAG{...}', 'err'); return false; }
      if (!this.opts.onSubmit) { this.print('No active mission. Flags in the free sandbox are for practice only.', 'dim'); return; }
      this.print('Transmitting flag to mission control...', 'dim');
      const r = await this.opts.onSubmit(flag);
      if (r?.success) this.print('█ ACCESS GRANTED █  Flag accepted.', 'ok');
      else if (r && !r.error) this.print('✗ ' + (r.feedback || 'Flag rejected.'), 'err');
    },
  },
  missions: { desc: 'Open the Mission Center', run() { location.hash = '/missions'; } },
};
