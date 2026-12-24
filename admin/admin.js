/* Vitea Studios admin panel.
   Sign-in is a Firebase account; what that account may read or change is decided by
   firebase/database.rules.json on the server, never by this file. */
(() => {
    if (top !== self) { document.body.textContent = "The admin panel can't be shown inside another page."; return; }
    const CFG = window.VS_CONFIG, { safeUrl, sorted, host, defaults, NOW, report } = window.VS;
    const AUTH = CFG.authUrl || "https://identitytoolkit.googleapis.com/v1", TOKEN = CFG.tokenUrl || "https://securetoken.googleapis.com/v1/token";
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
            dialog.replaceChildren(h("form", { method: "dialog" }, h("h2", {}, title), h("p", {}, text),
                h("div", { class: "row end" }, h("button", { value: "no" }, "Cancel"), h("button", { value: "yes", class: "danger" }, yes))));
            dialog.returnValue = ""; dialog.onclose = () => done(dialog.returnValue === "yes"); dialog.showModal();
        });
    }

    /* ---------- Session ---------- */
    const KEY = "vs_admin";
    let session = null;
    const keep = s => { session = s; try { s ? sessionStorage.setItem(KEY, JSON.stringify(s)) : sessionStorage.removeItem(KEY); } catch { /* storage blocked */ } };
    try { session = JSON.parse(sessionStorage.getItem(KEY)); } catch { /* storage blocked */ }

    async function signIn(email, password) {
        const r = await fetch(`${AUTH}/accounts:signInWithPassword?key=${CFG.apiKey}`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true })
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error?.message || "FAILED");
        keep({ id: d.idToken, refresh: d.refreshToken, until: Date.now() + d.expiresIn * 1000, uid: d.localId, email: d.email });
    }
    let renewing = null;
    function token() {
        if (session.until - Date.now() > 60000) return session.id;
        return renewing ||= (async () => {
            const r = await fetch(`${TOKEN}?key=${CFG.apiKey}`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: session.refresh }) });
            if (!r.ok) { signOut("Your session ended. Sign in again."); throw new Error("Your session ended."); }
            const d = await r.json();
            keep({ ...session, id: d.id_token, refresh: d.refresh_token, until: Date.now() + d.expires_in * 1000 });
            return d.id_token;
        })().finally(() => { renewing = null; });
    }
    function signOut(message) { keep(null); cache.clear(); if (dialog.open) dialog.close(); loginScreen(message); }

    // Signed out after 30 minutes without touching the page
    let touched = Date.now();
    ["pointerdown", "keydown"].forEach(e => addEventListener(e, () => { touched = Date.now(); }, { passive: true }));
    setInterval(() => { if (session && !demo && Date.now() - touched > 30 * 60000) signOut("Signed out after 30 minutes without activity."); }, 15000);

    /* ---------- Database ---------- */
    async function api(method, path, body, query = "") {
        if (demo) return demo(method, path, body);
        const r = await fetch(`${CFG.db}/${path}.json?auth=${encodeURIComponent(await token())}${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
        if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "The database refused this. Check that the latest rules are published and your account is still an admin." : `The database answered with error ${r.status}.`);
        return r.json();
    }
    const cache = new Map();
    const get = (path, query) => { if (!cache.has(path)) cache.set(path, api("GET", path, undefined, query).catch(e => { cache.delete(path); throw e; })); return cache.get(path); };
    const newKey = () => Date.now().toString(36).padStart(9, "0") + Math.random().toString(36).slice(2, 8).padEnd(6, "0");

    // Every change is written together with its line in the activity log: both are saved, or neither.
    async function save(changes, what, done) {
        try {
            await api("PATCH", "", { ...changes, ["security/audit/" + newKey()]: { t: NOW, uid: session.uid, who: session.email, what: what.slice(0, 200) } });
            cache.clear(); toast(done || "Saved"); return true;
        } catch (e) { toast("Not saved. " + e.message, true); return false; }
    }

    /* ---------- Sign-in and setup screens ---------- */
    const door = (...kids) => app.replaceChildren(h("main", { class: "door" }, h("img", { src: "/logo.PNG", alt: "", width: 44, height: 44 }), ...kids));

    function setupScreen() {
        const step = (title, ...text) => h("li", {}, h("strong", {}, title), h("p", {}, ...text));
        const link = h("a", { href: "https://console.firebase.google.com/", target: "_blank", rel: "noopener noreferrer" }, "Firebase console");
        door(h("h1", {}, "Connect the panel"), h("p", {}, "The panel uses the same Firebase project as your reviews. This is done once."),
            h("ol", { class: "steps" },
                step("Turn on sign-in", "In the ", link, " open your project, then Authentication, Sign-in method, and enable Email/Password."),
                step("Create your account", "Authentication, Users, Add user. Choose your own email and a strong password. Copy the User UID it shows."),
                step("Make that account an admin", "Realtime Database, Data. Add ", h("code", {}, "admins"), ", inside it your UID, with the value ", h("code", {}, "true"), " (boolean)."),
                step("Publish the rules", "Realtime Database, Rules. Replace everything with the contents of ", h("code", {}, "firebase/database.rules.json"), " and publish."),
                step("Add the key", "Project settings, General, Web API key. Paste it in ", h("code", {}, "vs-config.js"), " as ", h("code", {}, "apiKey"), " and upload the site.")),
            h("a", { class: "btn", href: "?demo" }, "Look around with sample data"));
    }

    const WHY = {
        INVALID_LOGIN_CREDENTIALS: "Wrong email or password.", INVALID_PASSWORD: "Wrong email or password.", EMAIL_NOT_FOUND: "Wrong email or password.", INVALID_EMAIL: "Enter a full email address.",
        USER_DISABLED: "This account is turned off in Firebase.", TOO_MANY_ATTEMPTS_TRY_LATER: "Too many attempts. Wait a few minutes and try again.",
        OPERATION_NOT_ALLOWED: "Email sign-in is off. Turn it on in Firebase under Authentication.", PASSWORD_LOGIN_DISABLED: "Email sign-in is off. Turn it on in Firebase under Authentication."
    };
    function loginScreen(message) {
        const msg = h("p", { class: "msg", role: "alert" }, message || "");
        const email = h("input", { id: "email", type: "email", autocomplete: "username", required: true }), pass = h("input", { id: "pass", type: "password", autocomplete: "current-password", required: true });
        const go = h("button", { class: "btn" }, "Sign in");
        door(h("h1", {}, "Admin sign-in"), h("form", {
            onsubmit: async e => {
                e.preventDefault(); go.disabled = true; msg.textContent = "";
                try { await signIn(email.value.trim(), pass.value); await enter(); }
                catch (err) {
                    const code = err.message.split(" ")[0];
                    msg.textContent = WHY[code] || (/API key/i.test(err.message) ? "The apiKey in vs-config.js isn't valid." : "Couldn't sign in. Check your connection and try again.");
                    if (/^(INVALID_LOGIN|INVALID_PASS|EMAIL_NOT|TOO_MANY)/.test(code)) report("login", code === "TOO_MANY_ATTEMPTS_TRY_LATER" ? "Locked for too many attempts" : "Wrong email or password");
                    pass.value = ""; pass.focus();
                }
                go.disabled = false;
            }
        }, h("label", { htmlFor: "email" }, "Email"), email, h("label", { htmlFor: "pass" }, "Password"), pass, go, msg));
        email.focus();
    }
    async function enter() {
        if (await api("GET", `admins/${session.uid}`) === true) { touched = Date.now(); shell(); return; }
        const uid = session.uid; report("denied", "Signed in, not an admin"); keep(null);
        door(h("h1", {}, "This account isn't an admin"), h("p", {}, "If it should be, open Realtime Database, Data in Firebase and add this under ", h("code", {}, "admins"), " with the value ", h("code", {}, "true"), ":"),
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
    const apps = async () => Object.entries(await get("applications") || {}).map(([id, a]) => ({ id, ...a })).sort((a, b) => b.t - a.t);
    const logs = async kind => Object.values(await get("security/" + kind, '&orderBy="$key"&limitToLast=200') || {}).sort((a, b) => b.t - a.t);

    /* ---------- Overview ---------- */
    async function overview() {
        const [list, visits, events, reports, audit] = await Promise.all([apps(), days(14), get("site/events"), logs("reports"), logs("audit")]);
        const now = Date.now(), next = sorted(events).filter(e => e.visible !== false && e.ends > now).sort((a, b) => a.starts - b.starts)[0];
        const fresh = list.filter(a => a.status === "new"), today = visits.at(-1), week = reports.filter(r => r.t > now - 7 * 864e5);
        return [h("div", { class: "tiles" },
            tile("New applications", nf.format(fresh.length), `${nf.format(list.length)} in total`, "#applications"),
            tile("Page views today", nf.format(today.views), `${nf.format(today.visits)} ${today.visits === 1 ? "visit" : "visits"}`, "#traffic"),
            tile("Security reports", nf.format(week.length), "in the last 7 days", "#security"),
            tile("Next event", next ? next.title : "None", next ? (next.starts <= now ? "Live until " + when(next.ends) : when(next.starts)) : "Nothing planned", "#events")),
        panel("Page views, last 14 days", chart(visits)),
        h("div", { class: "two" },
            panel("Latest applications", list.length ? h("ul", { class: "plain" }, list.slice(0, 6).map(a => h("li", {}, h("a", { href: "#applications", onclick: () => { picked = a.id; filter = { role: "", status: "" }; } }, a.discord), h("span", { class: "muted" }, ROLES[a.role]), chip(a.status)))) : empty("No applications yet", "They show up here as soon as someone applies.")),
            panel("Latest changes", audit.length ? h("ul", { class: "plain" }, audit.slice(0, 6).map(a => h("li", {}, h("span", {}, a.what), h("span", { class: "muted" }, when(a.t))))) : empty("No changes yet", "What admins do in this panel is listed here.")))];
    }

    /* ---------- Applications ---------- */
    let picked = null, filter = { role: "", status: "" };
    async function applications() {
        const [all, open, on, blocked] = await Promise.all([apps(), get("site/careers"), get("site/settings/applications"), get("blocked")]);
        const list = all.filter(a => (!filter.role || a.role === filter.role) && (!filter.status || a.status === filter.status));
        const a = list.find(x => x.id === picked) || list[0];
        const count = (k, v) => all.filter(x => x[k] === v).length;
        const set = k => v => { filter[k] = v; picked = null; again(); };
        return [
            h("div", { class: "filters" },
                select("Role", { "": `All roles (${all.length})`, ...Object.fromEntries(Object.entries(ROLES).map(([k, n]) => [k, `${n} (${count("role", k)})`])) }, filter.role, set("role")),
                select("Status", { "": "Any status", ...Object.fromEntries(Object.entries(STATUS).map(([k, n]) => [k, `${n} (${count("status", k)})`])) }, filter.status, set("status"))),
            a ? h("div", { class: "inbox" },
                h("ul", { class: "list" }, list.map(x => h("li", {}, h("button", { type: "button", "aria-pressed": String(x === a), onclick: () => { picked = x.id; again(); } }, h("strong", {}, x.discord), chip(x.status), h("span", {}, ROLES[x.role]), h("span", {}, when(x.t)))))),
                application(a, blocked || {}))
            : all.length ? empty("Nothing matches", "Change the role or status filter.") : empty("No applications yet", "They show up here as soon as someone sends the form on the Careers page."),
            panel("What people can apply for",
                toggle("Accept applications", "Turns the whole form on or off.", on !== false, v => save({ "site/settings/applications": v }, `Turned applications ${v ? "on" : "off"}`).then(ok => (ok && again(), ok))),
                Object.entries(ROLES).map(([k, n]) => toggle(n, null, open?.[k]?.open !== false, v => save({ [`site/careers/${k}/open`]: v }, `${v ? "Opened" : "Closed"} the ${n} role`)))),
        ];
    }
    function application(a, blocked) {
        const key = a.discord.replaceAll(".", ","), path = "applications/" + a.id, isBlocked = !!blocked[key];
        const note = h("textarea", { id: "note", rows: 3, maxLength: 2000 }, a.note || "");
        const fact = (k, v) => v != null && v !== "" && [h("dt", {}, k), h("dd", {}, v)];
        const link = u => safeUrl(u) ? h("a", { href: safeUrl(u), target: "_blank", rel: "noopener noreferrer" }, u) : u;
        return h("article", { class: "panel detail" },
            h("header", {}, h("div", {}, h("h2", {}, a.discord), h("p", { class: "muted" }, `${ROLES[a.role]}, sent ${when(a.t)}`)), chip(a.status)),
            h("div", { class: "row", role: "group", "aria-label": "Status" }, Object.entries(STATUS).map(([k, n]) => h("button", { type: "button", "aria-pressed": String(a.status === k), onclick: async () => { if (a.status !== k && await save({ [path + "/status"]: k }, `Set ${a.discord} (${ROLES[a.role]}) to ${n}`, `Moved to ${n}`)) again(); } }, n))),
            h("dl", {}, fact("Roblox", a.roblox), fact("Email", a.email), fact("Time zone", a.zone), fact("Hours a week", a.hours), fact("Best at", a.skill), fact("Work", a.work && link(a.work)),
                a.channel && fact(a.platform === "tiktok" ? "TikTok" : "YouTube", link(a.channel)), a.followers && fact("Says they have", `${nf.format(a.followers)} ${a.platform === "tiktok" ? "followers" : "subscribers"} (check the channel)`)),
            h("h3", {}, "What they've done before"), h("p", { class: "text" }, a.about), h("h3", {}, "Why Vitea Studios"), h("p", { class: "text" }, a.why),
            h("label", { htmlFor: "note" }, "Private note"), note,
            h("div", { class: "row" },
                button("Save note", async () => { if (await save({ [path + "/note"]: note.value.trim() || null }, `Edited the note on ${a.discord}`)) again(); }, "btn"),
                button(isBlocked ? "Unblock" : "Block this person", async () => {
                    if (isBlocked) { if (await save({ ["blocked/" + key]: null }, `Unblocked ${a.discord}`, "Unblocked")) again(); return; }
                    if (await confirmBox(`Block ${a.discord}?`, "They won't be able to send another application with this Discord name. You can unblock them on the Security page.", "Block") && await save({ ["blocked/" + key]: { t: NOW, why: `Applied for ${ROLES[a.role]}` } }, `Blocked ${a.discord}`, "Blocked")) again();
                }),
                button("Delete", async () => { if (await confirmBox("Delete this application?", `Everything ${a.discord} sent for ${ROLES[a.role]} is removed for good, and they can apply again.`, "Delete") && await save({ [path]: null }, `Deleted ${a.discord}'s ${ROLES[a.role]} application`, "Deleted")) { picked = null; again(); } }, "danger")));
    }

    /* ---------- Traffic ---------- */
    async function days(n) {
        const ids = Array.from({ length: n }, (_, i) => new Date(Date.now() - (n - 1 - i) * 864e5).toISOString().slice(0, 10));
        return Promise.all(ids.map(async id => { const rows = Object.values(await get("traffic/" + id) || {}); return { id, rows, views: rows.length, visits: rows.filter(r => r.n).length }; }));
    }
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
    let range = 7;
    async function traffic() {
        const [data, on] = await Promise.all([days(range), get("site/settings/traffic")]);
        const rows = data.flatMap(d => d.rows), visits = rows.filter(r => r.n);
        const top = (list, k, title, name = x => x) => {
            const c = {}; list.forEach(r => { c[r[k]] = (c[r[k]] || 0) + 1; });
            const best = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 8);
            return panel(title, best.length ? h("ul", { class: "meter" }, best.map(([v, n]) => h("li", {}, h("span", {}, name(v)), h("b", {}, nf.format(n)), h("i", { style: `width:${n / best[0][1] * 100}%` })))) : h("p", { class: "muted" }, "Nothing yet."));
        };
        return [h("div", { class: "filters" }, select("Period", { 7: "Last 7 days", 30: "Last 30 days", 90: "Last 90 days" }, String(range), v => { range = +v; show(); })),
            h("div", { class: "tiles" }, tile("Page views", nf.format(rows.length), `last ${range} days`), tile("Visits", nf.format(visits.length), `last ${range} days`), tile("Pages per visit", visits.length ? (rows.length / visits.length).toFixed(1) : "0", "on average"), tile("On mobile", visits.length ? Math.round(visits.filter(r => r.d === "mobile").length / visits.length * 100) + "%" : "0%", "of visits")),
            panel("Page views per day", chart(data)),
            h("div", { class: "two" }, top(rows, "p", "Pages"), top(visits, "r", "Where visits come from", x => x === "direct" ? "Direct or unknown" : x), top(visits, "d", "Devices", x => x[0].toUpperCase() + x.slice(1)), top(visits, "z", "Time zones", x => x.replaceAll("_", " "))),
            panel("Settings", toggle("Count visits", "Only people who press Accept on the cookie notice are counted, so real traffic is higher. No names or IP addresses are stored. Days are in UTC.", on !== false, v => save({ "site/settings/traffic": v }, `Turned visit counting ${v ? "on" : "off"}`)),
                h("div", { class: "row" }, button("Delete visits older than 90 days", async () => {
                    const limit = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10), old = Object.keys(await api("GET", "traffic", undefined, "&shallow=true") || {}).filter(d => d < limit);
                    if (!old.length) return toast("There's nothing older than 90 days.");
                    if (await confirmBox(`Delete ${old.length} days of visits?`, `Everything before ${dayName(limit)} is removed for good.`, "Delete") && await save(Object.fromEntries(old.map(d => ["traffic/" + d, null])), `Deleted visits from ${old.length} old days`, "Deleted")) again();
                })))];
    }

    /* ---------- Events, partnerships, game frames ---------- */
    const FILE = "A file on the site, like /media/snipe.webp, or a link that starts with https://";
    const SETS = {
        events: { one: "event", name: "title", intro: "Shown on the Events page. Past events disappear on their own.", none: "Add an event and it appears on the Events page right away.",
            fields: [["title", "Title", "text", 80, 1], ["text", "What happens", "area", 600], ["starts", "Starts", "time", 0, 1], ["ends", "Ends", "time", 0, 1], ["link", "Link (optional)", "url", 300]],
            line: e => { const n = Date.now(); return (e.ends < n ? "Ended " + when(e.ends) : e.starts <= n ? "Live until " + when(e.ends) : when(e.starts) + " to " + when(e.ends)); } },
        partners: { one: "partner", name: "name", intro: "Shown under Partnerships on the homepage, in this order.",
            fields: [["name", "Name", "text", 60, 1], ["text", "One line about them", "text", 160], ["url", "Website", "url", 300, 1], ["logo", "Logo", "url", 300, 0, FILE]], line: p => host(p.url), pic: "logo" },
        frames: { one: "game", name: "name", intro: "The “Pick a game” section on the homepage, in this order. Add the Roblox IDs when a game is public and the live numbers and Play button appear.",
            fields: [["name", "Name", "text", 60, 1], ["text", "Description", "area", 240], ["image", "Picture", "url", 300, 1, FILE], ["video", "Clip (optional)", "url", 300, 0, "A short muted mp4 that plays in the frame."], ["placeId", "Place ID", "digits", 20, 0, "The number in the game's Roblox link."], ["universeId", "Universe ID", "digits", 20, 0, "Creator Hub, the game's menu, Copy Universe ID. Needed for live numbers."]], line: f => f.placeId ? "Place " + f.placeId : "Coming soon", pic: "image" }
    };
    const bare = ({ id, ...v }) => v;
    async function collection(kind) {
        const S = SETS[kind], base = "site/" + kind, saved = await get(base), builtIn = !saved && defaults[kind];
        let list = saved ? sorted(saved) : (builtIn || []).map((v, i) => ({ ...v, order: i }));
        if (kind === "events") list.sort((a, b) => b.starts - a.starts);
        // The first change to a built-in list stores the whole list, so nothing drops off the site
        const put = (changes, what, done) => save({ ...(builtIn ? Object.fromEntries(list.map(v => [`${base}/${v.id}`, bare(v)])) : {}), ...changes }, what, done).then(ok => { if (ok) again(); return ok; });
        const move = (i, by) => { const o = [...list]; o.splice(i + by, 0, o.splice(i, 1)[0]); put(Object.fromEntries(o.map((v, n) => [`${base}/${v.id}`, { ...bare(v), order: n }])), `Reordered the ${S.one} list`); };
        const edit = v => editor(S, v, async data => put({ [`${base}/${v?.id || newKey()}`]: { ...(v ? bare(v) : { visible: true, order: list.length }), ...data } }, `${v ? "Edited" : "Added"} the ${S.one} “${data[S.name]}”`));
        return [h("div", { class: "top" }, h("p", { class: "muted" }, S.intro), button("Add " + S.one, () => edit(null), "btn")),
            list.length ? h("ul", { class: "cards" }, list.map((v, i) => h("li", { class: v.visible === false ? "off" : "" },
                S.pic && (safeUrl(v[S.pic]) ? h("img", { src: safeUrl(v[S.pic]), alt: "", class: kind }) : h("span", { class: "nopic" })),
                h("div", { class: "grow" }, h("strong", {}, v[S.name]), h("span", { class: "muted" }, S.line(v)), v.visible === false && h("span", { class: "muted" }, "Hidden from the site")),
                h("div", { class: "row" },
                    kind !== "events" && button("Up", () => move(i, -1), i ? "" : "ghost"), kind !== "events" && button("Down", () => move(i, 1), i < list.length - 1 ? "" : "ghost"),
                    button(v.visible === false ? "Show" : "Hide", () => put({ [`${base}/${v.id}`]: { ...bare(v), visible: v.visible === false } }, `${v.visible === false ? "Showed" : "Hid"} the ${S.one} “${v[S.name]}”`)),
                    button("Edit", () => edit(v)),
                    button("Delete", async () => {
                        if (kind !== "events" && list.length === 1) return toast(`Keep at least one ${S.one}. You can hide it instead.`, true);
                        if (await confirmBox(`Delete “${v[S.name]}”?`, "It disappears from the site and can't be brought back. Hide keeps it for later.", "Delete")) put({ [`${base}/${v.id}`]: null }, `Deleted the ${S.one} “${v[S.name]}”`, "Deleted");
                    }, "danger"))))) : empty(`No ${S.one}s yet`, S.none || "")];
    }
    const local = t => t ? new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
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
                    out[k] = type === "time" ? new Date(raw).getTime() : raw;
                }
                if (out.ends && out.ends <= out.starts) { msg.textContent = "The event has to end after it starts."; return inputs.ends.focus(); }
                go.disabled = true; if (await done(out)) dialog.close(); go.disabled = false;
            }
        }, h("h2", {}, `${v ? "Edit" : "Add"} ${S.one}`), rows, msg, h("div", { class: "row end" }, button("Cancel", () => dialog.close()), go)));
        dialog.onclose = null; dialog.showModal();
    }

    /* ---------- Reviews ---------- */
    async function reviews() {
        const list = Object.entries(await get("reviews") || {}).map(([id, r]) => ({ id, ...r })).sort((a, b) => (b.ts || 0) - (a.ts || 0));
        if (!list.length) return [empty("No reviews yet", "Reviews from the Reviews page show up here.")];
        return [h("p", { class: "muted" }, `${list.length} reviews, ${(list.reduce((s, r) => s + (+r.stars || 0), 0) / list.length).toFixed(1)} out of 5 on average.`),
            h("ul", { class: "cards" }, list.map(r => h("li", {}, h("div", { class: "grow" }, h("strong", {}, r.name || "No name"), h("span", { class: "muted" }, `${r.stars} of 5, ${r.date || when(r.ts)}`), h("p", { class: "text" }, r.text)),
                button("Delete", async () => { if (await confirmBox("Delete this review?", `The review by ${r.name} is removed from the site for good.`, "Delete") && await save({ ["reviews/" + r.id]: null }, `Deleted the review by ${r.name}`, "Deleted")) again(); }, "danger"))))];
    }

    /* ---------- Security ---------- */
    async function security() {
        const [reports, audit, blocked] = await Promise.all([logs("reports"), logs("audit"), get("blocked")]);
        const name = h("input", { id: "block", maxLength: 32, placeholder: "discord.username", autocapitalize: "none", spellcheck: false });
        return [
            panel("Reports from the site", h("p", { class: "muted" }, "Scanners looking for WordPress and similar pages, failed sign-ins and bots on the form. The site runs on GitHub Pages, so visitors' IP addresses aren't available here."),
                reports.length ? table(["When", "What", "Page", "Detail"], reports.slice(0, 50).map(r => [when(r.t), KINDS[r.k] || r.k, r.p, r.d || ""])) : empty("Nothing reported", "That's good news."),
                reports.length > 0 && h("div", { class: "row" }, button("Clear reports", async () => { if (await confirmBox("Clear all reports?", "The list of security reports is emptied for good. The change log below stays.", "Clear") && await save({ "security/reports": null }, "Cleared the security reports", "Cleared")) again(); }))),
            panel("Blocked from applying", h("form", { class: "row", onsubmit: async e => {
                e.preventDefault(); const n = name.value.trim().replace(/^@/, "").toLowerCase();
                if (!/^[a-z0-9._]{2,32}$/.test(n)) return toast("Enter a Discord username, like vitea.dev.", true);
                if (await save({ ["blocked/" + n.replaceAll(".", ",")]: { t: NOW, why: "Added by hand" } }, `Blocked ${n}`, "Blocked")) again();
            } }, h("label", { htmlFor: "block", class: "sr" }, "Discord username"), name, h("button", { class: "btn" }, "Block")),
                blocked ? h("ul", { class: "plain" }, Object.entries(blocked).map(([k, b]) => { const n = k.replaceAll(",", "."); return h("li", {}, h("span", {}, n), h("span", { class: "muted" }, `${b.why || ""} ${when(b.t)}`), button("Unblock", async () => { if (await save({ ["blocked/" + k]: null }, `Unblocked ${n}`, "Unblocked")) again(); })); })) : h("p", { class: "muted" }, "Nobody is blocked.")),
            panel("Change log", h("p", { class: "muted" }, "Everything admins change in this panel. Entries can't be edited or deleted from here."),
                audit.length ? table(["When", "Who", "Change"], audit.slice(0, 100).map(a => [when(a.t), a.who, a.what])) : empty("No changes yet", "The first change you make is listed here.")),
            panel("Who has access", h("p", {}, "Only accounts listed under ", h("code", {}, "admins"), " in the Firebase database can open this panel. To add or remove someone, edit that list in the Firebase console: it can't be changed from here, so a stolen session can't create new admins."))];
    }

    /* ---------- Start ---------- */
    if (demo) { session = { uid: "sample", email: "you@example.com" }; shell(); }
    else if (!CFG.apiKey) setupScreen();
    else if (session) enter().catch(() => signOut("Sign in again."));
    else loginScreen();
})();
