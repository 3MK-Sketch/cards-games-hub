window.Mafia = (() => {
  let draft = "",
    shown = false,
    key = "",
    focus = false,
    last = "",
    muted = false;
  const roles = ["Doctor", "Detective", "Mafia", "Civilian"],
    ar = ["الطبيب", "المحقق", "المافيا", "المواطن"];
  const face = (i) => {
    const [x, y] = [
      [293, 236],
      [638, 126],
      [1043, 124],
      [1364, 240],
      [1419, 555],
      [1085, 641],
      [578, 644],
      [252, 550],
    ][i % 8];
    return (
      '<i class="mfFace" style="background-position:' +
      ((x - 70) / 1532) * 100 +
      "% " +
      ((y - 70) / 801) * 100 +
      "%;transform:scaleX(" +
      (i >= 8 ? -1 : 1) +
      ')"></i>'
    );
  };
  function lobby(r, f, e, l) {
    const t = (a, b) => (l === "ar" ? b : a),
      h = r.hostId === r.youId,
      n = r.players.length,
      o = r.options,
      k = +o.count || Math.floor((n - 1) / 3);
    const field = (id, a, b, values) =>
      "<label>" +
      t(a, b) +
      "<select " +
      (h ? "" : "disabled") +
      ' data-opt="' +
      id +
      '">' +
      values
        .map(
          (v, i) =>
            '<option value="' +
            v +
            '" ' +
            (o[id] === v ? "selected" : "") +
            ">" +
            (typeof v === "boolean"
              ? v
                ? t("On", "نعم")
                : t("Off", "لا")
              : id === "self"
                ? [
                    t("Never", "أبداً"),
                    t("Once", "مرة"),
                    t("Unlimited", "دائماً"),
                  ][i]
                : v || t("Auto", "تلقائي")) +
            "</option>",
        )
        .join("") +
      "</select></label>";
    return `<div class="mf"><header class="lobby-header"><div><h2>${e(r.name)}</h2>MAFIA · ${r.isPublic ? t("Public", "عامة") : t("Private", "خاصة")} · ${n}/${r.maxPlayers}</div><div class="room-code-box"><strong>${e(r.code)}</strong><button id="lobbyCopyCodeBtn">${t("Copy code", "نسخ الرمز")}</button></div></header>
<div class="lobby-grid"><section class="surface"><h2>${t("Players", "اللاعبون")}</h2><div class="mfSeats">${Array.from(
      { length: r.maxPlayers },
      (_, i) => {
        const p = r.players[i];
        return p
          ? `<div>${portrait(p.avatarEmoji)}<b>${e(p.name)} ${p.isHost ? "♛" : ""}${p.id === r.youId ? t(" · You", " · أنت") : ""}</b><span style="color:${p.connected === false ? "gray" : "#54dda2"}">●</span>${h && !p.isHost ? '<button data-kick-id="' + p.id + '">×</button>' : ""}</div>`
          : '<div class="vac">＋ ' + t("Open seat", "مقعد متاح") + "</div>";
      },
    ).join("")}</div>
<p>${n < 5 ? t("Minimum 5 players", "الحد الأدنى ٥ لاعبين") : k > Math.floor((n - 1) / 3) ? t("Reduce Mafia count", "قلل عدد المافيا") : t(k + " Mafia · 1 Doctor · 1 Detective · " + (n - k - 2) + " Civilians", k + " مافيا · طبيب · محقق · " + (n - k - 2) + " مواطن")}</p>
<details><summary>${t("How to play", "طريقة اللعب")}</summary>${t("At night the Mafia choose one victim by plurality. A tie means no attack. The Doctor protects one person, never the same twice in a row. The Detective checks one suspect. Discuss by day and vote. Ties go to a runoff, then nobody leaves if tied again. Town wins by finding every Mafia member. Mafia win when they equal or outnumber the town.", "ليلاً تختار المافيا ضحية بالأكثرية ولا هجوم عند التعادل. يحمي الطبيب شخصاً ولا يكرره ليلتين متتاليتين. يفحص المحقق مشتبهاً به. ناقش وصوّت نهاراً. يُعاد التصويت عند التعادل ثم لا يُقصى أحد إذا تكرر. تفوز المدينة بإقصاء المافيا وتفوز المافيا عندما يساوي عددها بقية اللاعبين أو يتجاوزه.")}</details></section>
<aside class="lobby-controls"><section class="surface"><h3>${h ? t("Host controls", "تحكم المضيف") : t("Settings", "الإعدادات")}</h3>
${field("discussion", "Discussion · s", "النقاش · ث", [30, 60, 90, 120, 180, 300]) + field("vote", "Voting · s", "التصويت · ث", [15, 30, 45, 60, 90]) + field("night", "Night · s", "الليل · ث", [15, 30, 45, 60])}
<details><summary>${t("More settings", "إعدادات إضافية")}</summary>
${field("count", "Mafia", "المافيا", [0, 1, 2, 3]) + field("self", "Self protection", "حماية النفس", [0, 1, 2]) + field("reveal", "Reveal on death", "كشف الدور", [true, false]) + field("skip", "Skip vote", "تخطي التصويت", [true, false]) + field("anonymous", "Secret votes", "تصويت سري", [true, false]) + field("ghost", "Ghost chat", "دردشة الموتى", [true, false])}</details>
${h ? '<button class="gold" data-mf="start" ' + (n < 5 || k > Math.floor((n - 1) / 3) ? "disabled" : "") + ">" + t("Start game", "ابدأ اللعب") + "</button>" : ""}
<button id="lobbyLeaveBtn">${t("Leave room", "مغادرة الغرفة")}</button></section><section class="surface"><h3>${t("Your friends", "أصدقاؤك")}</h3>${f}</section></aside></div></div>`;
  }
  function table(r, e, l) {
    const g = r.game,
      u = r.youId,
      p = g.phase,
      t = (a, b) => (l === "ar" ? b : a),
      ids = Object.keys(g.names),
      dead = g.dead.includes(u),
      night = p === "night",
      end = !!g.winner,
      vote = ["vote", "runoff"].includes(p);
    if (key !== g.started + u) {
      shown = false;
      draft = "";
      key = g.started + u;
    }
    const name = (id) => e(g.names[id] || ""),
      role = (x) =>
        l === "ar"
          ? ar[roles.indexOf(x)] ||
            { Town: "المدينة", Innocent: "بريء" }[x] ||
            ""
          : x;
    const label = {
      reveal: t("Check your card", "اكشف بطاقتك"),
      night: t("Night", "الليل"),
      discussion: t("Discussion", "النقاش"),
      vote: t("Vote", "التصويت"),
      runoff: t("Runoff", "إعادة التصويت"),
      ended: role(g.winner) + t(" wins", " فازت"),
    };
    const chat =
      !end &&
      (dead
        ? r.options.ghost
        : p === "discussion" || (night && g.role === "Mafia"));
    const btn = (a, s, v = "") =>
      '<button data-mf="' + a + '" data-v="' + v + '">' + s + "</button>";
    return `<div class="mf"><div class="mfBar"><h2>MAFIA · ${ids.length - g.dead.length}/${ids.length}</h2>${btn("card", t("My role", "دوري"))}${btn("mute", muted ? "♪ ×" : "♪")}${r.hostId === u ? btn("reset", t("Return to lobby", "العودة للغرفة")) : ""}${btn("leave", t("Leave", "مغادرة"))}</div>
<div class="mfTable ${night ? "dark" : ""} ${end ? g.winner : ""}"><div class="mfClock"><small>${t("Round", "الجولة")} ${g.day}</small><h2>${label[p]}</h2><strong id="mfTime"></strong><p>${dead ? t("Spectating", "مشاهد") : p === "discussion" ? t("Tap to accuse", "اضغط للاتهام") : vote || (night && g.role !== "Civilian") ? t("Select a player", "اختر لاعباً") : ""}</p></div>
${ids
  .map((id, i) => {
    const a = (i * 2 * Math.PI) / ids.length,
      out = g.dead.includes(id),
      can =
        !dead &&
        !out &&
        (p === "vote" ||
          (p === "runoff" && g.ties.includes(id)) ||
          (night &&
            (g.role === "Doctor" ||
              (g.role === "Detective" && id !== u) ||
              (g.role === "Mafia" && g.cards?.[id] !== "Mafia"))));
    return `<button style="left:${50 + 41 * Math.sin(a)}%;top:${51 + 38 * Math.cos(a)}%" class="mfSeat ${out ? "out" : ""} ${g.choice === id ? "chosen" : ""}" ${p === "discussion" && !dead && !out && id !== u ? 'data-mf="accuse" data-v="' + e(t("I suspect ", "أشك في ") + g.names[id]) + '"' : can ? 'data-mf="choose" data-v="' + id + '"' : "disabled"}>${portrait(r.players.find(x=>x.id===id)?.avatarEmoji)}<b>${name(id)}${id === u ? t(" · You", " · أنت") : ""}</b>${out ? "✝ " : ""}${role(g.cards?.[id]) || ""}</button>`;
  })
  .join("")}</div>
<div class="mfBar">${g.choice ? t("Selected", "الاختيار") + " · " + (name(g.choice) || "✓") : ""}${!dead && p === "discussion" ? btn("choose", t("Ready to vote", "جاهز للتصويت"), "ready") : !dead && p === "vote" && r.options.skip ? btn("choose", t("Skip", "تخطي"), "skip") : ""}</div>
<div class="mfSeats"><section class="surface"><h3>${t("Round record", "سجل الجولة")}</h3>
${end ? Math.floor((Date.parse(g.finished) - Date.parse(g.started)) / 1000) + " s" : ""}
${g.log
  .slice()
  .reverse()
  .map(
    ([d, ph, id, ballots]) =>
      "<p>" +
      d +
      " · " +
      label[ph] +
      " · " +
      (id
        ? name(id) + t(" eliminated", " خرج")
        : ph === "vote" && p === "runoff"
          ? label.runoff
          : t("No elimination", "لم يخرج أحد")) +
      "</p>" +
      Object.entries(ballots || {})
        .map(([x, y]) => name(x) + " → " + (name(y) || "—"))
        .join(" · "),
  )
  .join("")}
${(g.notes || []).map(([x, d, y, z]) => "<p>" + d + " · " + name(x) + " → " + name(y) + " · " + role(z) + "</p>").join("")}</section>
<section class="surface"><h3>${dead ? t("Ghost chat", "دردشة الموتى") : night && g.role === "Mafia" ? t("Mafia chat", "دردشة المافيا") : t("Chat", "المحادثة")}</h3><div id="mfMsgs">${(g.messages || []).map(([c, id, v]) => "<div>" + (c === "gang" ? "🔒 " : c === "ghost" ? "✝ " : "") + "<b>" + name(id) + "</b> " + e(v) + "</div>").join("")}</div>
${chat ? "<div>" + ["👍", "👎", "🤔"].map((x) => btn("chat", x, x)).join("") + '</div><form id="mfChat"><input class="input" maxlength="240" required value="' + e(draft) + '"><button>' + t("Send", "إرسال") + "</button></form>" : ""}</section></div>
<div id="mfCard" ${shown ? "" : "hidden"}><button data-mf="card"><b>${role(g.role)} · ×</b><div style="background-position:${(roles.indexOf(g.role) * 100) / 3}% center"></div></button></div></div>`;
  }
  let timer;
  function bind(r, s, toast, leave) {
    const root = document.querySelector(".mf"),
      g = r.game;
    clearTimeout(timer);
    if (!root) return;
    const send = async (action, value) => {
      const z = await s.request("mafia", { action, value, rev: g?.rev });
      if (!z?.ok && action !== "tick") toast(z?.error || "Retry", "error");
    };
    root
      .querySelectorAll("[data-opt]")
      .forEach(
        (x) =>
          (x.onchange = () =>
            send(
              "settings",
              JSON.stringify({ [x.dataset.opt]: JSON.parse(x.value) }),
            )),
      );
    root.querySelectorAll("[data-mf]").forEach(
      (x) =>
        (x.onclick = () => {
          const a = x.dataset.mf;
          if (a === "card") {
            shown = !shown;
            document.querySelector("#mfCard").hidden = !shown;
          } else if (a === "mute") {
            muted = !muted;
            x.textContent = muted ? "♪ ×" : "♪";
          } else if (a === "accuse") {
            if (confirm(x.dataset.v + "?")) send("chat", x.dataset.v);
          } else if (a === "reset") {
            if (g.winner || confirm(x.textContent + "?"))
              s.request("game:return_lobby");
          } else if (a === "leave") {
            if (confirm(x.textContent + "?")) leave();
          } else if (
            a !== "choose" ||
            x.dataset.v === "ready" ||
            confirm(x.textContent + "?")
          )
            send(a, x.dataset.v);
        }),
    );
    if (!g || !root.querySelector("#mfMsgs")) return;
    const form = root.querySelector("form"),
      msgs = root.querySelector("#mfMsgs");
    if(!msgs._loaded || msgs.scrollTop + msgs.clientHeight >= msgs.scrollHeight - 65) msgs.scrollTop = msgs.scrollHeight;
    msgs._loaded=true;
    if (form) {
      let input = form.querySelector("input");
      input.oninput = () => (draft = input.value);
      input.onfocus = () => (focus = true);
      input.onblur = () => (focus = false);
      if (focus) input.focus();
      form.onsubmit = (ev) => {
        ev.preventDefault();
        let v = input.value;
        draft = input.value = "";
        send("chat", v);
      };
    }
    if (last !== g.rev) {
      last = g.rev;
      shown = false;
      root.querySelector("#mfCard").hidden = true;
      if (!muted) window.HubUI?.playTone?.("clue");
    }
    if (g.winner) return;
    const el = root.querySelector("#mfTime");
    function clock() {
      if (!el.isConnected) return;
      const n = Math.ceil(
        (new Date(g.until).getTime() - Date.now() - (r.offset || 0)) / 1000,
      );
      el.textContent = Math.max(0, n);
      if (n <= 0) send("tick");
      timer=setTimeout(clock, n <= 0 ? 3000 : 500);
    }
    clock();
  }
  return { bind, lobby, table };
})();
