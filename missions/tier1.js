// TIER 1 - BEGINNER. All hosts, people, companies and IPs are fictional.
// External IPs use the reserved documentation ranges (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24).
import { caesar } from '../shared/codec.js';
import { simHash } from '../shared/simhash.js';
import { buildLog, authNoise } from './helpers.js';

const B5_LOG = buildLog('2026-11-02 01:50:00', [
  ...Array.from({ length: 9 }, (_, i) => [1380 + i * 4, `ops-srv01 sshd[4410]: Failed password for admin from 203.0.113.45 port ${51000 + i} ssh2`]),
  [1424, 'ops-srv01 sshd[4410]: Failed password for invalid user test from 203.0.113.45 port 51012 ssh2'],
  [1442, 'ops-srv01 sshd[4417]: Accepted password for admin from 203.0.113.45 port 51020 ssh2'],
  [1490, 'ops-srv01 sudo:    admin : TTY=pts/1 ; PWD=/home/admin ; USER=root ; COMMAND=/bin/cat /etc/shadow'],
  [300, 'ops-srv01 sshd[3990]: Failed password for alice from 10.0.0.23 port 50110 ssh2'],
  [310, 'ops-srv01 sshd[3990]: Accepted password for alice from 10.0.0.23 port 50110 ssh2'],
], { count: 16, from: 0, to: 2400, make: authNoise('ops-srv01', ['alice', 'bob', 'backup'], ['10.0.0.23', '10.0.0.31', '10.0.0.40']) }, 11);

export default [
  {
    id: 'B1', tier: 1, type: 'terminal', title: 'Hello, Operator',
    briefing: 'Welcome to the Digital Underground, operator. Before the Syndicate hands you real (authorized!) security contracts, they need proof you can drive a terminal. Your training workstation holds a welcome note. Find it, read it, and submit the flag hidden inside.',
    objectives: ['Identify the current user (whoami)', 'List your home directory (ls)', 'Read notes.txt and find the flag', 'Submit it: submit FLAG{...}'],
    timeLimit: 300, minTime: 6,
    hints: ['Type "help" to see every available command.', 'Read a file with: cat notes.txt', 'Copy the flag exactly, then run: submit FLAG{...}'],
    validate: { kind: 'flag', answer: 'FLAG{w3lc0me_t0_th3_und3rgr0und}' },
    payload: {
      user: 'operator', start: '10.0.0.5',
      intro: 'Training range online. Type "help" to begin.',
      tracks: [
        { text: 'Run whoami', cmd: 'whoami' },
        { text: 'List files with ls', cmd: 'ls' },
        { text: 'Read notes.txt', cmd: 'cat', arg: 'notes.txt' },
      ],
      hosts: {
        '10.0.0.5': {
          hostname: 'training-ws', home: '/home/operator',
          fs: {
            '/home/operator/readme.txt': 'Welcome, operator.\n\nThis machine is a sandbox. Nothing you do here touches a real network.\nUseful commands: ls, cat, cd, pwd, whoami, ipconfig, scan, nmap, status, help\n\nTip: "ls -la" also shows hidden files.',
            '/home/operator/notes.txt': 'TRAINING NOTE #1\n----------------\nGood job reading files. Every mission ends with a flag.\nSubmit flags with the submit command.\n\nflag: FLAG{w3lc0me_t0_th3_und3rgr0und}',
            '/home/operator/.bash_history': 'ls\ncat readme.txt\nexit',
            '/home/operator/tools/README': 'Your tools will appear here as you buy them in the Hacker Shop.',
          },
        },
        '10.0.0.1': { hostname: 'gateway', ports: [[53, 'domain', 'dnsmasq 2.89'], [80, 'http', 'lighttpd 1.4.71']] },
      },
    },
  },
  {
    id: 'B2', tier: 1, type: 'network', title: 'Map the Office',
    briefing: 'A small design studio hired us for an authorized internal assessment. Their admin swears every device is "locked down". Map their office network and find the device exposing the insecure, plaintext Telnet service.',
    objectives: ['Run a ping sweep to discover live hosts', 'Port-scan the hosts', 'Flag the host running Telnet (port 23)', 'Submit your findings'],
    timeLimit: 300, minTime: 10,
    hints: ['Start with "Ping Sweep" to reveal all live devices.', 'Select a device and press "Port Scan" to see open ports.', 'Telnet uses TCP port 23. Flag only that host.'],
    validate: { kind: 'set', answer: ['192.168.10.22'] },
    payload: {
      objective: 'Flag the device exposing Telnet (TCP/23).',
      gateway: '192.168.10.1',
      inventory: [
        { hostname: 'studio-gw', ip: '192.168.10.1' }, { hostname: 'studio-nas', ip: '192.168.10.10' },
        { hostname: 'design-01', ip: '192.168.10.21' }, { hostname: 'design-02', ip: '192.168.10.22' },
        { hostname: 'studio-printer', ip: '192.168.10.30' },
      ],
      nodes: [
        { ip: 'internet', hostname: 'Internet', type: 'internet', external: true },
        { ip: '192.168.10.1', hostname: 'studio-gw', type: 'router', os: 'RouterOS 7 (sim)', mac: '02:1a:11:00:00:01', vendor: 'NetGearSim', ports: [[53, 'domain', 'dnsmasq 2.89'], [443, 'https', 'admin panel']], traffic: ['NAT for 4 internal clients', 'DNS forwarding to 192.0.2.53'] },
        { ip: '192.168.10.10', hostname: 'studio-nas', type: 'server', os: 'NASOS 6.2', mac: '02:1a:11:00:00:10', vendor: 'StoraSim', ports: [[22, 'ssh', 'OpenSSH 9.3'], [445, 'microsoft-ds', 'Samba 4.18']], traffic: ['SMB file sharing with design-01 and design-02'] },
        { ip: '192.168.10.21', hostname: 'design-01', type: 'workstation', os: 'Windows 11 (sim)', mac: '02:1a:11:00:00:21', vendor: 'DellSim', ports: [[3389, 'ms-wbt-server', 'RDP (NLA on)']], traffic: ['HTTPS browsing', 'SMB to studio-nas'] },
        { ip: '192.168.10.22', hostname: 'design-02', type: 'workstation', os: 'Linux 5.15 (sim)', mac: '02:1a:11:00:00:22', vendor: 'LenovoSim', ports: [[22, 'ssh', 'OpenSSH 8.2'], [23, 'telnet', 'Linux telnetd']], traffic: ['Plaintext telnet session from 192.168.10.21 (credentials visible on the wire!)'] },
        { ip: '192.168.10.30', hostname: 'studio-printer', type: 'printer', os: 'PrinterOS', mac: '02:1a:11:00:00:30', vendor: 'PrintCoSim', ports: [[80, 'http', 'embedded web'], [9100, 'jetdirect', 'raw print']], traffic: ['Print jobs from design-01'] },
      ],
      links: [['internet', '192.168.10.1'], ['192.168.10.1', '192.168.10.10'], ['192.168.10.1', '192.168.10.21'], ['192.168.10.1', '192.168.10.22'], ['192.168.10.1', '192.168.10.30']],
    },
  },
  {
    id: 'B3', tier: 1, type: 'password', title: 'Weak Link',
    briefing: 'NexaCorp (fictional) runs a security-awareness program. With written approval, we must show how easily a receptionist\'s password can be guessed from public social media. We recovered a SIMHASH of the password from the training lab. Crack it using only the clues.',
    objectives: ['Study the target profile (OSINT clues)', 'Build a wordlist from the clues', 'Run a local dictionary attack or guess manually', 'Submit the recovered password'],
    timeLimit: 360, minTime: 8,
    hints: ['People love using pet names and birth years.', 'Select the clue words, enable "Append years" and run the attack.', 'Format is lowercase name + 4-digit year.'],
    validate: { kind: 'flag', answer: 'milo1998', caseSensitive: true },
    payload: {
      variant: 'crack',
      profile: { name: 'Dana Whitfield', role: 'Receptionist, NexaCorp (fictional)', facts: ['Posts weekly photos of her dog "Milo" 🐶', 'Birthday post: "Born in 1998, still young!"', 'Favourite band: Neon Tide', 'Lives in Port Aurora'] },
      hash: simHash('milo1998'),
      policy: 'Lowercase letters + digits, 8 characters.',
      clueWords: ['dana', 'whitfield', 'milo', 'neon', 'tide', 'aurora', 'nexacorp'],
      wordlist: ['password', '123456', 'qwerty', 'sunshine', 'dragon', 'monkey', 'letmein', 'shadow', 'master', 'football', 'baseball', 'welcome', 'princess', 'flower', 'summer', 'winter'],
    },
  },
  {
    id: 'B4', tier: 1, type: 'malware', title: 'Suspicious Downloads',
    briefing: 'A trainee downloaded a few files and now their (virtual) laptop is acting strange. Analyse each file in the sandbox, classify it, quarantine the malicious ones and clean the system.',
    objectives: ['Inspect every file (static + sandbox)', 'Classify each file', 'Quarantine the malicious files', 'Clean the system'],
    timeLimit: 360, minTime: 10,
    hints: ['A file named "something.pdf.exe" is a classic trick: double extension.', 'Programs that only change your homepage and show pop-ups are adware.', 'Pictures and documents with no code behaviour are clean.'],
    validate: { kind: 'classify', pass: 0.75, answer: { f1: 'trojan', f2: 'clean', f3: 'clean', f4: 'adware' } },
    payload: {
      files: [
        { id: 'f1', name: 'invoice_2026.pdf.exe', path: 'C:\\Users\\trainee\\Downloads', size: '412 KB', sha: '9f2c…a71e', signed: 'Not signed', entropy: 7.4, packer: 'UPX-like packer',
          imports: ['VirtualAllocEx', 'WriteProcessMemory', 'CreateRemoteThread', 'InternetOpenUrlA'], strings: ['%TEMP%\\svch0st.exe', 'http://198.51.100.77:8080/gate.php', 'Invoice viewer v1.0'],
          behavior: ['Copies itself to %TEMP%\\svch0st.exe', 'Injects code into explorer.exe', 'Adds Run key HKCU\\...\\Run\\svch0st', 'Opens backdoor connection to 198.51.100.77:8080'], network: ['198.51.100.77:8080 (HTTP POST /gate.php)'] },
        { id: 'f2', name: 'team_photo.jpg', path: 'C:\\Users\\trainee\\Downloads', size: '2.1 MB', sha: '1b77…09cd', signed: 'n/a (image)', entropy: 7.9, packer: 'none (JPEG compression)',
          imports: [], strings: ['JFIF', 'Exif', 'CameraModel: PhoneSim X'], behavior: ['Opened in image viewer. No process, file or network activity.'], network: [] },
        { id: 'f3', name: 'meeting_notes.docx', path: 'C:\\Users\\trainee\\Documents', size: '38 KB', sha: '44ad…e210', signed: 'n/a (document)', entropy: 6.1, packer: 'none (zip container)',
          imports: [], strings: ['word/document.xml', 'Agenda: Q4 planning'], behavior: ['Document opened. No macros. No network activity.'], network: [] },
        { id: 'f4', name: 'FreeCoinsGenerator.exe', path: 'C:\\Users\\trainee\\Downloads', size: '1.3 MB', sha: '77e0…bb12', signed: 'Not signed', entropy: 6.3, packer: 'none',
          imports: ['ShellExecuteA', 'RegSetValueExA', 'InternetOpenA'], strings: ['homepage=http://best-deals.sim', 'Toolbar installed!', 'popup_interval=30'],
          behavior: ['Changes browser homepage to best-deals.sim', 'Installs a browser toolbar', 'Opens advertisement pop-ups every 30 s'], network: ['ads.best-deals.sim:80'] },
      ],
    },
  },
  {
    id: 'B5', tier: 1, type: 'forensics', title: 'Failed Logins',
    briefing: 'The night-shift SOC analyst noticed something odd on ops-srv01. You have the authentication log. Find out who attacked, which account was targeted, and whether they got in.',
    objectives: ['Read the auth log', 'Identify the brute-force source IP', 'Identify the targeted account', 'Rebuild the incident timeline'],
    timeLimit: 420, minTime: 10,
    hints: ['Look for many "Failed password" lines in a short time from the same IP.', 'After a burst of failures, look for an "Accepted password" from the same IP.', 'Timeline: failures → success → privileged command.'],
    validate: { kind: 'forensics', answers: { q1: '203.0.113.45', q2: 'admin', q3: 'Yes' }, timeline: ['t1', 't2', 't3'] },
    payload: {
      context: 'Server: ops-srv01 (10.0.0.10). Time zone: UTC.',
      sources: { 'auth.log': B5_LOG },
      questions: [
        { id: 'q1', text: 'Which IP address performed the brute-force attack?', type: 'text' },
        { id: 'q2', text: 'Which account was targeted?', type: 'choice', choices: ['alice', 'bob', 'admin', 'backup'] },
        { id: 'q3', text: 'Did the attacker log in successfully?', type: 'choice', choices: ['Yes', 'No'] },
      ],
      timeline: [
        { id: 't3', text: 'Attacker reads /etc/shadow via sudo' },
        { id: 't1', text: 'Burst of failed logins for "admin"' },
        { id: 't2', text: 'Successful login as "admin" from the attacker IP' },
      ],
    },
  },
  {
    id: 'B6', tier: 1, type: 'ctf', title: "Caesar's Secret",
    briefing: 'An intercepted training message uses one of the oldest ciphers in history. Legend says Julius always shifted each letter by three. Decrypt the message to reveal the flag.',
    objectives: ['Analyse the ciphertext', 'Decrypt it (shift 3)', 'Submit the flag'],
    timeLimit: 300, minTime: 6,
    hints: ['Each letter was moved 3 places forward in the alphabet.', 'Move every letter 3 places BACK: I→F, O→L, D→A, J→G.', 'Use the Decoder Toolkit: operation "Caesar" with shift -3.'],
    validate: { kind: 'flag', answer: 'FLAG{CAESAR_WAS_HERE}' },
    payload: {
      category: 'Cryptography', kind: 'text',
      description: 'Ciphertext intercepted from a training channel:',
      data: caesar('FLAG{CAESAR_WAS_HERE}', 3),
    },
  },
  {
    id: 'B7', tier: 1, type: 'firewall', title: 'First Shift',
    briefing: 'Your first shift as a (virtual) security administrator. Threat intelligence says subnet 198.51.100.0/24 is hostile. Block malicious connections before they reach the web server, but let customers through.',
    objectives: ['Inspect incoming connections', 'Block attacks (click a packet or create rules)', 'Keep legitimate traffic flowing', 'Survive with integrity > 0 and ≥ 70% accuracy'],
    timeLimit: 120, minTime: 30,
    hints: ['Tap a packet to inspect it, then press BLOCK.', 'Create a rule: Block subnet 198.51.100.0/24 — it handles everything from the hostile range.', 'Port scans use SYN flags and hit random ports.'],
    validate: { kind: 'firewall', passAccuracy: 0.7 },
    payload: { duration: 45, rate: 1.2, attackRatio: 0.35, attackTypes: ['bruteforce', 'portscan'], travel: 6500, hp: 100, threatIntel: ['198.51.100.0/24'], cleanAttackRatio: 0, ruleSlots: 3 },
  },
];
