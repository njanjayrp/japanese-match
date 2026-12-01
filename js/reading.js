// Reading — class texts, read whole, with a comprehension exercise.
//
// The other modes drill pieces; this one is the text as the class hands it
// out. Readings are written into data/readings.json the way the handout prints
// them: furigana only where the handout puts it, the spaces between phrases
// kept, because those spaces are how a beginner text is meant to be read.
//
// A line is a list of segments: a plain string, or [text, reading] for a piece
// that carries furigana. Spelling the ruby out by hand rather than aligning a
// whole sentence automatically is deliberate — auto-alignment on a sentence
// anchors on the first matching kana and can put a reading over the wrong
// kanji without failing, and on a reading text that is the one thing that
// must not happen.
//
// Tap a line to hear it and see its translation. The toggles show furigana,
// romaji and English for the whole text at once.
//
// The exercise is the handout's fill-in dialogue: each blank is asked in turn
// with four options, and fills in once answered — in green if you got it, in
// red with the right answer if not.

const ReadingMode = (() => {
    let texts = [];
    let current = 0;
    let show = { furigana: true, romaji: false, english: false };
    let picked = {};        // blank n → { label, ok }
    let options = [];       // the active blank's options, shuffled once
    let locked = false;

    const el = {};

    function init(data) {
        texts = Array.isArray(data) ? data : [];
        for (const id of ["read-text", "read-body", "read-empty", "read-furigana",
                          "read-romaji", "read-english"]) {
            el[id] = document.getElementById(id);
        }

        const sel = el["read-text"];
        sel.innerHTML = "";
        texts.forEach((t, i) => {
            const o = document.createElement("option");
            o.value = String(i);
            o.textContent = t.title;
            sel.appendChild(o);
        });
        sel.hidden = texts.length < 2;
        const saved = texts.findIndex(t => t.id === Store.pref("readText", ""));
        current = saved >= 0 ? saved : 0;
        sel.value = String(current);
        sel.addEventListener("change", e => {
            current = Number(e.target.value) || 0;
            Store.setPref("readText", texts[current]?.id || "");
            reset();
            window.scrollTo(0, 0);
        });

        show = { ...show, ...Store.pref("readShow", {}) };
        for (const key of ["furigana", "romaji", "english"]) {
            el["read-" + key].addEventListener("click", () => {
                show[key] = !show[key];
                Store.setPref("readShow", show);
                render();
            });
        }

        // One listener for the body: lines and options are re-created on render.
        el["read-body"].addEventListener("click", e => {
            const opt = e.target.closest("[data-option]");
            if (opt) { answer(Number(opt.dataset.option)); return; }
            if (e.target.closest("[data-retry]")) { reset(); return; }
            const line = e.target.closest("[data-kana]");
            if (line) {
                line.classList.toggle("open");
                Speech.say(line.dataset.kana);
            }
        });
    }

    function text() {
        return texts[current];
    }

    function reset() {
        picked = {};
        options = [];
        render();
    }

    // ── Segments ────────────────────────────────────────────────────────────

    const esc = s => Furigana.esc(s);

    function html(segs, fill = () => "") {
        return segs.map(s => {
            if (typeof s === "string") return esc(s);
            if (Array.isArray(s)) {
                return show.furigana ? `<ruby>${esc(s[0])}<rt>${esc(s[1])}</rt></ruby>` : esc(s[0]);
            }
            return fill(s);
        }).join("");
    }

    /** What is said: every reading joined, blanks filled once answered. */
    function kanaOf(segs) {
        return segs.map(s => {
            if (typeof s === "string") return s;
            if (Array.isArray(s)) return s[1];
            if (s.example) return kanaOf(s.example);
            const p = picked[s.blank];
            return p ? kanaOf(blank(s.blank).answer) : "";
        }).join("");
    }

    function romajiOf(segs) {
        return Romaji.toRomaji(kanaOf(segs));
    }

    function blank(n) {
        return text().exercise.blanks.find(b => b.n === n);
    }

    const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩";

    function fillBlank(s) {
        if (s.example) return `<span class="blank example">${html(s.example)}</span>`;
        const p = picked[s.blank];
        if (!p) {
            const active = s.blank === nextBlank()?.n ? " active" : "";
            return `<span class="blank${active}">${CIRCLED[s.blank - 1] || s.blank}</span>`;
        }
        return `<span class="blank ${p.ok ? "ok" : "bad"}">${html(blank(s.blank).answer)}</span>`;
    }

    /** The line's romaji, with blanks shown as (1) or as their answer. */
    function lineRomaji(line) {
        return line.romaji
            .replace("{ex}", () => {
                const ex = line.segs.find(s => s && s.example);
                return ex ? romajiOf(ex.example) : "";
            })
            .replace(/\{(\d+)\}/g, (_, n) =>
                picked[n] ? romajiOf(blank(Number(n)).answer) : `(${n})`);
    }

    // ── Render ──────────────────────────────────────────────────────────────

    function line(l, cls = "") {
        return `<div class="rd-line ${cls}" data-kana="${esc(kanaOf(l.segs))}">` +
            (l.who ? `<span class="rd-who">${esc(l.who)}</span>` : "") +
            `<div class="rd-said">` +
                `<div class="rd-jp">${html(l.segs, fillBlank)}</div>` +
                `<div class="rd-romaji">${esc(lineRomaji(l))}</div>` +
                (l.en ? `<div class="rd-en">${esc(l.en)}</div>` : "") +
            `</div></div>`;
    }

    function render() {
        for (const key of ["furigana", "romaji", "english"]) {
            el["read-" + key].classList.toggle("off", !show[key]);
        }
        const t = text();
        el["read-empty"].hidden = !!t;
        el["read-body"].hidden = !t;
        if (!t) return;

        const body = el["read-body"];
        body.classList.toggle("with-romaji", show.romaji);
        body.classList.toggle("with-english", show.english);

        const out = [];
        out.push(`<article class="rd-text">`);
        out.push(line(t.heading, "rd-heading"));
        for (const l of t.lines) out.push(line(l));
        if (t.info?.length) {
            out.push(`<div class="rd-info">` + t.info.map(row =>
                `<div class="rd-info-row" data-kana="${esc(kanaOf(row.label.segs) + "、" + kanaOf(row.value.segs))}">` +
                    `<div class="rd-info-label rd-jp">${html(row.label.segs)}</div>` +
                    `<div class="rd-said">` +
                        `<div class="rd-jp">${html(row.value.segs)}</div>` +
                        `<div class="rd-romaji">${esc(row.value.romaji)}</div>` +
                        `<div class="rd-en">${esc(row.en)}</div>` +
                    `</div></div>`
            ).join("") + `</div>`);
        }
        out.push(`</article>`);

        const ex = t.exercise;
        if (ex) {
            out.push(`<h3 class="rd-section">Exercise</h3>`);
            out.push(`<div class="rd-dialogue">`);
            for (const l of ex.intro || []) out.push(line(l, "rd-intro"));
            // The question sits right under the line with its blank, so the
            // gap and the options are on screen together. It used to be pinned
            // to the bottom of the screen, where it covered the very line it
            // was asking about and made the text scroll underneath it.
            const b = nextBlank();
            for (const l of ex.lines) {
                out.push(line(l));
                if (b && l.segs.some(s => s && s.blank === b.n)) out.push(panel(ex));
            }
            if (!b) out.push(panel(ex));
            out.push(`</div>`);
        }
        body.innerHTML = out.join("");
    }

    function nextBlank() {
        return text().exercise.blanks.find(b => !picked[b.n]);
    }

    // The question for the next empty blank, or the score once all are filled.
    function panel(ex) {
        const b = nextBlank();
        if (!b) {
            const right = ex.blanks.filter(x => picked[x.n].ok).length;
            return `<div class="rd-panel done">` +
                `<div class="round-score">${right} / ${ex.blanks.length}</div>` +
                `<button class="primary" data-retry>Try again</button></div>`;
        }
        if (!options.length || options.n !== b.n) {
            options = Store.shuffle([{ segs: b.answer, ok: true }, ...b.wrong.map(w => ({ segs: w }))]);
            options.n = b.n;
        }
        return `<div class="rd-panel">` +
            `<div class="question">What goes in ${CIRCLED[b.n - 1] || b.n}?</div>` +
            `<div class="options options-jp">` + options.map((o, i) =>
                `<button class="option" data-option="${i}">${html(o.segs)}</button>`).join("") +
            `</div></div>`;
    }

    function answer(i) {
        if (locked) return;
        const b = nextBlank();
        const o = options[i];
        if (!b || !o) return;
        locked = true;
        const btns = [...el["read-body"].querySelectorAll("[data-option]")];
        btns[i].classList.add(o.ok ? "correct" : "wrong");
        if (!o.ok) btns[options.findIndex(x => x.ok)].classList.add("correct");
        for (const btn of btns) btn.disabled = true;
        Store.grade("reading", `${text().id}:${b.n}`, !!o.ok);
        App.onAnswer(!!o.ok);
        setTimeout(() => {
            picked[b.n] = { ok: !!o.ok };
            options = [];
            locked = false;
            render();
            // Bring the next question into view only as far as needed.
            el["read-body"].querySelector(".rd-panel")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }, o.ok ? 500 : 1300);
    }

    function onShow() {
        if (!el["read-body"].innerHTML) render();
    }

    return { init, onShow };
})();
