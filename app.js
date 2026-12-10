/* =========================================================
   app.js — Settings and startup.
   ========================================================= */
TABS.review = "path"; TABS.rate = "library";

VIEWS.settings = {
  title: () => "Settings",
  html() {
    const s = App.state;
    let tok = ""; try { tok = localStorage.getItem("ms.token") || ""; } catch (e) {}
    const sw = Object.entries(THEMES).map(([k, t]) => `<button class="swatch ${s.theme === k ? "on" : ""}" data-act="theme" data-k="${k}" style="background:${t.swatch}"><span>${t.label}</span></button>`).join("");
    return `
      <div class="card"><b>Look</b>
        ${window.Kit ? `<p class="hint">Change looks from the gear up top: Campfire, Light, Sepia, or Chameleon.</p>` : `<div class="swatches">${sw}</div>`}
        <label class="check"><input type="checkbox" data-change="ambientToggle" ${s.ambient ? "checked" : ""}> Floating embers</label></div>
      <div class="card"><b>Sound</b>
        <label class="check"><input type="checkbox" data-change="soundToggle" ${s.sound.on ? "checked" : ""}> Sound effects</label>
        <div class="stepRow"><span>Volume</span><input type="range" min="0" max="1" step="0.05" value="${s.sound.vol}" data-input="soundVol" aria-label="Volume"></div>
        <button class="btn small" data-act="soundTest">${icon("speaker", 16)} Test</button></div>
      ${window.MS_PUBLIC ? `<div class="card"><b>This is the open version</b><p class="hint">Everything you add, from songs and notes to progress and recordings, saves in this browser only. Nothing is sent anywhere. Add it to your Home Screen to keep it like an app.</p></div>` : `${!tok && Unlock.blob ? unlockCardHTML() : ""}
      <div class="card"><b>Private library sync</b>
        <p class="hint">Your songs, PDFs and progress save to your private GitHub repo so every device matches. The token stays on this device.</p>
        <div class="row2"><label class="field">GitHub user<input id="sOwner" value="${esc(s.sync.owner)}"></label><label class="field">Private repo<input id="sRepo" value="${esc(s.sync.repo)}"></label></div>
        <label class="field">Token<input id="sToken" type="password" value="${esc(tok)}" placeholder="github_pat_…" autocomplete="off"></label>
        <div class="row wrap"><button class="btn on" data-act="saveSync">${icon("refresh", 16)} Save & sync now</button><button class="btn ghost small" data-act="syncInfo" aria-label="Sync status">${s.sync.lastSync ? "Last sync " + new Date(s.sync.lastSync).toLocaleString() : "Never synced"}</button></div>
        ${tok ? `<button class="btn ghost small" data-act="famShare">${icon("lock", 14)} ${Unlock.blob ? "Change the family password" : "Set a family password for new devices"}</button>` : ""}</div>`}
      ${profilesSettingsHTML()}
      ${window.MS_PUBLIC ? "" : spotSettingsHTML()}
      ${window.MS_PUBLIC ? "" : `<div class="card"><b>Takes</b><label class="check"><input type="checkbox" data-change="takesBackup" ${s.takesBackup !== false ? "checked" : ""}> Back up recorded takes to my private repo</label>
        <p class="hint">Takes always stay on the device that recorded them. With backup on, your other devices can play them too.</p></div>`}
      <div class="card"><b>Offline</b><p class="hint" id="offInfo">Checking…</p></div>
      <p class="hint center">Music Space · built for campfires</p>`;
  },
  mount(ctx) {
    (async () => {
      let msg = navigator.serviceWorker && navigator.serviceWorker.controller ? "Saved for offline use." : "Offline copy not ready yet. Reopen the app once.";
      try { if (navigator.storage && navigator.storage.persisted) msg += (await navigator.storage.persisted()) ? " Storage is protected." : " Open it from your Home Screen to keep storage safe."; } catch (e) {}
      const mine = Object.values(App.state.userSongs).filter(x => !x.deleted);
      const withPdf = mine.filter(x => x.file);
      let here = 0, backed = withPdf.filter(x => x.uploaded).length;
      for (const x of withPdf) { try { if (await IDB.get(x.file)) here++; } catch (e) {} }
      msg += ` On this device: all ${mine.length + BUILTIN_SONGS.length} songs, and ${here} of ${withPdf.length} original PDFs.`;
      if (withPdf.length && backed < withPdf.length) msg += ` ${withPdf.length - backed} PDF${withPdf.length - backed > 1 ? "s" : ""} still need to back up. Sync on the device you added them from.`;
      const el = $("#offInfo", ctx.root); if (el) el.textContent = msg;
    })();
  },
};
ACT.theme = (el, ctx) => { App.state.theme = el.dataset.k; App.state.chamLock = null; applyTheme(); App.save(true); renderCtx(ctx); };
ACT.chamTone = (el, ctx) => { const s = App.state; s.chamTone = { auto: "light", light: "dark", dark: "auto" }[s.chamTone]; paintChameleon(makeChameleon()); if (s.chamLock) lockChameleon(); App.save(true); renderCtx(ctx); };
ACT.chamLock = (el, ctx) => { if (App.state.chamLock) App.state.chamLock = null; else lockChameleon(); App.save(true); renderCtx(ctx); };
ACT.chamRoll = () => paintChameleon(makeChameleon());
ACT.ambientToggle = el => { App.state.ambient = el.checked; Ambient.set(el.checked); App.save(true); };
ACT.soundToggle = el => { App.state.sound.on = el.checked; AudioKit.setSound(el.checked, App.state.sound.vol); App.save(true); };
ACT.soundVol = el => { App.state.sound.vol = +el.value; AudioKit.setSound(App.state.sound.on, +el.value); App.save(true); };
ACT.soundTest = () => AudioKit.sfx.done();
ACT.takesBackup = el => { App.state.takesBackup = el.checked; App.save(true); };
ACT.saveSync = async (el, ctx) => {
  const s = App.state;
  s.sync.owner = $("#sOwner", ctx.root).value.trim(); s.sync.repo = $("#sRepo", ctx.root).value.trim();
  try { localStorage.setItem("ms.token", $("#sToken", ctx.root).value.trim()); } catch (e) {}
  App.save(true); await Sync.run(false); renderCtx(ctx);
};

/* first tap anywhere unlocks audio on iPhone */
document.addEventListener("pointerdown", () => { try { AudioKit.ctx(); } catch (e) {} }, { once: true });

/* a new version waits quietly until you tap Refresh, so a page never runs half old, half new code */
function showUpdateToast(worker) {
  if ($("#updateToast")) return;
  const t = document.createElement("div");
  t.id = "updateToast"; t.className = "toast update show"; t.setAttribute("role", "status");
  t.innerHTML = `<span>New version ready</span><span aria-hidden="true">·</span><button class="linkBtn" id="updateBtn">Refresh</button>`;
  document.body.appendChild(t);
  $("#updateBtn").addEventListener("click", e => {
    e.currentTarget.disabled = true; e.currentTarget.textContent = "Updating…";
    window.__msRefreshing = true;
    worker.postMessage({ type: "SKIP_WAITING" });
    setTimeout(() => { if (window.__msRefreshing) { window.__msRefreshing = false; const b = $("#updateBtn"); if (b) { b.disabled = false; b.textContent = "Refresh"; } App.toast("Couldn't update. Close the app and open it again."); } }, 6000);
  });
}
function watchForUpdates() {
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (window.__msRefreshing) location.reload(); });
  navigator.serviceWorker.register("sw.js").then(reg => {
    const check = w => { if (w && navigator.serviceWorker.controller) showUpdateToast(w); };
    check(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      if (w) w.addEventListener("statechange", () => { if (w.state === "installed") check(w); });
    });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
  }).catch(e => console.warn("Service worker didn't start", e));
}

async function boot() {
  App.load();
  const fromSpotify = /[?&](code|error)=/.test(location.search);
  applyTheme();
  $("#backBtn").innerHTML = icon("back", 26);
  $("#gear").innerHTML = icon("gear", 22);
  paintProfileBtn();
  $("#sheetClose").innerHTML = icon("close", 22);
  $$(".tab").forEach(t => { t.querySelector(".tabIcon").innerHTML = icon(t.dataset.icon, 26); });
  $("nav.tabs").addEventListener("click", e => { const t = e.target.closest(".tab"); if (t) { AudioKit.sfx.tap(); Router.go("#/" + t.dataset.tab); } });
  $("#backBtn").addEventListener("click", () => Router.back());
  $("#gear").addEventListener("click", () => { if (!window.Kit) Router.go("#/settings"); });
  $("#sheetClose").addEventListener("click", () => Sheet.close());
  $("#timerPill").addEventListener("click", e => Router.go(e.currentTarget.dataset.h));
  document.addEventListener("keydown", e => { if (e.key === "Escape") { if (!$("#modal").hidden) Modal.close(); else if (Sheet.ctx) Sheet.close(); } });
  window.addEventListener("hashchange", () => { if (Sheet.ctx) Sheet.close(); Modal.close(); if (!window.Kit) rollChameleon(); Router.render(); window.scrollTo(0, 0); });
  Router.render();
  Ambient.on = App.state.ambient; Ambient.init();
  App.setSyncStatus(GH.ready() ? "ok" : "off");
  if ("serviceWorker" in navigator) watchForUpdates();
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
  Unlock.load().then(b => { if (b && !GH.ready() && ["library", "settings"].includes(Router.cur.name)) Router.render(); });
  if (fromSpotify) Spot.finishLogin().then(() => Router.render());
  if (window.MS_PUBLIC) { /* open copy: nothing syncs, no Spotify */ }
  else if (GH.ready()) Sync.run(true).then(() => Spot.soon()); else Spot.soon();
  window.addEventListener("online", () => Sync.run(true));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") Sync.run(true); });
}
boot();

/* Shared kit (Feirzen/flag-hub): this app's gear rolls out the shared tray.
   Music Space keeps painting its own looks; the kit is just the controls.
   Keep the kit <script> tag at the bottom of index.html. */
window.KitConfig = {
  gear: "#gear",
  look: {
    labels: { dark: "Campfire" },
    get: () => ({ theme: { midnight: "dark", paper: "light", sepia: "sepia", chameleon: "chameleon" }[App.state.theme] || "dark",
      tone: App.state.chamTone === "auto" ? "any" : App.state.chamTone, locked: !!App.state.chamLock }),
    set: t => { App.state.theme = { dark: "midnight", light: "paper", sepia: "sepia", chameleon: "chameleon" }[t] || "midnight"; App.state.chamLock = null; applyTheme(); App.save(true); },
    tone: t => { const was = !!App.state.chamLock; App.state.chamTone = t === "any" ? "auto" : t; paintChameleon(makeChameleon()); if (was) lockChameleon(); App.save(true); },
    lock: on => { if (on) lockChameleon(); else App.state.chamLock = null; App.save(true); },
    reroll: () => paintChameleon(makeChameleon()),
  },
  tray: [{
    id: "sound", label: "Sound", icon: icon("speaker", 18),
    slider: { min: 0, max: 1, step: 0.05, get: () => App.state.sound.vol, set: v => { App.state.sound.vol = v; AudioKit.setSound(App.state.sound.on, v); App.save(true); } },
    toggle: { label: "Sound effects", get: () => App.state.sound.on, set: on => { App.state.sound.on = on; AudioKit.setSound(on, App.state.sound.vol); App.save(true); } },
  }],
  more: () => Router.go("#/settings"),
};
