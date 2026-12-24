/* Shared by every page: reads what the admin panel publishes, counts visits (only after "Accept"),
   and reports suspicious requests. Everything here fails quietly: the page works without the database. */
(() => {
    const DB = window.VS_CONFIG.db;
    const ready = !!window.VS_CONFIG.apiKey; // false until the panel is connected: nothing is asked for or sent

    async function read(path) {
        if (!ready) return null;
        try {
            const r = await fetch(`${DB}/${path}.json`);
            return r.ok ? await r.json() : null;
        } catch { return null; }
    }
    async function send(method, path, body) {
        const r = await fetch(`${DB}/${path}.json`, {
            method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true
        });
        if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { status: r.status });
        return r.json();
    }

    // Only https links and paths on this site may come out of the database
    const safeUrl = u => typeof u === "string" && (/^https:\/\/[^\s"'<>]+$/i.test(u) || /^\/(?!\/)[^\s"'<>]*$/.test(u)) ? u : "";
    const host = u => { try { return new URL(u, location.origin).host.replace(/^www\./, ""); } catch { return ""; } };
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const sorted = o => Object.entries(o || {}).map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
    const NOW = { ".sv": "timestamp" };

    // Shown until the same list is saved from the admin panel
    const defaults = {
        frames: [
            { id: "snipe", name: "Snipe for Baddies", text: "Line up the shot, crack the egg and see who you get. 20 worlds, rival raids and a club that grows with you.", image: "/media/snipe.webp", video: "/media/snipe.mp4" },
            { id: "microwave", name: "Microwave an Egg", text: "The hotter it gets, the rarer the pet. Open the door too late and the whole thing blows up.", image: "/media/microwave.webp", video: "/media/microwave.mp4" },
            { id: "eggs", name: "Catch Falling Eggs", text: "Run under the rain with a basket on your head, stack a wobbling tower and hatch it all at once.", image: "/media/eggs.webp", video: "/media/eggs.mp4" },
            { id: "donations", name: "PLS DONATE V", text: "Set up a stand, ask nicely and go from broke to billionaire with robux that aren't real.", image: "/modded-donations/thumb-3.webp", placeId: "100075488693161", universeId: "10772901269" }
    ],
        partners: [
            { id: "midnightwebs", name: "Midnight Webs", text: "Builds and hosts this website.", url: "https://midnightwebs.com", logo: "/midnight-webs-mark.webp" },
            { id: "axsoc", name: "AxSOC", text: "Cybersecurity.", url: "https://axsoc.onrender.com", logo: "/partners/axsoc-logo.webp" }
        ]
    };

    window.VS = { read, send, safeUrl, host, el, sorted, NOW, defaults, ready };

    /* ---------- Visits ---------- */
    // No name, no id, no IP address: page, where the link was, kind of device, time zone.
    let counted = false;
    async function count() {
        if (!ready || counted || window.vsConsent?.status() !== "accepted" || navigator.webdriver) return;
        counted = true;
        if (await read("site/settings/traffic") === false) return;
        const day = new Date().toISOString().slice(0, 10);
        let fresh = true;
        try { fresh = !sessionStorage.getItem("vs_visit"); sessionStorage.setItem("vs_visit", "1"); } catch { /* storage blocked */ }
        const ref = document.referrer && host(document.referrer) !== location.host.replace(/^www\./, "") ? host(document.referrer) : "";
        send("POST", `traffic/${day}`, {
            t: NOW,
            p: (location.pathname.replace(/index\.html$/, "").replace(/(.)\/$/, "$1") || "/").slice(0, 80),
            r: ref.slice(0, 80) || "direct",
            d: innerWidth < 768 ? "mobile" : innerWidth < 1100 ? "tablet" : "desktop",
            z: (Intl.DateTimeFormat().resolvedOptions().timeZone || "unknown").slice(0, 60),
            n: fresh
        }).catch(() => {});
    }
    count();
    document.addEventListener("vs:consent", count);

    /* ---------- Suspicious requests ---------- */
    window.VS.report = (kind, detail) => ready && send("POST", "security/reports", {
        t: NOW, k: kind, p: location.pathname.slice(0, 120), d: String(detail || "").slice(0, 120)
    }).catch(() => {});

    if (document.body.classList.contains("page-404") &&
        /(^|\/)(wp-|wordpress|xmlrpc|phpmyadmin|\.env|\.git|cgi-bin|administrator|login\.php|config\.|backup|shell)/i.test(location.pathname)) {
        window.VS.report("probe", "Asked for a page scanners look for");
    }

    /* ---------- Partners (homepage) ---------- */
    const partners = document.getElementById("partners");
    if (partners) read("site/partners").then(data => {
        if (!data) return; // nothing saved yet: keep what's in the page
        const list = sorted(data).filter(p => p.visible !== false && p.name && safeUrl(p.url));
        partners.closest("section").hidden = !list.length;
        partners.replaceChildren(...list.map(p => {
            const a = el("a", "partner"); a.href = safeUrl(p.url); a.target = "_blank"; a.rel = "noopener";
            const logo = el("span", "partner-logo");
            if (safeUrl(p.logo)) { const i = el("img"); i.src = safeUrl(p.logo); i.alt = ""; i.loading = "lazy"; logo.append(i); }
            else logo.append(el("span", "partner-initial", p.name.slice(0, 1)));
            const body = el("span", "partner-body");
            body.append(el("span", "partner-title", p.name), el("span", "partner-text", p.text || ""));
            a.append(logo, body, el("span", "partner-host", host(p.url)));
            return a;
        }));
    });

    /* ---------- Events page ---------- */
    if (document.body.classList.contains("page-events")) read("site/events").then(data => {
        const now = Date.now();
        const list = sorted(data).filter(e => e.visible !== false && e.title && e.starts && e.ends > now).sort((a, b) => a.starts - b.starts);
        if (!list.length) return;
        const live = list.filter(e => e.starts <= now), main = live[0] || list[0], on = !!live.length;
        const when = t => new Date(t).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
        const pill = document.querySelector(".status-pill"), h1 = document.querySelector(".page-hero h1");
        pill.replaceChildren(el("span", on ? "dot dot--live" : "dot"), document.createTextNode(on ? "Live now" : "Coming up"));
        h1.textContent = main.title;
        document.querySelector(".page-hero-lede").textContent = main.text || "";
        const box = document.querySelector("#status .bento");
        document.getElementById("status-title").textContent = "All events";
        box.className = "event-list";
        box.replaceChildren(...list.map(e => {
            const row = el("article", "event-row"), text = el("div");
            text.append(el("h3", "", e.title), el("p", "", e.text || ""));
            const time = el("p", "event-when", e.starts <= now ? "Live until " + when(e.ends) : when(e.starts) + " to " + when(e.ends));
            row.append(time, text);
            if (safeUrl(e.link)) { const a = el("a", "btn", "Open event"); a.href = safeUrl(e.link); a.target = "_blank"; a.rel = "noopener"; row.append(a); }
            return row;
        }));
    });
})();
