/* Sample data for /admin/?demo. Lives in memory only and never touches the database. */
window.VS_DEMO = () => {
    const H = 36e5, D = 864e5, ago = ms => new Date(Date.now() - ms).toISOString();
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const db = {
        settings: [{ id: true, applications: true, traffic: true }],
        roles: ["staff", "developer", "manager", "creator"].map(role => ({ role, open: true })),
        applications: [
            { id: "1", created_at: ago(2 * H), role: "developer", discord: "sample.dev", roblox: "SampleBuilder", zone: "Europe/Bucharest", hours: 15, skill: "Scripting", work: "https://example.com/portfolio", about: "Sample answer. I've scripted two simulators and a round system with saving, trading and a shop.", why: "Sample answer. I like how fast your updates come out and I want to work with a team.", status: "new", note: "" },
            { id: "2", created_at: ago(9 * H), role: "creator", discord: "samplevideos", roblox: "SampleVideos", zone: "Europe/London", hours: 6, platform: "youtube", channel: "https://www.youtube.com/@example", followers: 1840, about: "Sample answer. I post Roblox shorts three times a week.", why: "Sample answer. Snipe for Baddies would make really good shorts.", status: "review", note: "Sample note: check the last five videos." },
            { id: "3", created_at: ago(30 * H), role: "staff", discord: "samplehelper", roblox: "SampleHelper", zone: "America/New_York", hours: 10, about: "Sample answer. Moderator in two servers with around 3,000 members.", why: "Sample answer. I'm in your Discord every day anyway and like helping people.", status: "new", note: "" }
        ],
        events: [{ id: "1", title: "Sample event: launch party", text: "Sample text.", starts: ago(-2 * D), ends: ago(-2 * D - 3 * H), link: "https://discord.gg/pdv", visible: true }],
        partners: [
            { id: "1", name: "Midnight Webs", text: "Builds and hosts this website.", url: "https://midnightwebs.com", logo: "/midnight-webs-mark.webp" },
            { id: "2", name: "AxSOC", text: "Cybersecurity.", url: "https://axsoc.onrender.com", logo: "/partners/axsoc-logo.webp" }
        ].map((p, position) => ({ ...p, position, visible: true })),
        frames: [
            { id: "snipe", name: "Snipe for Baddies", text: "Line up the shot, crack the egg and see who you get. 20 worlds, rival raids and a club that grows with you.", image: "/media/snipe.webp", video: "/media/snipe.mp4" },
            { id: "microwave", name: "Microwave an Egg", text: "The hotter it gets, the rarer the pet. Open the door too late and the whole thing blows up.", image: "/media/microwave.webp", video: "/media/microwave.mp4" },
            { id: "eggs", name: "Catch Falling Eggs", text: "Run under the rain with a basket on your head, stack a wobbling tower and hatch it all at once.", image: "/media/eggs.webp", video: "/media/eggs.mp4" },
            { id: "donations", name: "PLS DONATE V", text: "Set up a stand, ask nicely and go from broke to billionaire with robux that aren't real.", image: "/modded-donations/thumb-3.webp", place_id: "100075488693161", universe_id: "10772901269" }
        ].map((f, position) => ({ video: "", place_id: "", universe_id: "", ...f, position, visible: true })),
        reviews: [{ id: 1, name: "Sample player", stars: 5, text: "Sample review.", created_at: ago(4 * D) }],
        blocked: [{ discord: "sample.spammer", created_at: ago(3 * D), why: "Added by hand" }],
        reports: [{ id: 1, created_at: ago(5 * H), kind: "probe", path: "/wp-login.php", detail: "Asked for a page scanners look for" }, { id: 2, created_at: ago(26 * H), kind: "login", path: "/admin/", detail: "Wrong email or password" }],
        audit: [{ id: 1, created_at: ago(3 * H), who: "you@example.com", what: "Set samplevideos (creator) to review" }],
        visits: []
    };
    const views = Array.from({ length: 90 }, () => 18 + Math.round(rnd() * 40));
    const share = (total, list) => list.map(([name, part]) => [name, Math.round(total * part)]);
    const traffic = n => {
        const days = views.slice(-n).map((v, i) => ({ id: ago((n - 1 - i) * D).slice(0, 10), views: v, visits: Math.round(v * .55) }));
        const all = days.reduce((s, d) => s + d.views, 0), visits = days.reduce((s, d) => s + d.visits, 0);
        return { days, tops: { pages: share(all, [["/", .55], ["/careers", .22], ["/events", .12], ["/reviews", .07], ["/story", .04]]), sources: share(visits, [["direct", .4], ["discord.com", .3], ["roblox.com", .18], ["youtube.com", .12]]), devices: share(visits, [["mobile", .66], ["desktop", .28], ["tablet", .06]]), zones: share(visits, [["Europe/Bucharest", .5], ["Europe/London", .26], ["America/New_York", .24]]) } };
    };
    return async (method, table, query, body) => {
        const q = new URLSearchParams(query);
        if (table === "rpc/traffic") return traffic(+q.get("days"));
        const tests = [...q].filter(([k]) => !["select", "order", "limit", "on_conflict"].includes(k)).map(([k, v]) => r => v.startsWith("eq.") ? String(r[k]) === v.slice(3) : true);
        const hit = db[table].filter(r => tests.every(t => t(r)));
        if (method === "GET") { const [col, dir] = (q.get("order") || "").split("."); return structuredClone(col ? hit.sort((a, b) => (a[col] > b[col] ? 1 : -1) * (dir ? -1 : 1)) : hit); }
        if (method === "PATCH") hit.forEach(r => Object.assign(r, body));
        if (method === "DELETE") db[table] = db[table].filter(r => !hit.includes(r));
        if (method === "POST") {
            const rows = [body].flat();
            db[table] = [...db[table].filter(r => !rows.some(n => n.id && n.id === r.id)), ...rows.map(r => ({ id: crypto.randomUUID(), created_at: ago(0), visible: true, ...r }))];
            return rows;
        }
        return hit;
    };
};
