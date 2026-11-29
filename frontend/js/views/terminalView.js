// Free-play Hacker Terminal (sandbox "Training Range") + list of terminal missions.
import { h } from '../core/ui.js';
import { store } from '../core/store.js';
import { Terminal } from '../engine/terminal.js';
import { missionCard } from './missions.js';

const SANDBOX = {
  user: 'ghost', start: '10.13.37.42',
  intro: 'FREE-PLAY TRAINING RANGE — explore 10.13.37.0/24. Try: scan, nmap 10.13.37.0/24, ssh guest@10.13.37.10 (password: guest)',
  hosts: {
    '10.13.37.42': {
      hostname: 'ghost-rig', home: '/home/ghost',
      fs: {
        '/home/ghost/welcome.txt': 'Welcome to the free-play range.\nNothing here is real and nothing is scored.\n\nChallenges:\n  1. Find the guest server and log in (guest/guest)\n  2. Read the secret in the web server robots.txt\n  3. Decode the message in /home/ghost/intercept.b64\n  4. Find the process that should not be running on 10.13.37.66',
        '/home/ghost/intercept.b64': 'WW91IGFyZSByZWFkeSBmb3IgdGhlIHJlYWwgbWlzc2lvbnMu',
        '/home/ghost/tools/cheatsheet.md': '# Cheatsheet\nnmap -sV <ip>\nssh user@host\ncurl http://host/robots.txt\ndecode base64 <text>\nxor <hex> <key>',
      },
    },
    '10.13.37.1': { hostname: 'range-gw', ports: [[53, 'domain', 'dnsmasq 2.89'], [443, 'https', 'admin (closed to you)']] },
    '10.13.37.10': {
      hostname: 'guest-srv', ports: [[22, 'ssh', 'OpenSSH 9.6']], users: { guest: 'guest' },
      fs: { '/home/guest/notes.txt': 'Nice, you got in! Next: the web server at 10.13.37.20 has a robots.txt.', '/home/guest/.hidden_tip': 'ls -la shows dotfiles. Good habit!' },
    },
    '10.13.37.20': {
      hostname: 'range-web', ports: [[80, 'http', 'nginx 1.25'], [22, 'ssh', 'OpenSSH 9.6']],
      http: { '/': '<h1>Training Range</h1>', '/robots.txt': 'User-agent: *\nDisallow: /secret-area/', '/secret-area/': 'PRACTICE{robots_txt_is_not_security}' },
    },
    '10.13.37.66': {
      hostname: 'iot-thermo', ports: [[23, 'telnet', 'BusyBox telnetd'], [80, 'http', 'thermostat ui']], users: { admin: 'admin' },
      processes: [[1, 'root', '/sbin/init'], [77, 'root', '/bin/thermostatd'], [1337, 'root', '/tmp/.x/miner --pool pool.mining.sim']], malicious: [1337],
      http: { '/': '<h1>SmartThermo 2000</h1><p>Default login: admin/admin (please change!)</p>' },
    },
  },
};

export function terminalView(root) {
  const termHost = h('div');
  const missions = store.missions.filter((m) => m.type === 'terminal');
  root.append(
    h('div.page-head', h('div', h('h1', '⌨ Hacker Terminal'), h('div.sub', 'Free-play sandbox. Missions with flags and rewards are listed below.')),
      h('a.btn.sm', { href: '#/mode/terminal' }, 'Terminal missions ›')),
    h('div.term-layout', termHost,
      h('div.side-stack',
        h('div.panel', h('h3', 'Training Range'), h('p.dim', { style: { fontSize: '.9rem' } }, 'Subnet 10.13.37.0/24 · 5 fictional hosts. Read welcome.txt for practice challenges.')),
        h('div.panel', h('h3', 'Common commands'), h('div.mono.dim', { style: { fontSize: '.82rem', whiteSpace: 'pre-wrap' } }, 'help · whoami · ls -la · cat\nscan · nmap -sV · ping · traceroute\nnetstat · ps · kill · firewall\nssh · ftp · telnet · curl · exit\ndecode · encode · xor · hash\nstatus · history · clear')))),
    h('div.desk-label.mt', '[ TERMINAL MISSIONS ]'),
    h('div.mission-grid', missions.map(missionCard)));
  document.documentElement.style.setProperty('--term-size', (store.settings.termSize || 14) + 'px');
  new Terminal(termHost, { scenario: SANDBOX, has: (i) => store.has(i) });
}
