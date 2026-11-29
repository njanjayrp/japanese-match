// Stroke-order playback.
//
// KanjiVG gives us one SVG path per stroke, already in writing order. Drawing
// each path with a dash pattern equal to its own length and animating the dash
// offset from full to zero makes the stroke appear to be written. Strokes are
// queued so they play one after another at a speed you can actually follow.

const StrokeMode = (() => {
    const SPEED = 0.011;    // seconds per SVG unit of path length
    const MIN_MS = 260;
    const GAP_MS = 130;
    const LOOPS  = 5;       // times the whole sign is written before it rests
    const LOOP_GAP_MS = 700;// pause on the finished sign between repeats

    let strokes = {};       // char → [path d, ...]
    let kana = [];
    let kanji = [];
    let current = null;
    let buttons = new Map();// char → its picker button
    let timers = [];
    let script = "hiragana";
    let set = "base";

    const el = {};

    function init(kanaData, strokeData, kanjiData) {
        kana = kanaData.kana;
        kanji = kanjiData || [];
        strokes = strokeData.strokes || {};

        for (const id of ["write-script", "write-set", "stroke-paths", "write-char",
                          "write-romaji", "write-count", "write-parts", "write-origin", "write-note", "write-replay",
                          "write-picker", "write-speak"]) {
            el[id] = document.getElementById(id);
        }

        script = Store.pref("writeScript", "hiragana");
        set    = Store.pref("writeSet", "base");
        el["write-script"].value = script;
        el["write-set"].value = set;

        el["write-script"].addEventListener("change", e => {
            script = e.target.value; Store.setPref("writeScript", script); buildPicker();
        });
        syncSetPicker();
        el["write-set"].addEventListener("change", e => {
            set = e.target.value; Store.setPref("writeSet", set); buildPicker();
        });
        el["write-replay"].addEventListener("click", () => current && play(current));
        el["write-speak"].addEventListener("click", () => current && Speech.say(saidAs(current)));
        // A part is a shortcut to that part's own page: from 休 to 亻 and back.
        el["write-parts"].addEventListener("click", e => {
            const chip = e.target.closest("[data-char]");
            const btn = chip && buttons.get(chip.dataset.char);
            if (btn) {
                btn.click();
                btn.scrollIntoView({ block: "nearest" });
            }
        });

        buildPicker();
    }

    // A kanji entry carries the word it was taken from; a kana entry doesn't.
    function isKanji(k) {
        return !!k.wordKana;
    }

    // A radical carries the picture behind it instead.
    function isRadical(k) {
        return !!k.logic;
    }

    // 上 on its own is read ue or jou depending on the word, and no voice
    // guesses right — so a kanji is spoken as the word it came from.
    function saidAs(k) {
        return isKanji(k) ? k.wordKana : k.char;
    }

    // The character-set picker only means anything for kana.
    function syncSetPicker() {
        el["write-set"].hidden = script === "kanji";
    }

    function pool() {
        // Radicals first, then kanji from the simplest up, each after its
        // parts — the order Parts works out.
        if (script === "kanji") return Parts.order().map(x => x.entry).filter(k => strokes[k.char]);
        const types = set === "base"
            ? new Set(["base"])
            : new Set(["base", "dakuten", "handakuten", "small"]);
        return kana.filter(k =>
            k.script === script && types.has(k.type) &&
            k.char.length === 1 && strokes[k.char]
        );
    }

    function buildPicker() {
        syncSetPicker();
        const box = el["write-picker"];
        box.innerHTML = "";
        buttons = new Map();
        const list = pool();
        let section = null;
        for (const k of list) {
            const head = script === "kanji" ? sectionOf(k) : null;
            if (head && head !== section) {
                section = head;
                const h = document.createElement("div");
                h.className = "pick-section";
                h.textContent = head;
                box.appendChild(h);
            }
            const btn = document.createElement("button");
            btn.className = "pick";
            const label = isRadical(k) ? k.meaning.split(",")[0] : k.romaji;
            btn.innerHTML = `<span class="pick-char">${Furigana.esc(k.char)}</span>` +
                            `<span class="pick-romaji">${Furigana.esc(label)}</span>`;
            btn.addEventListener("click", () => select(k, btn));
            buttons.set(k.char, btn);
            box.appendChild(btn);
        }
        // Preselect the first sign but stay silent — nobody wants the page
        // reading a kana at them the moment it loads.
        const first = list[0];
        if (first) select(first, buttons.get(first.char), { silent: true });
    }

    // The steps up the ladder: radicals, kanji that are a single picture,
    // kanji built from radicals, kanji built from other kanji.
    function sectionOf(k) {
        const item = Parts.get(k.char);
        if (!item || item.kind === "radical") return "Radicals";
        if (item.depth === 0) return "Simple kanji";
        if (item.depth === 1) return "Kanji from radicals";
        return "Kanji from kanji";
    }

    function select(k, btn, { silent = false } = {}) {
        current = k;
        for (const b of el["write-picker"].children) b.classList.remove("active");
        if (btn) btn.classList.add("active");
        el["write-char"].textContent = k.char;
        // For a kanji the useful line is the word it lives in — the character
        // alone has no single reading to show.
        el["write-romaji"].textContent = isKanji(k)
            ? `${Romaji.toRomaji(k.wordKana)} — ${k.wordEnglish}`
            : isRadical(k) ? k.meaning : k.romaji;
        const n = (strokes[k.char] || []).length;
        const count = n === 1 ? "1 stroke" : `${n} strokes`;
        el["write-count"].textContent = isKanji(k) ? `${count} · ${k.meaning}`
            : isRadical(k) ? `${count} · radical` : count;
        // What it is made of, or for a radical, what it goes on to make.
        const used = isRadical(k) ? Parts.usedIn(k.char) : [];
        el["write-parts"].innerHTML = isKanji(k) ? Parts.chips(k.char)
            : used.length ? `<span class="parts-label">In</span>` + used.map(x =>
                `<button class="part" data-char="${Furigana.esc(x.char)}">` +
                `<b>${Furigana.esc(x.char)}</b><span>${Furigana.esc(x.meaning.split(",")[0])}</span></button>`
              ).join("")
            : "";
        el["write-parts"].hidden = !el["write-parts"].innerHTML;
        el["write-speak"].hidden = isRadical(k);
        // Several of these words are jukujikun: the compound has a reading of
        // its own, and splitting it across the characters teaches a reading
        // that doesn't exist. The note is where that gets said.
        // How the character is built from its parts. Kana have none.
        // A radical's picture and where it turns up sit in the same two lines.
        const origin = k.origin || k.logic || "";
        const note = k.note || k.spot || "";
        el["write-origin"].textContent = origin;
        el["write-origin"].hidden = !origin;
        el["write-note"].textContent = note;
        el["write-note"].hidden = !note;
        play(k);
        if (!silent && !isRadical(k)) Speech.say(saidAs(k));
    }

    // Writing it once is easy to miss. Play the whole sign LOOPS times, pausing
    // on the finished character in between, then leave it up.
    function play(k) {
        for (const t of timers) clearTimeout(t);
        timers = [];
        pass(k, 0);
    }

    function pass(k, n) {
        const total = draw(k);
        if (n + 1 < LOOPS) {
            timers.push(setTimeout(() => pass(k, n + 1), total + LOOP_GAP_MS));
        }
    }

    /** Draws the sign once. Returns how long the sequence takes, in ms. */
    function draw(k) {
        const g = el["stroke-paths"];
        g.innerHTML = "";
        const data = strokes[k.char] || [];

        let delay = 0;
        data.forEach((d, i) => {
            const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
            path.setAttribute("d", d);
            path.setAttribute("class", "stroke");
            g.appendChild(path);

            const len = path.getTotalLength();
            const dur = Math.max(MIN_MS, Math.round(len * SPEED * 1000));

            path.style.strokeDasharray = `${len}`;
            path.style.strokeDashoffset = `${len}`;
            path.style.transition = "none";
            path.style.opacity = "0";

            timers.push(setTimeout(() => {
                path.style.opacity = "1";
                // Force a reflow so the transition starts from the offset above.
                void path.getBoundingClientRect();
                path.style.transition = `stroke-dashoffset ${dur}ms linear`;
                path.style.strokeDashoffset = "0";
            }, delay));

            delay += dur + GAP_MS;
        });

        return delay;
    }

    function onShow() {
        if (current) play(current);
    }

    return { init, onShow };
})();
