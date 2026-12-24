/* Careers: role picker + application form. The same limits are enforced again by the database rules. */
(() => {
    const { read, add, report, ready } = window.VS;
    const form = document.getElementById("apply"), msg = document.getElementById("formMsg"), btn = document.getElementById("applyBtn");
    const f = n => form.elements[n];
    const MIN = { youtube: 500, tiktok: 1000 };
    const NAMES = { staff: "Staff", developer: "Developer", manager: "Manager", creator: "Content Creator" };
    const opened = Date.now();
    let paused = false;

    f("zone").value = Intl.DateTimeFormat().resolvedOptions().timeZone || "";

    function sync() {
        const role = f("role").value;
        form.querySelectorAll("[data-for]").forEach(box => {
            const on = box.dataset.for.split(" ").includes(role);
            box.hidden = !on;
            box.querySelectorAll("input,select").forEach(i => { i.disabled = !on; });
        });
        document.getElementById("formTitle").textContent = role ? `Apply for ${NAMES[role]}` : "Pick a role to start";
        document.getElementById("formBody").hidden = !role;
        const p = f("platform").value;
        document.getElementById("minNote").textContent = p === "tiktok" ? "TikTok: 1,000 followers or more." : "YouTube: 500 subscribers or more.";
        f("channel").placeholder = p === "tiktok" ? "https://www.tiktok.com/@you" : "https://www.youtube.com/@you";
    }
    form.addEventListener("change", sync);
    form.addEventListener("input", e => { fail(e.target, ""); if (e.target.maxLength > 0 && e.target.tagName === "TEXTAREA") counter(e.target); });
    const counter = t => { t.closest(".field").querySelector(".count").textContent = `${t.value.length} / ${t.maxLength}`; };

    function fail(input, text) {
        const field = input.closest?.(".field"); if (!field) return;
        let e = field.querySelector(".err");
        if (!e) { e = Object.assign(document.createElement("p"), { className: "err", id: "err-" + input.name }); field.append(e); }
        e.textContent = text; e.hidden = !text;
        input.toggleAttribute("aria-invalid", !!text);
        if (text) input.setAttribute("aria-describedby", e.id);
    }

    function check() {
        const role = f("role").value, bad = [];
        const v = n => f(n).value.trim();
        const need = (n, ok, text) => { fail(f(n), ok ? "" : text); if (!ok) bad.push(f(n)); };
        need("discord", /^[a-z0-9._]{2,32}$/.test(v("discord").replace(/^@/, "").toLowerCase()), "Enter your Discord username, like vitea.dev (not your display name).");
        need("roblox", /^[A-Za-z0-9_]{3,20}$/.test(v("roblox").replace(/^@/, "")), "Enter your Roblox username: 3 to 20 letters, numbers or underscores.");
        need("email", !v("email") || /^[^ @]+@[^ @]+\.[^ @]+$/.test(v("email")), "This email address doesn't look complete.");
        need("zone", v("zone"), "Enter your time zone or country.");
        need("hours", +v("hours") >= 1 && +v("hours") <= 60, "Enter a number from 1 to 60.");
        if (role === "developer") need("work", /^https:\/\/\S+\.\S+/.test(v("work")), "Paste a link that starts with https://");
        if (role === "creator") {
            const p = f("platform").value, n = +v("followers");
            need("channel", (p === "youtube" ? /^https:\/\/(www\.|m\.)?youtube\.com\/\S+$/ : /^https:\/\/(www\.)?tiktok\.com\/@\S+$/).test(v("channel")), `Paste your full ${p === "youtube" ? "YouTube" : "TikTok"} link, like ${f("channel").placeholder}`);
            need("followers", n >= MIN[p] && n <= 5e8, `You need at least ${MIN[p].toLocaleString("en-US")} ${p === "youtube" ? "subscribers on YouTube" : "followers on TikTok"} to apply.`);
        }
        need("about", v("about").length >= 30, "Write at least 30 characters.");
        need("why", v("why").length >= 30, "Write at least 30 characters.");
        need("age", f("age").checked, "You need to be 13 or older to apply.");
        bad[0]?.focus();
        return !bad.length;
    }

    form.addEventListener("submit", async e => {
        e.preventDefault();
        msg.textContent = ""; msg.className = "form-msg";
        if (paused || !f("role").value || !check()) return;
        if (f("website").value || Date.now() - opened < 4000) { // hidden field filled in, or sent faster than anyone types
            report("bot", "Application form"); msg.textContent = "That was too quick. Wait a few seconds and send it again."; msg.classList.add("is-bad"); return;
        }
        const v = n => f(n).value.trim(), role = v("role"), discord = v("discord").replace(/^@/, "").toLowerCase();
        const a = { role, discord, roblox: v("roblox").replace(/^@/, ""), zone: v("zone"), hours: +v("hours"), about: v("about"), why: v("why"), age_ok: true };
        if (v("email")) a.email = v("email");
        if (role === "developer") { a.work = v("work"); a.skill = v("skill"); }
        if (role === "creator") { a.platform = v("platform"); a.channel = v("channel"); a.followers = Math.floor(+v("followers")); }
        btn.disabled = true; btn.textContent = "Sending…";
        try {
            await add("applications", a);
            const done = document.getElementById("applyDone");
            document.getElementById("doneText").textContent = `We got your ${NAMES[role]} application. If it's a match, we'll message ${discord} on Discord.`;
            form.hidden = true; done.hidden = false; done.focus();
        } catch (err) {
            msg.classList.add("is-bad");
            msg.textContent = err.code === "23505"
                ? `You already applied for ${NAMES[role]} with this Discord name. We'll get back to you there.`
                : err.status >= 400 && err.status < 500
                    ? "This application wasn't accepted. The role may have just closed. Message us on Discord if you think that's a mistake."
                    : "Your application wasn't sent. Check your connection and press the button again; nothing you typed is lost.";
        }
        btn.disabled = false; btn.textContent = "Send application";
    });

    if (!ready) { // the database isn't connected yet, so don't let anyone fill this in for nothing
        paused = true; btn.disabled = true; btn.textContent = "Not open yet";
        document.getElementById("applySoon").hidden = false;
    }

    // which roles are open
    Promise.all([read("roles"), read("settings")]).then(([roles, settings]) => {
        if (!ready) return;
        paused = settings?.[0]?.applications === false;
        let left = 0;
        form.querySelectorAll('[name="role"]').forEach(r => {
            const closed = paused || roles?.find(x => x.role === r.value)?.open === false;
            r.disabled = closed; if (closed) r.checked = false; else left++;
            r.closest(".role").classList.toggle("is-closed", closed);
        });
        if (!left) document.getElementById("formTitle").textContent = "We're not taking applications right now";
        else sync();
    });
    const wanted = new URLSearchParams(location.search).get("role");
    if (NAMES[wanted]) form.querySelector(`[name="role"][value="${wanted}"]`).checked = true;
    sync();
})();
