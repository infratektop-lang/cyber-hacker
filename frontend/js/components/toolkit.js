// Decoder Toolkit (CyberChef-style). Advanced operations require the Encryption Decoder item.
import { h, toast } from '../core/ui.js';
import { b64dec, b64enc, hexDec, binDec, rot13, reverse, caesar, vigenere, xorFromHex, urlDec } from '/shared/codec.js';
import { sfx } from '../audio/sfx.js';

const printable = (s) => s.length && [...s].every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) < 127);

export function toolkit({ advanced = false, initial = '' } = {}) {
  const input = h('textarea', { placeholder: 'Paste data here…', spellcheck: 'false' });
  input.value = initial;
  const output = h('textarea', { placeholder: 'Output', spellcheck: 'false', readonly: true });
  const shift = h('input', { type: 'number', value: 3, style: { width: '80px' }, title: 'Caesar shift' });
  const key = h('input', { type: 'text', placeholder: 'key (XOR: 0x37 / 55, Vigenère: WORD)', style: { flex: 1, minWidth: '160px' } });

  const set = (txt) => { output.value = txt; sfx.play('tick'); };
  const safe = (fn) => () => { try { set(fn(input.value)); } catch { set(''); toast('Invalid input for this operation.', 'err'); } };
  const keyNum = () => { const k = key.value.trim(); return k.toLowerCase().startsWith('0x') ? parseInt(k, 16) : Number(k); };

  const basic = [
    ['Base64 decode', safe(b64dec)], ['Base64 encode', safe(b64enc)], ['Hex decode', safe(hexDec)], ['ROT13', safe(rot13)],
    ['Reverse', safe(reverse)], ['URL decode', safe(urlDec)],
    ['Caesar (shift)', safe((t) => caesar(t, -Number(shift.value || 0)))],
    ['XOR (key)', safe((t) => { const k = keyNum(); if (Number.isNaN(k)) throw new Error(); return xorFromHex(t, k); })],
    ['Vigenère decrypt', safe((t) => { if (!key.value.trim()) throw new Error(); return vigenere(t, key.value.trim(), true); })],
  ];
  const adv = [
    ['Binary decode', safe(binDec)],
    ['Caesar brute-force', safe((t) => Array.from({ length: 25 }, (_, i) => `${String(i + 1).padStart(2)}: ${caesar(t, -(i + 1))}`).join('\n'))],
    ['XOR brute-force', safe((t) => {
      const out = [];
      for (let k = 1; k < 256; k++) { const r = xorFromHex(t, k); if (printable(r)) out.push(`0x${k.toString(16).padStart(2, '0')} (${k}): ${r}`); }
      return out.join('\n') || 'No printable results.';
    })],
    ['Auto-detect', safe((t) => {
      const tries = [];
      const add = (name, fn) => { try { const r = fn(t); if (printable(r) && r !== t) tries.push(`[${name}] ${r}`); } catch { /* skip */ } };
      add('base64', b64dec); add('hex', hexDec); add('binary', binDec); add('rot13', rot13); add('reverse', reverse);
      add('base64→hex', (x) => hexDec(b64dec(x)));
      return tries.join('\n') || 'Nothing obvious. Try XOR or Vigenère.';
    })],
  ];

  const btn = ([label, fn], locked) => h('button.btn.sm' + (locked ? '.ghost' : ''), {
    disabled: locked, title: locked ? 'Requires the Encryption Decoder (Hacker Shop)' : '', onclick: fn,
  }, (locked ? '🔒 ' : '') + label);

  return h('div.panel.toolkit',
    h('h3', '🧰 Decoder Toolkit'),
    input,
    h('div.row', h('label', 'shift'), shift, key),
    h('div.op-grid', basic.map((b) => btn(b, false))),
    h('div.op-grid', adv.map((b) => btn(b, !advanced))),
    !advanced ? h('div.faint.mono', { style: { fontSize: '.75rem' } }, 'Advanced ops unlock with the Encryption Decoder.') : null,
    output,
    h('div.row', h('button.btn.sm.cyan', { onclick: () => { input.value = output.value; sfx.play('click'); } }, '⤴ Use output as input'),
      h('button.btn.sm', { onclick: () => { navigator.clipboard?.writeText(output.value); toast('Copied.', 'info', 1200); } }, 'Copy output')));
}
