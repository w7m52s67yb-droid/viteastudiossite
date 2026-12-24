/* Shared by every page: reads what the admin panel publishes, counts visits (only after "Accept"),
   and reports suspicious requests. Everything here fails quietly: the page works without the database. */
(() => {
    const { url, key } = window.VS_CONFIG;
    const ready = !!(url && key); // false until the database is connected: nothing is asked for or sent

    // null means "couldn't ask", so pages keep what's already in them
    async function read(table, query = "select=*") {
        if (!ready) return null;
        try {
            const r = await fetch(`${url}/rest/v1/${table}?${query}`, { headers: { apikey: key } });
            return r.ok ? await r.json() : null;
        } catch { return null; }
    }
    async function add(table, row) {
        const r = await fetch(`${url}/rest/v1/${table}`, {
            method: "POST", keepalive: true, body: JSON.stringify(row),
            headers: { apikey: key, "Content-Type": "application/json", Prefer: "return=minimal" }
        });
        if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { status: r.status, code: (await r.json().catch(() => ({}))).code });
    }

    // Only https links and paths on this site may come out of the database
    const safeUrl = u => typeof u === "string" && (/^https:\/\/[^\s"'<>]+$/i.test(u) || /^\/(?!\/)[^\s"'<>]*$/.test(u)) ? u : "";
    const host = u => { try { return new URL(u, location.origin).host.replace(/^www\./, ""); } catch { return ""; } };
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

    window.VS = { read, add, safeUrl, host, el, ready };

    /* ---------- Visits ---------- */
    // No name, no id, no IP address: page, where the link was, kind of device, time zone.
    let counted = false;
    async function count() {
        if (!ready || counted || window.vsConsent?.status() !== "accepted" || navigator.webdriver) return;
        counted = true;
        if ((await read("settings"))?.[0]?.traffic === false) return;
        let fresh = true;
        try { fresh = !sessionStorage.getItem("vs_visit"); sessionStorage.setItem("vs_visit", "1"); } catch { /* storage blocked */ }
        const ref = document.referrer && host(document.referrer) !== location.host.replace(/^www\./, "") ? host(document.referrer) : "";
        add("visits", {
            path: (location.pathname.replace(/index\.html$/, "").replace(/(.)\/$/, "$1") || "/").slice(0, 80),
            referrer: ref.slice(0, 80) || "direct",
            device: innerWidth < 768 ? "mobile" : innerWidth < 1100 ? "tablet" : "desktop",
            zone: (Intl.DateTimeFormat().resolvedOptions().timeZone || "unknown").slice(0, 60),
            fresh
        }).catch(() => {});
    }
    count();
    document.addEventListener("vs:consent", count);

    /* ---------- Suspicious requests ---------- */
    window.VS.report = (kind, detail = "") => ready && add("reports", {
        kind, path: location.pathname.slice(0, 120), detail: detail.slice(0, 120)
    }).catch(() => {});

    if (document.body.classList.contains("page-404") &&
        /(^|\/)(wp-|wordpress|xmlrpc|phpmyadmin|\.env|\.git|cgi-bin|administrator|login\.php|config\.|backup|shell)/i.test(location.pathname)) {
        window.VS.report("probe", "Asked for a page scanners look for");
    }

    /* ---------- Partners (homepage) ---------- */
    const partners = document.getElementById("partners");
    if (partners) read("partners", "select=*&order=position").then(data => {
        if (!data) return; // couldn't ask: keep what's in the page
        const list = data.filter(p => safeUrl(p.url));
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
    if (document.body.classList.contains("page-events")) read("events", "select=*&order=starts").then(data => {
        const now = Date.now();
        const list = (data || []).map(e => ({ ...e, starts: Date.parse(e.starts), ends: Date.parse(e.ends) })).filter(e => e.ends > now);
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
