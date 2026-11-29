// Parts — what each kanji is built from, and the order to learn them in.
//
// Most kanji are a handful of radicals recombined: 休 is 亻 a person leaning on
// 木 a tree. Learning the radicals first turns a new kanji from ten loose
// strokes into two things you already know, so everything that shows kanji
// shows them this way, and everything that deals them out deals them in an
// order where the parts always come before what is built from them.
//
// data/radicals.json holds the building blocks that are not kanji in the deck,
// each with what the shape is a picture of (logic) and where it turns up
// (spot). A kanji's parts in data/kanji.json name either a radical or another
// kanji in the deck, so 簡 lists 間 and is only reached once 間 is learnt.
//
// A part is a plain character, or an object when it needs to say more:
// { char, sound } marks the half that only gives the reading (時 gets じ from
// 寺), and { char, as } says what the part means in this kanji when it isn't
// what it means on its own — the 月 in 祭 is meat, not the moon.

const Parts = (() => {
    let byChar = new Map();     // char → item
    let order = [];
    let strokes = {};

    /**
     * Every radical and kanji as one shape:
     *   { char, kind: "radical"|"kanji", meaning, entry, depth, strokes }
     * depth 0 is a radical or a kanji with no parts; each step up is built
     * from something one step down.
     */
    function init(kanji, radicals, strokeData) {
        strokes = (strokeData && strokeData.strokes) || {};
        byChar = new Map();
        for (const r of radicals || []) {
            byChar.set(r.char, { char: r.char, kind: "radical", meaning: r.meaning, entry: r });
        }
        for (const k of kanji || []) {
            byChar.set(k.char, { char: k.char, kind: "kanji", meaning: k.meaning, entry: k });
        }
        for (const item of byChar.values()) {
            item.strokes = strokeCount(item.char);
            item.depth = depth(item.char, new Set());
        }
        const rank = x => (x.kind === "radical" ? 0 : 1);
        order = [...byChar.values()].sort((a, b) =>
            rank(a) - rank(b) || a.depth - b.depth || a.strokes - b.strokes);
        order.forEach((x, i) => { x.rank = i; });
    }

    function strokeCount(char) {
        const r = byChar.get(char);
        if (r && r.entry.strokeCount) return r.entry.strokeCount;
        return (strokes[char] || []).length;
    }

    // `seen` guards against a cycle in the data; check.js reports it properly.
    function depth(char, seen) {
        const item = byChar.get(char);
        if (!item || item.kind === "radical" || seen.has(char)) return 0;
        if (item.depth !== undefined) return item.depth;
        seen.add(char);
        const ps = item.entry.parts || [];
        const d = ps.length ? 1 + Math.max(...ps.map(p => depth(charOf(p), seen))) : 0;
        seen.delete(char);
        return d;
    }

    function charOf(p) {
        return typeof p === "string" ? p : p.char;
    }

    /** A kanji's parts, each with what it means here and whether it is a sound. */
    function of(char) {
        const item = byChar.get(char);
        if (!item || item.kind !== "kanji") return [];
        return (item.entry.parts || []).map(p => {
            const c = charOf(p);
            const known = byChar.get(c);
            return {
                char: c,
                meaning: (typeof p === "object" && p.as) || (known ? known.meaning : ""),
                sound: typeof p === "object" ? p.sound || "" : "",
                known: !!known,
            };
        });
    }

    /** The kanji in the deck that use this character as a part. */
    function usedIn(char) {
        return order.filter(x => x.kind === "kanji" &&
            (x.entry.parts || []).some(p => charOf(p) === char));
    }

    /**
     * The parts as a row of chips: 亻 person + 木 tree. A sound part says so —
     * 寺 sound ji — because a learner who looks for the meaning of 寺 inside 時
     * is looking for something that isn't there.
     */
    function chips(char) {
        const esc = Furigana.esc;
        return of(char).map(p => {
            const said = p.sound ? `sound ${Romaji.toRomaji(p.sound)}` : "";
            const gloss = [p.meaning, said].filter(Boolean).join(" · ");
            return `<button class="part${p.sound ? " sound" : ""}" data-char="${esc(p.char)}"` +
                   `${p.known ? "" : " disabled"}>` +
                   `<b>${esc(p.char)}</b><span>${esc(gloss)}</span></button>`;
        }).join(`<span class="part-plus">+</span>`);
    }

    return {
        init, of, usedIn, chips,
        get: c => byChar.get(c),
        order: () => order.slice(),
    };
})();
