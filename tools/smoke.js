// Headless run-through of the actual UI, so a broken round shows up here and
// not on your phone. Drives real clicks against index.html via deno-dom.
//
//   deno run --allow-read --allow-net --location=http://localhost/ tools/smoke.js
//
// Stroke mode is skipped: it needs SVG getTotalLength(), which no DOM shim has.

import { DOMParser } from "jsr:@b-fuze/deno-dom";

const read = p => Deno.readTextFileSync(new URL("../" + p, import.meta.url));

let failures = 0;
const fail = m => { console.log("  ✗ " + m); failures++; };
const ok   = m => console.log("  ✓ " + m);

// ── DOM setup ───────────────────────────────────────────────────────────────

const doc = new DOMParser().parseFromString(read("index.html"), "text/html");
const Element = doc.getElementById("word-options").constructor;
const proto = Object.getPrototypeOf(Object.getPrototypeOf(doc.body)); // Element.prototype

// deno-dom has no event system, so keep our own listener registry and walk the
// ancestor chain by hand — the app relies on delegated clicks on #tabs etc.
const listeners = new WeakMap();
proto.addEventListener = function (type, fn) {
    const forEl = listeners.get(this) || listeners.set(this, {}).get(this);
    (forEl[type] ||= []).push(fn);
};
proto.focus = function () {};
proto.scrollIntoView = function () {};
Object.defineProperty(proto, "hidden", {
    get() { return this.hasAttribute("hidden"); },
    set(v) { v ? this.setAttribute("hidden", "") : this.removeAttribute("hidden"); },
    configurable: true,
});

function fire(el, type) {
    const event = { type, target: el, preventDefault() {}, stopPropagation() {} };
    for (let node = el; node; node = node.parentElement) {
        for (const fn of listeners.get(node)?.[type] || []) fn.call(node, event);
    }
}

// Deferred timers: the app sleeps between answers, and we don't want to.
const queue = [];
globalThis.setTimeout = fn => { queue.push(fn); return queue.length; };
globalThis.clearTimeout = () => {};
function flush(limit = 50) {
    let n = 0;
    while (queue.length && n++ < limit) queue.shift()();
}

globalThis.document = doc;
globalThis.window = { speechSynthesis: undefined, scrollTo() {} };
globalThis.navigator = { serviceWorker: undefined };
globalThis.App = { onAnswer() {} };

// ── Load the app modules into one shared scope ──────────────────────────────

const SOURCES = ["js/romaji.js", "js/store.js", "js/audio.js", "js/furigana.js",
                 "js/words.js", "js/adjective-forms.js", "js/adj-game.js",
                 "js/kana-game.js", "js/browse.js", "js/cheat.js", "js/revise.js",
                 "js/parts.js", "js/kanji-quiz.js", "js/reading.js"];
const bundle = SOURCES.map(read).join("\n;\n");
const exported = new Function(
    bundle + "\n;return { Romaji, Store, Speech, Furigana, WordMode, AdjForms, AdjGame, KanaGame, BrowseMode, CheatMode, ReviseMode, Parts, KanjiQuiz, ReadingMode };"
)();
const { Romaji, Store, Speech, WordMode, AdjForms, AdjGame, KanaGame, BrowseMode, CheatMode, ReviseMode,
        Parts, KanjiQuiz, ReadingMode } = exported;

const kanaData = JSON.parse(read("data/kana.json"));
const words = JSON.parse(read("data/words.json"));
const sheets = JSON.parse(read("data/sheets.json"));
const kanji = JSON.parse(read("data/kanji.json"));
const revision = JSON.parse(read("data/revision.json"));
const radicals = JSON.parse(read("data/radicals.json"));
const strokeData = JSON.parse(read("data/strokes.json"));
const readings = JSON.parse(read("data/readings.json"));

localStorage.clear();
Romaji.init(kanaData.kana);
Speech.init();

// ── Words mode ──────────────────────────────────────────────────────────────

console.log("words mode — JP→EN, two stages");
WordMode.init(words);

const optionsBox = doc.getElementById("word-options");
const stageLabel = doc.getElementById("word-stage-label");
const prompt = doc.getElementById("word-prompt");

function optionTexts() {
    return [...optionsBox.children].map(b => b.textContent);
}

if (doc.getElementById("word-card").hidden) fail("word card hidden with 73 words loaded");
if (stageLabel.textContent !== "Reading") fail(`expected Reading stage, got "${stageLabel.textContent}"`);
if (optionsBox.children.length !== 4) fail(`expected 4 reading options, got ${optionsBox.children.length}`);
if (new Set(optionTexts()).size !== optionTexts().length) fail(`duplicate reading options: ${optionTexts()}`);
if (!prompt.textContent.trim()) fail("no prompt rendered");
ok(`stage 1 shows "${prompt.textContent}" with options ${JSON.stringify(optionTexts())}`);

// Play 20 words end to end. We always click the first option, so both the
// right and wrong branches get exercised; on a wrong answer the app must
// highlight exactly one other option as the correct one, which is the bit most
// likely to break.
let stagesSeen = { Reading: 0, Meaning: 0 };
let right = 0, wrong = 0;
for (let i = 0; i < 20; i++) {
    for (const want of ["Reading", "Meaning"]) {
        if (stageLabel.textContent !== want) {
            fail(`word ${i}: expected ${want} stage, got "${stageLabel.textContent}"`);
            break;
        }
        stagesSeen[want]++;
        const opts = [...optionsBox.children];
        if (opts.length !== 4) fail(`word ${i} ${want}: ${opts.length} options`);
        const texts = opts.map(b => b.textContent);
        if (new Set(texts).size !== texts.length) fail(`word ${i} ${want}: duplicate options ${texts}`);

        const picked = opts[0];
        fire(picked, "click");

        if (picked.classList.contains("correct")) {
            right++;
        } else if (picked.classList.contains("wrong")) {
            wrong++;
            const flagged = opts.filter(b => b.classList.contains("correct"));
            if (flagged.length !== 1) {
                fail(`word ${i} ${want}: wrong answer flagged ${flagged.length} correct options, expected 1`);
            }
        } else {
            fail(`word ${i} ${want}: click produced no verdict`);
        }
        if (!opts.every(b => b.disabled)) fail(`word ${i} ${want}: options still clickable after answering`);
        flush();
    }
    const reveal = doc.getElementById("word-reveal");
    if (reveal.hidden) { fail(`word ${i}: reveal did not appear`); break; }
    if (!doc.getElementById("reveal-english").textContent) fail(`word ${i}: reveal has no meaning`);
    fire(doc.getElementById("word-next"), "click");
    flush();
}
if (!right) fail("never landed a correct answer across 40 stages — options may be mis-ordered");
if (!wrong) fail("never landed a wrong answer across 40 stages — the wrong path is untested");
ok(`20 words played: ${stagesSeen.Reading} reading + ${stagesSeen.Meaning} meaning stages, ${right} right / ${wrong} wrong`);

console.log("words mode — EN→JP");
const dirBtn = [...doc.getElementById("word-dir").children].find(b => b.dataset.dir === "produce");
fire(dirBtn, "click");
flush();
if (stageLabel.textContent !== "Recall") fail(`expected Recall stage, got "${stageLabel.textContent}"`);
if (optionsBox.children.length !== 4) fail(`expected 4 options, got ${optionsBox.children.length}`);
ok(`prompt "${prompt.textContent}" → ${JSON.stringify(optionTexts())}`);

// ── Adjective forms ─────────────────────────────────────────────────────────

console.log("adjective forms");
AdjGame.init(words);

const adjOptions = doc.getElementById("adj-options");
const adjReveal  = doc.getElementById("adj-reveal");
const adjSlot    = doc.getElementById("adj-slot-label");

if (doc.getElementById("adj-card").hidden) fail("adjective card hidden with adjectives loaded");

// Play a full round, answering right and wrong on alternate questions so both
// branches are exercised on purpose rather than by luck. The card says which
// word and which slot it wants, so the expected form is computable — and that
// is the assertion worth making: the button the app treats as correct has to
// be the form the conjugator produces.
let adjRight = 0, adjWrong = 0;
const slotsSeen = new Set();
const slotOrder = [];
for (let i = 0; i < 12; i++) {
    const opts = [...adjOptions.children];
    if (opts.length !== 4) { fail(`question ${i}: ${opts.length} options`); break; }
    const texts = opts.map(b => (b.querySelector(".option-main") || b).textContent);
    if (new Set(texts).size !== texts.length) fail(`question ${i}: duplicate options ${texts}`);
    if (!doc.getElementById("adj-question").textContent.trim()) fail(`question ${i}: no question text`);
    slotsSeen.add(adjSlot.textContent);
    slotOrder.push(adjSlot.textContent);

    // "ookii — big" identifies the word; the slot label identifies the form.
    const english = doc.getElementById("adj-prompt-sub").textContent.split(" — ").pop();
    const asked = words.find(w => w.english === english && AdjForms.isAdjective(w));
    const slot = AdjForms.SLOTS.find(s => s.label === adjSlot.textContent);
    if (!asked || !slot) { fail(`question ${i}: can't identify "${english}" / "${adjSlot.textContent}"`); break; }
    const want = AdjForms.formsOf(asked)[slot.id];
    if (!texts.includes(want)) {
        fail(`question ${i}: ${asked.kana} ${slot.id} — options ${texts} don't include ${want}`);
        break;
    }

    // Right on even questions, wrong on odd ones.
    const picked = i % 2 === 0
        ? opts[texts.indexOf(want)]
        : opts[texts.findIndex(t => t !== want)];
    const expectCorrect = i % 2 === 0;
    fire(picked, "click");
    if (picked.classList.contains("correct") !== expectCorrect) {
        fail(`question ${i}: ${asked.kana} ${slot.id} — clicking "${texts[opts.indexOf(picked)]}" ` +
             `was graded ${picked.classList.contains("correct") ? "correct" : "wrong"}, ` +
             `expected ${expectCorrect ? "correct" : "wrong"} against ${want}`);
    }
    if (picked.classList.contains("correct")) adjRight++;
    else if (picked.classList.contains("wrong")) {
        adjWrong++;
        const flagged = opts.filter(b => b.classList.contains("correct"));
        if (flagged.length !== 1) {
            fail(`question ${i}: wrong answer flagged ${flagged.length} correct options, expected 1`);
        }
    } else fail(`question ${i}: click produced no verdict`);
    flush();

    if (adjReveal.hidden) { fail(`question ${i}: reveal did not appear`); break; }
    const rows = [...doc.getElementById("adj-forms").children];
    if (rows.length !== 4) fail(`question ${i}: reveal listed ${rows.length} forms, expected 4`);
    const marked = rows.filter(r => r.classList.contains("asked"));
    if (marked.length !== 1) fail(`question ${i}: ${marked.length} forms marked as the one asked`);
    if (!doc.getElementById("adj-reveal-family").textContent) fail(`question ${i}: no family shown`);
    fire(doc.getElementById("adj-next"), "click");
    flush();
}
if (adjRight !== 6 || adjWrong !== 6) {
    fail(`expected 6 right and 6 wrong by construction, got ${adjRight} / ${adjWrong}`);
}
// Every other question is a negative one, by construction rather than by luck:
// independent random slots were streaky enough inside a single round to spend
// nine of ten questions on the same form.
// Within a round: question 11 opens a fresh round, which picks its own
// starting polarity, so the run of 10 is what has to alternate.
const polarity = slotOrder.slice(0, 10).map(label => label.includes("negative"));
for (let i = 1; i < polarity.length; i++) {
    if (polarity[i] === polarity[i - 1]) {
        fail(`slots don't alternate polarity at ${i}: ${slotOrder.slice(0, i + 1).join(" → ")}`);
        break;
    }
}
if (slotsSeen.size !== 4) fail(`12 questions covered only ${slotsSeen.size} of the 4 slots`);
ok(`12 questions, round alternates polarity: ${slotOrder.map(s => s.includes("negative") ? "−" : "+").join("")}, ${adjRight} right / ${adjWrong} wrong`);

// The exceptions are three words, so the round has to reuse them under
// different slots rather than running out of cards.
const familyPicker = doc.getElementById("adj-family");
familyPicker.value = "odd";
fire(familyPicker, "change");
flush();
if (doc.getElementById("adj-card").hidden) fail("exceptions filter emptied the card");
const oddTexts = [...adjOptions.children].map(b => (b.querySelector(".option-main") || b).textContent);
if (oddTexts.length !== 4) fail(`exceptions: ${oddTexts.length} options`);
ok(`exceptions round builds: ${doc.getElementById("adj-prompt").textContent} → ${JSON.stringify(oddTexts)}`);

// kirei's negative must offer the i-adjective mistake, or the trap isn't taught.
const kirei = words.find(w => w.kana === "きれい");
const kireiOpts = AdjForms.optionsFor(kirei, "notNow", 4).options;
if (!kireiOpts.includes("きれくないです") && !kireiOpts.includes("きれいくないです")) {
    fail(`kirei's negative offers no i-adjective distractor: ${kireiOpts.join(" / ")}`);
}
ok(`kirei drills against ${kireiOpts.filter(o => o !== "きれいじゃないです").join(" / ")}`);

// ── Kana game ───────────────────────────────────────────────────────────────

console.log("kana game");
KanaGame.init(kanaData, kanji);
KanaGame.onShow();

const kanaOptions = doc.getElementById("kana-options");
const kanaPrompt = doc.getElementById("kana-prompt");

let rounds = 0, answered = 0, thinOptions = 0;
const distractorReport = [];
for (let i = 0; i < 60; i++) {
    const opts = [...kanaOptions.children];
    if (!opts.length) break;
    if (opts.length !== 6) thinOptions++;
    const texts = opts.map(b => b.textContent);
    if (new Set(texts).size !== texts.length) fail(`duplicate kana options: ${texts}`);
    if (distractorReport.length < 4) {
        distractorReport.push(`${kanaPrompt.textContent} → ${texts.join(" ")}`);
    }
    for (const b of opts) {
        fire(b, "click");
        flush();
        break;
    }
    answered++;
    if (!doc.getElementById("kana-round-end").hidden) {
        rounds++;
        fire(doc.getElementById("kana-again"), "click");
        flush();
    }
}
if (thinOptions) fail(`${thinOptions} kana questions had fewer than 6 options`);
ok(`${answered} kana questions across ${rounds} completed rounds`);
for (const line of distractorReport) console.log(`    ${line}`);

console.log("kana game — romaji → kana");
const kanaDirBtn = [...doc.getElementById("kana-dir").children].find(b => b.dataset.dir === "toKana");
fire(kanaDirBtn, "click");
flush();
const revTexts = [...kanaOptions.children].map(b => b.textContent);
if (revTexts.length !== 6) fail(`reverse direction gave ${revTexts.length} options`);
if (!revTexts.every(t => [...t].every(c => Romaji.isKana(c)))) fail(`reverse options are not kana: ${revTexts}`);
ok(`prompt "${kanaPrompt.textContent}" → ${revTexts.join(" ")}`);

console.log("kana game — katakana, everything");
doc.getElementById("kana-script").value = "katakana";
fire(doc.getElementById("kana-script"), "change");
doc.getElementById("kana-set").value = "all";
fire(doc.getElementById("kana-set"), "change");
flush();
if (kanaOptions.children.length !== 6) fail("full katakana set did not produce 6 options");
ok("full katakana set builds a question");

console.log("kana game — kanji");
doc.getElementById("kana-script").value = "kanji";
fire(doc.getElementById("kana-script"), "change");
flush();
const quizKanji = new Set(kanji.filter(k => k.quiz).map(k => k.char));
if (!quizKanji.size) fail("no kanji flagged for the quiz");
const dirBtnFor = d => [...doc.getElementById("kana-dir").children].find(b => b.dataset.dir === d);

// Sign → reading: the prompt is the character, the options are readings.
fire(dirBtnFor("toRomaji"), "click");
flush();
if (kanaOptions.children.length !== 6) fail(`kanji round built ${kanaOptions.children.length} options, expected 6`);
const kanjiPrompt = doc.getElementById("kana-prompt").textContent;
if (!quizKanji.has(kanjiPrompt)) fail(`kanji round prompted "${kanjiPrompt}", which isn't a quiz kanji`);
const kanjiOpts = [...kanaOptions.children].map(b => b.textContent);
if (new Set(kanjiOpts).size !== kanjiOpts.length) fail(`duplicate kanji options: ${kanjiOpts}`);
ok(`kanji → reading: ${kanjiPrompt} → ${JSON.stringify(kanjiOpts)}`);

// Reading → sign: now the prompt is the reading and every option is a kanji.
// This is the direction that breaks if two signs share a reading.
fire(dirBtnFor("toKana"), "click");
flush();
const backPrompt = doc.getElementById("kana-prompt").textContent;
const backOpts = [...kanaOptions.children].map(b => b.textContent);
if (quizKanji.has(backPrompt)) fail(`reverse direction prompted the character "${backPrompt}", expected a reading`);
if (!backOpts.every(o => quizKanji.has(o))) fail(`reverse options aren't all kanji: ${backOpts}`);
if (new Set(backOpts).size !== backOpts.length) fail(`duplicate kanji options: ${backOpts}`);
ok(`reading → kanji: ${backPrompt} → ${JSON.stringify(backOpts)}`);

// Under "Both scripts" the kanji only join the Everything set, never Basic 46.
doc.getElementById("kana-script").value = "both";
fire(doc.getElementById("kana-script"), "change");
doc.getElementById("kana-set").value = "base";
fire(doc.getElementById("kana-set"), "change");
flush();
let sawKanji = false;
for (let i = 0; i < 40 && !sawKanji; i++) {
    if (quizKanji.has(doc.getElementById("kana-prompt").textContent)) sawKanji = true;
    fire(kanaOptions.children[0], "click");
    flush();
}
if (sawKanji) fail("a kanji turned up in the Basic 46 set");
ok("Basic 46 stays kana-only");

// ── Browse ──────────────────────────────────────────────────────────────────

console.log("browse");
BrowseMode.init(words);
BrowseMode.onShow();
const list = doc.getElementById("browse-list");
if (list.children.length !== words.length) {
    fail(`browse shows ${list.children.length} rows, expected ${words.length}`);
}
ok(`${list.children.length} rows, e.g. ${list.children[0].textContent.trim().replace(/\s+/g, " ")}`);

// ── Cheat sheets ────────────────────────────────────────────────────────────

console.log("cheat sheets");
// Open on the calendar, wherever it sorts: it carries both the derived romaji
// and the weekdays' ん apostrophe.
const calIdx = sheets.findIndex(s => s.id === "calendar");
const cal = sheets[calIdx];
Store.setPref("cheatSheet", "calendar");
CheatMode.init(sheets);
CheatMode.onShow();
const cheatBody = doc.getElementById("cheat-body");
const cheatHtml = cheatBody.innerHTML;
const expectedCells = cal.grids
    .flatMap(g => g.rows).flatMap(r => r.cells).filter(c => c.kana).length;
const renderedCells = cheatHtml.split("data-kana=").length - 1;
if (renderedCells !== expectedCells) {
    fail(`calendar rendered ${renderedCells} word cells, expected ${expectedCells}`);
}
if (!cheatHtml.includes("ototoi")) fail("derived romaji missing from the sheet");
if (!cheatHtml.includes("kin'youbi")) fail("weekday romaji missing the ん apostrophe");
if (!cheatHtml.includes("rule-body")) fail("rules did not render");
if (doc.getElementById("cheat-sheet").closest(".controls").hidden) {
    fail("two sheets loaded but the picker is hidden");
}
ok(`sheet "${cal.title}" rendered ${renderedCells} cells and ${cal.rules.length} rules`);

// The picker names each sheet by its lesson.
const picker = doc.getElementById("cheat-sheet");
const pickNames = [...picker.children].map(o => o.textContent);
if (!pickNames.every(n => /^Lessons? \d/.test(n))) fail(`picker entries without a lesson: ${pickNames}`);
ok(`picker opens with "${pickNames[0]}"`);

// Switching sheets must rebuild the body, not append to it.
const other = calIdx === 0 ? 1 : 0;
picker.value = String(other);
fire(picker, "change");
if (!cheatBody.innerHTML.includes(sheets[other].title)) fail("switching sheets did not re-render");
if (cheatBody.innerHTML.includes(cal.blurb)) fail("old sheet left behind after switching");
ok(`switched to "${sheets[other].title}"`);

// ── Revision ────────────────────────────────────────────────────────────────

console.log("revision");
ReviseMode.init(revision, sheets);
const revOptions = doc.getElementById("rev-options");
const revPrompt  = doc.getElementById("rev-prompt");

if (doc.getElementById("rev-card").hidden) fail("revision card hidden with questions loaded");
if (doc.getElementById("rev-sheet").children.length < 2) fail("topic picker has no sheets");

// Answer right and wrong on alternate questions. The English prompt identifies
// the item, so the expected answer is known — which is the assertion that
// matters: what the app grades as correct has to be the authored answer.
let revRight = 0, revWrong = 0;
let revKanji = 0;
for (let i = 0; i < 12; i++) {
    const opts = [...revOptions.children];
    if (opts.length !== 4) { fail(`revision ${i}: ${opts.length} options`); break; }
    const texts = opts.map(b => b.textContent);
    if (new Set(texts).size !== texts.length) fail(`revision ${i}: duplicate options ${texts}`);

    const item = revision.find(it => it.en === revPrompt.textContent);
    if (!item) { fail(`revision ${i}: prompt "${revPrompt.textContent}" matches no item`); break; }
    // The buttons show the kanji form where the question has one.
    const right = item.correct.kanji || item.correct.kana;
    if (!texts.includes(right)) {
        fail(`revision ${i}: the correct sentence isn't among the options`);
        break;
    }
    const wantRight = i % 2 === 0;
    const picked = wantRight ? opts[texts.indexOf(right)]
                             : opts[texts.findIndex(t => t !== right)];
    fire(picked, "click");
    if (picked.classList.contains("correct") !== wantRight) {
        fail(`revision ${i}: "${item.en}" graded the wrong way round`);
    }
    if (picked.classList.contains("correct")) revRight++; else revWrong++;
    if (!opts.every(b => b.disabled)) fail(`revision ${i}: options still clickable`);
    flush();

    const reveal = doc.getElementById("rev-reveal");
    if (reveal.hidden) { fail(`revision ${i}: reveal did not appear`); break; }
    const rows = [...doc.getElementById("rev-why").children];
    // Every option gets a line, so one question teaches three mistakes.
    if (rows.length !== 4) fail(`revision ${i}: reveal listed ${rows.length} options, expected 4`);
    if (rows.filter(r => r.classList.contains("ok")).length !== 1) {
        fail(`revision ${i}: not exactly one option marked correct in the reveal`);
    }
    if (rows.filter(r => r.classList.contains("yours")).length !== 1) {
        fail(`revision ${i}: the answer you picked isn't marked`);
    }
    if (!doc.getElementById("rev-romaji").textContent) fail(`revision ${i}: no romaji on the reveal`);
    // The reference bar: shown exactly when there is a reading or a family to give.
    const bar = doc.getElementById("rev-notes");
    const notes = (item.kanjiNotes || []).concat(item.adjNotes || []);
    if (bar.hidden !== (notes.length === 0)) {
        fail(`revision ${i}: reading bar ${bar.hidden ? "missing" : "shown"} for "${item.en}"`);
    }
    if (notes.length) {
        if ((item.kanjiNotes || []).length) revKanji += 1;
        if (bar.querySelectorAll("span").length !== notes.length) {
            fail(`revision ${i}: reading bar lists ${bar.querySelectorAll("span").length} of ${notes.length} words`);
        }
    }
    fire(doc.getElementById("rev-next"), "click");
    flush();
}
if (revRight !== 6 || revWrong !== 6) {
    fail(`expected 6 right and 6 wrong by construction, got ${revRight} / ${revWrong}`);
}
ok(`12 revision questions played, ${revRight} right / ${revWrong} wrong, ` +
   `${revKanji} written in kanji`);

// ── Kanji course ────────────────────────────────────────────────────────────

console.log("kanji course — radicals first, then kanji, with review");
Parts.init(kanji, radicals, strokeData);
KanjiQuiz.init();
KanjiQuiz.onShow();

const course = Parts.order().map(x => x.char);
const kq = id => doc.getElementById(id);
const introduced = [];
let kqAsked = 0, kqReading = 0, kqRight = 0, kqRounds = 0;
for (let r = 0; r < 45 && !kq("kq-card").hidden; r++) {
    for (let step = 0; step < 40 && kq("kq-end").hidden; step++) {
        if (kq("kq-progress").textContent === "New") {
            introduced.push(kq("kq-prompt").textContent);
            if (kq("kq-reveal").hidden) fail(`intro of ${kq("kq-prompt").textContent} shows no explanation`);
            if (!kq("kq-logic").textContent) fail(`intro of ${kq("kq-prompt").textContent} has no logic/origin`);
        } else {
            const opts = [...kq("kq-options").children];
            const texts = opts.map(b => b.textContent);
            if (opts.length !== 4) fail(`kanji question "${kq("kq-prompt").textContent}": ${opts.length} options`);
            if (new Set(texts).size !== texts.length) fail(`duplicate kanji options ${texts}`);
            if (kq("kq-question").textContent === "How is it read?") kqReading++;
            fire(opts[kqAsked % 4], "click");
            const marked = opts.filter(b => b.classList.contains("correct"));
            if (marked.length !== 1) fail(`kanji question: ${marked.length} options marked correct`);
            if (opts[kqAsked % 4].classList.contains("correct")) kqRight++;
            kqAsked++;
            flush();
        }
        fire(kq("kq-next"), "click");
    }
    if (kq("kq-end").hidden) { fail(`round ${r} never ended`); break; }
    kqRounds++;
    fire(kq("kq-again"), "click");
}
const prefix = course.slice(0, introduced.length);
if (introduced.join("") !== prefix.join("")) {
    fail(`new items out of course order:\n      got  ${introduced.join("")}\n      want ${prefix.join("")}`);
}
const firstKanji = course.findIndex(c => Parts.get(c).kind === "kanji");
if (firstKanji !== radicals.length) fail(`first kanji at ${firstKanji}, expected after all ${radicals.length} radicals`);
for (const c of course) {
    for (const p of Parts.of(c)) {
        if (course.indexOf(p.char) > course.indexOf(c)) fail(`${c} comes before its part ${p.char}`);
    }
}
if (!kqReading) fail("no reading questions came up for kanji");
const kqState = Store.stateOf("kanji");
if (Object.keys(kqState).length !== introduced.length) {
    fail(`${introduced.length} introduced but ${Object.keys(kqState).length} graded`);
}
ok(`${kqRounds} rounds, ${introduced.length} of ${course.length} introduced in order, ` +
   `${kqAsked} asked (${kqReading} readings, ${kqRight} right) · ${kq("kq-course").textContent}`);

// ── Reading ─────────────────────────────────────────────────────────────────

console.log("reading — a class text and its fill-in dialogue");
ReadingMode.init(readings);
ReadingMode.onShow();
{
    const body = doc.getElementById("read-body");
    const t = readings[0];
    const lines = body.querySelectorAll(".rd-line");
    const expected = 1 + t.lines.length + (t.exercise.intro || []).length + t.exercise.lines.length;
    if (lines.length !== expected) fail(`expected ${expected} lines, got ${lines.length}`);
    if (!body.querySelector("ruby")) fail("no furigana rendered");
    fire(lines[1], "click");
    if (!lines[1].classList.contains("open")) fail("tapping a line didn't open its translation");

    fire(doc.getElementById("read-furigana"), "click");
    if (body.querySelector(".rd-text ruby")) fail("furigana still shown after toggling off");
    fire(doc.getElementById("read-furigana"), "click");

    const blanks = t.exercise.blanks.length;
    let filled = 0;
    for (let i = 0; i < blanks + 2; i++) {
        const opts = [...body.querySelectorAll("[data-option]")];
        if (!opts.length) break;
        if (opts.length !== 4) fail(`blank ${i + 1}: ${opts.length} options`);
        fire(opts[i % 4], "click");
        if (opts.filter(b => b.classList.contains("correct")).length !== 1) {
            fail(`blank ${i + 1}: not exactly one option marked correct`);
        }
        flush();
        filled++;
    }
    const done = body.querySelector(".rd-panel.done");
    if (filled !== blanks || !done) fail(`filled ${filled} of ${blanks} blanks, done panel ${!!done}`);
    if (body.querySelectorAll(".blank.ok, .blank.bad").length !== blanks) fail("answered blanks not filled in");
    const lastLine = [...body.querySelectorAll(".rd-dialogue .rd-line")].find(l => l.textContent.includes("持"));
    if (lastLine && /\(\d\)/.test(lastLine.querySelector(".rd-romaji").textContent)) {
        fail("romaji still shows a blank after answering");
    }
    ok(`"${t.title}": ${lines.length} lines, ${blanks} blanks answered, score ${done?.querySelector(".round-score").textContent}`);
}

// ── SRS actually adapts ─────────────────────────────────────────────────────

console.log("spaced repetition");
const state = Store.stateOf("words");
const graded = Object.keys(state).length;
if (!graded) fail("no word state recorded after 20 words");
if (!Object.values(state).every(e => e.seen > 0)) fail("some graded words have seen=0");
Store.grade("demo", "x", false);
Store.grade("demo", "x", false);
const afterMisses = Store.stateOf("demo").x;
const raised = afterMisses.w;
if (!(raised > 1)) fail(`wrong answers should raise weight, got ${raised}`);
for (let i = 0; i < 6; i++) Store.grade("demo", "x", true);
const afterHits = Store.stateOf("demo").x;
if (!Store.isMastered("demo", "x")) fail(`6 correct in a row should master, streak=${afterHits.streak}`);
if (!(afterHits.w < raised)) fail(`correct answers should lower weight: ${raised} → ${afterHits.w}`);
ok(`${graded} words tracked; weight ${raised.toFixed(2)} → ${afterHits.w.toFixed(2)} over 6 correct`);

console.log(failures ? `\nFAILED — ${failures} problem(s)` : "\nSmoke test passed");
Deno.exit(failures ? 1 : 0);
