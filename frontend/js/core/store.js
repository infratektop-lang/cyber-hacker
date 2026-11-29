// Global client state + settings (settings are per-device conveniences in localStorage;
// progress itself lives on the server database).
import { api } from './api.js';

const SETTINGS_KEY = 'cyberhacker.settings';
const DEFAULTS = {
  sound: true, volume: 0.6, ambient: false, matrix: true, matrixDensity: 1, scanlines: true, glitch: true,
  reduceMotion: false, termSize: 14, typingSpeed: 'fast',
};

function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
}

const listeners = new Set();

export const store = {
  me: null,
  missions: [],
  settings: loadSettings(),
  online: false,

  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emit() { for (const fn of listeners) fn(this); },

  setMe(me) { if (me) { this.me = me; this.emit(); } },
  async refreshMe() { this.setMe(await api.get('/player/me')); return this.me; },

  saveSettings(patch) {
    Object.assign(this.settings, patch);
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch { /* ignore */ }
    this.emit();
  },

  has(item) { return !!this.me?.inventory?.[item]; },
  mission(id) { return this.missions.find((m) => m.id === id); },
  tierUnlocked(t) { return !!this.me?.unlockedTiers?.includes(t); },
  progress(id) { return this.me?.progress?.[id] || null; },

  nextMission() {
    const unlocked = this.missions.filter((m) => this.tierUnlocked(m.tier));
    return unlocked.find((m) => !this.progress(m.id)) || unlocked[unlocked.length - 1];
  },
};
