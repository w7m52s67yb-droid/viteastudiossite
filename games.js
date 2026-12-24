/* The "Pick a game" section: a stage with real gameplay, a shelf to switch games, and live Roblox numbers.
   Games come from the admin panel; the list below is only used when the database can't be reached. */
(() => {
    const stage = document.getElementById("gameStage");
    if (!stage) return;
    const { el, safeUrl, read } = window.VS;
    const $ = id => document.getElementById(id);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const nf = new Intl.NumberFormat("en-US");
    const DISCORD = "https://discord.gg/pdv", GROUP = "https://www.roblox.com/communities/875732740/Vitea-Studios#!/about";

    let games = [
        { id: "snipe", name: "Snipe for Baddies", text: "Line up the shot, crack the egg and see who you get. 20 worlds, rival raids and a club that grows with you.", image: "/media/snipe.webp", video: "/media/snipe.mp4" },
        { id: "microwave", name: "Microwave an Egg", text: "The hotter it gets, the rarer the pet. Open the door too late and the whole thing blows up.", image: "/media/microwave.webp", video: "/media/microwave.mp4" },
        { id: "eggs", name: "Catch Falling Eggs", text: "Run under the rain with a basket on your head, stack a wobbling tower and hatch it all at once.", image: "/media/eggs.webp", video: "/media/eggs.mp4" },
        { id: "donations", name: "PLS DONATE V", text: "Set up a stand, ask nicely and go from broke to billionaire with robux that aren't real.", image: "/modded-donations/thumb-3.webp", place_id: "100075488693161", universe_id: "10772901269" }
    ];
    const live = {};      // universeId → { playing, visits, favs } | "hidden" (Roblox says it isn't public)
    let cur = 0;

    /* ---------- Rolling digits ---------- */
    function setCounter(node, value) {
        const text = nf.format(value);
        node.setAttribute("aria-label", text);
        if (node._text === text) return;
        const same = node._text && node._text.length === text.length;
        node._text = text;
        if (reduce) { node.textContent = text; return; }
        if (!same) {
            node.replaceChildren(...[...text].map(ch => {
                if (!/\d/.test(ch)) return el("span", "od-s", ch);
                const d = el("span", "od-d"), r = el("span", "od-r");
                for (let n = 0; n < 10; n++) r.append(el("b", "", n));
                d.append(r); return d;
            }));
            void node.offsetWidth;
        }
        const digits = [...text].filter(c => /\d/.test(c));
        node.querySelectorAll(".od-r").forEach((r, i) => {
            r.style.setProperty("--od-delay", (digits.length - 1 - i) * .05 + "s");
            r.style.transform = `translateY(${-digits[i] * 1.08}em)`;
        });
    }

    /* ---------- Stage ---------- */
    function showStats(g) {
        const s = g.universe_id && live[g.universe_id], box = $("gameStats"), state = $("gameState"), link = $("gameLink");
        const place = /^\d+$/.test(g.place_id || "") ? `https://www.roblox.com/games/${g.place_id}` : "";
        const on = s && s !== "hidden";
        state.classList.toggle("is-live", !!on);
        box.hidden = !on;
        if (on) {
            if (box.dataset.for !== g.id) {
                box.dataset.for = g.id;
                box.replaceChildren(...[["playing", "Playing now"], ["visits", "Visits"], ["favs", "Favorites"]].map(([k, label]) => {
                    const d = el("div"), dd = el("dd", "od"); dd.dataset.k = k; d.append(dd, el("dt", "", label)); return d;
                }));
            }
            box.querySelectorAll("dd").forEach(dd => setCounter(dd, s[dd.dataset.k]));
            state.textContent = "Live on Roblox"; link.textContent = "Play on Roblox"; link.href = place || GROUP;
        } else if (s === "hidden") {
            state.textContent = "Not open on Roblox right now"; link.textContent = "Follow the Roblox group"; link.href = GROUP;
        } else if (place) {
            state.textContent = "On Roblox"; link.textContent = "Play on Roblox"; link.href = place;
        } else {
            state.textContent = "Coming soon"; link.textContent = "Get told when it launches"; link.href = DISCORD;
        }
    }

    function show(i) {
        cur = (i + games.length) % games.length;
        const g = games[cur], media = $("gameMedia"), img = el("img");
        img.src = safeUrl(g.image); img.alt = ""; img.width = 960; img.height = 540; img.decoding = "async"; img.loading = "lazy";
        media.replaceChildren(img);
        if (safeUrl(g.video) && !reduce) {
            const v = el("video"); v.muted = v.loop = v.playsInline = true; v.preload = "none"; v.poster = img.src;
            v.setAttribute("aria-hidden", "true"); v.tabIndex = -1; v.src = safeUrl(g.video);
            v.addEventListener("error", () => v.remove());
            media.append(v); if (visible) v.play().catch(() => {});
        }
        $("gameName").textContent = g.name; $("gameText").textContent = g.text || "";
        $("gameShelf").querySelectorAll("button").forEach((b, n) => b.setAttribute("aria-pressed", n === cur));
        showStats(g);
    }

    function build() {
        $("gameShelf").replaceChildren(...games.map((g, i) => {
            const b = el("button", "shelf-item"); b.type = "button";
            const im = el("img"); im.src = safeUrl(g.image); im.alt = ""; im.loading = "lazy"; im.width = 160; im.height = 90;
            b.append(im, el("span", "", g.name));
            b.addEventListener("click", () => show(i));
            return b;
        }));
        $("gameShelf").hidden = games.length < 2;
        show(Math.min(cur, games.length - 1));
    }

    // The clip only loads and plays while the section is on screen
    let visible = false;
    new IntersectionObserver(([e]) => {
        visible = e.isIntersecting;
        const v = $("gameMedia").querySelector("video");
        if (v) visible ? v.play().catch(() => {}) : v.pause();
        if (visible) refresh();
    }, { threshold: .15 }).observe(stage);

    /* ---------- Live numbers ---------- */
    // games.roblox.com itself refuses requests from other websites, so this goes through public mirrors
    const HOSTS = ["games.rotunnel.com", "games.roproxy.com"];
    let last = 0, busy = false;
    async function refresh() {
        const ids = [...new Set(games.map(g => g.universe_id).filter(u => /^\d+$/.test(u || "")))];
        if (!ids.length || busy || !visible || document.hidden || Date.now() - last < 15000) return;
        busy = true;
        for (const h of HOSTS) {
            try {
                const r = await fetch(`https://${h}/v1/games?universeIds=${ids.join(",")}`, { signal: AbortSignal.timeout(6000) });
                if (!r.ok) continue;
                const rows = (await r.json()).data;
                if (!Array.isArray(rows)) continue;
                ids.forEach(id => {
                    const g = rows.find(x => String(x.id) === id);
                    // Roblox answers with id 0 when a game is private or under review
                    live[id] = g ? { playing: g.playing || 0, visits: g.visits || 0, favs: g.favoritedCount || 0 } : "hidden";
                });
                last = Date.now();
                showStats(games[cur]);
                break;
            } catch { /* try the next address */ }
        }
        busy = false;
    }
    setInterval(refresh, 20000);
    document.addEventListener("visibilitychange", refresh);

    build();
    read("frames", "select=*&order=position").then(data => {
        if (!data) return;
        const list = data.filter(g => safeUrl(g.image));
        document.getElementById("games").hidden = !list.length; // everything hidden from the panel
        if (list.length) { games = list; cur = 0; last = 0; build(); refresh(); }
    });
})();
