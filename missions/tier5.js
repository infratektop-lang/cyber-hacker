// TIER 5 - EXPERT
import { b64enc, xorToHex } from '../shared/codec.js';
import { hexDump, strBytes } from './helpers.js';
import { mulberry32 } from '../shared/rng.js';

const E1_FLAG = 'FLAG{gh0st_pr0c3ss_3x0rc1s3d}';
const E2_FLAG = 'FLAG{x0r_1s_n0t_3ncrypt10n}';

function fakeJpegWithSecret() {
  const r = mulberry32(606);
  const head = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...strBytes('JFIF'), 0x00, 0x01, 0x01, 0x00, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00];
  const body = Array.from({ length: 150 }, () => Math.floor(r() * 256));
  const tail = [0xff, 0xd9];
  const secret = strBytes('SECRET:' + b64enc('FLAG{c4rv3d_fr0m_th3_v01d}'));
  return hexDump([...head, ...body, ...tail, ...secret]);
}

export default [
  {
    id: 'E1', tier: 5, type: 'terminal', title: 'Ghost in the Shell',
    briefing: 'Incident response (blue team). Something on the HR database server is beaconing out. You have authorized IR credentials. Find the server, hunt the malicious process, kill it, and decode the XOR-protected flag in the implant\'s config.',
    objectives: ['Find the HR database host', 'SSH in with the IR credentials', 'Identify and kill the malicious process', 'Decode the implant config (xor)'],
    timeLimit: 720, minTime: 25,
    hints: ['Credentials are in ~/ir_ticket.txt. Run nmap 10.50.0.0/24 to find hr-db.', 'On hr-db: ps and netstat. A "kworker" running from /dev/shm is not a real kernel thread.', 'cat /dev/shm/.k/config then run: xor <hex> 0x5A'],
    validate: { kind: 'flag', answer: E1_FLAG },
    payload: {
      user: 'hunter', start: '10.50.0.4',
      intro: 'IR workstation. Ticket details in ~/ir_ticket.txt',
      tracks: [
        { text: 'SSH into hr-db', cmd: 'ssh', arg: '10.50.0.31' },
        { text: 'List processes (ps)', cmd: 'ps' },
        { text: 'Kill the implant', cmd: 'kill', arg: '6666' },
        { text: 'Decode the config (xor)', cmd: 'xor' },
      ],
      hosts: {
        '10.50.0.4': { hostname: 'ir-ws', home: '/home/hunter', fs: { '/home/hunter/ir_ticket.txt': 'INCIDENT IR-0451 (authorized response)\nSymptom: outbound beacons to 203.0.113.250:8443 from the HR database server.\nIR account (all servers): ir_admin / Incident#Resp0nse\nTasks: find the implant, terminate it, recover its config.' } },
        '10.50.0.10': { hostname: 'hr-app', ports: [[443, 'https', 'nginx'], [22, 'ssh', 'OpenSSH 9.6']], users: { ir_admin: 'Incident#Resp0nse' }, fs: { '/var/log/nginx/access.log': 'normal traffic only' } },
        '10.50.0.31': {
          hostname: 'hr-db', ports: [[22, 'ssh', 'OpenSSH 9.6'], [5432, 'postgresql', 'PostgreSQL 15']], users: { ir_admin: 'Incident#Resp0nse' },
          processes: [[1, 'root', '/sbin/init'], [412, 'root', '/usr/sbin/sshd -D'], [880, 'postgres', 'postgres: checkpointer'], [881, 'postgres', 'postgres: walwriter'], [6666, 'www-data', '/dev/shm/.k/kworker/u8:3x --beacon 203.0.113.250:8443'], [1201, 'root', '/usr/sbin/cron -f']],
          malicious: [6666],
          connections: [['tcp', '10.50.0.31:22', '10.50.0.4:50444', 'ESTABLISHED', 'sshd'], ['tcp', '10.50.0.31:41888', '203.0.113.250:8443', 'ESTABLISHED', '6666/kworker/u8:3x'], ['tcp', '0.0.0.0:5432', '0.0.0.0:*', 'LISTEN', 'postgres']],
          fs: { '/dev/shm/.k/config': `# implant config\nc2=203.0.113.250:8443\nsleep=30\nkey=0x5A\nflag_hex=${xorToHex(E1_FLAG, 0x5a)}`, '/dev/shm/.k/kworker': '<ELF binary>', '/var/lib/postgresql/README': 'HR database' },
        },
        '10.50.0.1': { hostname: 'core-fw', ports: [[443, 'https', 'mgmt']] },
      },
    },
  },
  {
    id: 'E2', tier: 5, type: 'ctf', title: 'Single-Byte XOR',
    briefing: 'An implant encrypts its exfil with a single-byte XOR key. We do not know the key, but we know every flag starts with "FLAG{". Known-plaintext attacks are devastating against XOR.',
    objectives: ['Understand XOR known-plaintext', 'Recover the key byte', 'Decrypt the data', 'Submit the flag'],
    timeLimit: 420, minTime: 10,
    hints: ['key = first ciphertext byte XOR ord("F").', 'First byte is 0x71. 0x71 XOR 0x46 = 0x37.', 'Toolkit: XOR with key 55 (0x37), or use XOR brute-force (Encryption Decoder).'],
    validate: { kind: 'flag', answer: E2_FLAG },
    payload: { category: 'Cryptography', kind: 'text', description: 'Ciphertext (hex):', data: xorToHex(E2_FLAG, 0x37) },
  },
  {
    id: 'E3', tier: 5, type: 'network', title: 'Shadow Network',
    briefing: 'Full assessment of a two-segment network. Threat hunters believe three different persistence or exfiltration channels exist. Ignore the decoys, find all three suspicious hosts.',
    objectives: ['Map both segments', 'Compare against inventory', 'Inspect traffic for tunnels and exfiltration', 'Flag exactly 3 hosts'],
    timeLimit: 600, minTime: 25,
    hints: ['One host is not in the inventory and listens on 4444.', 'A printer should never hold a long-lived SSH session to the internet.', 'DNS servers sending huge TXT responses to an external domain indicate DNS tunneling.'],
    validate: { kind: 'set', answer: ['10.60.1.88', '10.60.2.45', '10.60.1.20'] },
    payload: {
      objective: 'Flag the 3 hosts involved in persistence or exfiltration. Decoys are present.',
      gateway: '10.60.0.1',
      inventory: [
        { hostname: 'edge-fw', ip: '10.60.0.1' }, { hostname: 'rtr-a', ip: '10.60.1.1' }, { hostname: 'rtr-b', ip: '10.60.2.1' },
        { hostname: 'dns01', ip: '10.60.1.20' }, { hostname: 'build01', ip: '10.60.1.30' }, { hostname: 'honeypot', ip: '10.60.1.66' },
        { hostname: 'ws-a12', ip: '10.60.1.112' }, { hostname: 'backup02', ip: '10.60.2.10' }, { hostname: 'mail01', ip: '10.60.2.25' },
        { hostname: 'printer-3f', ip: '10.60.2.45' }, { hostname: 'ws-b07', ip: '10.60.2.107' }, { hostname: 'ws-b09', ip: '10.60.2.109' },
      ],
      nodes: [
        { ip: 'internet', hostname: 'Internet', type: 'internet', external: true },
        { ip: '10.60.0.1', hostname: 'edge-fw', type: 'firewall', os: 'pfSim', mac: '02:60:00:00:00:01', vendor: 'NetgateSim', ports: [[443, 'https', 'mgmt']], traffic: ['Allows outbound 22, 53, 443'] },
        { ip: '10.60.1.1', hostname: 'rtr-a', type: 'router', os: 'RouterOS', mac: '02:60:00:01:00:01', vendor: 'JuniSim', ports: [[22, 'ssh', 'mgmt']], traffic: ['Routes segment A'] },
        { ip: '10.60.2.1', hostname: 'rtr-b', type: 'router', os: 'RouterOS', mac: '02:60:00:02:00:01', vendor: 'JuniSim', ports: [[22, 'ssh', 'mgmt']], traffic: ['Routes segment B'] },
        { ip: '10.60.1.20', hostname: 'dns01', type: 'server', os: 'Linux 6.1', mac: '02:60:00:01:00:20', vendor: 'DellSim', ports: [[53, 'domain', 'BIND 9.18']], traffic: ['Normal recursive queries for clients', 'Sends 4,000+ TXT responses/hour with 250-byte random labels to *.t.cloudsync.sim (DNS tunnel)'] },
        { ip: '10.60.1.30', hostname: 'build01', type: 'server', os: 'Linux 6.1', mac: '02:60:00:01:00:30', vendor: 'SupermicroSim', ports: [[22, 'ssh', ''], [8080, 'http', 'CI server'], [5000, 'registry', 'container registry'], [9000, 'http', 'artifact store']], traffic: ['Many open ports, all expected for CI/CD', 'Pulls packages from repo.nexacorp.sim'] },
        { ip: '10.60.1.66', hostname: 'honeypot', type: 'server', os: 'Linux (decoy)', mac: '02:60:00:01:00:66', vendor: 'SOC-managed', ports: [[21, 'ftp', 'fake'], [23, 'telnet', 'fake'], [3389, 'rdp', 'fake']], traffic: ['SOC-managed decoy, intentionally exposes fake services (listed in inventory)'] },
        { ip: '10.60.1.88', hostname: '(no hostname)', type: 'unknown', os: 'Linux 5.x', mac: '9c:b6:d0:11:22:33', vendor: 'Unknown', ports: [[4444, 'unknown', 'raw shell'], [22, 'ssh', 'dropbear']], traffic: ['Accepts inbound shell connections on 4444', 'Appeared on the network 2 days ago'] },
        { ip: '10.60.1.112', hostname: 'ws-a12', type: 'workstation', os: 'Windows 11', mac: '02:60:00:01:01:12', vendor: 'HPSim', ports: [], traffic: ['Office 365 traffic'] },
        { ip: '10.60.2.10', hostname: 'backup02', type: 'server', os: 'Linux', mac: '02:60:00:02:00:10', vendor: 'SupermicroSim', ports: [[22, 'ssh', ''], [873, 'rsync', '']], traffic: ['Nightly 120 GB backup to offsite.nexacorp.sim (scheduled, documented)'] },
        { ip: '10.60.2.25', hostname: 'mail01', type: 'server', os: 'Linux', mac: '02:60:00:02:00:25', vendor: 'DellSim', ports: [[25, 'smtp', 'Postfix'], [993, 'imaps', 'Dovecot']], traffic: ['Normal mail flow'] },
        { ip: '10.60.2.45', hostname: 'printer-3f', type: 'printer', os: 'PrinterOS (modified)', mac: '02:60:00:02:00:45', vendor: 'PrintCoSim', ports: [[9100, 'jetdirect', ''], [22, 'ssh', 'OpenSSH 6.6 (unexpected)']], traffic: ['Persistent outbound SSH to 198.51.100.9:22 for 14 days (reverse tunnel)'] },
        { ip: '10.60.2.107', hostname: 'ws-b07', type: 'workstation', os: 'Windows 11', mac: '02:60:00:02:01:07', vendor: 'LenovoSim', ports: [], traffic: ['HTTPS browsing'] },
        { ip: '10.60.2.109', hostname: 'ws-b09', type: 'laptop', os: 'macOS', mac: '02:60:00:02:01:09', vendor: 'AppleSim', ports: [], traffic: ['Video streaming (large but normal)'] },
      ],
      links: [['internet', '10.60.0.1'], ['10.60.0.1', '10.60.1.1'], ['10.60.0.1', '10.60.2.1'], ['10.60.1.1', '10.60.1.20'], ['10.60.1.1', '10.60.1.30'], ['10.60.1.1', '10.60.1.66'], ['10.60.1.1', '10.60.1.88'], ['10.60.1.1', '10.60.1.112'], ['10.60.2.1', '10.60.2.10'], ['10.60.2.1', '10.60.2.25'], ['10.60.2.1', '10.60.2.45'], ['10.60.2.1', '10.60.2.107'], ['10.60.2.1', '10.60.2.109']],
    },
  },
  {
    id: 'E4', tier: 5, type: 'forensics', title: 'Zero Day',
    briefing: 'An unknown exploit compromised the reporting application overnight (fictional scenario). Correlate four log sources to reconstruct the full kill chain: exploitation, persistence, privilege use, staging and exfiltration.',
    objectives: ['Identify attacker IP and exploited app', 'Find the compromised service account', 'Find the persistence mechanism', 'Find the staged archive and order 7 events'],
    timeLimit: 720, minTime: 30,
    hints: ['The proxy log shows an unusually long request to ReportHub from an external IP.', 'Persistence: look for "schtask create" in the EDR log.', 'The staged archive is created in C:\\ProgramData\\cache.'],
    validate: { kind: 'forensics', answers: { q1: '203.0.113.88', q2: 'svc_reporting', q3: 'SysHealthCheck', q4: 'ReportHub 3.2', q5: 'arch.7z' }, timeline: ['t1', 't2', 't3', 't4', 't5', 't6', 't7'] },
    payload: {
      context: 'NexaCorp (fictional) datacenter, 2026-11-24, UTC.',
      sources: {
        'proxy.log': [
          '2026-11-24 01:58:10 proxy: 192.0.2.40 GET https://reports.nexacorp.sim/login 200',
          '2026-11-24 02:17:33 proxy: 203.0.113.88 POST https://reports.nexacorp.sim/api/render?tpl=${jndi-like:payload} 500 len=48211 app="ReportHub 3.2"',
          '2026-11-24 02:17:35 proxy: 203.0.113.88 POST https://reports.nexacorp.sim/api/render 200 len=12',
          '2026-11-24 03:12:04 proxy: RPT-SRV01 -> 203.0.113.88:443 upload bytes=812MB',
        ],
        'edr.log': [
          '2026-11-24 02:17:36 edr host=RPT-SRV01 parent=reporthub.exe proc=cmd.exe user=svc_reporting cmd="whoami /all" severity=HIGH',
          '2026-11-24 02:21:10 edr host=RPT-SRV01 proc=schtasks.exe user=svc_reporting cmd="schtask create /tn SysHealthCheck /tr C:\\ProgramData\\cache\\hc.exe /sc onlogon"',
          '2026-11-24 02:40:51 edr host=DC01 logon user=svc_reporting type=network src=RPT-SRV01 (unusual)',
          '2026-11-24 03:05:22 edr host=RPT-SRV01 proc=7za.exe cmd="a C:\\ProgramData\\cache\\arch.7z \\\\FS02\\contracts\\*"',
        ],
        'ad.log': [
          '2026-11-24 00:10:00 ad: replication OK',
          '2026-11-24 02:40:51 ad: 4624 logon svc_reporting from RPT-SRV01 to DC01',
          '2026-11-24 02:44:03 ad: 4728 svc_reporting queried group "Domain Admins" membership',
        ],
        'firewall.log': [
          '2026-11-24 02:17:33 fw: ALLOW 203.0.113.88:51811 -> 10.70.0.15:443',
          '2026-11-24 03:12:04 fw: ALLOW 10.70.0.15:50102 -> 203.0.113.88:443 (812 MB, 6 min)',
        ],
      },
      questions: [
        { id: 'q1', text: 'What is the attacker\'s IP address?', type: 'text' },
        { id: 'q2', text: 'Which service account was compromised?', type: 'text' },
        { id: 'q3', text: 'What is the name of the persistence scheduled task?', type: 'text' },
        { id: 'q4', text: 'Which application was exploited?', type: 'choice', choices: ['ReportHub 3.2', 'MailGate 7', 'VPN Gateway', 'PrintSpool'] },
        { id: 'q5', text: 'What is the file name of the staged archive?', type: 'text' },
      ],
      timeline: [
        { id: 't5', text: 'Group membership reconnaissance on the domain' },
        { id: 't1', text: 'Exploit request against ReportHub' },
        { id: 't7', text: 'Data exfiltrated to the attacker IP' },
        { id: 't3', text: 'Scheduled task created for persistence' },
        { id: 't6', text: 'Contracts compressed into an archive' },
        { id: 't2', text: 'Command execution as svc_reporting' },
        { id: 't4', text: 'Service account logs on to the domain controller' },
      ],
    },
  },
  {
    id: 'E5', tier: 5, type: 'malware', title: 'APT Toolkit',
    briefing: 'We seized a full (simulated) APT toolkit from a compromised server, mixed with legitimate administration files. Nine samples. Classify every one with precision — the threat-intel report depends on it.',
    objectives: ['Analyse all 9 samples', 'Spot the legitimate files', 'Classify each malware type', 'Clean the system'],
    timeLimit: 720, minTime: 30,
    hints: ['A remote-access backdoor (RAT) giving the attacker remote control is classified as trojan.', 'Spreading by e-mailing itself and writing to USB drives = worm.', 'Signed backup_agent.exe and the IT PowerShell script are clean.'],
    validate: { kind: 'classify', pass: 0.85, answer: { f1: 'trojan', f2: 'keylogger', f3: 'cryptominer', f4: 'worm', f5: 'clean', f6: 'spyware', f7: 'ransomware', f8: 'rootkit', f9: 'clean' } },
    payload: {
      files: [
        { id: 'f1', name: 'beacon.dll', path: 'C:\\Windows\\Temp', size: '290 KB', sha: 'a1a1…0001', signed: 'Not signed', entropy: 7.2, packer: 'reflective loader',
          imports: ['VirtualAlloc', 'CreateRemoteThread', 'WinHttpOpen', 'CreatePipe'], strings: ['sleep_mask', '/submit.php?id=', 'cmd: shell|upload|download|screenshot'], behavior: ['Injects into rundll32.exe', 'Polls 203.0.113.88 every 45 s for commands', 'Executes remote shell commands for the operator'], network: ['203.0.113.88:443'] },
        { id: 'f2', name: 'kbdhook.sys', path: 'C:\\Windows\\System32\\drivers', size: '40 KB', sha: 'a1a1…0002', signed: 'Invalid signature', entropy: 6.1, packer: 'none',
          imports: ['IoCreateDevice', 'KeyboardClassServiceCallback'], strings: ['\\Device\\KbdFilter', 'keystroke_buffer', 'flush_to=C:\\ProgramData\\k.dat'], behavior: ['Filter driver on the keyboard stack', 'Records every keystroke to k.dat'], network: [] },
        { id: 'f3', name: 'svc_miner.exe', path: 'C:\\ProgramData\\svc', size: '3.1 MB', sha: 'a1a1…0003', signed: 'Not signed', entropy: 6.4, packer: 'none',
          imports: ['CreateThread', 'SetPriorityClass'], strings: ['stratum+ssl://pool.mining.sim:443', 'donate-level=0'], behavior: ['Pins all CPU cores at 100% when the user is idle', 'Connects to a mining pool over TLS'], network: ['pool.mining.sim:443'] },
        { id: 'f4', name: 'spread.vbs', path: 'C:\\Users\\Public', size: '9 KB', sha: 'a1a1…0004', signed: 'n/a (script)', entropy: 5.0, packer: 'obfuscated VBScript',
          imports: ['Outlook.Application', 'Scripting.FileSystemObject'], strings: ['For Each contact In AddressList', 'autorun.inf', 'Copy to removable drives'], behavior: ['E-mails itself to every Outlook contact', 'Copies itself + autorun.inf to USB drives'], network: ['smtp via Outlook'] },
        { id: 'f5', name: 'backup_agent.exe', path: 'C:\\Program Files\\BackupCo', size: '12 MB', sha: 'a1a1…0005', signed: 'Valid (BackupCo, fictional)', entropy: 6.3, packer: 'none',
          imports: ['BackupRead', 'VssCreateSnapshot', 'WinHttpOpen'], strings: ['BackupCo Agent 11.2', 'backup.nexacorp.sim'], behavior: ['Creates VSS snapshots (expected for backups)', 'Uploads to the company backup server'], network: ['backup.nexacorp.sim:443'] },
        { id: 'f6', name: 'screen_rec.exe', path: 'C:\\Users\\cfo\\AppData\\Local', size: '510 KB', sha: 'a1a1…0006', signed: 'Not signed', entropy: 6.5, packer: 'none',
          imports: ['BitBlt', 'waveInOpen', 'InternetWriteFile'], strings: ['rec_%d.mp4', 'mic_capture', 'upload.collector.sim'], behavior: ['Records the screen and microphone', 'Uploads recordings to 203.0.113.41'], network: ['203.0.113.41:443'] },
        { id: 'f7', name: 'cryptlock.exe', path: 'C:\\ProgramData', size: '330 KB', sha: 'a1a1…0007', signed: 'Not signed', entropy: 7.9, packer: 'encrypted',
          imports: ['BCryptEncrypt', 'FindNextFileW', 'NetShareEnum'], strings: ['.cryptlock', 'RESTORE_FILES.txt', 'wbadmin delete catalog'], behavior: ['Deletes backup catalogue', 'Encrypts local and network shares', 'Leaves RESTORE_FILES.txt'], network: [] },
        { id: 'f8', name: 'drvhide.sys', path: 'C:\\Windows\\System32\\drivers', size: '58 KB', sha: 'a1a1…0008', signed: 'Not signed', entropy: 6.8, packer: 'none',
          imports: ['ObRegisterCallbacks', 'PsLookupProcessByProcessId', 'ZwQueryDirectoryFile'], strings: ['hide_file', 'hide_proc', 'protect_pid'], behavior: ['Hides files and processes of the toolkit', 'Blocks antivirus from terminating beacon'], network: [] },
        { id: 'f9', name: 'pwsh_admin.ps1', path: 'C:\\IT\\Scripts', size: '6 KB', sha: 'a1a1…0009', signed: 'Valid (NexaCorp IT code-signing, fictional)', entropy: 4.6, packer: 'none',
          imports: ['Get-ADUser', 'Set-ADAccountPassword'], strings: ['# Monthly password-expiry report', 'Send-MailMessage to it-team'], behavior: ['Generates a password-expiry report', 'E-mails IT team internally'], network: ['mail01.nexacorp.sim:25'] },
      ],
    },
  },
  {
    id: 'E6', tier: 5, type: 'ctf', title: 'File Carving',
    briefing: 'A JPEG recovered from a suspect USB stick (training image) looks normal, but its size is suspicious. A JPEG ends with the marker FF D9 — anything after that is not part of the image.',
    objectives: ['Find the JPEG end-of-image marker', 'Carve the data after it', 'Decode the hidden payload', 'Submit the flag'],
    timeLimit: 480, minTime: 10,
    hints: ['Search the hex dump for "ff d9".', 'After FF D9 the ASCII column shows SECRET: followed by Base64.', 'Base64-decode the text after "SECRET:".'],
    validate: { kind: 'flag', answer: 'FLAG{c4rv3d_fr0m_th3_v01d}' },
    payload: { category: 'Steganography / Forensics', kind: 'hexdump', description: 'Hex dump of holiday.jpg (training evidence):', data: fakeJpegWithSecret() },
  },
  {
    id: 'E7', tier: 5, type: 'firewall', title: 'Final Stand',
    briefing: 'Everything at once. A coordinated campaign throws every attack type at the core network, mostly from clean-looking addresses. This is the final exam for any defender.',
    objectives: ['Defend for 2 minutes', 'Use all rule types wisely', 'Survive with ≥ 80% accuracy'],
    timeLimit: 220, minTime: 70,
    hints: ['Set rules early: rate limit for floods, block C2 ports 4444/6667.', 'SYN flags with no payload are scans or floods.', 'Watch for quotes, <script> and .exe downloads in payloads.'],
    validate: { kind: 'firewall', passAccuracy: 0.8 },
    payload: { duration: 120, rate: 2.6, attackRatio: 0.5, attackTypes: ['c2', 'malware', 'sqli', 'xss', 'bruteforce', 'synflood', 'portscan'], travel: 4200, hp: 120, threatIntel: ['198.51.100.0/24', '203.0.113.0/24'], cleanAttackRatio: 0.6, ruleSlots: 3 },
  },
];
