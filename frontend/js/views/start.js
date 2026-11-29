// Registration + "Start New Game" flow.
import { api, auth } from '../core/api.js';
import { store } from '../core/store.js';
import { h, modal, toast, confirmDialog, hackSequence } from '../core/ui.js';
import { AVATARS } from '/shared/avatars.js';
import { avatarEl } from '../components/avatar.js';
import { navigate } from '../core/router.js';
import { sfx } from '../audio/sfx.js';

export function avatarPicker(selected, onPick, list = AVATARS.filter((a) => a.price === 0)) {
  const wrap = h('div.avatar-pick');
  const render = () => {
    wrap.replaceChildren(...list.map((a) => h('button' + (a.id === selected ? '.sel' : ''), {
      type: 'button', onclick: () => { selected = a.id; onPick(a.id); sfx.play('click'); render(); },
    }, avatarEl(a.id, 56), h('div', a.name))));
  };
  render();
  return wrap;
}

export function registerFlow() {
  return new Promise((resolve) => {
    let avatar = 'ghost';
    const input = h('input', { type: 'text', maxlength: 16, placeholder: 'e.g. ZeroCool_77', autocomplete: 'off', spellcheck: 'false' });
    const err = h('div.red.mono', { style: { minHeight: '1.2em', fontSize: '.85rem' } });
    const body = h('div.col',
      h('p.dim', 'Create your operator identity. No e-mail or password needed: progress is saved on this server and linked to this device.'),
      h('label', 'Hacker nickname (3-16: letters, numbers, _ -)'), input,
      h('label.mt', 'Choose your avatar'), avatarPicker(avatar, (a) => { avatar = a; }), err,
      h('p.faint.mono', { style: { fontSize: '.78rem' } }, '⚠ CYBER HACKER is a simulation. Never use these techniques on systems you do not own or have written permission to test.'));
    const m = modal({
      title: 'NEW OPERATOR // REGISTRATION', body, closable: false,
      actions: [{
        label: 'Jack in ▸', cls: 'primary', keepOpen: true,
        onClick: async (close) => {
          try {
            const res = await api.post('/player/register', { nickname: input.value.trim(), avatar });
            auth.set({ id: res.id, token: res.token });
            store.setMe(res.me);
            close();
            sfx.play('success');
            toast(`Welcome to the underground, ${res.me.player.nickname}.`);
            resolve();
          } catch (e) { err.textContent = e.message; sfx.play('error'); }
        },
      }],
    });
    setTimeout(() => input.focus(), 50);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') m.el.querySelector('.modal-foot .btn').click(); });
  });
}

const INTRO = [
  'Establishing connection to the Syndicate relay...',
  'Identity verified: ethical operator.',
  'Rule #1: every target is a simulation or explicitly authorized.',
  'Rule #2: report what you find. Never cause damage.',
  'Loading your first contract...',
];

export async function startNewGame() {
  const me = store.me;
  const started = me && me.stats.missionsCompleted > 0;
  if (!started) {
    await hackSequence('INITIATING NEW GAME', INTRO, 2200);
    navigate('/mission/B1');
    return;
  }
  modal({
    title: 'START GAME',
    body: h('div.col',
      h('p', 'Welcome back, ', h('b.green', me.player.nickname), `. You have completed ${me.stats.missionsCompleted}/${me.stats.totalMissions} missions.`),
      h('p.dim', 'Continue your career, or wipe your progress and start over from Beginner.')),
    actions: [
      {
        label: 'New Game (reset)', cls: 'red', onClick: async () => {
          const ok = await confirmDialog('RESET PROGRESS', 'This deletes your XP, coins, items, achievements and mission progress. Multiplayer rating is kept. Continue?', 'Reset everything');
          if (!ok) return;
          store.setMe(await api.post('/player/reset'));
          await hackSequence('WIPING TRACES', ['Shredding logs...', 'Resetting identity...', ...INTRO], 2400);
          navigate('/mission/B1');
        },
      },
      { label: 'Continue ▸', cls: 'primary', onClick: () => { const n = store.nextMission(); navigate('/mission/' + (n?.id || 'B1')); } },
    ],
  });
}
