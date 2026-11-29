// TIER 3 - INTERMEDIATE
import { b64enc } from '../shared/codec.js';
import { simHash } from '../shared/simhash.js';
import { buildLog, authNoise } from './helpers.js';

const I5_AUTH = buildLog('2026-10-14 23:00:00', [
  [2100, 'hq-srv02 sshd[7781]: Accepted password for jmorris from 10.30.9.14 port 50122 ssh2'],
  [2460, 'hq-srv02 useradd[7802]: new user: name=svc_backup2, UID=1007, GID=1007, home=/home/svc_backup2, shell=/bin/bash, by=jmorris'],
  [2480, 'hq-srv02 passwd[7805]: pam_unix(passwd:chauthtok): password changed for svc_backup2'],
  [2640, 'hq-srv02 usermod[7810]: add \'svc_backup2\' to group \'sudo\' by=jmorris'],
  [2900, 'hq-srv02 sshd[7840]: Accepted password for svc_backup2 from 10.30.9.14 port 50190 ssh2'],
  [3780, 'hq-srv02 sudo: svc_backup2 : COMMAND=/usr/bin/truncate -s 0 /var/log/files.log'],
], { count: 14, from: 0, to: 4000, make: authNoise('hq-srv02', ['amartin', 'kchen', 'backup'], ['10.30.9.20', '10.30.9.33']) }, 35);

const I5_VPN = buildLog('2026-10-14 08:00:00', [
  [3600, 'vpn-gw: user=amartin src=192.0.2.71 assigned=10.30.9.20 status=CONNECTED'],
  [5400, 'vpn-gw: user=kchen src=100.64.2.9 assigned=10.30.9.33 status=CONNECTED'],
  [36000, 'vpn-gw: user=amartin status=DISCONNECTED duration=9h'],
  [36500, 'vpn-gw: user=kchen status=DISCONNECTED duration=8h50m'],
  [55500, 'vpn-gw: user=jmorris src=100.64.88.4 assigned=10.30.9.14 status=CONNECTED   (off-hours)'],
]);

const I5_FILES = [
  '2026-10-14 23:52:07 files: user=svc_backup2 READ /srv/finance/payroll_2026.xlsx (4.2 MB)',
  '2026-10-14 23:52:40 files: user=svc_backup2 READ /srv/hr/employee_records.db (1.9 GB)',
  '2026-10-14 23:55:12 files: user=svc_backup2 CREATE /tmp/.cache/arch.tar.gz (2.3 GB)',
  '2026-10-14 23:58:31 netflow: 10.30.9.14 -> 198.51.100.200:22 scp bytes=2.3GB user=svc_backup2',
  '2026-10-15 00:03:02 files: user=svc_backup2 TRUNCATE /var/log/files.log (blocked by append-only, logged)',
  '2026-10-14 16:10:44 files: user=amartin READ /srv/finance/q3_summary.pdf (220 KB)',
  '2026-10-14 11:02:10 files: user=kchen WRITE /srv/eng/roadmap.md (12 KB)',
].sort();

export default [
  {
    id: 'I1', tier: 3, type: 'terminal', title: 'Credential Hunt',
    briefing: 'Authorized test of 10.20.0.0/24. The web server leaks more than it should. Chain the weaknesses: find exposed credentials, pivot to the database server and recover the flag from its backups.',
    objectives: ['Enumerate the web server (curl, robots.txt)', 'SSH into web01 with leaked credentials', 'Find database credentials in the web app config', 'SSH into db01, decode the backup flag'],
    timeLimit: 600, minTime: 20,
    hints: ['Try: curl http://10.20.0.10/robots.txt', 'robots.txt hides /backup/. Try curl http://10.20.0.10/backup/config.bak then ssh deploy@10.20.0.10', 'On web01 read /var/www/html/config.php, ssh to 10.20.0.20, cat /var/backups/flag.b64 and run: decode base64 <text>'],
    validate: { kind: 'flag', answer: 'FLAG{cr3d3nt14l_r3us3_k1lls}' },
    payload: {
      user: 'pentester', start: '10.20.0.15',
      intro: 'Scope: 10.20.0.0/24. Target of interest: web01.',
      tracks: [
        { text: 'Read robots.txt', cmd: 'curl', arg: 'robots' },
        { text: 'SSH into web01', cmd: 'ssh', arg: '10.20.0.10' },
        { text: 'SSH into db01', cmd: 'ssh', arg: '10.20.0.20' },
        { text: 'Decode the flag', cmd: 'decode' },
      ],
      hosts: {
        '10.20.0.15': { hostname: 'kali-sim', home: '/home/pentester', fs: { '/home/pentester/engagement.txt': 'Client: NexaCorp (fictional)\nScope: 10.20.0.0/24\nNotes: web01 = 10.20.0.10. Check what the web server exposes (curl).' } },
        '10.20.0.10': {
          hostname: 'web01', ports: [[22, 'ssh', 'OpenSSH 8.9'], [80, 'http', 'Apache 2.4.57']], users: { deploy: 'Spr1ngB00t!' },
          http: {
            '/': '<html><h1>NexaCorp Careers</h1><p>We are hiring!</p></html>',
            '/robots.txt': 'User-agent: *\nDisallow: /backup/\nDisallow: /admin/',
            '/backup/': 'Index of /backup/\n  config.bak    2026-09-01  1.1K',
            '/backup/config.bak': '# deployment config (DO NOT PUBLISH)\nDEPLOY_HOST=10.20.0.10\nDEPLOY_USER=deploy\nDEPLOY_PASS=Spr1ngB00t!',
          },
          fs: {
            '/var/www/html/index.html': '<h1>NexaCorp Careers</h1>',
            '/var/www/html/config.php': "<?php\n$db_host = '10.20.0.20';\n$db_user = 'dbadmin';\n$db_pass = 'Qu3ryM4ster';\n// same password works for SSH, ugh -- TODO rotate\n?>",
            '/home/deploy/deploy.sh': '#!/bin/bash\nrsync -a ./build/ /var/www/html/',
          },
        },
        '10.20.0.20': {
          hostname: 'db01', ports: [[22, 'ssh', 'OpenSSH 8.9'], [3306, 'mysql', 'MariaDB 10.11']], users: { dbadmin: 'Qu3ryM4ster' },
          fs: { '/var/backups/flag.b64': b64enc('FLAG{cr3d3nt14l_r3us3_k1lls}'), '/var/backups/customers_2026.sql.gz': '<binary data>', '/home/dbadmin/.my.cnf': '[client]\nuser=dbadmin' },
        },
        '10.20.0.1': { hostname: 'gw', ports: [[53, 'domain', 'bind 9.18']] },
      },
    },
  },
  {
    id: 'I2', tier: 3, type: 'password', title: 'Corporate Pattern',
    briefing: 'During an approved audit we found employees follow a predictable password pattern. A sticky note on a monitor read "Season + Year + !". Crack the SIMHASH of the HR manager\'s password to prove the policy must change.',
    objectives: ['Study the profile and the policy', 'Choose the right words and mutations', 'Run the attack on the local wordlist', 'Submit the password'],
    timeLimit: 420, minTime: 10,
    hints: ['Seasons: spring, summer, autumn, winter. The policy requires a capital first letter.', 'Enable Capitalize, Append years and suffix "!".', 'The employee joined in 2024 and loves the "Summer of Security" campaign.'],
    validate: { kind: 'flag', answer: 'Summer2024!', caseSensitive: true },
    payload: {
      variant: 'crack',
      profile: { name: 'Rafael Ortega', role: 'HR Manager, NexaCorp (fictional)', facts: ['Joined NexaCorp in 2024', 'Shared the "Summer of Security" campaign poster', 'Sticky note: "Season + Year + !"', 'Policy: must start with a capital letter and end with a symbol'] },
      hash: simHash('Summer2024!'),
      policy: 'Capital first letter, includes a year, ends with a symbol.',
      clueWords: ['rafael', 'ortega', 'nexacorp', 'spring', 'summer', 'autumn', 'winter', 'security'],
      wordlist: ['password', 'welcome', 'company', 'football', 'dragon', 'monkey', 'qwerty', 'letmein', 'starwars', 'freedom'],
    },
  },
  {
    id: 'I3', tier: 3, type: 'ctf', title: 'Hidden Pixels',
    briefing: 'This innocent-looking gradient image was posted on a training forum. Steganography hides data in plain sight, often in the least significant bit (LSB) of a colour channel. Inspect the bit planes.',
    objectives: ['Load the image into the bit-plane viewer', 'Check each channel and bit', 'Read the hidden text', 'Submit the flag'],
    timeLimit: 360, minTime: 8,
    hints: ['Look at bit 0 (the least significant bit).', 'The red and green channels are just noise.', 'Blue channel, bit 0.'],
    validate: { kind: 'flag', answer: 'FLAG{b1t_pl4n3_r3v34l}' },
    payload: { category: 'Steganography', kind: 'stego', description: 'Image recovered from a training forum post (gradient.png):', hiddenB64: b64enc('FLAG{b1t_pl4n3_r3v34l}'), channel: 2, bit: 0 },
  },
  {
    id: 'I4', tier: 3, type: 'network', title: 'Lateral Movement',
    briefing: 'EDR alerts suggest that malware is beaconing from inside the finance VLAN 10.30.0.0/24. Map the network, inspect traffic and flag every INTERNAL host that is talking to the command-and-control server.',
    objectives: ['Discover the hosts', 'Inspect traffic on each host', 'Identify periodic beacons to an external IP', 'Flag all compromised internal hosts'],
    timeLimit: 480, minTime: 15,
    hints: ['Beacons are small, periodic connections (e.g. every 60 s) to the same external address.', 'Big traffic to the backup server is normal at night.', 'Two hosts beacon to 203.0.113.66:4444.'],
    validate: { kind: 'set', answer: ['10.30.0.41', '10.30.0.57'] },
    payload: {
      objective: 'Flag every internal host beaconing to the C2 server.',
      gateway: '10.30.0.1',
      inventory: [
        { hostname: 'fin-fw', ip: '10.30.0.1' }, { hostname: 'fin-core', ip: '10.30.0.2' }, { hostname: 'backup01', ip: '10.30.0.12' },
        { hostname: 'erp-app', ip: '10.30.0.20' }, { hostname: 'dev-box', ip: '10.30.0.33' }, { hostname: 'fin-ws41', ip: '10.30.0.41' },
        { hostname: 'fin-ws44', ip: '10.30.0.44' }, { hostname: 'fin-ws57', ip: '10.30.0.57' }, { hostname: 'fin-ws60', ip: '10.30.0.60' },
      ],
      nodes: [
        { ip: 'internet', hostname: 'Internet', type: 'internet', external: true },
        { ip: '203.0.113.66', hostname: 'unknown-vps', type: 'server', external: true, os: '?', vendor: 'External', ports: [[4444, 'unknown', '?']], traffic: ['Receives connections from inside the finance VLAN'] },
        { ip: '10.30.0.1', hostname: 'fin-fw', type: 'firewall', os: 'pfSim 2.7', mac: '02:30:00:00:00:01', vendor: 'NetgateSim', ports: [[443, 'https', 'mgmt']], traffic: ['Outbound 4444/tcp allowed (misconfigured "any" rule!)'] },
        { ip: '10.30.0.2', hostname: 'fin-core', type: 'switch', os: 'SwitchOS', mac: '02:30:00:00:00:02', vendor: 'AristaSim', ports: [], traffic: ['Core switching'] },
        { ip: '10.30.0.12', hostname: 'backup01', type: 'server', os: 'Linux 6.1', mac: '02:30:00:00:00:12', vendor: 'SupermicroSim', ports: [[22, 'ssh', 'OpenSSH'], [873, 'rsync', 'rsyncd']], traffic: ['Nightly rsync, 40 GB from erp-app (scheduled 01:00)'] },
        { ip: '10.30.0.20', hostname: 'erp-app', type: 'server', os: 'Linux 6.1', mac: '02:30:00:00:00:20', vendor: 'DellSim', ports: [[443, 'https', 'ERP web'], [5432, 'postgresql', 'PostgreSQL 16']], traffic: ['HTTPS from finance workstations', 'Nightly backup to backup01'] },
        { ip: '10.30.0.33', hostname: 'dev-box', type: 'workstation', os: 'Ubuntu 24.04', mac: '02:30:00:00:00:33', vendor: 'LenovoSim', ports: [[8080, 'http-proxy', 'dev server (node)'], [22, 'ssh', 'OpenSSH']], traffic: ['Developer testing on :8080', 'git pull from code.nexacorp.sim'] },
        { ip: '10.30.0.41', hostname: 'fin-ws41', type: 'workstation', os: 'Windows 11', mac: '02:30:00:00:00:41', vendor: 'HPSim', ports: [[135, 'msrpc', 'RPC'], [445, 'microsoft-ds', 'SMB']], traffic: ['HTTPS to erp-app', 'Every 60 s: 312-byte TCP to 203.0.113.66:4444 (process svchost32.exe)'] },
        { ip: '10.30.0.44', hostname: 'fin-ws44', type: 'workstation', os: 'Windows 11', mac: '02:30:00:00:00:44', vendor: 'HPSim', ports: [[135, 'msrpc', 'RPC']], traffic: ['HTTPS to erp-app', 'Windows Update'] },
        { ip: '10.30.0.57', hostname: 'fin-ws57', type: 'workstation', os: 'Windows 10', mac: '02:30:00:00:00:57', vendor: 'HPSim', ports: [[135, 'msrpc', 'RPC'], [445, 'microsoft-ds', 'SMB'], [5985, 'wsman', 'WinRM']], traffic: ['SMB session from fin-ws41 (admin$ share)', 'Every 60 s: 298-byte TCP to 203.0.113.66:4444 (process svchost32.exe)'] },
        { ip: '10.30.0.60', hostname: 'fin-ws60', type: 'laptop', os: 'Windows 11', mac: '02:30:00:00:00:60', vendor: 'DellSim', ports: [], traffic: ['Teams call', 'HTTPS to erp-app'] },
      ],
      links: [['internet', '10.30.0.1'], ['internet', '203.0.113.66'], ['10.30.0.1', '10.30.0.2'], ['10.30.0.2', '10.30.0.12'], ['10.30.0.2', '10.30.0.20'], ['10.30.0.2', '10.30.0.33'], ['10.30.0.2', '10.30.0.41'], ['10.30.0.2', '10.30.0.44'], ['10.30.0.2', '10.30.0.57'], ['10.30.0.2', '10.30.0.60']],
    },
  },
  {
    id: 'I5', tier: 3, type: 'forensics', title: 'Insider Threat',
    briefing: 'Payroll data appeared on a leak forum (in this fictional scenario). Correlate the VPN, authentication and file-access logs to identify the backdoor account, who created it, and where the data went.',
    objectives: ['Correlate three log sources', 'Identify the fictitious account', 'Identify who created it', 'Find exfiltration destination and time'],
    timeLimit: 540, minTime: 20,
    hints: ['Search auth.log for "useradd".', 'netflow lines in files.log show where large transfers went.', 'Exfil to 198.51.100.200 started at 23:58.'],
    validate: { kind: 'forensics', answers: { q1: 'svc_backup2', q2: 'jmorris', q3: '198.51.100.200', q4: '23:58' }, timeline: ['t1', 't2', 't3', 't4', 't5', 't6'] },
    payload: {
      context: 'Server hq-srv02 (10.30.9.5). All times UTC.',
      sources: { 'vpn.log': I5_VPN, 'auth.log': I5_AUTH, 'files.log': I5_FILES },
      questions: [
        { id: 'q1', text: 'What is the name of the fictitious (backdoor) account?', type: 'text' },
        { id: 'q2', text: 'Which employee created it?', type: 'choice', choices: ['amartin', 'jmorris', 'kchen', 'root'] },
        { id: 'q3', text: 'To which IP was the data exfiltrated?', type: 'text' },
        { id: 'q4', text: 'At what time (HH:MM) did the exfiltration start?', type: 'choice', choices: ['23:41', '23:52', '23:58', '00:15'] },
      ],
      timeline: [
        { id: 't4', text: 'Payroll file read by the new account' },
        { id: 't1', text: 'Off-hours VPN login by the insider' },
        { id: 't6', text: 'Attempt to wipe the file-access log' },
        { id: 't2', text: 'Backdoor account created' },
        { id: 't5', text: 'Large SCP transfer to an external IP' },
        { id: 't3', text: 'Backdoor account added to sudo group' },
      ],
    },
  },
  {
    id: 'I6', tier: 3, type: 'ctf', title: 'Web Security Quiz',
    briefing: 'The Syndicate only accepts operators who understand the OWASP basics. Answer the web security questions correctly to earn the flag.',
    objectives: ['Answer all questions', 'Score at least 80%', 'Collect the flag'],
    timeLimit: 300, minTime: 10,
    hints: ['HttpOnly cookies cannot be read by JavaScript.', 'Changing an ID in a URL to see another user\'s data is IDOR.', 'Parameterized queries are the real fix for SQL injection.'],
    validate: { kind: 'quiz', pass: 0.8, answer: [1, 1, 1, 2, 0, 0], flag: 'FLAG{0w4sp_aw4r3}' },
    payload: {
      category: 'Web Security', kind: 'quiz', description: 'Choose the best answer for each question.',
      questions: [
        { q: 'Which input most likely indicates an SQL injection attempt?', choices: ['<b>hello</b>', "' OR '1'='1' --", '../../etc/passwd', 'admin@site.sim'] },
        { q: 'What is the most effective defense against SQL injection?', choices: ['Hiding error messages', 'Parameterized queries / prepared statements', 'Using HTTPS', 'Longer passwords'] },
        { q: 'Entering <script>alert(1)</script> in a comment field tests for…', choices: ['CSRF', 'Cross-Site Scripting (XSS)', 'SSRF', 'Clickjacking'] },
        { q: 'Which cookie flag prevents JavaScript from reading the cookie?', choices: ['Secure', 'SameSite', 'HttpOnly', 'Domain'] },
        { q: 'Changing /invoice?id=1001 to id=1002 shows another customer\'s invoice. This is…', choices: ['IDOR (Insecure Direct Object Reference)', 'XSS', 'Open redirect', 'Session fixation'] },
        { q: 'A request for /download?file=../../etc/passwd is an example of…', choices: ['Path traversal', 'SQL injection', 'Brute force', 'XXE'] },
      ],
    },
  },
  {
    id: 'I7', tier: 3, type: 'firewall', title: 'Flood Gates',
    briefing: 'A volumetric attack mixed with web exploits is hitting the store during a sale. Intel lists 198.51.100.0/24 and 203.0.113.0/24, but many attacks now come from residential-looking IPs. Inspect payloads.',
    objectives: ['Stop SQLi and XSS payloads', 'Rate-limit SYN floods', 'Keep customers online', 'Survive with ≥ 75% accuracy'],
    timeLimit: 170, minTime: 45,
    hints: ['Payloads containing quotes, UNION SELECT or <script> are attacks.', 'Use a rate rule for floods and subnet rules for intel ranges.', 'Do not block port 443 entirely: customers use it too.'],
    validate: { kind: 'firewall', passAccuracy: 0.75 },
    payload: { duration: 75, rate: 2.0, attackRatio: 0.45, attackTypes: ['synflood', 'sqli', 'xss', 'bruteforce'], travel: 5000, hp: 100, threatIntel: ['198.51.100.0/24', '203.0.113.0/24'], cleanAttackRatio: 0.35, ruleSlots: 3 },
  },
];
