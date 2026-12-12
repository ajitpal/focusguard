// StudySentry — goal templates and the "is this a real goal?" check.
// Loaded by the goal page (session.js) and by the background service worker.

// One template per line. "Subject | text" is only shown for that subject; a line
// without "|" is shown for every subject, with {subject} replaced. "___" marks a blank he fills in.
const DEFAULT_GOAL_TEMPLATES = [
  '{subject} – practice exercises: Chapter ___, questions ___ to ___',
  '{subject} – watch a lesson video on ___ and write 5 key points',
  '{subject} – read Chapter ___ (___) and make short notes',
  '{subject} – revise ___ and test myself without notes',
  '{subject} – solve sample paper / previous-year questions on ___',
  '{subject} – finish homework: ___',
  'Maths | Maths – solve ___ problems from Exercise ___',
  'Maths | Maths – learn the formulas of ___ and do 5 examples',
  'Science | Science – learn the diagram of ___ and label it from memory',
  'Physics | Physics – solve ___ numericals on ___',
  'Chemistry | Chemistry – balance ___ equations from Chapter ___',
  'Biology | Biology – draw and label the diagram of ___',
  'English | English – read ___ and answer the questions',
  'English | English – write an essay / letter on ___',
  'Hindi | Hindi – read lesson ___ and write the question answers',
  'Social Science | Social Science – make notes on ___ and learn the dates',
  'Computer | Computer – write and run a program that ___'
];

function parseTemplates(lines, subject) {
  const out = [];
  for (const raw of lines || []) {
    const line = String(raw || '').trim();
    if (!line) continue;
    const bar = line.indexOf('|');
    if (bar > 0) {
      const subj = line.slice(0, bar).trim();
      const text = line.slice(bar + 1).trim();
      if (text && subj.toLowerCase() === String(subject || '').toLowerCase()) out.push({ text, specific: true });
    } else {
      out.push({ text: line.replace(/\{subject\}/gi, subject || 'Study'), specific: false });
    }
  }
  // Subject-specific templates first
  return [...out.filter(t => t.specific), ...out.filter(t => !t.specific)];
}

// Words that show a goal is about studying (any one is enough, or a number like "Q7" / "Ch 4").
const STUDY_WORDS = new Set((
  'maths math mathematics science physics chemistry biology english hindi sanskrit social history geography civics ' +
  'economics computer coding program programming python java grammar essay letter poem story chapter chapters ch ' +
  'exercise exercises question questions answer answers problem problems sum sums numerical numericals formula formulas ' +
  'equation equations theorem diagram diagrams notes note revise revision review learn read write solve practice practise ' +
  'test quiz homework worksheet assignment project lesson lessons lecture video topic unit page pages paper sample ' +
  'syllabus exam exams memorise memorize summary summarise definitions definition example examples map maps date dates ' +
  'experiment lab vocabulary spelling spellings reading writing translation tables table fractions algebra geometry ' +
  'trigonometry calculus probability statistics cell cells photosynthesis motion force energy atoms reactions acids ' +
  'electricity light sound magnet plants animals body period mcq mcqs olympiad ncert cbse board key points study studying ' +
  'poem poems model chart speech debate presentation report research solar system planets verbs nouns tenses sentences ' +
  'paragraph comprehension novel book textbook prepare preparation concept concepts derivation proof map'
).split(/\s+/));

const KEYBOARD_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890'];
function isKeyboardRun(w) {
  if (w.length < 4) return false;
  for (const row of KEYBOARD_ROWS) {
    const rev = row.split('').reverse().join('');
    for (let i = 0; i + 4 <= w.length; i++) {
      const part = w.slice(i, i + 4);
      if (row.includes(part) || rev.includes(part)) return true;
    }
  }
  return false;
}
function isMashWord(w) {
  if (!/^[a-z]+$/.test(w)) return false;                 // only judge plain Latin letters (Hindi etc. pass)
  if (w.length <= 2) return false;
  if (/(.)\1\1/.test(w)) return true;                     // aaa, kkkk
  if (w.length >= 4 && !/[aeiouy]/.test(w)) return true;  // sdkfj, hjkl
  if (/[bcdfghjklmnpqrstvwxz]{6,}/.test(w)) return true;  // 6 consonants in a row
  if (isKeyboardRun(w) && !STUDY_WORDS.has(w)) return true; // asdf, qwer, poiu
  if (w.length >= 6 && /^(.{2,3})\1+$/.test(w)) return true; // abcabc, lolol
  if (w.length > 22) return true;
  return false;
}

// Returns { ok: true } or { ok: false, reason, message }.
function checkGoal(goal) {
  const g = String(goal || '').trim();
  if (g.includes('___')) return { ok: false, reason: 'blanks', message: 'Fill in the blanks (___) in your goal first.' };
  const words = g.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (g.length < 12 || words.length < 3) {
    return { ok: false, reason: 'short', message: 'Please write a clear goal (at least a few words — what exactly will you finish?).' };
  }
  const mash = words.filter(isMashWord);
  if (mash.length) {
    return { ok: false, reason: 'gibberish', message: `"${mash[0]}" doesn't look like a real word. Pick a goal from the list and fill in the blanks.` };
  }
  const counts = {};
  for (const w of words) counts[w] = (counts[w] || 0) + 1;
  const top = Math.max(...Object.values(counts));
  if (words.length >= 3 && top / words.length > 0.5) {
    return { ok: false, reason: 'gibberish', message: 'Your goal repeats the same word. Pick a goal from the list and fill in the blanks.' };
  }
  const nonLatin = words.some(w => /[^\x00-\x7f]/.test(w));
  const known = w => STUDY_WORDS.has(w) || STUDY_WORDS.has(w.replace(/e?s$/, '')) || /^(q|ex|ch|pg|p)?\d+[a-z]?$/.test(w);
  const hasStudyWord = words.some(known);
  if (!hasStudyWord && !nonLatin) {
    return { ok: false, reason: 'offtopic', message: 'Say what you will study — e.g. the chapter, exercise or topic. Pick a goal from the list to make it quick.' };
  }
  return { ok: true };
}

if (typeof module !== 'undefined') module.exports = { DEFAULT_GOAL_TEMPLATES, parseTemplates, checkGoal, isMashWord };
