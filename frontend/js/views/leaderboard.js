// Global leaderboard: total XP, arena rating, weekly XP.
import { store } from '../core/store.js';
import { api } from '../core/api.js';
import { h, toast } from '../core/ui.js';
import { avatarEl } from '../components/avatar.js';
import { levelInfo } from '/shared/levels.js';

const TABS = { xp: 'Global XP', rating: 'Arena Rating', weekly: 'This Week' };

export function leaderboardView(root) {
  let type = 'xp';
  const body = h('div');
  const tabs = h('div.tabs');
  const load = async () => {
    tabs.replaceChildren(...Object.entries(TABS).map(([k, l]) => h('button.tab' + (k === type ? '.active' : ''), { onclick: () => { type = k; load(); } }, l)));
    body.replaceChildren(h('p.dim', 'Loading…'));
    let rows;
    try { ({ rows } = await api.get('/leaderboard?type=' + type)); } catch (e) { toast(e.message, 'err'); return; }
    const myId = store.me.player.id;
    const unit = type === 'rating' ? 'rating' : 'XP';
    const top = rows.slice(0, 3);
    const order = [top[1], top[0], top[2]];
    body.replaceChildren(
      rows.length >= 1 ? h('div.podium', order.map((r, i) => r ? h('div.pod.p' + [2, 1, 3][i],
        h('div', ['🥈', '🥇', '🥉'][i]), avatarEl(r.avatar, 54), h('div', h('b', r.nickname)), h('div.yellow.mono', `${r.value} ${unit}`)) : h('div'))) : null,
      h('div.panel', h('div.table-wrap', h('table.table',
        h('thead', h('tr', h('th', '#'), h('th', 'Operator'), h('th', 'Level'), h('th', unit), h('th', 'W/L'))),
        h('tbody', rows.map((r, i) => h('tr' + (r.id === myId ? '.me' : ''),
          h('td', String(i + 1)),
          h('td', h('span.lb-name', avatarEl(r.avatar, 26), r.nickname, r.id === myId ? h('span.tag.green', 'you') : null)),
          h('td', `LV ${levelInfo(r.xp).level} · ${levelInfo(r.xp).rank}`),
          h('td.yellow', String(r.value)),
          h('td', `${r.wins}/${r.losses}`))))))),
      !rows.length ? h('p.dim.center.mt', type === 'rating' ? 'No rated arena matches yet. Play in the Multiplayer Arena!' : 'No entries yet. Complete missions to appear here.') : null);
  };
  root.append(h('div.page-head', h('div', h('h1', '🏆 Global Leaderboard'), h('div.sub', 'Server-verified scores only — rewards are computed by the server, never by the client.')),
    h('span.tag.cyan', `Your global XP rank: #${store.me.player.globalRank}`)), tabs, body);
  load();
}
