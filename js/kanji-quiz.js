// Kanji — learning the radicals and kanji in order, with review.
//
// A course, not a shuffle. Radicals come first, then kanji from the simplest
// up, so each new kanji is built from parts already learnt. Every round
// brings in a few new ones, introduced before they are asked, and fills the
// rest with review of what has been seen.
//
// Review is weighted by Store: a miss multiplies an item's weight so it comes
// back hard and soon, a hit decays it, and five in a row retires it until the
// pool runs thin. So what you get wrong comes back sooner and what you know
// steps aside.
//
// A radical is asked for its meaning. A kanji alternates: its meaning one
// time, the reading of the word it lives in the next — knowing 時 means time
// and reading 時間 are separate skills.
//
// Wrong meanings come from things that share a part with the answer first:
// 間 against 簡, 何 against 働. Those are the ones you'll actually mix up.

const KanjiQuiz = (() => {
    const ROUND = 10;
    const NEW_PER_ROUND = 3;
    const NEW_FIRST_ROUND = 5;
    const OPTIONS = 4;
    const DECK = "kanji";

    let items = [];         // Parts.order(): radicals, then kanji, simplest first
    let steps = [];         // { item, intro: bool }
    let idx = 0;
    let locked = false;
    let right = 0;
    let asked = 0;

    const el = {};

    function init() {
        items = Parts.order();
        for (const id of ["kq-card", "kq-progress", "kq-label", "kq-prompt", "kq-question",
                          "kq-options", "kq-reveal", "kq-meaning", "kq-word", "kq-parts",
                          "kq-logic", "kq-spot", "kq-next", "kq-end", "kq-score",
                          "kq-course", "kq-again", "kq-empty"]) {
            el[id] = document.getElementById(id);
        }
        el["kq-next"].addEventListener("click", next);
        el["kq-again"].addEventListener("click", start);
    }

    function seenIds() {
        return new Set(Object.keys(Store.stateOf(DECK)));
    }

    /**
     * New items in course order, introduced together at the start of the
     * round, then asked among the review so the answer isn't still on screen.
     */
    function start() {
        el["kq-empty"].hidden = items.length > 0;
        el["kq-card"].hidden = !items.length;
        el["kq-end"].hidden = true;
        if (!items.length) return;

        const seen = seenIds();
        const known = items.filter(x => seen.has(x.char));
        const fresh = items.filter(x => !seen.has(x.char));
        const nNew = Math.min(fresh.length, known.length < ROUND ? NEW_FIRST_ROUND : NEW_PER_ROUND);
        const newOnes = fresh.slice(0, nNew);
        const review = Store.pickRound(DECK, known, Math.min(known.length, ROUND - nNew), x => x.char);

        steps = [
            ...newOnes.map(item => ({ item, intro: true })),
            ...Store.shuffle([...newOnes, ...review]).map(item => ({ item, intro: false })),
        ];
        idx = 0;
        right = 0;
        asked = 0;
        show();
    }

    function quizCount() {
        return steps.filter(s => !s.intro).length;
    }

    function show() {
        const step = steps[idx];
        if (!step) return;
        locked = false;
        const { item } = step;

        el["kq-prompt"].textContent = item.char;
        el["kq-prompt"].classList.remove("as-word");
        el["kq-reveal"].hidden = true;
        el["kq-options"].hidden = false;
        el["kq-question"].hidden = false;

        if (step.intro) {
            el["kq-progress"].textContent = "New";
            el["kq-label"].textContent = item.kind === "radical" ? "radical" : "kanji";
            el["kq-options"].hidden = true;
            el["kq-question"].hidden = true;
            explain(item);
            el["kq-next"].textContent = "Got it";
            return;
        }

        el["kq-progress"].textContent = `${asked + 1} / ${quizCount()}`;
        el["kq-label"].textContent = item.kind === "radical" ? "radical" : "kanji";

        const reading = askReading(item);
        if (reading) {
            el["kq-prompt"].textContent = item.entry.word;
            el["kq-prompt"].classList.add("as-word");
            el["kq-question"].textContent = "How is it read?";
            render(item, readingOptions(item), Romaji.toRomaji(item.entry.wordKana));
        } else {
            el["kq-question"].textContent = "What does it mean?";
            render(item, meaningOptions(item), item.meaning);
        }
    }

    // Alternate a kanji between meaning and reading by how often it has been
    // seen, starting with the meaning.
    function askReading(item) {
        if (item.kind !== "kanji") return false;
        const e = Store.stateOf(DECK)[item.char];
        return !!e && e.seen % 2 === 1;
    }

    function meaningOptions(item) {
        const same = items.filter(x => x.kind === item.kind && x.char !== item.char);
        const shares = new Set(Parts.of(item.char).map(p => p.char));
        const lookalikes = same.filter(x =>
            Parts.of(x.char).some(p => shares.has(p.char)) ||
            (item.kind === "radical" && Parts.usedIn(item.char).some(k =>
                Parts.of(k.char).some(p => p.char === x.char))));
        return pick(item.meaning, [Store.shuffle(lookalikes), Store.shuffle(same)], x => x.meaning);
    }

    function readingOptions(item) {
        const answer = Romaji.toRomaji(item.entry.wordKana);
        const others = items.filter(x => x.kind === "kanji" && x.entry.word !== item.entry.word);
        const close = others.filter(x =>
            Math.abs(x.entry.wordKana.length - item.entry.wordKana.length) <= 1);
        return pick(answer, [Store.shuffle(close), Store.shuffle(others)],
                    x => Romaji.toRomaji(x.entry.wordKana));
    }

    /** The answer plus OPTIONS-1 distinct labels, drawn from the tiers in order. */
    function pick(answer, tiers, labelOf) {
        const out = [answer];
        const seen = new Set([answer]);
        for (const tier of tiers) {
            for (const x of tier) {
                if (out.length >= OPTIONS) break;
                const label = labelOf(x);
                if (seen.has(label)) continue;
                seen.add(label);
                out.push(label);
            }
        }
        return Store.shuffle(out);
    }

    function render(item, labels, answer) {
        const box = el["kq-options"];
        box.innerHTML = "";
        for (const label of labels) {
            const btn = document.createElement("button");
            btn.className = "option";
            btn.textContent = label;
            btn.addEventListener("click", () => answered(btn, item, label === answer, answer));
            box.appendChild(btn);
        }
    }

    function answered(btn, item, ok, answer) {
        if (locked) return;
        locked = true;
        btn.classList.add(ok ? "correct" : "wrong");
        for (const b of el["kq-options"].children) {
            if (!ok && b.textContent === answer) b.classList.add("correct");
            b.disabled = true;
        }
        Store.grade(DECK, item.char, ok);
        App.onAnswer(ok);
        asked += 1;
        if (ok) right += 1;
        setTimeout(() => {
            el["kq-options"].hidden = true;
            el["kq-question"].hidden = true;
            explain(item);
            el["kq-next"].textContent = idx === steps.length - 1 ? "Finish round" : "Next";
        }, ok ? 500 : 1300);
    }

    /** Everything about the item: meaning, word, parts, the logic behind it. */
    function explain(item) {
        const e = item.entry;
        const esc = Furigana.esc;
        el["kq-prompt"].textContent = item.char;
        el["kq-prompt"].classList.remove("as-word");
        el["kq-meaning"].textContent = item.meaning;

        if (item.kind === "kanji") {
            el["kq-word"].innerHTML = `<span class="kq-jp">${esc(e.word)}</span> ` +
                `${esc(Romaji.toRomaji(e.wordKana))} — ${esc(e.wordEnglish)}`;
            el["kq-parts"].innerHTML = Parts.chips(item.char);
            el["kq-logic"].textContent = e.origin;
            el["kq-spot"].textContent = e.note || "";
            Speech.say(e.wordKana);
        } else {
            el["kq-word"].innerHTML = "";
            const used = Parts.usedIn(item.char);
            el["kq-parts"].innerHTML = used.length
                ? `<span class="parts-label">In</span>` + used.map(x =>
                    `<span class="part"><b>${esc(x.char)}</b><span>${esc(x.meaning.split(",")[0])}</span></span>`).join("")
                : "";
            el["kq-logic"].textContent = e.logic;
            el["kq-spot"].textContent = e.spot;
        }
        for (const id of ["kq-word", "kq-parts", "kq-spot"]) el[id].hidden = !el[id].innerHTML;
        el["kq-reveal"].hidden = false;
        el["kq-next"].focus({ preventScroll: true });
    }

    function next() {
        idx += 1;
        if (idx >= steps.length) { finish(); return; }
        show();
    }

    function finish() {
        el["kq-card"].hidden = true;
        el["kq-end"].hidden = false;
        el["kq-score"].textContent = `${right} / ${asked}`;
        const seen = seenIds();
        const learnt = items.filter(x => seen.has(x.char)).length;
        const nextUp = items.find(x => !seen.has(x.char));
        el["kq-course"].textContent = `${learnt} of ${items.length} learnt` +
            (nextUp ? ` · next up: ${nextUp.char} ${nextUp.meaning.split(",")[0]}` : " · all of them");
    }

    function onShow() {
        if (!steps.length) start();
    }

    return { init, onShow, start };
})();
