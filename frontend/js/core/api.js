// REST client. Credentials = random device token stored locally (never a real password).
import { SERVER_URL } from '../config.js';

const KEY = 'cyberhacker.auth';

export const auth = {
  get() { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } },
  set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* storage blocked */ } },
  clear() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } },
};

async function request(method, path, body) {
  const a = auth.get();
  const headers = { 'Content-Type': 'application/json' };
  if (a) { headers['X-Player-Id'] = a.id; headers['X-Player-Token'] = a.token; }
  let res;
  try {
    res = await fetch(SERVER_URL + '/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    const e = new Error('Cannot reach the CYBER HACKER server. Is it running (npm start)?');
    e.offline = true;
    throw e;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.error || `Request failed (${res.status})`);
    e.status = res.status;
    throw e;
  }
  return data;
}

export const api = {
  get: (p) => request('GET', p),
  post: (p, b = {}) => request('POST', p, b),
};
