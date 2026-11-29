// Multiplayer Arena: matchmaking, rooms, chat, challenges and live matches (server-validated).
import { store } from '../core/store.js';
import { h, toast, modal } from '../core/ui.js';
import { mp } from '../multiplayer/client.js';
import { avatarEl } from '../components/avatar.js';
import { sfx } from '../audio/sfx.js';
import { simHash } from '/shared/simhash.js';

const MODE_LIST = [
  ['hvh', 'Hacker vs Hacker', 'Free-for-all · 8 rounds · first solver earns most', '⚔'],
  ['rvb', 'Red Team vs Blue Team', 'Teams · Red = offense, Blue = defense', '🔴🔵'],
  ['ctf', 'CTF Battle', '8-challenge board · 5 min · first blood +50', '🚩'],
  ['speed', 'Speed Hacking', '10 rapid rounds · 15 s each · speed = points', '⚡'],
];

export function arenaView(root) {
  const myId = store.me.player.id;
  let mode = 'hvh';
  let room = null;
  let online = { count: 0, players: [] };
  let publicRooms = [];
  let queued = null;
  let match = null; // { kind:'round'|'ctf', ... }
  let timeOffset = 0;
  const offs = [];
  const chatLog = [];
  let tickTimer = null;

  const main = h('div');
  root.append(h('div.page-head', h('div', h('h1', '🌐 Multiplayer Arena'), h('div.sub', 'Real-time competitions. Every challenge is generated and validated on the server.')),
    h('div.row', h('span.tag', { class: store.online ? 'green' : 'red' }, store.online ? '● online' : '● offline'), h('span.tag.cyan', `Rating ${store.me.player.rating}`))), main);

  if (!mp.socket) mp.connect();

  // ---------- chat ----------
  const chatBox = h('div.chat-log');
  const chatIn = h('input', { type: 'text', maxlength: 200, placeholder: 'Message…' });
  const sendChat = async () => {
    const text = chatIn.value.trim();
    if (!text) return;
    chatIn.value = '';
    const r = await mp.emit('chat:send', { text, scope: room ? 'room' : 'lobby' });
    if (r.error) toast(r.error, 'err');
  };
  chatIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); });
  const renderChat = () => {
    const scope = room ? 'room' : 'lobby';
    chatBox.replaceChildren(...chatLog.filter((m) => m.scope === scope).slice(-80).map((m) => m.system
      ? h('div.cm.sys', `» ${m.text}`)
      : h('div.cm' + (m.from.id === myId ? '.me' : ''), h('b', m.from.nickname + ':'), m.text)));
    chatBox.scrollTop = chatBox.scrollHeight;
  };
  const chatPanel = () => h('div.panel', h('h3', room ? '💬 Room chat' : '💬 Lobby chat'), h('div.chat', chatBox, h('div.chat-form', chatIn, h('button.btn.sm', { onclick: sendChat }, 'Send'))));

  // ---------- lobby ----------
  const codeIn = h('input', { type: 'text', maxlength: 5, placeholder: 'CODE', style: { textTransform: 'uppercase', letterSpacing: '.3em', maxWidth: '150px' } });
  const isPublic = h('input', { type: 'checkbox', checked: true });
  function renderLobby() {
    main.replaceChildren(h('div.arena-grid',
      h('div.col',
        h('div.panel', h('h3', 'Choose a mode'), h('div.mode-cards', MODE_LIST.map(([k, name, desc, icon]) => h('div.mode-card' + (mode === k ? '.sel' : ''), { onclick: () => { mode = k; sfx.play('click'); renderLobby(); } }, h('b', `${icon} ${name}`), h('small', desc)))),
          h('div.row.mt',
            queued ? h('button.btn.orange', { onclick: leaveQueue }, `■ Searching ${queued.mode.toUpperCase()}… (${queued.waiting || 1} in queue)`) : h('button.btn.primary', { onclick: joinQueue }, '⚡ Quick Match'),
            h('button.btn.cyan', { onclick: () => createRoom(isPublic.checked) }, '+ Create Room'),
            h('label.row', { style: { gap: '6px' } }, isPublic, 'public'))),
        h('div.panel', h('h3', 'Join with code'), h('div.row', codeIn, h('button.btn', { onclick: () => joinRoom(codeIn.value) }, 'Join'))),
        h('div.panel', h('h3', `Public rooms (${publicRooms.length})`),
          publicRooms.length ? h('div.plist', publicRooms.map((r) => h('div.prow', h('div.grow', h('b', `${r.modeName}`), h('small', `host ${r.host} · ${r.players}/${r.maxPlayers} · code ${r.code}`)), h('button.btn.sm', { onclick: () => joinRoom(r.code) }, 'Join'))))
            : h('p.dim', 'No open rooms. Create one or use Quick Match.'))),
      h('div.col',
        h('div.panel', h('h3', `Online operators (${online.count})`),
          h('div.plist', online.players.map((p) => h('div.prow', avatarEl(p.avatar, 30), h('div.grow', h('b', p.nickname + (p.id === myId ? ' (you)' : '')), h('small', `rating ${p.rating} · ${p.status}`)),
            p.id !== myId && p.status !== 'in match' ? h('button.btn.sm.orange', { title: 'Challenge to ' + mode, onclick: () => challenge(p) }, 'Challenge') : null))),
          h('p.faint.mono', { style: { fontSize: '.75rem' } }, 'Challenge uses the selected mode. Tip: open a second browser/phone to test locally.')),
        chatPanel())));
    renderChat();
  }

  async function joinQueue() {
    const r = await mp.emit('mm:join', { mode });
    if (r.error) return toast(r.error, 'err');
    queued = { mode, waiting: r.waiting };
    sfx.play('scan');
    renderLobby();
  }
  async function leaveQueue() { await mp.emit('mm:leave'); queued = null; renderLobby(); }
  async function createRoom(isPublic) {
    const r = await mp.emit('room:create', { mode, isPublic });
    if (r.error) return toast(r.error, 'err');
    queued = null;
    room = r.room; render();
  }
  async function joinRoom(code) {
    const r = await mp.emit('room:join', { code: String(code).trim().toUpperCase() });
    if (r.error) return toast(r.error, 'err');
    queued = null;
    room = r.room; render();
  }
  async function challenge(p) {
    const r = await mp.emit('challenge:send', { targetId: p.id, mode });
    if (r.error) toast(r.error, 'err'); else toast(`Challenge sent to ${p.nickname}. Waiting 30s…`, 'info');
  }

  // ---------- room lobby ----------
  function playerRow(p) {
    return h('div.prow' + (p.team ? '.' + p.team : ''), avatarEl(p.avatar, 30),
      h('div.grow', h('b', p.nickname + (p.id === room.hostId ? ' 👑' : '') + (p.id === myId ? ' (you)' : '')), h('small', `rating ${p.rating}${p.ready ? ' · ✔ ready' : ''}`)),
      h('span.yellow.mono', String(p.score)));
  }
  function renderRoom() {
    const isHost = room.hostId === myId;
    const me = room.players.find((p) => p.id === myId);
    const teams = room.mode === 'rvb';
    const list = teams
      ? h('div.team-cols', ['red', 'blue'].map((t) => h('div', h('div.row.between', h('b', { style: { color: t === 'red' ? 'var(--red)' : 'var(--blue)' } }, t.toUpperCase() + ' TEAM'), me?.team !== t ? h('button.btn.sm', { onclick: () => switchTeam(t) }, 'Join') : null),
        h('div.plist.mt', room.players.filter((p) => p.team === t).map(playerRow)))))
      : h('div.plist', room.players.map(playerRow));
    main.replaceChildren(h('div.arena-grid',
      h('div.col',
        h('div.panel',
          h('div.row.between', h('div', h('div.dim.mono', 'ROOM CODE'), h('div.room-code', room.code)), h('div', h('b', room.modeName), h('div.dim', room.modeDesc))),
          h('p.faint.mono', { style: { fontSize: '.78rem' } }, `${room.isPublic ? 'Public' : 'Private'} · ${room.players.length}/${room.maxPlayers} players · share the code with friends`)),
        h('div.panel', h('h3', 'Players'), list,
          h('div.row.mt',
            h('button.btn', { onclick: toggleReady }, me?.ready ? '✔ Ready' : 'Ready up'),
            isHost ? h('button.btn.primary', { onclick: startMatch }, room.players.length < 2 ? '▶ Start practice (solo, unrated)' : '▶ Start match') : h('span.dim', 'Waiting for host to start…'),
            h('button.btn.red', { onclick: leaveRoom }, 'Leave')))),
      h('div.col', chatPanel())));
    renderChat();
  }
  async function switchTeam(t) { const r = await mp.emit('room:team', { team: t }); if (r.error) toast(r.error, 'warn'); }
  async function toggleReady() { await mp.emit('room:ready'); sfx.play('click'); }
  async function startMatch() { const r = await mp.emit('room:start'); if (r.error) toast(r.error, 'err'); }
  async function leaveRoom() { await mp.emit('room:leave'); room = null; match = null; render(); }

  // ---------- match ----------
  const now = () => Date.now() + timeOffset;
  function scoreboard() {
    const ps = [...room.players].sort((a, b) => b.score - a.score);
    return h('div.panel', h('h3', '📊 Live scoreboard'),
      room.mode === 'rvb' ? h('div.team-cols.mb', h('div.center', h('div.red', 'RED'), h('div.team-score.red', String(room.teamScores.red))), h('div.center', h('div.blue', 'BLUE'), h('div.team-score.blue', String(room.teamScores.blue)))) : null,
      h('div.plist', ps.map((p, i) => h('div.prow' + (p.team ? '.' + p.team : ''), h('b.mono', `#${i + 1}`), avatarEl(p.avatar, 26), h('div.grow', h('b', p.nickname + (p.id === myId ? ' (you)' : ''))), h('span.yellow.mono', String(p.score))))));
  }
  function challengeCard(c, { endsAt, duration, header, solved }) {
    const input = h('input', { type: 'text', placeholder: 'answer…', autocomplete: 'off', spellcheck: 'false' });
    const send = (val) => {
      if (solved) return;
      mp.socket?.emit('match:answer', { challengeId: c.id, answer: val });
      sfx.play('enter');
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && input.value.trim()) { send(input.value.trim()); input.select(); } });
    const bar = h('span');
    const timer = h('div.round-timer', bar);
    if (endsAt) {
      const upd = () => { bar.style.width = `${Math.max(0, (endsAt - now()) / (duration * 1000)) * 100}%`; };
      upd();
      clearInterval(tickTimer);
      tickTimer = setInterval(upd, 250);
    }
    const hashTool = c.category === 'Password' && c.type === 'choice' && c.data.startsWith('SIMHASH')
      ? h('div.dim.mono', { style: { fontSize: '.8rem' } }, 'Hash tool: ', c.choices.map((x) => `${x} → ${simHash(x)}`).join(' | ')) : null;
    return h('div.panel.challenge-card' + (solved ? '.solved' : ''),
      h('div.row.between', h('span.tag.cyan', `${c.category} · ${c.title}`), header),
      endsAt ? timer : null,
      h('h3.mt', c.prompt), c.data ? h('pre', c.data) : null, hashTool,
      solved ? h('div.green.mono', '✔ Solved! Waiting for others…')
        : c.type === 'choice' ? h('div.choice-grid', c.choices.map((ch, i) => h('button.btn', { onclick: () => send(String(i)) }, ch)))
          : h('div.flag-form', input, h('button.btn.primary', { onclick: () => input.value.trim() && send(input.value.trim()) }, 'Submit')));
  }
  const feed = h('div.feed');
  function pushFeed(text, cls = 'low') {
    feed.prepend(h('div.feed-row.' + cls, h('span.t', new Date().toTimeString().slice(0, 8)), h('span.m', text)));
    while (feed.children.length > 12) feed.lastChild.remove();
  }
  function renderMatch() {
    if (!match) return;
    let left;
    if (match.kind === 'countdown') {
      left = h('div.panel.center', h('div.dim.mono', match.rated ? 'RATED MATCH' : 'PRACTICE (unrated)'), h('h1.glitch', { 'data-text': match.modeName }, match.modeName), h('div.big-stat', String(match.seconds)));
    } else if (match.kind === 'round') {
      left = challengeCard(match.challenge, {
        endsAt: match.endsAt, duration: match.duration, solved: match.solved,
        header: h('span.mono', `Round ${match.round}/${match.total}${match.team ? ' · ' + match.team.toUpperCase() + ' TEAM' : ''}`),
      });
      if (match.reveal) left = h('div.col', left, h('div.hint-box', 'Answer: ', h('b', match.reveal)));
    } else if (match.kind === 'ctf') {
      const active = match.challenges.find((c) => c.id === match.active);
      const remaining = Math.max(0, Math.round((match.endsAt - now()) / 1000));
      left = h('div.col',
        h('div.panel', h('div.row.between', h('h3', '🚩 CTF Board'), h('span.tag.orange', `⏱ ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`)),
          h('div.ctf-board', match.challenges.map((c) => h('div.ctf-cell' + (match.solved.has(c.id) ? '.solved' : '') + (match.active === c.id ? '.active' : ''), { onclick: () => { match.active = c.id; renderMatch(); } },
            h('b', String(c.points)), h('div', c.title), h('small.dim', c.category))))),
        active ? challengeCard(active, { solved: match.solved.has(active.id), header: h('span.tag.orange', `${active.points} pts`) }) : h('p.dim', 'Select a challenge.'));
    }
    sbHost.replaceChildren(scoreboard());
    main.replaceChildren(h('div.arena-grid', left, h('div.col', sbHost, h('div.panel', h('h3', '⚡ Event feed'), feed), chatPanel())));
    renderChat();
  }
  const sbHost = h('div');

  function render() {
    if (match) renderMatch();
    else if (room) renderRoom();
    else renderLobby();
  }

  // ---------- socket events ----------
  offs.push(
    mp.on('online:update', (d) => { online = d; if (!room && !match) renderLobby(); }),
    mp.on('rooms:update', (d) => { publicRooms = d; if (!room && !match) renderLobby(); }),
    mp.on('mm:status', (d) => { if (queued) { queued.waiting = d.waiting; if (!room) renderLobby(); } }),
    mp.on('mm:matched', () => { queued = null; mp.emit('lobby:get').then((r) => { if (r.room) { room = r.room; render(); } }); }),
    mp.on('room:update', (snap) => {
      room = snap;
      if (!match) renderRoom();
      else sbHost.replaceChildren(scoreboard()); // refresh scoreboard only, keep typed answers
    }),
    mp.on('chat:msg', (m) => { chatLog.push(m); if (chatLog.length > 300) chatLog.shift(); renderChat(); if (!m.system && m.from?.id !== myId) sfx.play('tick'); }),
    mp.on('match:countdown', (d) => {
      match = { kind: 'countdown', seconds: d.seconds, rated: d.rated, modeName: d.modeName };
      sfx.play('alarm');
      feed.replaceChildren();
      renderMatch();
      const iv = setInterval(() => { if (match?.kind !== 'countdown') return clearInterval(iv); match.seconds--; if (match.seconds <= 0) clearInterval(iv); else { sfx.play('beep'); renderMatch(); } }, 1000);
    }),
    mp.on('match:round', (d) => {
      timeOffset = d.serverNow - Date.now();
      match = { kind: 'round', ...d, solved: false, reveal: null };
      sfx.play('beep');
      renderMatch();
      setTimeout(() => main.querySelector('.challenge-card input')?.focus(), 50);
    }),
    mp.on('match:roundEnd', (d) => {
      if (match?.kind !== 'round') return;
      match.reveal = match.team ? d.answers[match.team] : d.answers.all;
      clearInterval(tickTimer);
      renderMatch();
    }),
    mp.on('match:board', (d) => {
      timeOffset = d.serverNow - Date.now();
      match = { kind: 'ctf', challenges: d.challenges, endsAt: d.endsAt, solved: new Set(), active: d.challenges[0]?.id };
      sfx.play('beep');
      renderMatch();
      clearInterval(tickTimer);
      tickTimer = setInterval(() => { const tag = main.querySelector('.ctf-board')?.closest('.panel')?.querySelector('.tag.orange'); if (tag) { const r = Math.max(0, Math.round((match.endsAt - now()) / 1000)); tag.textContent = `⏱ ${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`; } }, 1000);
    }),
    mp.on('match:solved', (d) => {
      const mine = d.playerId === myId;
      pushFeed(`${d.firstBlood ? '🩸 FIRST BLOOD · ' : ''}${d.nickname} solved ${d.title} (+${d.points})`, d.firstBlood ? 'crit' : mine ? 'low' : 'med');
      if (mine) {
        sfx.play('success');
        if (match?.kind === 'round') match.solved = true;
        if (match?.kind === 'ctf') match.solved.add(d.challengeId);
        renderMatch();
      }
    }),
    mp.on('match:wrong', (d) => {
      if (d.cooldown) toast('Cooldown: wait a moment before answering again.', 'warn', 1500);
      else { toast('✗ Wrong answer (-5)', 'err', 1500); main.querySelector('.challenge-card')?.classList.add('shake'); }
    }),
    mp.on('match:end', (res) => {
      clearInterval(tickTimer);
      match = null;
      const mine = res.standings.find((s) => s.id === myId);
      sfx.play(mine?.result === 'win' ? 'levelup' : mine?.result === 'draw' ? 'beep' : 'fail');
      modal({
        title: 'MATCH RESULTS // ' + res.modeName,
        body: h('div.result',
          h('div.big' + (mine?.result === 'loss' ? '.fail' : '.ok'), mine?.result === 'win' ? 'VICTORY' : mine?.result === 'draw' ? 'DRAW' : 'DEFEAT'),
          res.winnerTeam ? h('p', 'Winning team: ', h('b', { style: { color: res.winnerTeam === 'red' ? 'var(--red)' : 'var(--blue)' } }, res.winnerTeam.toUpperCase()), ` (${res.teamScores.red} - ${res.teamScores.blue})`) : null,
          h('table.table.mt', h('thead', h('tr', h('th', '#'), h('th', 'Operator'), h('th', 'Score'), h('th', 'Result'), h('th', 'Rating'))),
            h('tbody', res.standings.map((s) => h('tr' + (s.id === myId ? '.me' : ''), h('td', String(s.place)), h('td', s.nickname), h('td.yellow', String(s.score)), h('td', s.result), h('td', res.rated ? (s.ratingDelta >= 0 ? '+' : '') + s.ratingDelta : '—'))))),
          res.rated ? h('p.dim.mt', 'Rewards: winner +50 XP +40 coins, others +20 XP +15 coins.') : h('p.dim.mt', 'Practice match: unrated, no rewards.')),
        actions: [{ label: 'Back to room', cls: 'primary' }],
      });
      render();
    }),
  );

  mp.emit('lobby:get').then((r) => {
    if (r.error) { main.replaceChildren(h('div.panel', h('h3.red', 'Multiplayer offline'), h('p', r.error), h('button.btn', { onclick: () => location.reload() }, 'Retry'))); return; }
    publicRooms = r.rooms || [];
    if (r.room) room = r.room;
    render();
  });
  renderLobby();

  return () => {
    offs.forEach((off) => off());
    clearInterval(tickTimer);
    if (queued) mp.emit('mm:leave');
  };
}
