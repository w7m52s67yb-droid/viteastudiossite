/* MODDED DONATIONS: lightbox + live Roblox stats with rolling-digit counters */
(() => {
    const $ = id => document.getElementById(id);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const nf = new Intl.NumberFormat("en-US");

    /* ---------------- Gallery (auto-advances every 15s) ---------------- */
    const gal = $("mdGallery");
    if (gal) {
        const slides = [...gal.querySelectorAll(".md-slide")];
        const count = $("mdCount"), bar = gal.querySelector(".md-progress i");
        const DUR = 15000;
        let cur = 0, timer = 0, paused = false;
        const schedule = () => {
            clearTimeout(timer);
            bar.classList.remove("run"); void bar.offsetWidth;
            if (reduce || paused || document.hidden) return;
            bar.style.setProperty("--md-dur", DUR + "ms");
            bar.classList.add("run");
            timer = setTimeout(() => show(cur + 1), DUR);
        };
        const show = i => {
            cur = (i + slides.length) % slides.length;
            slides.forEach((s, n) => { s.classList.toggle("is-active", n === cur); s.setAttribute("aria-hidden", n !== cur); });
            count.textContent = String(cur + 1).padStart(2, "0") + " / " + String(slides.length).padStart(2, "0");
            schedule();
        };
        gal.querySelector(".md-prev").addEventListener("click", () => show(cur - 1));
        gal.querySelector(".md-next").addEventListener("click", () => show(cur + 1));
        gal.addEventListener("mouseenter", () => { paused = true; clearTimeout(timer); });
        gal.addEventListener("mouseleave", () => { paused = false; schedule(); });
        gal.addEventListener("keydown", e => { if (e.key === "ArrowLeft") show(cur - 1); if (e.key === "ArrowRight") show(cur + 1); });
        let x0 = null;
        gal.addEventListener("pointerdown", e => { x0 = e.clientX; });
        gal.addEventListener("pointerup", e => { if (x0 !== null && Math.abs(e.clientX - x0) > 40) show(cur + (e.clientX < x0 ? 1 : -1)); x0 = null; });
        document.addEventListener("visibilitychange", schedule);
        schedule();
    }

    /* ---------------- Rolling-digit counter ---------------- */
    const makeDigit = () => {
        const d = document.createElement("span"); d.className = "od-d";
        const r = document.createElement("span"); r.className = "od-r";
        for (let n = 0; n < 10; n++) { const b = document.createElement("b"); b.textContent = n; r.appendChild(b); }
        d.appendChild(r); return d;
    };
    const roll = (r, digit, delay) => { r.style.setProperty("--od-delay", delay + "s"); r.style.transform = `translateY(${-digit * 1.08}em)`; };

    function setCounter(el, value, firstTime) {
        const text = nf.format(value);
        el.setAttribute("aria-label", text);
        const old = el._text;
        el._text = text;
        if (old === text) return;
        if (reduce) { el.textContent = text; return; }
        if (!old || old.length !== text.length || el._plain) {
            el.textContent = ""; el._plain = false;
            [...text].forEach(ch => {
                if (/\d/.test(ch)) { const d = makeDigit(); d.setAttribute("aria-hidden", "true"); el.appendChild(d); }
                else { const s = document.createElement("span"); s.className = "od-s"; s.textContent = ch; s.setAttribute("aria-hidden", "true"); el.appendChild(s); }
            });
            // start from 0, then roll up to target
            const rs = el.querySelectorAll(".od-r");
            requestAnimationFrame(() => requestAnimationFrame(() => {
                let n = 0, total = rs.length;
                [...text].filter(c => /\d/.test(c)).forEach((c, i) => { roll(rs[i], +c, (total - 1 - i) * 0.07 * (firstTime ? 1.4 : 1)); n++; });
            }));
            return;
        }
        const rs = el.querySelectorAll(".od-r");
        const digits = [...text].filter(c => /\d/.test(c));
        const oldDigits = [...old].filter(c => /\d/.test(c));
        let changed = 0;
        digits.forEach((c, i) => { if (c !== oldDigits[i]) { roll(rs[i], +c, changed * 0.06); changed++; } });
        el.classList.remove("tick"); void el.offsetWidth; el.classList.add("tick");
    }

    /* ---------------- Live stats ---------------- */
    const UNIVERSE = "10772901269";
    const HOSTS = ["games.rotunnel.com", "games.ff-roproxy.com", "games.roproxy.com"];
    const REFRESH_OK = 10000, REFRESH_RETRY = 8000, TIMEOUT = 8000;
    const els = { ccu: $("mdCcu"), visits: $("mdVisits"), favs: $("mdFavs"), status: $("mdStatus"), dot: $("mdDot") };
    if (!els.ccu) return;
    let first = true, inFlight = false, timer = 0, host = 0, gotData = false;

    async function getJson(url) {
        const c = new AbortController(), t = setTimeout(() => c.abort(), TIMEOUT);
        try {
            const r = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store", signal: c.signal });
            if (!r.ok) throw new Error("HTTP " + r.status);
            return await r.json();
        } finally { clearTimeout(t); }
    }

    async function fetchStats() {
        let err;
        for (let k = 0; k < HOSTS.length; k++) {
            const h = HOSTS[(host + k) % HOSTS.length];
            try {
                const g = await getJson(`https://${h}/v1/games?universeIds=${UNIVERSE}`);
                const game = g.data && g.data.find(x => String(x.id) === UNIVERSE);
                if (!game || !Number.isInteger(game.playing)) throw new Error("bad payload");
                host = (host + k) % HOSTS.length;
                return game;
            } catch (e) { err = e; }
        }
        throw err || new Error("all mirrors failed");
    }

    function render(g) {
        setCounter(els.ccu, g.playing, first);
        if (Number.isFinite(g.visits)) setCounter(els.visits, g.visits, first);
        if (Number.isFinite(g.favoritedCount)) setCounter(els.favs, g.favoritedCount, first);
        first = false; gotData = true;
        els.dot.classList.remove("dot--off");
        els.status.classList.remove("is-off");
        els.status.textContent = "Live";
    }

    async function refresh() {
        if (inFlight) return;
        inFlight = true;
        let ok = false;
        try { render(await fetchStats()); ok = true; }
        catch (e) {
            if (!gotData) { els.status.textContent = "Offline"; els.status.classList.add("is-off"); els.dot.classList.add("dot--off"); }
            console.warn("MODDED DONATIONS stats unavailable:", e);
        } finally {
            inFlight = false;
            clearTimeout(timer);
            timer = setTimeout(refresh, ok ? REFRESH_OK : REFRESH_RETRY);
        }
    }
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
    refresh();
})();
