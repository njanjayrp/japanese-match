// Reading — class texts, read whole.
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

const ReadingMode = (() => {
    let texts = [];
    let current = 0;
    let show = { furigana: true, romaji: false, english: false };
    let open = new Set();       // keys of lines showing their translation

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
            open = new Set();
            render();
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

        // One listener for the body: lines are re-created on render.
        el["read-body"].addEventListener("click", e => {
            const line = e.target.closest("[data-kana]");
            if (line) {
                const key = line.dataset.key;
                if (open.has(key)) open.delete(key); else open.add(key);
                line.classList.toggle("open", open.has(key));
                Speech.say(line.dataset.kana);
            }
        });
    }

    function text() {
        return texts[current];
    }

    // ── Segments ────────────────────────────────────────────────────────────

    const esc = s => Furigana.esc(s);

    function html(segs) {
        return segs.map(s => typeof s === "string" ? esc(s)
            : show.furigana ? `<ruby>${esc(s[0])}<rt>${esc(s[1])}</rt></ruby>` : esc(s[0])
        ).join("");
    }

    /** What is said: every reading joined. */
    function kanaOf(segs) {
        return segs.map(s => typeof s === "string" ? s : s[1]).join("");
    }

    // ── Render ──────────────────────────────────────────────────────────────

    function line(l, key, cls = "") {
        return `<div class="rd-line ${cls}${open.has(key) ? " open" : ""}" data-key="${key}" ` +
                `data-kana="${esc(kanaOf(l.segs))}">` +
            `<div class="rd-said">` +
                `<div class="rd-jp">${html(l.segs)}</div>` +
                `<div class="rd-romaji">${esc(l.romaji)}</div>` +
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
        out.push(line(t.heading, "h", "rd-heading"));
        t.lines.forEach((l, i) => out.push(line(l, "l" + i)));
        if (t.info?.length) {
            out.push(`<div class="rd-info">` + t.info.map((row, i) =>
                `<div class="rd-info-row${open.has("i" + i) ? " open" : ""}" data-key="i${i}" ` +
                        `data-kana="${esc(kanaOf(row.label.segs) + "、" + kanaOf(row.value.segs))}">` +
                    `<div class="rd-info-label rd-jp">${html(row.label.segs)}</div>` +
                    `<div class="rd-said">` +
                        `<div class="rd-jp">${html(row.value.segs)}</div>` +
                        `<div class="rd-romaji">${esc(row.value.romaji)}</div>` +
                        `<div class="rd-en">${esc(row.en)}</div>` +
                    `</div></div>`
            ).join("") + `</div>`);
        }
        out.push(`</article>`);

        body.innerHTML = out.join("");
    }

    function onShow() {
        if (!el["read-body"].innerHTML) render();
    }

    return { init, onShow };
})();
