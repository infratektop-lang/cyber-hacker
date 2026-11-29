// Terminal-type missions: the Terminal engine + a side panel with tracked objectives.
import { h } from '../core/ui.js';
import { Terminal } from '../engine/terminal.js';

export function mount(root, ctx) {
  const objList = h('ul.objectives');
  const renderTracks = (tracks) => {
    objList.replaceChildren(...tracks.map((t) => h('li' + (t.done ? '.done' : ''), t.text)), h('li', 'Submit the flag: submit FLAG{...}'));
  };
  const termHost = h('div');
  root.append(h('div.term-layout', termHost,
    h('div.side-stack',
      h('div.panel', h('h3', 'Tracked Objectives'), objList),
      h('div.panel', h('h3', 'Quick Reference'),
        h('div.mono.dim', { style: { fontSize: '.8rem', whiteSpace: 'pre-wrap' } },
          'nmap 10.0.0.0/24     scan a subnet\nnmap -sV <ip>        service versions\nssh user@ip          remote login\nftp <ip>             FTP login\ncurl http://ip/path  web request\ncat / ls / cd        files\nnetstat / ps / kill  processes\ndecode base64 <txt>  decoding\nxor <hex> <key>      XOR decode\nsubmit FLAG{...}     finish mission')),
      h('div.panel', h('p.dim', { style: { fontSize: '.85rem', margin: 0 } }, '🔒 This terminal is a sandbox. Every host and credential here is fictional.')))));
  const term = new Terminal(termHost, {
    scenario: ctx.payload, mission: ctx.mission, has: ctx.has,
    onSubmit: (flag) => ctx.submit(flag),
    onHint: () => ctx.hint(),
    onTrack: renderTracks,
  });
  renderTracks(term.tracks);
  document.documentElement.style.setProperty('--term-size', (ctx.settings.termSize || 14) + 'px');
  return () => {};
}
