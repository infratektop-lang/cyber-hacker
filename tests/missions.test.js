// Validates every mission: correct answers pass, wrong answers fail, puzzles are solvable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MISSIONS, publicList } from '../missions/index.js';
import { evaluate } from '../backend/services/validator.js';
import { generateTraffic, scoreFirewall } from '../shared/firewallGen.js';
import { simHash } from '../shared/simhash.js';
import { caesar, b64dec, hexDec, vigenere, xorFromHex, rot13, reverse } from '../shared/codec.js';
import { estimate } from '../frontend/js/components/strength.js';

function correctAnswer(m, session) {
  const v = m.validate;
  switch (v.kind) {
    case 'flag': return v.answer;
    case 'set': return [...v.answer];
    case 'order': return [...v.answer];
    case 'classify': return { ...v.answer };
    case 'forensics': return { answers: { ...v.answers }, timeline: [...v.timeline] };
    case 'quiz': return [...v.answer];
    case 'firewall': {
      const conns = generateTraffic(session.seed, m.payload);
      return { decisions: Object.fromEntries(conns.filter((c) => c.label === 'attack').map((c) => [c.id, 'block'])) };
    }
    default: throw new Error('unknown kind ' + v.kind);
  }
}

test('there are 5 tiers with 5-10 missions each and unique ids', () => {
  const ids = new Set(MISSIONS.map((m) => m.id));
  assert.equal(ids.size, MISSIONS.length);
  for (let t = 1; t <= 5; t++) {
    const n = MISSIONS.filter((m) => m.tier === t).length;
    assert.ok(n >= 5 && n <= 10, `tier ${t} has ${n} missions`);
  }
});

test('public mission list never leaks answers, hints or payloads', () => {
  const json = JSON.stringify(publicList());
  for (const m of MISSIONS) {
    if (m.validate.answer && typeof m.validate.answer === 'string') assert.ok(!json.includes(m.validate.answer), `${m.id} answer leaked`);
    for (const hnt of m.hints) assert.ok(!json.includes(hnt), `${m.id} hint leaked`);
  }
  assert.ok(!json.includes('"payload"'));
});

for (const m of MISSIONS) {
  test(`${m.id} ${m.title}: correct answer passes, wrong answer fails`, () => {
    const session = { seed: 12345 + m.id.charCodeAt(1) };
    const ok = evaluate(m, correctAnswer(m, session), session, {});
    assert.equal(ok.pass, true, `${m.id}: ${ok.feedback}`);

    let wrong;
    switch (m.validate.kind) {
      case 'flag': wrong = 'FLAG{nope}'; break;
      case 'set': wrong = ['10.255.255.255']; break;
      case 'order': wrong = [...m.validate.answer].reverse(); break;
      case 'classify': wrong = Object.fromEntries(Object.keys(m.validate.answer).map((k) => [k, 'clean'])); break;
      case 'forensics': wrong = { answers: {}, timeline: [] }; break;
      case 'quiz': wrong = m.validate.answer.map((a) => (a + 1) % 4); break;
      case 'firewall': wrong = { decisions: {} }; break;
    }
    const bad = evaluate(m, wrong, session, {});
    assert.equal(bad.pass, false, `${m.id} wrong answer should fail`);
  });
}

test('password missions: SIMHASH matches the answer', () => {
  for (const m of MISSIONS.filter((x) => x.type === 'password' && x.payload.variant === 'crack')) {
    assert.equal(simHash(m.validate.answer), m.payload.hash, m.id);
  }
});

test('strength ranking mission agrees with the in-game Strength Analyzer', () => {
  const m = MISSIONS.find((x) => x.id === 'N2');
  const bits = m.validate.answer.map((pw) => estimate(pw).bits);
  for (let i = 1; i < bits.length; i++) assert.ok(bits[i] > bits[i - 1], `order mismatch at ${m.validate.answer[i]}: ${bits}`);
});

test('terminal mission flags are reachable inside their scenario', () => {
  for (const m of MISSIONS.filter((x) => x.type === 'terminal')) {
    const all = JSON.stringify(m.payload);
    const flag = m.validate.answer;
    const encoded = [flag, Buffer.from(flag).toString('base64'), rot13(reverse(flag))];
    const xorHit = /flag_hex=([0-9a-f]+)/.exec(all);
    const ok = encoded.some((e) => all.includes(e)) || (xorHit && xorFromHex(xorHit[1], 0x5a) === flag);
    assert.ok(ok, `${m.id} flag not found in scenario`);
  }
});

test('crypto CTF puzzles decode to their flag', () => {
  const get = (id) => MISSIONS.find((m) => m.id === id);
  assert.equal(caesar(get('B6').payload.data, -3), get('B6').validate.answer);
  assert.equal(hexDec(b64dec(get('N4').payload.data)), get('N4').validate.answer);
  assert.equal(vigenere(get('A3').payload.data, 'ARCADIA', true), get('A3').validate.answer);
  assert.equal(xorFromHex(get('E2').payload.data, 0x37), get('E2').validate.answer);
});

test('firewall generator is deterministic and blocking nothing loses integrity', () => {
  const m = MISSIONS.find((x) => x.id === 'B7');
  const a = generateTraffic(42, m.payload);
  const b = generateTraffic(42, m.payload);
  assert.deepEqual(a, b);
  const s = scoreFirewall(a, {}, 100);
  assert.ok(s.attacks > 0 && s.hp < 100);
});
