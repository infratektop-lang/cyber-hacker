// Hacker Shop: tools with gameplay effects + cosmetic avatars (virtual coins only).
import { store } from '../core/store.js';
import { api } from '../core/api.js';
import { h, toast, confirmDialog } from '../core/ui.js';
import { ITEMS } from '/shared/items.js';
import { AVATARS } from '/shared/avatars.js';
import { avatarEl } from '../components/avatar.js';
import { sfx } from '../audio/sfx.js';
import { announceAchievements, mp } from '../multiplayer/client.js';

export function shopView(root) {
  const body = h('div');
  const render = () => {
    const me = store.me;
    const coins = me.player.coins;
    body.replaceChildren(
      h('div.page-head', h('div', h('h1', '🛒 Hacker Shop'), h('div.sub', 'Earn coins from missions, daily/weekly challenges and arena matches.')),
        h('div.big-stat.yellow', '◈ ' + coins.toLocaleString())),
      h('div.desk-label', '[ TOOLS ]'),
      h('div.grid.auto.stagger', ITEMS.map((it) => {
        const owned = store.has(it.id);
        return h('div.panel.shop-item' + (owned ? '.owned' : ''),
          h('div.row.between', h('span.si-icon', it.icon), owned ? h('span.tag.green', 'OWNED') : h('span.price', '◈ ' + it.price)),
          h('h3', it.name), h('p.dim', it.desc),
          owned ? h('button.btn.block', { disabled: true }, 'Installed ✔') : h('button.btn.yellow.block', { disabled: coins < it.price, onclick: () => buy(it.id, it.name, it.price) }, coins < it.price ? 'Not enough coins' : 'Buy'));
      })),
      h('div.desk-label.mt', '[ AVATARS ]'),
      h('div.grid.auto', AVATARS.map((a) => {
        const owned = a.price === 0 || store.has('avatar:' + a.id);
        const equipped = me.player.avatar === a.id;
        return h('div.panel.row', avatarEl(a.id, 56),
          h('div.grow', h('b', a.name), h('div', a.price ? h('span.price', '◈ ' + a.price) : h('span.dim', 'free'))),
          equipped ? h('span.tag.green', 'EQUIPPED')
            : owned ? h('button.btn.sm.cyan', { onclick: () => equip(a.id) }, 'Equip')
              : h('button.btn.sm.yellow', { disabled: coins < a.price, onclick: () => buy('avatar:' + a.id, a.name, a.price) }, 'Buy'));
      })));
  };

  async function buy(id, name, price) {
    const ok = await confirmDialog('PURCHASE', `Buy ${name} for ◈ ${price} virtual coins?`, 'Buy', 'yellow');
    if (!ok) return;
    try {
      const r = await api.post('/shop/buy', { itemId: id });
      store.setMe(r.me);
      sfx.play('coin');
      toast(`${name} acquired!`);
      announceAchievements(r.newAchievements);
      render();
    } catch (e) { toast(e.message, 'err'); }
  }
  async function equip(avatar) {
    try {
      store.setMe(await api.post('/player/update', { avatar }));
      mp.socket?.emit('profile:refresh');
      sfx.play('click');
      render();
    } catch (e) { toast(e.message, 'err'); }
  }
  render();
  root.append(body);
}
