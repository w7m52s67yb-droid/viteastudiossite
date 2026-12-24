/* Sample data for /admin/?demo. Lives in memory only and never touches the database. */
window.VS_DEMO = () => {
    const now = Date.now(), H = 36e5, D = 864e5;
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * rnd() * a.length)];
    const db = {
        applications: {
            "developer_sample,dev": { t: now - 2 * H, role: "developer", discord: "sample.dev", roblox: "SampleBuilder", zone: "Europe/Bucharest", hours: 15, skill: "Scripting", work: "https://example.com/portfolio", about: "Sample answer. I've scripted two simulators and a round system with saving, trading and a shop.", why: "Sample answer. I like how fast your updates come out and I want to work with a team.", age: true, status: "new" },
            creator_samplevideos: { t: now - 9 * H, role: "creator", discord: "samplevideos", roblox: "SampleVideos", zone: "Europe/London", hours: 6, platform: "youtube", channel: "https://www.youtube.com/@example", followers: 1840, about: "Sample answer. I post Roblox shorts three times a week.", why: "Sample answer. Snipe for Baddies would make really good shorts.", age: true, status: "review", note: "Sample note: check the last five videos." },
            staff_samplehelper: { t: now - 30 * H, role: "staff", discord: "samplehelper", roblox: "SampleHelper", zone: "America/New_York", hours: 10, about: "Sample answer. Moderator in two servers with around 3,000 members.", why: "Sample answer. I'm in your Discord every day anyway and like helping people.", age: true, status: "new" }
        },
        site: { settings: { applications: true, traffic: true }, events: { a: { title: "Sample event: launch party", text: "Sample text.", starts: now + 2 * D, ends: now + 2 * D + 3 * H, link: "https://discord.gg/pdv", visible: true } } },
        reviews: { a: { name: "Sample player", stars: 5, text: "Sample review.", date: "Dec 20, 2026", ts: now - 4 * D } },
        blocked: { "sample,spammer": { t: now - 3 * D, why: "Added by hand" } },
        security: {
            reports: { a: { t: now - 5 * H, k: "probe", p: "/wp-login.php", d: "Asked for a page scanners look for" }, b: { t: now - 26 * H, k: "login", p: "/admin/", d: "Wrong email or password" } },
            audit: { a: { t: now - 3 * H, uid: "sample", who: "you@example.com", what: "Set samplevideos (Content Creator) to In review" } }
        },
        traffic: {}
    };
    for (let i = 0; i < 90; i++) {
        const day = db.traffic[new Date(now - i * D).toISOString().slice(0, 10)] = {};
        for (let n = 0, c = 18 + Math.round(rnd() * 40); n < c; n++) day[n] = { t: now - i * D, p: pick(["/", "/careers", "/events", "/reviews", "/story"]), r: pick(["direct", "discord.com", "roblox.com", "youtube.com", "google.com"]), d: pick(["mobile", "desktop", "tablet"]), z: pick(["Europe/Bucharest", "Europe/London", "America/New_York", "Asia/Manila"]), n: rnd() > .45 };
    }
    const at = p => p.split("/").filter(Boolean).reduce((o, k) => o?.[k], db);
    const set = (p, v) => {
        const k = p.split("/").filter(Boolean), last = k.pop(), o = k.reduce((x, n) => x[n] ??= {}, db);
        if (v === null) delete o[last]; else o[last] = v;
        if (v === null && !Object.keys(o).length && k.length) set(k.join("/"), null);
    };
    const real = v => v && typeof v === "object" ? (v[".sv"] ? Date.now() : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, real(x)]))) : v;
    return async (method, path, body) => { if (method === "PATCH") { Object.entries(body).forEach(([k, v]) => set(path + "/" + k, real(v))); return body; } return structuredClone(at(path)) ?? null; };
};
