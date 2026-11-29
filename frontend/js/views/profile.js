// Player profile: identity, stats, tier progress, achievements, inventory.
import { store } from '../core/store.js';
import { api } from '../core/api.js';
import { h, toast } from '../core/ui.js';
import { avatarEl } from '../components/avatar.js';
import { ACHIEVEMENTS } from '/shared/achievements.js';
import { TIERS } from '/shared/levels.js';
import { ITEMS } from '/shared/items.js';
import { AVATARS } from '/shared/avatars.js';
import { avatarPicker } from './start.js';
import { mp } from '../multiplayer/client.js';

export function profileView(root) {
  const render = () => {
    const me = store.me;
    const p = me.player;
    const games = p.wins + p.losses + p.draws;
    const nick = h('input', { type: 'text', value: p.nickname, maxlength: 16 });
    const owned = AVATARS.filter((a) => a.price === 0 || store.has('avatar:' + a.id));
    let avatar = p.avatar;
    root.replaceChildren(
      h('div.page-head', h('h1', '👤 Player Profile'), h('span.dim.mono', 'ID ' + p.id.slice(0, 8) + '…')),
      h('div.grid.cols-3',
        h('div.panel.center',
          avatarEl(p.avatar, 110), h('h2.mt', p.nickname), h('div', h('span.tag.green', `LEVEL ${p.level}`), ' ', h('span.tag.orange', p.rank)),
          h('div.bar.mt', h('span', { style: { width: `${(p.levelXp / p.levelNext) * 100}%` } })),
          h('div.dim.mono', { style: { fontSize: '.8rem' } }, `${p.levelXp}/${p.levelNext} XP · total ${p.xp} XP`)),
        h('div.panel', h('h3', 'Statistics'), h('dl.kv',
          h('dt', 'Coins'), h('dd.yellow', '◈ ' + p.coins),
          h('dt', 'Missions'), h('dd', `${me.stats.missionsCompleted}/${me.stats.totalMissions}`),
          h('dt', 'Stars'), h('dd.yellow', `${me.stats.totalStars} ★`),
          h('dt', 'Global rank'), h('dd', '#' + p.globalRank),
          h('dt', 'Arena rating'), h('dd.cyan', String(p.rating)),
          h('dt', 'Wins / Losses'), h('dd', `${p.wins} / ${p.losses} / ${p.draws} draws`),
          h('dt', 'Win rate'), h('dd', games ? `${Math.round((p.wins / games) * 100)}%` : '—'),
          h('dt', 'Joined'), h('dd', new Date(p.createdAt).toLocaleDateString()))),
        h('div.panel', h('h3', 'Edit identity'), h('label', 'Nickname'), nick,
          h('label.mt', { style: { display: 'block' } }, 'Avatar (owned)'), avatarPicker(avatar, (a) => { avatar = a; }, owned),
          h('button.btn.primary.mt', {
            onclick: async () => {
              try {
                store.setMe(await api.post('/player/update', { nickname: nick.value.trim(), avatar }));
                mp.socket?.emit('profile:refresh');
                toast('Profile updated.');
                render();
              } catch (e) { toast(e.message, 'err'); }
            },
          }, 'Save'))),
      h('div.panel.mt', h('h3', 'Tier progress'), h('div.grid.cols-4', { style: { gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))' } }, TIERS.map((t) => {
        const ms = store.missions.filter((m) => m.tier === t.id);
        const d = ms.filter((m) => me.progress[m.id]).length;
        return h('div', h('div.row.between', h('b', { style: { color: t.color } }, t.name), h('span.mono', `${d}/${ms.length}`)), h('div.bar', h('span', { style: { width: `${(d / ms.length) * 100}%`, background: t.color } })),
          h('small.dim', store.tierUnlocked(t.id) ? 'unlocked' : '🔒 locked'));
      }))),
      h('div.panel.mt', h('h3', `Achievements ${me.achievements.length}/${ACHIEVEMENTS.length}`), h('div.ach-grid', ACHIEVEMENTS.map((a) => h('div.ach' + (me.achievements.includes(a.id) ? '.on' : ''), h('span.ai', a.icon), h('div', h('b', a.name), h('small', a.desc)))))),
      h('div.panel.mt', h('h3', 'Inventory'), h('div.row', ITEMS.filter((i) => store.has(i.id)).map((i) => h('span.tag.green', `${i.icon} ${i.name}`)),
        ITEMS.some((i) => store.has(i.id)) ? null : h('span.dim', 'No tools yet — visit the Hacker Shop.'))));
  };
  render();
}
