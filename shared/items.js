// Hacker Shop catalogue (virtual currency only). Effects are implemented in the games
// and enforced server-side where they influence scoring.

export const ITEMS = [
  {
    id: 'virtual_scanner', name: 'Virtual Scanner', price: 150, icon: '📡',
    desc: 'Port scans run 3x faster, unlocks "Scan All" in Network Scanner and always shows service versions in nmap.',
  },
  {
    id: 'advanced_analyzer', name: 'Advanced Analyzer', price: 200, icon: '🧬',
    desc: 'Malware Analysis: highlights suspicious APIs & strings and makes sandbox detonation instant.',
  },
  {
    id: 'firewall_booster', name: 'Firewall Booster', price: 250, icon: '🛡️',
    desc: 'Firewall Defense: +50 server integrity and +2 extra firewall rule slots.',
  },
  {
    id: 'forensic_kit', name: 'Digital Forensic Kit', price: 200, icon: '🔍',
    desc: 'Digital Forensics: regex filter, IP highlighting, failed-login filter and Top-IP statistics.',
  },
  {
    id: 'encryption_decoder', name: 'Encryption Decoder', price: 220, icon: '🔓',
    desc: 'Decoder toolkit: Caesar brute-force, Vigenère, XOR brute-force, binary and auto-detect.',
  },
  {
    id: 'security_monitor', name: 'Security Monitor', price: 300, icon: '🖥️',
    desc: '+30 seconds on every mission timer and +10% XP from missions.',
  },
];

export const itemById = (id) => ITEMS.find((i) => i.id === id);
