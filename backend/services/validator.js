// Server-side answer validation. The client never decides whether it won.
import { generateTraffic, scoreFirewall } from '../../shared/firewallGen.js';

export const MALWARE_TYPES = ['clean', 'trojan', 'ransomware', 'worm', 'spyware', 'keylogger', 'rootkit', 'adware', 'cryptominer'];

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const isStrArray = (a, max = 50) => Array.isArray(a) && a.length <= max && a.every((x) => typeof x === 'string' && x.length <= 100);

export function maxAttempts(kind) {
  if (kind === 'flag') return 12;
  if (kind === 'firewall') return 1;
  return 3;
}

/** Returns { pass, accuracy (0..1), feedback, reveal? } or { invalid: true, feedback } */
export function evaluate(mission, answer, session, ctx = {}) {
  const v = mission.validate;
  switch (v.kind) {
    case 'flag': {
      if (typeof answer !== 'string' || answer.length > 200) return { invalid: true, feedback: 'Malformed answer.' };
      const a = answer.trim();
      const ok = v.caseSensitive ? a === v.answer : a.toLowerCase() === v.answer.toLowerCase();
      return { pass: ok, accuracy: ok ? 1 : 0, feedback: ok ? 'Correct! Access granted.' : 'Incorrect. Access denied.' };
    }
    case 'set': {
      if (!isStrArray(answer)) return { invalid: true, feedback: 'Malformed answer.' };
      const want = new Set(v.answer);
      const got = new Set(answer);
      const correct = [...got].filter((x) => want.has(x)).length;
      const wrong = got.size - correct;
      const pass = correct === want.size && wrong === 0;
      return {
        pass, accuracy: Math.max(0, (correct - wrong) / want.size),
        feedback: pass ? 'All suspicious hosts identified.' : `${correct}/${want.size} correct, ${wrong} false positive(s).`,
      };
    }
    case 'order': {
      if (!isStrArray(answer) || answer.length !== v.answer.length) return { invalid: true, feedback: 'Malformed answer.' };
      const right = v.answer.filter((x, i) => answer[i] === x).length;
      const pass = right === v.answer.length;
      return { pass, accuracy: right / v.answer.length, feedback: pass ? 'Perfect ranking.' : `${right}/${v.answer.length} in the correct position.` };
    }
    case 'classify': {
      if (!answer || typeof answer !== 'object' || Array.isArray(answer)) return { invalid: true, feedback: 'Malformed answer.' };
      const ids = Object.keys(v.answer);
      let correct = 0, missedMalware = 0, falsePos = 0;
      for (const id of ids) {
        const got = MALWARE_TYPES.includes(answer[id]) ? answer[id] : null;
        const want = v.answer[id];
        if (got === want) correct++;
        if (want !== 'clean' && (!got || got === 'clean')) missedMalware++;
        if (want === 'clean' && got && got !== 'clean') falsePos++;
      }
      const accuracy = correct / ids.length;
      const pass = accuracy >= (v.pass ?? 0.8) && missedMalware === 0;
      let feedback = `${correct}/${ids.length} files classified correctly.`;
      if (missedMalware) feedback += ` ${missedMalware} malicious file(s) left on the system!`;
      if (falsePos) feedback += ` ${falsePos} clean file(s) quarantined.`;
      return { pass, accuracy, feedback };
    }
    case 'forensics': {
      if (!answer || typeof answer !== 'object') return { invalid: true, feedback: 'Malformed answer.' };
      const qa = answer.answers || {};
      const qIds = Object.keys(v.answers);
      const qCorrect = qIds.filter((id) => norm(qa[id]) === norm(v.answers[id])).length;
      const tl = Array.isArray(answer.timeline) ? answer.timeline : [];
      const tlRight = v.timeline.filter((x, i) => tl[i] === x).length;
      const tlScore = (tlRight / v.timeline.length) * 2; // timeline weighs 2 questions
      const accuracy = (qCorrect + tlScore) / (qIds.length + 2);
      const pass = accuracy >= (v.pass ?? 0.75);
      return {
        pass, accuracy,
        feedback: `${qCorrect}/${qIds.length} answers correct, timeline ${tlRight}/${v.timeline.length} in position.`,
      };
    }
    case 'quiz': {
      if (!Array.isArray(answer) || answer.length !== v.answer.length) return { invalid: true, feedback: 'Answer every question.' };
      const right = v.answer.filter((x, i) => answer[i] === x).length;
      const accuracy = right / v.answer.length;
      const pass = accuracy >= (v.pass ?? 0.8);
      return { pass, accuracy, feedback: `${right}/${v.answer.length} correct.`, reveal: pass ? v.flag : undefined };
    }
    case 'firewall': {
      if (!answer || typeof answer !== 'object' || typeof answer.decisions !== 'object') return { invalid: true, feedback: 'Malformed answer.' };
      const conns = generateTraffic(session.seed, mission.payload);
      const decisions = {};
      for (const [k, val] of Object.entries(answer.decisions)) {
        const id = Number(k);
        if (Number.isInteger(id) && id >= 0 && id < conns.length && val === 'block') decisions[id] = 'block';
      }
      const maxHp = mission.payload.hp + (ctx.booster ? 50 : 0);
      const s = scoreFirewall(conns, decisions, maxHp);
      const pass = s.hp > 0 && s.accuracy >= v.passAccuracy;
      return {
        pass, accuracy: s.accuracy, firewall: s,
        feedback: `Integrity ${s.hp}/${s.maxHp}. Blocked ${s.blocked}/${s.attacks} attacks, ${s.falseBlocks} customers blocked. Accuracy ${(s.accuracy * 100).toFixed(0)}%.`,
      };
    }
    default:
      return { invalid: true, feedback: 'Unknown mission type.' };
  }
}
