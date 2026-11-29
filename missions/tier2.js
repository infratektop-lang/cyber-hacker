// TIER 2 - NOVICE
import { b64enc, hexEnc } from '../shared/codec.js';
import { buildLog, webNoise } from './helpers.js';

const N6_LOG = buildLog('2026-11-05 13:40:00', [
  [400, '198.51.100.23 "GET /admin/ HTTP/1.1" 404 312 "DirScanner/2.0"'],
  [402, '198.51.100.23 "GET /wp-login.php HTTP/1.1" 404 312 "DirScanner/2.0"'],
  [404, '198.51.100.23 "GET /backup.zip HTTP/1.1" 404 312 "DirScanner/2.0"'],
  [406, '198.51.100.23 "GET /phpmyadmin/ HTTP/1.1" 404 312 "DirScanner/2.0"'],
  [1331, '198.51.100.23 "GET /products.php?id=1\' OR \'1\'=\'1 HTTP/1.1" 200 18233 "Mozilla/5.0"'],
  [1352, '198.51.100.23 "GET /products.php?id=1 UNION SELECT username,password FROM users HTTP/1.1" 200 9120 "Mozilla/5.0"'],
  [1500, '198.51.100.23 "POST /admin/login.php HTTP/1.1" 302 0 "Mozilla/5.0"'],
  [1544, '198.51.100.23 "POST /admin/upload.php HTTP/1.1" 200 88 "Mozilla/5.0" file=shell.php'],
  [1570, '198.51.100.23 "GET /uploads/shell.php?cmd=whoami HTTP/1.1" 200 9 "Mozilla/5.0"'],
  [1610, '198.51.100.23 "GET /uploads/shell.php?cmd=cp+/tmp/hacked.html+/var/www/html/index.html HTTP/1.1" 200 0 "Mozilla/5.0"'],
], { count: 22, from: 0, to: 2000, make: webNoise(['192.0.2.14', '192.0.2.88', '100.64.3.19', '100.64.7.200']) }, 22);

const N6_FIM = [
  '2026-11-05 14:06:50 FIM: /var/www/html/index.html MODIFIED (sha changed, size 4.1KB -> 0.9KB)',
  '2026-11-05 14:05:44 FIM: /var/www/html/uploads/shell.php CREATED (owner www-data)',
  '2026-11-05 12:00:00 FIM: baseline verified, 214 files OK',
].reverse();

export default [
  {
    id: 'N1', tier: 2, type: 'terminal', title: 'Open Door Policy',
    briefing: 'Authorized assessment of subnet 10.10.1.0/24. Someone left a file server configured to allow anonymous FTP logins. Scan the network, find the FTP server, log in anonymously and retrieve the flag from the backup folder.',
    objectives: ['Discover hosts (scan or nmap 10.10.1.0/24)', 'Find the host with FTP (port 21)', 'Log in with: ftp <ip>  (user: anonymous)', 'Read the flag and submit it'],
    timeLimit: 420, minTime: 10,
    hints: ['Run: nmap 10.10.1.0/24', 'Host 10.10.1.23 has port 21 open. Run: ftp 10.10.1.23 and use "anonymous" as the name.', 'Inside FTP: cd pub/backup, then cat flag.txt'],
    validate: { kind: 'flag', answer: 'FLAG{an0nym0us_ftp_1s_a_r1sk}' },
    payload: {
      user: 'intern', start: '10.10.1.5',
      intro: 'Scope: 10.10.1.0/24 (authorized). Good hunting.',
      tracks: [
        { text: 'Scan the subnet', cmd: 'nmap' },
        { text: 'Connect to FTP', cmd: 'ftp' },
        { text: 'Read the flag file', cmd: 'cat', arg: 'flag' },
      ],
      hosts: {
        '10.10.1.5': { hostname: 'intern-laptop', home: '/home/intern', fs: { '/home/intern/scope.txt': 'Engagement scope: 10.10.1.0/24\nRules: no DoS, report everything.\nTip: nmap supports CIDR, e.g. nmap 10.10.1.0/24' } },
        '10.10.1.1': { hostname: 'core-gw', ports: [[53, 'domain', 'Unbound 1.17'], [443, 'https', 'gateway admin']] },
        '10.10.1.12': { hostname: 'web-intranet', ports: [[80, 'http', 'nginx 1.24'], [443, 'https', 'nginx 1.24']], http: { '/': '<h1>NexaCorp Intranet</h1><p>Welcome employees.</p>' } },
        '10.10.1.23': {
          hostname: 'files-legacy', ports: [[21, 'ftp', 'vsftpd 3.0.5 (anonymous allowed)'], [22, 'ssh', 'OpenSSH 7.4']], ftpAnon: true,
          ftpFs: { '/pub/welcome.txt': 'Legacy file drop. Please do not store sensitive data here!', '/pub/backup/flag.txt': 'FLAG{an0nym0us_ftp_1s_a_r1sk}', '/pub/backup/payroll_old.csv.enc': '<encrypted blob>' },
        },
        '10.10.1.40': { hostname: 'print-01', ports: [[9100, 'jetdirect', 'raw'], [631, 'ipp', 'CUPS 2.4']] },
      },
    },
  },
  {
    id: 'N2', tier: 2, type: 'password', title: 'Policy Audit',
    briefing: 'The IT department wants to update its password policy. Rank these sample passwords from WEAKEST to STRONGEST. Remember: complexity tricks like "P@ssw0rd" do not fool modern crackers, length and randomness matter most.',
    objectives: ['Analyse each password', 'Use the Strength Analyzer', 'Order them weakest → strongest', 'Submit the ranking'],
    timeLimit: 300, minTime: 8,
    hints: ['Common passwords and dictionary words are cracked first, regardless of substitutions.', 'A long passphrase of random words beats a short "complex" word.', 'The 20-character random string is the strongest; "123456" is the weakest.'],
    validate: { kind: 'order', answer: ['123456', 'sunshine1', 'P@ssw0rd2024', 'Tr0ub4dor&3', 'correct-horse-battery-staple-91', 'x7#Qm!v2$Lp9@Zr4kW&8'] },
    payload: { variant: 'strength', passwords: ['Tr0ub4dor&3', '123456', 'x7#Qm!v2$Lp9@Zr4kW&8', 'P@ssw0rd2024', 'correct-horse-battery-staple-91', 'sunshine1'] },
  },
  {
    id: 'N3', tier: 2, type: 'network', title: 'Rogue Device',
    briefing: 'Physical security found an unknown blinking box under a desk. The client asked us to map subnet 172.16.5.0/24, compare it against the asset inventory, and flag (1) the unauthorized device and (2) any device still using default credentials over Telnet.',
    objectives: ['Discover all hosts', 'Compare against the asset inventory', 'Inspect traffic of suspicious hosts', 'Flag the 2 suspicious devices'],
    timeLimit: 420, minTime: 15,
    hints: ['Open the "Inventory" tab: one live host is not listed there.', 'IoT cameras often ship with Telnet enabled and admin/admin credentials.', 'Flag 172.16.5.66 (not in inventory) and the camera with Telnet.'],
    validate: { kind: 'set', answer: ['172.16.5.66', '172.16.5.80'] },
    payload: {
      objective: 'Flag the unauthorized device and the device using default Telnet credentials.',
      gateway: '172.16.5.1',
      inventory: [
        { hostname: 'branch-fw', ip: '172.16.5.1' }, { hostname: 'branch-sw', ip: '172.16.5.2' }, { hostname: 'dc-branch', ip: '172.16.5.10' },
        { hostname: 'pos-01', ip: '172.16.5.31' }, { hostname: 'pos-02', ip: '172.16.5.32' }, { hostname: 'mgr-laptop', ip: '172.16.5.45' },
        { hostname: 'lobby-cam', ip: '172.16.5.80' },
      ],
      nodes: [
        { ip: 'internet', hostname: 'Internet', type: 'internet', external: true },
        { ip: '172.16.5.1', hostname: 'branch-fw', type: 'firewall', os: 'FortiSim 7', mac: '02:aa:00:00:05:01', vendor: 'FortiSim', ports: [[443, 'https', 'mgmt (internal only)']], traffic: ['Outbound HTTPS allowed, inbound denied'] },
        { ip: '172.16.5.2', hostname: 'branch-sw', type: 'switch', os: 'SwitchOS', mac: '02:aa:00:00:05:02', vendor: 'CiscSim', ports: [[22, 'ssh', 'mgmt']], traffic: ['Layer-2 switching'] },
        { ip: '172.16.5.10', hostname: 'dc-branch', type: 'server', os: 'Windows Server 2022 (sim)', mac: '02:aa:00:00:05:10', vendor: 'HPSim', ports: [[53, 'domain', 'DNS'], [88, 'kerberos', 'KDC'], [389, 'ldap', 'AD LDAP'], [445, 'microsoft-ds', 'SMB']], traffic: ['Kerberos auth for branch users'] },
        { ip: '172.16.5.31', hostname: 'pos-01', type: 'workstation', os: 'POS-OS 3', mac: '02:aa:00:00:05:31', vendor: 'PayTermSim', ports: [[443, 'https', 'payment API client']], traffic: ['TLS to payment processor 192.0.2.140'] },
        { ip: '172.16.5.32', hostname: 'pos-02', type: 'workstation', os: 'POS-OS 3', mac: '02:aa:00:00:05:32', vendor: 'PayTermSim', ports: [[443, 'https', 'payment API client']], traffic: ['TLS to payment processor 192.0.2.140'] },
        { ip: '172.16.5.45', hostname: 'mgr-laptop', type: 'laptop', os: 'macOS 14 (sim)', mac: '02:aa:00:00:05:45', vendor: 'AppleSim', ports: [], traffic: ['Video call, HTTPS browsing'] },
        { ip: '172.16.5.66', hostname: 'pwnbox', type: 'unknown', os: 'Linux 6.1 (ARM)', mac: 'b8:27:eb:4c:11:9a', vendor: 'Unknown single-board computer', ports: [[22, 'ssh', 'OpenSSH 9.2'], [1080, 'socks', 'SOCKS proxy']], traffic: ['Reverse SSH tunnel to 203.0.113.9:443', 'ARP requests to every host in the subnet'] },
        { ip: '172.16.5.80', hostname: 'lobby-cam', type: 'camera', os: 'BusyBox 1.2', mac: '02:aa:00:00:05:80', vendor: 'CamTechSim', ports: [[23, 'telnet', 'BusyBox telnetd'], [554, 'rtsp', 'video stream']], traffic: ['Telnet login "admin/admin" succeeded from 172.16.5.66', 'RTSP stream to NVR'] },
      ],
      links: [['internet', '172.16.5.1'], ['172.16.5.1', '172.16.5.2'], ['172.16.5.2', '172.16.5.10'], ['172.16.5.2', '172.16.5.31'], ['172.16.5.2', '172.16.5.32'], ['172.16.5.2', '172.16.5.45'], ['172.16.5.2', '172.16.5.66'], ['172.16.5.2', '172.16.5.80']],
    },
  },
  {
    id: 'N4', tier: 2, type: 'ctf', title: 'Layers',
    briefing: 'A training message was wrapped in two layers of encoding. Peel them off one at a time. Encoding is not encryption!',
    objectives: ['Identify the outer encoding', 'Decode layer 1', 'Decode layer 2', 'Submit the flag'],
    timeLimit: 300, minTime: 6,
    hints: ['Strings ending in "=" and using A–Z, a–z, 0–9, + and / are usually Base64.', 'After Base64 you get only 0-9 and a-f: that is hexadecimal.', 'Toolkit: Base64 decode → Hex decode.'],
    validate: { kind: 'flag', answer: 'FLAG{l4y3rs_up0n_l4y3rs}' },
    payload: { category: 'Cryptography', kind: 'text', description: 'Encoded blob recovered from a training paste site:', data: b64enc(hexEnc('FLAG{l4y3rs_up0n_l4y3rs}')) },
  },
  {
    id: 'N5', tier: 2, type: 'malware', title: 'Poisoned Inbox',
    briefing: 'Five attachments were pulled from a phishing simulation inbox. Some are malicious, some are legitimate. Classify each one precisely so the mail filter can learn.',
    objectives: ['Analyse each attachment', 'Detonate in sandbox', 'Classify (type matters!)', 'Clean the system'],
    timeLimit: 420, minTime: 12,
    hints: ['A DLL that installs a keyboard hook (SetWindowsHookEx, WH_KEYBOARD_LL) records keystrokes.', 'Deleting shadow copies + encrypting files + ransom note = ransomware.', 'An Office macro that downloads and runs another program is a trojan (dropper).'],
    validate: { kind: 'classify', pass: 0.8, answer: { f1: 'trojan', f2: 'keylogger', f3: 'ransomware', f4: 'clean', f5: 'clean' } },
    payload: {
      files: [
        { id: 'f1', name: 'Q3_Report.xlsm', path: 'Inbox/attachments', size: '96 KB', sha: '3c10…77fa', signed: 'n/a (macro document)', entropy: 5.8, packer: 'none',
          imports: ['VBA: AutoOpen', 'VBA: Shell', 'VBA: URLDownloadToFile'], strings: ['Enable content to view the report', 'http://203.0.113.12/q3.exe', '%APPDATA%\\q3.exe'],
          behavior: ['Macro runs on open (AutoOpen)', 'Downloads q3.exe from 203.0.113.12', 'Executes q3.exe silently'], network: ['203.0.113.12:80 GET /q3.exe'] },
        { id: 'f2', name: 'keyhelper.dll', path: 'Inbox/attachments', size: '64 KB', sha: '8a2e…c001', signed: 'Not signed', entropy: 6.4, packer: 'none',
          imports: ['SetWindowsHookExA', 'GetAsyncKeyState', 'GetForegroundWindow', 'SmtpSendSim'], strings: ['WH_KEYBOARD_LL', 'keys.log', 'smtp.mailer.sim:587'],
          behavior: ['Installs low-level keyboard hook', 'Writes keystrokes + window titles to keys.log', 'E-mails keys.log every 10 minutes'], network: ['smtp.mailer.sim:587'] },
        { id: 'f3', name: 'invoice_payment.js', path: 'Inbox/attachments', size: '22 KB', sha: 'e91b…4d2a', signed: 'n/a (script)', entropy: 5.2, packer: 'obfuscated JavaScript',
          imports: ['WScript.Shell', 'Scripting.FileSystemObject'], strings: ['vssadmin delete shadows /all /quiet', 'README_RESTORE.txt', '.locked', 'Pay 0.5 coin to recover your files'],
          behavior: ['Deletes volume shadow copies', 'Encrypts documents and appends .locked', 'Drops README_RESTORE.txt ransom note on desktop'], network: ['198.51.100.61:443 (key exchange)'] },
        { id: 'f4', name: 'vpn_client_setup.msi', path: 'Inbox/attachments', size: '18.4 MB', sha: 'aa01…9e3f', signed: 'Valid (NexaVPN Ltd, fictional)', entropy: 7.1, packer: 'MSI cabinet',
          imports: ['MsiInstallProductW', 'RegCreateKeyExW'], strings: ['NexaVPN Client 5.4', 'Install to Program Files'], behavior: ['Installs VPN client into Program Files', 'Creates Start-menu shortcut', 'No suspicious network activity'], network: ['vpn.nexacorp.sim:1194 (only after user login)'] },
        { id: 'f5', name: 'logo_final.png', path: 'Inbox/attachments', size: '310 KB', sha: '5d5d…0b1c', signed: 'n/a (image)', entropy: 7.8, packer: 'none (PNG deflate)',
          imports: [], strings: ['IHDR', 'IDAT', 'IEND'], behavior: ['Rendered in image viewer, no activity'], network: [] },
      ],
    },
  },
  {
    id: 'N6', tier: 2, type: 'forensics', title: 'Defaced',
    briefing: 'NexaShop\'s (fictional) homepage was replaced with a "HACKED" banner. You have the web access log and the file-integrity monitor (FIM) output. Determine how the attacker got in.',
    objectives: ['Review the access log', 'Find the attacker and the vulnerable page', 'Identify the attack technique and uploaded file', 'Rebuild the timeline'],
    timeLimit: 480, minTime: 15,
    hints: ['A burst of 404s with a scanner user-agent is reconnaissance.', 'Look for quotes and UNION SELECT inside URL parameters.', 'The upload.php request names the uploaded file.'],
    validate: { kind: 'forensics', answers: { q1: '198.51.100.23', q2: '/products.php', q3: 'SQL Injection', q4: 'shell.php' }, timeline: ['t1', 't2', 't3', 't4', 't5'] },
    payload: {
      context: 'Web server: shop-web01 (10.10.2.20). Logs in UTC.',
      sources: { 'access.log': N6_LOG, 'fim.log': N6_FIM },
      questions: [
        { id: 'q1', text: 'What is the attacker\'s IP address?', type: 'text' },
        { id: 'q2', text: 'Which page was vulnerable?', type: 'choice', choices: ['/index.php', '/products.php', '/contact.php', '/about.php'] },
        { id: 'q3', text: 'Which attack technique was used first to break in?', type: 'choice', choices: ['XSS', 'SQL Injection', 'CSRF', 'DDoS'] },
        { id: 'q4', text: 'What is the name of the uploaded web shell file?', type: 'text' },
      ],
      timeline: [
        { id: 't4', text: 'Web shell uploaded via /admin/upload.php' },
        { id: 't2', text: 'SQL injection against the product page' },
        { id: 't5', text: 'Homepage index.html overwritten (defacement)' },
        { id: 't1', text: 'Directory scanning (many 404 responses)' },
        { id: 't3', text: 'Attacker logs into the admin panel' },
      ],
    },
  },
  {
    id: 'N7', tier: 2, type: 'firewall', title: 'Storm Warning',
    briefing: 'Intel reports a botnet in 203.0.113.0/24 preparing scans and SYN floods against our shop. Some attacks may come from unlisted IPs, so inspect payloads and rates too.',
    objectives: ['Block hostile traffic', 'Use rate-limit rules against floods', 'Avoid blocking customers', 'Survive with ≥ 70% accuracy'],
    timeLimit: 150, minTime: 40,
    hints: ['SYN floods have extremely high request rates (rps). A rate rule like "> 300 rps" stops them.', 'Brute-force targets ports 22, 23 and 3389.', 'Block subnet 203.0.113.0/24 first, then handle the rest manually.'],
    validate: { kind: 'firewall', passAccuracy: 0.7 },
    payload: { duration: 60, rate: 1.6, attackRatio: 0.4, attackTypes: ['portscan', 'synflood', 'bruteforce'], travel: 5500, hp: 100, threatIntel: ['203.0.113.0/24'], cleanAttackRatio: 0.2, ruleSlots: 3 },
  },
];
