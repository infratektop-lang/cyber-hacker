// TIER 4 - ADVANCED
import { rot13, reverse, vigenere } from '../shared/codec.js';
import { simHash } from '../shared/simhash.js';
import { dnsExfilPackets } from './helpers.js';

const A1_FLAG = 'FLAG{p1v0t_l1k3_4_pr0}';

export default [
  {
    id: 'A1', tier: 4, type: 'terminal', title: 'Pivot Point',
    briefing: 'Red-team engagement (authorized). Credentials from an approved phishing simulation give you access to the bastion host. From there, pivot into the hidden application network 172.20.1.0/24, which you cannot reach directly, and pull the secret from the vault service.',
    objectives: ['Use the phishing-simulation credentials to SSH into the bastion', 'Find the next hop in the bash history', 'Pivot to core-app and inspect its connections', 'Query the vault service and decode the secret'],
    timeLimit: 720, minTime: 25,
    hints: ['Read ~/engagement/phish_results.txt then: ssh j.ortiz@10.40.0.2', 'On the bastion: cat ~/.bash_history and cat /opt/app/.env', 'On core-app run netstat, then curl http://172.20.1.99:9001/secret. Decode with rot13, then reverse.'],
    validate: { kind: 'flag', answer: A1_FLAG },
    payload: {
      user: 'redteam', start: '10.40.0.8',
      intro: 'Red-team box ready. Engagement notes are in ~/engagement',
      tracks: [
        { text: 'SSH into the bastion', cmd: 'ssh', arg: '10.40.0.2' },
        { text: 'Pivot to core-app', cmd: 'ssh', arg: '172.20.1.15' },
        { text: 'Inspect connections (netstat)', cmd: 'netstat' },
        { text: 'Query the vault', cmd: 'curl', arg: '9001' },
      ],
      hosts: {
        '10.40.0.8': { hostname: 'rt-box', home: '/home/redteam', fs: {
          '/home/redteam/engagement/scope.txt': 'Scope: 10.40.0.0/24 and anything reachable from it.\nGoal: prove access to the vault service in the app network.',
          '/home/redteam/engagement/phish_results.txt': 'Phishing simulation results (approved by CISO, ticket SEC-2207)\n----------------------------------------------\n3/40 users submitted credentials:\n  j.ortiz : Winter#Breeze7   (bastion access)\n  p.lee   : ********         (MFA blocked)\n  s.ng    : ********         (account disabled)',
        } },
        '10.40.0.2': {
          hostname: 'bastion', ports: [[22, 'ssh', 'OpenSSH 9.6']], users: { 'j.ortiz': 'Winter#Breeze7' },
          connections: [['tcp', '10.40.0.2:22', '10.40.0.8:51022', 'ESTABLISHED', 'sshd'], ['tcp', '172.20.1.2:40122', '172.20.1.15:22', 'TIME_WAIT', '-']],
          fs: {
            '/home/j.ortiz/.bash_history': 'ls\nsudo -l\nssh svc_app@172.20.1.15\n# pw reminder in /opt/app/.env\nexit',
            '/opt/app/.env': 'APP_ENV=production\nAPP_DB_PASS=xX_not_this_one_Xx\nSSH_USER=svc_app\nSSH_PASS=R3dL1ne!Pivot',
          },
        },
        '172.20.1.15': {
          hostname: 'core-app', from: ['10.40.0.2'], ports: [[22, 'ssh', 'OpenSSH 9.6'], [8000, 'http', 'gunicorn']], users: { svc_app: 'R3dL1ne!Pivot' },
          connections: [['tcp', '172.20.1.15:22', '172.20.1.2:40188', 'ESTABLISHED', 'sshd'], ['tcp', '172.20.1.15:51544', '172.20.1.99:9001', 'ESTABLISHED', 'app-worker'], ['tcp', '172.20.1.15:8000', '0.0.0.0:*', 'LISTEN', 'gunicorn']],
          fs: { '/srv/app/README': 'core-app talks to an internal secret store. See netstat.' },
        },
        '172.20.1.99': {
          hostname: 'vault-svc', from: ['172.20.1.15'], ports: [[9001, 'http', 'vaultd 2.1']],
          http: { '/': '{"service":"vaultd","endpoints":["/secret","/health"]}', '/health': '{"status":"ok"}', '/secret': JSON.stringify({ encoding: 'rot13(reverse(x))', secret: rot13(reverse(A1_FLAG)) }) },
        },
      },
    },
  },
  {
    id: 'A2', tier: 4, type: 'malware', title: 'Outbreak',
    briefing: 'A (simulated) ransomware outbreak hit the file servers. The incident team collected seven samples, including legitimate admin tools that look scary. Classify them precisely: a false positive would break IT operations.',
    objectives: ['Analyse all 7 samples', 'Separate legitimate admin tools from malware', 'Identify each malware family type', 'Clean the system'],
    timeLimit: 600, minTime: 20,
    hints: ['Self-propagation over SMB (port 445) to other hosts = worm.', 'A driver that hooks the kernel to hide processes = rootkit. Mining pools (stratum) = cryptominer.', 'Signed tools used by the IT department (sysmon64, psadmin_tool) are clean.'],
    validate: { kind: 'classify', pass: 0.85, answer: { f1: 'clean', f2: 'worm', f3: 'ransomware', f4: 'rootkit', f5: 'cryptominer', f6: 'clean', f7: 'spyware' } },
    payload: {
      files: [
        { id: 'f1', name: 'sysmon64.exe', path: 'C:\\Windows', size: '4.4 MB', sha: '0c1d…a9e2', signed: 'Valid (SysTools Ltd, fictional)', entropy: 6.2, packer: 'none',
          imports: ['StartServiceW', 'EvtSubscribe', 'CreateServiceW'], strings: ['System Monitor Service', 'Driver: SysmonDrv.sys', 'Event channel: Microsoft-Windows-Sysmon'], behavior: ['Installs a monitoring driver and service', 'Writes security events to the event log', 'No network activity'], network: [] },
        { id: 'f2', name: 'wupdmgr.exe', path: 'C:\\Users\\Public\\AppData', size: '188 KB', sha: '6f6f…1c20', signed: 'Not signed', entropy: 7.0, packer: 'custom',
          imports: ['WNetEnumResourceW', 'CopyFileW', 'NetShareEnum', 'CreateServiceA'], strings: ['\\\\%s\\ADMIN$\\wupdmgr.exe', 'schtasks /create /tn WinUpd', 'scan 10.0.0.0/8 port 445'], behavior: ['Scans subnet for port 445', 'Copies itself to admin shares of other hosts', 'Creates a scheduled task on each new victim'], network: ['10.x.x.x:445 (hundreds of hosts)'] },
        { id: 'f3', name: 'crypt0r.exe', path: 'C:\\ProgramData', size: '256 KB', sha: 'dd14…7e88', signed: 'Not signed', entropy: 7.8, packer: 'encrypted',
          imports: ['CryptEncrypt', 'CryptGenKey', 'FindFirstFileW', 'MoveFileExW'], strings: ['.crypt0r', 'HOW_TO_DECRYPT.html', 'vssadmin delete shadows /all'], behavior: ['Deletes shadow copies', 'Encrypts files, renames to *.crypt0r', 'Drops HOW_TO_DECRYPT.html in every folder'], network: ['198.51.100.150:443'] },
        { id: 'f4', name: 'dxgkrnl_hlp.sys', path: 'C:\\Windows\\System32\\drivers', size: '72 KB', sha: '91aa…03fe', signed: 'Invalid signature', entropy: 6.9, packer: 'none',
          imports: ['ZwQuerySystemInformation', 'KeServiceDescriptorTable', 'PsSetCreateProcessNotifyRoutine'], strings: ['hide_pid', 'hook_ssdt', '\\Device\\dxghlp'], behavior: ['Loads as kernel driver at boot', 'Hooks system calls', 'Hides crypt0r.exe and xmr_svc.exe from Task Manager'], network: [] },
        { id: 'f5', name: 'xmr_svc.exe', path: 'C:\\Windows\\Temp', size: '2.8 MB', sha: '4b4b…22d1', signed: 'Not signed', entropy: 6.5, packer: 'none',
          imports: ['CreateThread', 'SetThreadPriority', 'WSAConnect'], strings: ['stratum+tcp://pool.mining.sim:3333', '--cpu-max 95', 'wallet=4Abc…'], behavior: ['Uses 95% CPU on all cores', 'Connects to a mining pool', 'Runs as a service named "WinSvcHost"'], network: ['pool.mining.sim:3333 (stratum)'] },
        { id: 'f6', name: 'psadmin_tool.exe', path: 'C:\\IT\\Tools', size: '1.1 MB', sha: 'f0f0…8a7b', signed: 'Valid (AdminWorks Inc, fictional)', entropy: 6.0, packer: 'none',
          imports: ['OpenSCManagerW', 'CreateServiceW', 'WNetAddConnection2W'], strings: ['Remote execution utility', 'Used by IT for software deployment', 'Licensed to NexaCorp IT'], behavior: ['Executes commands on remote hosts when run by an admin', 'Not running at time of capture', 'Matches the IT change ticket CHG-1180'], network: [] },
        { id: 'f7', name: 'PhotoViewerPlus.exe', path: 'C:\\Users\\mlopez\\AppData\\Roaming', size: '640 KB', sha: '12ab…ef90', signed: 'Not signed', entropy: 6.6, packer: 'none',
          imports: ['BitBlt', 'GetDC', 'InternetWriteFile', 'SQLiteOpenSim'], strings: ['screens\\%d.jpg', 'History', 'Login Data', 'upload.collector.sim'], behavior: ['Takes a screenshot every 30 s', 'Copies browser history', 'Uploads collected data to 203.0.113.40'], network: ['203.0.113.40:443'] },
      ],
    },
  },
  {
    id: 'A3', tier: 4, type: 'ctf', title: 'Vigenère Vault',
    briefing: 'The Syndicate\'s old vault uses a polyalphabetic cipher. An intercepted note says: "Meet me in ARCADIA at midnight. The city name opens every door." Decrypt the vault message.',
    objectives: ['Identify the cipher', 'Find the key in the briefing', 'Decrypt the message', 'Submit the flag'],
    timeLimit: 420, minTime: 10,
    hints: ['Vigenère uses a keyword to shift each letter by a different amount.', 'The key is the city name in the intercepted note.', 'Key = ARCADIA (requires the Encryption Decoder, or decrypt by hand).'],
    validate: { kind: 'flag', answer: 'FLAG{VIGENERE_VAULT_OPEN}' },
    payload: { category: 'Cryptography', kind: 'text', description: 'Vault message (only letters are shifted; symbols are untouched):', data: vigenere('FLAG{VIGENERE_VAULT_OPEN}', 'ARCADIA') },
  },
  {
    id: 'A4', tier: 4, type: 'ctf', title: 'Packet Trail',
    briefing: 'The IDS flagged unusual DNS traffic from a workstation. Data can be smuggled out inside DNS queries. Analyse the packet capture, reassemble the exfiltrated data and recover the flag.',
    objectives: ['Filter the suspicious DNS queries', 'Reassemble the chunks in order', 'Decode the data', 'Submit the flag'],
    timeLimit: 480, minTime: 15,
    hints: ['Only one internal host sends TXT queries to *.badcdn.sim.', 'Each query is "<index>-<hexchunk>.x.badcdn.sim". Concatenate the chunks by index.', 'The result is hexadecimal: decode it with Hex decode.'],
    validate: { kind: 'flag', answer: 'FLAG{dns_3xf1l_d3t3ct3d}' },
    payload: { category: 'Network Analysis', kind: 'packets', description: 'capture_ws77.pcap (simulated) - click a column header to sort, use the filter box:', packets: dnsExfilPackets('FLAG{dns_3xf1l_d3t3ct3d}', 404) },
  },
  {
    id: 'A5', tier: 4, type: 'forensics', title: 'Patient Zero',
    briefing: 'The (simulated) crypt0r ransomware encrypted the finance file server. Using the e-mail gateway, EDR and file server logs, identify patient zero, the initial access vector and the key times.',
    objectives: ['Trace the infection back to the first host', 'Identify the initial access vector', 'Find the payload download IP', 'Build a 6-step timeline'],
    timeLimit: 600, minTime: 25,
    hints: ['Start with the e-mail gateway: look for a look-alike sender domain.', 'In the EDR log, WINWORD.EXE spawning powershell.exe is the macro execution.', 'Encryption starts with mass renames to *.crypt0r at 09:31.'],
    validate: { kind: 'forensics', answers: { q1: 'FIN-WS07', q2: 'Phishing email attachment', q3: '198.51.100.150', q4: '09:31', q5: 'nexacorp-payments.sim' }, timeline: ['t1', 't2', 't3', 't4', 't5', 't6'] },
    payload: {
      context: 'NexaCorp finance department (fictional). 2026-11-17, UTC.',
      sources: {
        'mailgw.log': [
          '2026-11-17 08:55:02 mailgw: from=<newsletter@vendor.sim> to=<all-finance@nexacorp.sim> verdict=CLEAN',
          '2026-11-17 09:10:18 mailgw: from=<billing@nexacorp-payments.sim> to=<lnguyen@nexacorp.sim> subject="Overdue invoice" attach=Invoice_Nov.docm verdict=DELIVERED (macro, unknown)',
          '2026-11-17 09:11:40 mailgw: from=<it-helpdesk@nexacorp.sim> to=<hr-team@nexacorp.sim> verdict=CLEAN',
          '2026-11-17 09:14:55 mailgw: from=<billing@nexacorp-payments.sim> to=<pkaur@nexacorp.sim> attach=Invoice_Nov.docm verdict=QUARANTINED (retro-scan)',
        ],
        'edr.log': [
          '2026-11-17 09:05:11 edr host=HR-WS02 proc=OUTLOOK.EXE user=pkaur action=start',
          '2026-11-17 09:12:40 edr host=FIN-WS07 proc=WINWORD.EXE user=lnguyen file=Invoice_Nov.docm action=open',
          '2026-11-17 09:12:52 edr host=FIN-WS07 parent=WINWORD.EXE proc=powershell.exe cmd="-enc SQBFAFgA..." severity=HIGH',
          '2026-11-17 09:13:05 edr host=FIN-WS07 proc=powershell.exe net=198.51.100.150:443 GET /stage2.bin',
          '2026-11-17 09:13:30 edr host=FIN-WS07 proc=crypt0r.exe path=C:\\ProgramData\\crypt0r.exe action=start',
          '2026-11-17 09:20:14 edr host=FIN-WS07 proc=crypt0r.exe net=10.50.1.5:445 action=smb_write \\\\FS01\\ADMIN$',
          '2026-11-17 09:21:02 edr host=FS01 proc=crypt0r.exe parent=services.exe action=start',
          '2026-11-17 09:25:40 edr host=DC01 proc=lsass.exe action=normal',
        ],
        'fileserver.log': [
          '2026-11-17 09:00:00 FS01 share=\\\\FS01\\finance status=OK files=18211',
          '2026-11-17 09:31:10 FS01 rename burst: 1,204 files -> *.crypt0r in 60 s (user=FIN-WS07$)',
          '2026-11-17 09:33:47 FS01 new file: \\\\FS01\\finance\\HOW_TO_DECRYPT.html (x 318 folders)',
          '2026-11-17 09:45:00 FS01 share=\\\\FS01\\finance taken offline by SOC',
        ],
      },
      questions: [
        { id: 'q1', text: 'Which host was patient zero?', type: 'choice', choices: ['FIN-WS07', 'HR-WS02', 'FS01', 'DC01'] },
        { id: 'q2', text: 'What was the initial access vector?', type: 'choice', choices: ['Phishing email attachment', 'USB drive', 'Brute-force RDP', 'Drive-by download'] },
        { id: 'q3', text: 'From which IP was the second-stage payload downloaded?', type: 'text' },
        { id: 'q4', text: 'When did file encryption begin on FS01 (HH:MM)?', type: 'choice', choices: ['09:12', '09:20', '09:31', '09:45'] },
        { id: 'q5', text: 'Which look-alike domain did the phishing e-mail come from?', type: 'text' },
      ],
      timeline: [
        { id: 't5', text: 'Malware spreads to FS01 over SMB' },
        { id: 't2', text: 'Victim opens Invoice_Nov.docm' },
        { id: 't6', text: 'Mass encryption + ransom notes on FS01' },
        { id: 't1', text: 'Phishing e-mail delivered' },
        { id: 't4', text: 'crypt0r.exe starts on patient zero' },
        { id: 't3', text: 'Macro launches PowerShell and downloads stage2' },
      ],
    },
  },
  {
    id: 'A6', tier: 4, type: 'password', title: 'Leaked Hash',
    briefing: 'A forum in our training range leaked the SIMHASH of a moderator account. The user is known for leetspeak and gamer handles. Show that "clever" substitutions do not make a password strong.',
    objectives: ['Profile the target', 'Combine words and enable leetspeak', 'Run the local attack', 'Submit the password'],
    timeLimit: 480, minTime: 10,
    hints: ['The forum handle is made of two words.', 'Enable: Combine two words, Capitalize, Leetspeak and suffix "!".', 'shadow + wolf → ShadowWolf → Sh4d0wW0lf → Sh4d0wW0lf!'],
    validate: { kind: 'flag', answer: 'Sh4d0wW0lf!', caseSensitive: true },
    payload: {
      variant: 'crack',
      profile: { name: '"shadow_wolf_77"', role: 'Forum moderator (fictional training forum)', facts: ['Handle: shadow_wolf_77', 'Writes everything in l33tsp34k', 'Always ends passwords with "!" (bragged in a post)', 'Capitalizes every word in titles'] },
      hash: simHash('Sh4d0wW0lf!'),
      policy: 'Unknown. User claims it is "unbreakable".',
      clueWords: ['shadow', 'wolf', 'moderator', 'forum', 'gamer', 'night', 'hunter'],
      wordlist: ['dragon', 'master', 'killer', 'ninja', 'storm', 'blade', 'fire', 'dark', 'ghost', 'tiger'],
    },
  },
  {
    id: 'A7', tier: 4, type: 'firewall', title: 'APT Infiltration',
    briefing: 'An advanced persistent threat mixes command-and-control callbacks and malware delivery into normal-looking traffic from clean IPs. Threat intel is partial. Trust payloads, not addresses.',
    objectives: ['Detect C2 callbacks and malware delivery', 'Block exploits without breaking services', 'Survive with ≥ 75% accuracy'],
    timeLimit: 190, minTime: 50,
    hints: ['C2 often uses unusual ports like 4444, 6667 or 8443.', 'Downloads of .exe files from unknown sources are malware delivery.', 'Block ports 4444 and 6667 with rules; inspect port-80 payloads manually.'],
    validate: { kind: 'firewall', passAccuracy: 0.75 },
    payload: { duration: 90, rate: 2.2, attackRatio: 0.45, attackTypes: ['c2', 'malware', 'sqli', 'xss', 'bruteforce', 'synflood'], travel: 4600, hp: 100, threatIntel: ['198.51.100.0/24'], cleanAttackRatio: 0.5, ruleSlots: 3 },
  },
];
