/* Vitea Studios admin panel.
   Sign-in is a Supabase account; what that account may read or change is decided by the
   policies in supabase/schema.sql on the server, never by this file. */
(() => {
    if (top !== self) { document.body.textContent = "The admin panel can't be shown inside another page."; return; }
    const CFG = window.VS_CONFIG, { safeUrl, host, report, ready } = window.VS;
    const demo = location.search === "?demo" ? window.VS_DEMO() : null;
    const app = document.getElementById("app"), dialog = document.getElementById("dialog");
    const ROLES = { staff: "Staff", developer: "Developer", manager: "Manager", creator: "Content Creator" };
    const STATUS = { new: "New", review: "In review", interview: "Interview", accepted: "Accepted", declined: "Declined" };
    const KINDS = { probe: "Scanner", login: "Failed sign-in", bot: "Bot on a form", denied: "Account without access" };
    const nf = new Intl.NumberFormat("en-US");
    const when = t => t ? new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

    /* ---------- Small helpers ---------- */
    function h(tag, props, ...kids) {
        const e = document.createElement(tag);
        for (const [k, v] of Object.entries(props || {})) {
            if (v == null || v === false) continue;
            if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
            else if (k === "class") e.className = v;
            else if (k in e && !k.includes("-") && k !== "list") e[k] = v;
            else e.setAttribute(k, v === true ? "" : v);
        }
        e.append(...kids.flat().filter(x => x != null && x !== false)); // strings become text, never HTML
        return e;
    }
    let toastTimer;
    function toast(text, bad) {
        const t = document.getElementById("toast");
        t.textContent = text; t.className = "on" + (bad ? " bad" : "");
        clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ""; }, bad ? 7000 : 3500);
    }
    const button = (text, onclick, cls = "") => h("button", { type: "button", class: cls, onclick }, text);
    const empty = (title, text) => h("div", { class: "empty" }, h("strong", {}, title), h("p", {}, text));

    function confirmBox(title, text, yes) {
        return new Promise(done => {
            const answer = yes => () => { dialog.oncancel = null; if (dialog.open) dialog.close(); done(yes); };
            dialog.replaceChildren(h("h2", {}, title), h("p", {}, text), h("div", { class: "row end" }, button("Cancel", answer(false)), button(yes, answer(true), "danger")));
            dialog.oncancel = answer(false); // Esc
            dialog.showModal();
        });
    }

    /* ---------- Session ---------- */
    const KEY = "vs_admin";
    let session = null;
    const keep = s => { session = s; try { s ? sessionStorage.setItem(KEY, JSON.stringify(s)) : sessionStorage.removeItem(KEY); } catch { /* storage blocked */ } };
    try { session = JSON.parse(sessionStorage.getItem(KEY)); } catch { /* storage blocked */ }

    async function auth(type, body) {
        const r = await fetch(`${CFG.url}/auth/v1/token?grant_type=${type}`, { method: "POST", headers: { apikey: CFG.key, "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error_code || "failed");
        keep({ id: d.access_token, refresh: d.refresh_token, until: Date.now() + d.expires_in * 1000, uid: d.user.id, email: d.user.email });
    }
    let renewing = null;
    function token() {
        if (session.until - Date.now() > 60000) return session.id;
        return renewing ||= auth("refresh_token", { refresh_token: session.refresh }).then(() => session.id, () => {
            signOut("Your session ended. Sign in again."); throw new Error("Your session ended.");
        }).finally(() => { renewing = null; });
    }
    function signOut(message) {
        if (session && !demo) fetch(`${CFG.url}/auth/v1/logout?scope=local`, { method: "POST", headers: { apikey: CFG.key, Authorization: "Bearer " + session.id } }).catch(() => {});
        keep(null); cache.clear(); if (dialog.open) dialog.close(); loginScreen(message); }

    // Signed out after 30 minutes without touching the page
    let touched = Date.now();
    ["pointerdown", "keydown"].forEach(e => addEventListener(e, () => { touched = Date.now(); }, { passive: true }));
    setInterval(() => { if (session && !demo && Date.now() - touched > 30 * 60000) signOut("Signed out after 30 minutes without activity."); }, 15000);

    /* ---------- Database ---------- */
    async function api(method, table, query = "", body, prefer) {
        if (demo) return demo(method, table, query, body);
        const r = await fetch(`${CFG.url}/rest/v1/${table}${query && "?" + query}`, {
            method, body: body && JSON.stringify(body),
            headers: { apikey: CFG.key, Authorization: "Bearer " + await token(), "Content-Type": "application/json", ...(prefer && { Prefer: prefer }) }
        });
        if (!r.ok) {
            const e = await r.json().catch(() => ({}));
            throw new Error(r.status === 401 || r.status === 403 ? "The database refused this. Check that your account is still an admin." : e.code === "23505" ? "That's already on the list." : e.message || `The database answered with error ${r.status}.`);
        }
        const text = await r.text(); return text ? JSON.parse(text) : null;
    }
    const cache = new Map();
    const get = (table, query = "") => { const k = table + "?" + query; if (!cache.has(k)) cache.set(k, api("GET", table, query).catch(e => { cache.delete(k); throw e; })); return cache.get(k); };
    const id = v => "id=eq." + encodeURIComponent(v);

    // The database writes the change log itself, so nothing here can skip it.
    async function save(method, table, query, body, done) {
        try {
            const rows = await api(method, table, query, body, (method === "POST" && query ? "resolution=merge-duplicates," : "") + "return=representation");
            if (!rows?.length) throw new Error("Nothing matched. It may already be gone, or your account is no longer an admin.");
            cache.clear(); toast(done || "Saved"); return true;
        } catch (e) { toast("Not saved. " + e.message, true); return false; }
    }

    /* ---------- Sign-in and setup screens ---------- */
    const door = (...kids) => app.replaceChildren(h("main", { class: "door" }, h("img", { src: "/logo.PNG", alt: "", width: 44, height: 44 }), ...kids));

    function setupScreen() {
        door(h("h1", {}, "Not connected yet"), h("p", {}, "The project address and publishable key from Supabase go in ", h("code", {}, "vs-config.js"), ". Until then you can try the panel with made-up data."),
            h("a", { class: "btn", href: "?demo" }, "Look around with sample data"));
    }

    const WHY = {
        invalid_credentials: "Wrong email or password.", validation_failed: "Enter a full email address and your password.",
        email_not_confirmed: "This account isn't confirmed yet. In Supabase, open Authentication, Users and confirm it.",
        user_banned: "This account is turned off in Supabase.", over_request_rate_limit: "Too many attempts. Wait a few minutes and try again.",
        email_provider_disabled: "Email sign-in is off. Turn it on in Supabase under Authentication."
    };
    function loginScreen(message) {
        const msg = h("p", { class: "msg", role: "alert" }, message || "");
        const email = h("input", { id: "email", type: "email", autocomplete: "username", required: true }), pass = h("input", { id: "pass", type: "password", autocomplete: "current-password", required: true });
        const go = h("button", { class: "btn" }, "Sign in");
        door(h("h1", {}, "Admin sign-in"), h("form", {
            onsubmit: async e => {
                e.preventDefault(); go.disabled = true; msg.textContent = "";
                try { await auth("password", { email: email.value.trim(), password: pass.value }); await enter(); }
                catch (err) {
                    msg.textContent = WHY[err.message] || "Couldn't sign in. Check your connection and try again.";
                    if (err.message === "invalid_credentials") report("login", "Wrong email or password");
                    if (err.message === "over_request_rate_limit") report("login", "Too many attempts");
                    pass.value = ""; pass.focus();
                }
                go.disabled = false;
            }
        }, h("label", { htmlFor: "email" }, "Email"), email, h("label", { htmlFor: "pass" }, "Password"), pass, go, msg));
        email.focus();
    }
    async function enter() {
        if ((await api("GET", "admins", "select=user_id")).length) { touched = Date.now(); shell(); return; }
        const uid = session.uid; report("denied", "Signed in, not an admin"); signOut();
        door(h("h1", {}, "This account isn't an admin"), h("p", {}, "If it should be, open the ", h("code", {}, "admins"), " table in Supabase and add a row with this user ID:"),
            h("code", { class: "uid" }, uid), button("Back to sign-in", () => loginScreen(), "btn"));
    }

    /* ---------- Frame of the panel ---------- */
    const VIEWS = { overview: ["Overview", overview], applications: ["Applications", applications], traffic: ["Traffic", traffic], events: ["Events", () => collection("events")], partners: ["Partnerships", () => collection("partners")], frames: ["Game frames", () => collection("frames")], reviews: ["Reviews", reviews], security: ["Security", security] };
    let main, nav;
    function shell() {
        nav = h("nav", { "aria-label": "Panel" }, Object.entries(VIEWS).map(([id, [name]]) => h("a", { href: "#" + id }, name)));
        main = h("main", { id: "main" });
        app.replaceChildren(h("div", { class: "shell" },
            h("aside", {}, h("a", { class: "brand", href: "/" }, h("img", { src: "/logo.PNG", alt: "", width: 32, height: 32 }), "Vitea Studios"), nav,
                h("div", { class: "me" }, h("span", { title: session.email }, session.email), demo ? h("a", { href: "/admin/" }, "Leave sample") : button("Sign out", () => signOut()))),
            h("div", { class: "content" }, demo && h("p", { class: "banner" }, "Sample data. Nothing here is real, and nothing you change is saved."), main)));
        show();
    }
    let turn = 0;
    async function show(quiet) {
        if (!session || !main) return;
        const id = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : "overview", my = ++turn;
        nav.querySelectorAll("a").forEach(a => a.getAttribute("href") === "#" + id ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
        if (!quiet) main.replaceChildren(h("h1", {}, VIEWS[id][0]), h("p", { class: "muted" }, "Loading…"));
        try {
            const kids = await VIEWS[id][1]();
            if (my === turn) main.replaceChildren(h("h1", {}, VIEWS[id][0]), ...kids.filter(Boolean));
        } catch (e) {
            if (my === turn && session) main.replaceChildren(h("h1", {}, VIEWS[id][0]), empty("Couldn't load this page", e.message), button("Try again", () => { cache.clear(); show(); }));
        }
    }
    addEventListener("hashchange", () => { cache.clear(); show(); });
    const again = () => show(true);

    /* ---------- Shared pieces ---------- */
    const tile = (label, value, note, href) => h(href ? "a" : "div", { class: "tile", href }, h("span", {}, label), h("strong", {}, value), h("small", {}, note));
    const table = (heads, rows) => h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, heads.map(t => h("th", {}, t)))), h("tbody", {}, rows.map(r => h("tr", {}, r.map(c => h("td", {}, c)))))));
    const panel = (title, ...kids) => h("section", { class: "panel" }, h("h2", {}, title), ...kids);
    function toggle(label, note, on, change) {
        const box = h("input", { type: "checkbox", role: "switch", checked: on, onchange: async () => { box.disabled = true; if (!await change(box.checked)) box.checked = !box.checked; box.disabled = false; } });
        return h("label", { class: "switch" }, h("span", {}, h("strong", {}, label), note && h("small", {}, note)), box);
    }
    const chip = s => h("span", { class: "chip s-" + s }, STATUS[s] || s);
    const select = (label, options, value, onchange) => h("label", { class: "pick" }, label, h("select", { onchange: e => onchange(e.target.value) }, Object.entries(options).map(([v, t]) => h("option", { value: v, selected: v === value }, t))));
    const apps = () => get("applications", "select=*&order=created_at.desc&limit=1000");
    const logs = table => get(table, "select=*&order=created_at.desc&limit=100");
    const stats = days => get("rpc/traffic", "days=" + days);
    const many = (n, one, more = one + "s") => `${nf.format(n)} ${n === 1 ? one : more}`;

    /* ---------- Overview ---------- */
    async function overview() {
        const [list, { days }, events, reports, audit] = await Promise.all([apps(), stats(14), get("events", "select=*&order=starts"), logs("reports"), logs("audit")]);
        const now = Date.now(), next = events.find(e => e.visible && Date.parse(e.ends) > now);
        const fresh = list.filter(a => a.status === "new"), today = days.at(-1), week = reports.filter(r => Date.parse(r.created_at) > now - 7 * 864e5);
        return [h("div", { class: "tiles" },
            tile("New applications", nf.format(fresh.length), `${nf.format(list.length)} in total`, "#applications"),
            tile("Page views today", nf.format(today.views), many(today.visits, "visit"), "#traffic"),
            tile("Security reports", week.length === 100 ? "100+" : nf.format(week.length), "in the last 7 days", "#security"),
            tile("Next event", next ? next.title : "None", next ? (Date.parse(next.starts) <= now ? "Live until " + when(next.ends) : when(next.starts)) : "Nothing planned", "#events")),
        panel("Page views, last 14 days", chart(days)),
        h("div", { class: "two" },
            panel("Latest applications", list.length ? h("ul", { class: "plain" }, list.slice(0, 6).map(a => h("li", {}, h("a", { href: "#applications", onclick: () => { picked = a.id; filter = { role: "", status: "" }; } }, a.discord), h("span", { class: "muted" }, ROLES[a.role]), chip(a.status)))) : empty("No applications yet", "They show up here as soon as someone applies.")),
            panel("Latest changes", audit.length ? h("ul", { class: "plain" }, audit.slice(0, 6).map(a => h("li", {}, h("span", {}, a.what), h("span", { class: "muted" }, when(a.created_at))))) : empty("No changes yet", "What admins do in this panel is listed here.")))];
    }

    /* ---------- Applications ---------- */
    let picked = null, filter = { role: "", status: "" };
    async function applications() {
        const [all, roles, [settings], blocked] = await Promise.all([apps(), get("roles"), get("settings"), get("blocked")]);
        const list = all.filter(a => (!filter.role || a.role === filter.role) && (!filter.status || a.status === filter.status));
        const a = list.find(x => x.id === picked) || list[0];
        const count = (k, v) => all.filter(x => x[k] === v).length;
        const set = k => v => { filter[k] = v; picked = null; again(); };
        return [
            h("div", { class: "filters" },
                select("Role", { "": `All roles (${all.length})`, ...Object.fromEntries(Object.entries(ROLES).map(([k, n]) => [k, `${n} (${count("role", k)})`])) }, filter.role, set("role")),
                select("Status", { "": "Any status", ...Object.fromEntries(Object.entries(STATUS).map(([k, n]) => [k, `${n} (${count("status", k)})`])) }, filter.status, set("status"))),
            a ? h("div", { class: "inbox" },
                h("ul", { class: "list" }, list.map(x => h("li", {}, h("button", { type: "button", "aria-pressed": String(x === a), onclick: () => { picked = x.id; again(); } }, h("strong", {}, x.discord), chip(x.status), h("span", {}, ROLES[x.role]), h("span", {}, when(x.created_at)))))),
                application(a, blocked.some(b => b.discord === a.discord)))
            : all.length ? empty("Nothing matches", "Change the role or status filter.") : empty("No applications yet", "They show up here as soon as someone sends the form on the Careers page."),
            panel("What people can apply for",
                toggle("Accept applications", "Turns the whole form on or off.", settings.applications, v => save("PATCH", "settings", "id=is.true", { applications: v })),
                Object.entries(ROLES).map(([k, n]) => toggle(n, null, roles.find(r => r.role === k).open, v => save("PATCH", "roles", "role=eq." + k, { open: v })))),
        ];
    }
    function application(a, isBlocked) {
        const patch = (vals, done) => save("PATCH", "applications", id(a.id), vals, done).then(ok => { if (ok) again(); });
        const note = h("textarea", { id: "note", rows: 3, maxLength: 2000 }, a.note || "");
        const fact = (k, v) => v != null && v !== "" && [h("dt", {}, k), h("dd", {}, v)];
        const link = u => safeUrl(u) ? h("a", { href: safeUrl(u), target: "_blank", rel: "noopener noreferrer" }, u) : u;
        return h("article", { class: "panel detail" },
            h("header", {}, h("div", {}, h("h2", {}, a.discord), h("p", { class: "muted" }, `${ROLES[a.role]}, sent ${when(a.created_at)}`)), chip(a.status)),
            h("div", { class: "row", role: "group", "aria-label": "Status" }, Object.entries(STATUS).map(([k, n]) => h("button", { type: "button", "aria-pressed": String(a.status === k), onclick: () => { if (a.status !== k) patch({ status: k }, `Moved to ${n}`); } }, n))),
            h("dl", {}, fact("Roblox", a.roblox), fact("Email", a.email), fact("Time zone", a.zone), fact("Hours a week", a.hours), fact("Best at", a.skill), fact("Work", a.work && link(a.work)),
                a.channel && fact(a.platform === "tiktok" ? "TikTok" : "YouTube", link(a.channel)), a.followers && fact("Says they have", `${nf.format(a.followers)} ${a.platform === "tiktok" ? "followers" : "subscribers"} (check the channel)`)),
            h("h3", {}, "What they've done before"), h("p", { class: "text" }, a.about), h("h3", {}, "Why Vitea Studios"), h("p", { class: "text" }, a.why),
            h("label", { htmlFor: "note" }, "Private note"), note,
            h("div", { class: "row" },
                button("Save note", () => patch({ note: note.value.trim() }), "btn"),
                button(isBlocked ? "Unblock" : "Block this person", async () => {
                    if (isBlocked) { if (await save("DELETE", "blocked", "discord=eq." + a.discord, undefined, "Unblocked")) again(); return; }
                    if (await confirmBox(`Block ${a.discord}?`, "They won't be able to send another application with this Discord name. You can unblock them on the Security page.", "Block") && await save("POST", "blocked", "", { discord: a.discord, why: `Applied for ${ROLES[a.role]}` }, "Blocked")) again();
                }),
                button("Delete", async () => { if (await confirmBox("Delete this application?", `Everything ${a.discord} sent for ${ROLES[a.role]} is removed for good, and they can apply again.`, "Delete") && await save("DELETE", "applications", id(a.id), undefined, "Deleted")) { picked = null; again(); } }, "danger")));
    }

    /* ---------- Traffic ---------- */
    const dayName = id => new Date(id + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    function chart(data) {
        const max = Math.max(...data.map(d => d.views)), step = [1, 2, 5].flatMap(m => [0, 1, 2, 3, 4, 5, 6].map(p => m * 10 ** p)).sort((a, b) => a - b).find(s => s * 4 >= max) || max;
        const topv = step * Math.max(1, Math.ceil(max / step)), tip = h("div", { class: "tip", hidden: true });
        if (!max) return empty("No visits counted yet", "Visits are counted only for people who press Accept on the cookie notice.");
        const every = Math.ceil(data.length / 7);
        const bars = h("div", { class: "bars" }, data.map((d, i) => {
            const show = e => { tip.hidden = false; tip.replaceChildren(h("strong", {}, nf.format(d.views) + " views"), h("span", {}, nf.format(d.visits) + " visits"), h("span", {}, dayName(d.id))); const c = e.currentTarget; tip.style.left = Math.min(Math.max(c.offsetLeft + c.offsetWidth / 2, 60), c.parentElement.offsetWidth - 60) + "px"; };
            const hide = () => { tip.hidden = true; };
            return h("div", { class: "bar", tabIndex: 0, role: "img", "aria-label": `${dayName(d.id)}: ${d.views} views, ${d.visits} visits`, onpointerenter: show, onfocus: show, onpointerleave: hide, onblur: hide },
                h("i", { style: `height:${d.views / topv * 100}%` }), h("span", {}, (data.length - 1 - i) % every === 0 ? dayName(d.id) : ""));
        }), tip);
        const grid = h("div", { class: "grid", "aria-hidden": "true" }, Array.from({ length: topv / step + 1 }, (_, i) => h("span", { style: `bottom:${i * step / topv * 100}%` }, h("b", {}, nf.format(i * step)))));
        return h("div", {}, h("div", { class: "chart" }, grid, bars), h("details", {}, h("summary", {}, "Show as table"), table(["Day", "Page views", "Visits"], data.map(d => [dayName(d.id), nf.format(d.views), nf.format(d.visits)]).reverse())));
    }
    // Can be thousands of rows, so don't ask for them back
    async function clear(table, query) {
        try { await api("DELETE", table, query, undefined, "return=minimal"); cache.clear(); toast("Deleted"); again(); } catch (e) { toast("Not deleted. " + e.message, true); }
    }
    let range = 7;
    async function traffic() {
        const [{ days, tops }, [settings]] = await Promise.all([stats(range), get("settings")]);
        const views = days.reduce((s, d) => s + d.views, 0), visits = days.reduce((s, d) => s + d.visits, 0), mobile = tops.devices?.find(d => d[0] === "mobile")?.[1] || 0;
        const top = (k, title, name = x => x) => panel(title, tops[k] ? h("ul", { class: "meter" }, tops[k].map(([v, n]) => h("li", {}, h("span", {}, name(v)), h("b", {}, nf.format(n)), h("i", { style: `width:${n / tops[k][0][1] * 100}%` })))) : h("p", { class: "muted" }, "Nothing yet."));
        return [h("div", { class: "filters" }, select("Period", { 7: "Last 7 days", 30: "Last 30 days", 90: "Last 90 days" }, String(range), v => { range = +v; show(); })),
            h("div", { class: "tiles" }, tile("Page views", nf.format(views), `last ${range} days`), tile("Visits", nf.format(visits), `last ${range} days`), tile("Pages per visit", visits ? (views / visits).toFixed(1) : "0", "on average"), tile("On mobile", visits ? Math.round(mobile / visits * 100) + "%" : "0%", "of visits")),
            panel("Page views per day", chart(days)),
            h("div", { class: "two" }, top("pages", "Pages"), top("sources", "Where visits come from", x => x === "direct" ? "Direct or unknown" : x), top("devices", "Devices", x => x[0].toUpperCase() + x.slice(1)), top("zones", "Time zones", x => x.replaceAll("_", " "))),
            panel("Settings", toggle("Count visits", "Only people who press Accept on the cookie notice are counted, so real traffic is higher. No names or IP addresses are stored. Days are in UTC.", settings.traffic, v => save("PATCH", "settings", "id=is.true", { traffic: v })),
                h("div", { class: "row" }, button("Delete visits older than 90 days", async () => {
                    const old = "created_at=lt." + new Date(Date.now() - 90 * 864e5).toISOString();
                    if (!(await api("GET", "visits", old + "&select=id&limit=1")).length) return toast("There's nothing older than 90 days.");
                    if (await confirmBox("Delete old visits?", "Every visit older than 90 days is removed for good.", "Delete")) await clear("visits", old);
                })))];
    }

    /* ---------- Events, partnerships, game frames ---------- */
    const FILE = "A file on the site, like /media/snipe.webp, or a link that starts with https://";
    const SETS = {
        events: { one: "event", name: "title", intro: "Shown on the Events page. Past events disappear on their own.", none: "Add an event and it appears on the Events page right away.",
            fields: [["title", "Title", "text", 80, 1], ["text", "What happens", "area", 600], ["starts", "Starts", "time", 0, 1], ["ends", "Ends", "time", 0, 1], ["link", "Link (optional)", "url", 300]],
            line: e => { const n = Date.now(); return (Date.parse(e.ends) < n ? "Ended " + when(e.ends) : Date.parse(e.starts) <= n ? "Live until " + when(e.ends) : when(e.starts) + " to " + when(e.ends)); } },
        partners: { one: "partner", name: "name", intro: "Shown under Partnerships on the homepage, in this order.",
            fields: [["name", "Name", "text", 60, 1], ["text", "One line about them", "text", 160], ["url", "Website", "url", 300, 1], ["logo", "Logo", "url", 300, 0, FILE]], line: p => host(p.url), pic: "logo" },
        frames: { one: "game", name: "name", intro: "The “Pick a game” section on the homepage, in this order. Add the Roblox IDs when a game is public and the live numbers and Play button appear.",
            fields: [["name", "Name", "text", 60, 1], ["text", "Description", "area", 240], ["image", "Picture", "url", 300, 1, FILE], ["video", "Clip (optional)", "url", 300, 0, "A short muted mp4 that plays in the frame."], ["place_id", "Place ID", "digits", 20, 0, "The number in the game's Roblox link."], ["universe_id", "Universe ID", "digits", 20, 0, "Creator Hub, the game's menu, Copy Universe ID. Needed for live numbers."]], line: f => f.place_id ? "Place " + f.place_id : "Coming soon", pic: "image" }
    };
    async function collection(kind) {
        const S = SETS[kind], ordered = kind !== "events", list = await get(kind, "select=*&order=" + (ordered ? "position" : "starts.desc"));
        const then = ok => { if (ok) again(); return ok; };
        const move = (i, by) => { const o = [...list]; o.splice(i + by, 0, o.splice(i, 1)[0]); save("POST", kind, "on_conflict=id", o.map((v, n) => ({ ...v, position: n }))).then(then); };
        const edit = v => editor(S, v, data => (v ? save("PATCH", kind, id(v.id), data) : save("POST", kind, "", ordered ? { ...data, position: list.length } : data)).then(then));
        return [h("div", { class: "top" }, h("p", { class: "muted" }, S.intro), button("Add " + S.one, () => edit(null), "btn")),
            list.length ? h("ul", { class: "cards" }, list.map((v, i) => h("li", { class: v.visible ? "" : "off" },
                S.pic && (safeUrl(v[S.pic]) ? h("img", { src: safeUrl(v[S.pic]), alt: "", class: kind }) : h("span", { class: "nopic" })),
                h("div", { class: "grow" }, h("strong", {}, v[S.name]), h("span", { class: "muted" }, S.line(v)), !v.visible && h("span", { class: "muted" }, "Hidden from the site")),
                h("div", { class: "row" },
                    ordered && button("Up", () => move(i, -1), i ? "" : "ghost"), ordered && button("Down", () => move(i, 1), i < list.length - 1 ? "" : "ghost"),
                    button(v.visible ? "Hide" : "Show", () => save("PATCH", kind, id(v.id), { visible: !v.visible }).then(then)),
                    button("Edit", () => edit(v)),
                    button("Delete", async () => { if (await confirmBox(`Delete “${v[S.name]}”?`, "It disappears from the site and can't be brought back. Hide keeps it for later.", "Delete")) save("DELETE", kind, id(v.id), undefined, "Deleted").then(then); }, "danger"))))) : empty(`No ${S.one}s yet`, S.none || `The section stays off the homepage until you add a ${S.one}.`)];
    }
    const local = t => t ? new Date(Date.parse(t) - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
    function editor(S, v, done) {
        const msg = h("p", { class: "msg", role: "alert" }), inputs = {};
        const rows = S.fields.map(([k, label, type, max, req, hint]) => {
            const val = v?.[k];
            const i = inputs[k] = type === "area" ? h("textarea", { rows: 3, maxLength: max }, val || "") : h("input", { type: type === "time" ? "datetime-local" : "text", value: type === "time" ? local(val) : val || "", inputMode: type === "digits" ? "numeric" : null });
            if (type !== "time" && type !== "area") i.maxLength = max;
            i.id = "e-" + k; i.required = !!req;
            return h("div", { class: "f" }, h("label", { htmlFor: i.id }, label), i, hint && h("small", { class: "muted" }, hint));
        });
        const go = h("button", { class: "btn" }, "Save");
        dialog.replaceChildren(h("form", {
            noValidate: true, onsubmit: async e => {
                e.preventDefault(); const out = {}; msg.textContent = "";
                for (const [k, label, type, , req] of S.fields) {
                    const raw = inputs[k].value.trim(), bad = t => { msg.textContent = t; inputs[k].focus(); };
                    if (req && !raw) return bad(`Fill in “${label}”.`);
                    if (type === "url" && raw && !safeUrl(raw)) return bad(`“${label}” must start with https:// or be a path on the site that starts with /.`);
                    if (type === "digits" && !/^\d*$/.test(raw)) return bad(`“${label}” can only contain numbers.`);
                    out[k] = type === "time" ? new Date(raw).toISOString() : raw;
                }
                if (out.ends && out.ends <= out.starts) { msg.textContent = "The event has to end after it starts."; return inputs.ends.focus(); }
                go.disabled = true; if (await done(out)) dialog.close(); go.disabled = false;
            }
        }, h("h2", {}, `${v ? "Edit" : "Add"} ${S.one}`), rows, msg, h("div", { class: "row end" }, button("Cancel", () => dialog.close()), go)));
        dialog.showModal();
    }

    /* ---------- Reviews ---------- */
    async function reviews() {
        const list = await get("reviews", "select=*&order=created_at.desc");
        if (!list.length) return [empty("No reviews yet", "Reviews from the Reviews page show up here.")];
        return [h("p", { class: "muted" }, `${many(list.length, "review")}, ${(list.reduce((s, r) => s + r.stars, 0) / list.length).toFixed(1)} out of 5 on average.`),
            h("ul", { class: "cards" }, list.map(r => h("li", {}, h("div", { class: "grow" }, h("strong", {}, r.name), h("span", { class: "muted" }, `${r.stars} of 5, ${when(r.created_at)}`), h("p", { class: "text" }, r.text)),
                button("Delete", async () => { if (await confirmBox("Delete this review?", `The review by ${r.name} is removed from the site for good.`, "Delete") && await save("DELETE", "reviews", id(r.id), undefined, "Deleted")) again(); }, "danger"))))];
    }

    /* ---------- Security ---------- */
    async function security() {
        const [reports, audit, blocked] = await Promise.all([logs("reports"), logs("audit"), get("blocked", "select=*&order=created_at.desc")]);
        const name = h("input", { id: "block", maxLength: 32, placeholder: "discord.username", autocapitalize: "none", spellcheck: false });
        return [
            panel("Reports from the site", h("p", { class: "muted" }, "Scanners looking for WordPress and similar pages, failed sign-ins and bots on the form. The site runs on GitHub Pages, so visitors' IP addresses aren't shown here."),
                reports.length ? table(["When", "What", "Page", "Detail"], reports.slice(0, 50).map(r => [when(r.created_at), KINDS[r.kind] || r.kind, r.path, r.detail])) : empty("Nothing reported", "That's good news."),
                reports.length > 0 && h("div", { class: "row" }, button("Clear reports", async () => { if (await confirmBox("Clear all reports?", "The list of security reports is emptied for good. The change log below stays.", "Clear")) await clear("reports", "id=gt.0"); }))),
            panel("Blocked from applying", h("form", { class: "row", onsubmit: async e => {
                e.preventDefault(); const n = name.value.trim().replace(/^@/, "").toLowerCase();
                if (!/^[a-z0-9._]{2,32}$/.test(n)) return toast("Enter a Discord username, like vitea.dev.", true);
                if (await save("POST", "blocked", "", { discord: n, why: "Added by hand" }, "Blocked")) again();
            } }, h("label", { htmlFor: "block", class: "sr" }, "Discord username"), name, h("button", { class: "btn" }, "Block")),
                blocked.length ? h("ul", { class: "plain" }, blocked.map(b => h("li", {}, h("span", {}, b.discord), h("span", { class: "muted" }, `${b.why} ${when(b.created_at)}`), button("Unblock", async () => { if (await save("DELETE", "blocked", "discord=eq." + b.discord, undefined, "Unblocked")) again(); })))) : h("p", { class: "muted" }, "Nobody is blocked.")),
            panel("Change log", h("p", { class: "muted" }, "Everything admins change in this panel. The database writes it by itself, so entries can't be skipped, edited or deleted from here."),
                audit.length ? table(["When", "Who", "Change"], audit.map(a => [when(a.created_at), a.who, a.what])) : empty("No changes yet", "The first change you make is listed here.")),
            panel("Who has access", h("p", {}, "Only accounts listed under ", h("code", {}, "admins"), " table in Supabase can open this panel. To add or remove someone, edit that table in the Supabase dashboard: it can't be changed from here, so a stolen session can't create new admins."))];
    }

    /* ---------- Start ---------- */
    if (demo) { session = { uid: "sample", email: "you@example.com" }; shell(); }
    else if (!ready) setupScreen();
    else if (session) enter().catch(() => signOut("Sign in again."));
    else loginScreen();
})();
