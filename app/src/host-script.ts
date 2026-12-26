// The host script injected into the served sheet (see docs/adr/0001 and 0003).
// It reads the link from the URL fragment, so the token never reaches the
// server in a URL, and sends it to the API in a request header.
//
// #join=<token>: checks the link, offers a character made earlier on this device, or to build one, import
//   a sheet file or copy a character of their own if signed in, creates it, shows its Edit link, switches the fragment to #edit=<token> and (unless
//   imported) starts the character builder.
// #edit=<token>: loads the character into the sheet (TSSheet.apply, which does
//   not fire onChange) and autosaves about 800 ms after each change. Each save
//   states the revision it is based on; on a 409 a conflict banner offers Reload
//   (fetch the latest) or Overwrite (resend marked as an overwrite), and autosave
//   stays paused with local edits kept until one is chosen.
// A link the server refuses, or one damaged on the way, gets a dialog that says what to do (linkProblem).
// #gm=<token>: shows the GM dashboard (the Join link, the Roster, Scenarios), and opens
//   any character of the Campaign into the sheet, saved through the same
//   autosave to the GM endpoint. See the "GM dashboard" section at the end.
//
// #adventure=<token>&character=<id>, or #id=<adventure>&character=<id> signed in: one of a solo adventure's crew,
//   saved and rolled as with an Edit link, with a way back to the journal instead of a link to keep (ADR 0006).
// #mine=<id>: a character on the signed-in person's shelf, outside any Campaign (ADR 0010). With &build the builder starts.
// #campaign=<id>: the same dashboard for someone signed in, whose cookie stands in for the GM token. With
//   &character=<id> it starts at that character, as the start page's list of characters does.
// #signin=<token>, or nothing: the start page, see account-script.ts.
//
// Edit and GM links also get a Roll log button; in Play mode each attribute and skill is a roll target
//   (see "Dice roller"); the Worker rolls and the roller never changes the sheet.
//
// With a link, the host also stops the sheet writing to this browser (TSSheet.localSave = false)
// and removes the standalone sheet's saved copy, so no sheet is kept in localStorage. Edit links are (recent-script.ts).
//
// This is thin page code: the Worker tests cover the API; tests/e2e drives this script in a real browser.
// Written with plain string concatenation because it lives in a template literal.
import { ARMED_AT, MAX_METER } from "./proxie";
import { ACCOUNT_SCRIPT, START_SCRIPT } from "./account-script";
import { RECENT_SCRIPT } from "./recent-script";
import { CONDITIONS, DIE_SIZES, MAX_FIREWALL, MAX_HELPERS, MAX_STEPS, MAX_STYLE_SPEND, NPC_REROLL } from "./roll";

export const HOST_SCRIPT = `<script>
(function () {
  var SAVE_DELAY_MS = 800;
  var link = null;
  // The fragment without what chat apps and email add around a pasted link, such as a full stop, a bracket or %20.
  function readHash() {
    try { return decodeURIComponent(location.hash).replace(/[^A-Za-z0-9_-]+$/, ""); } catch (e) { return location.hash; }
  }
  function readLink() {
    var m = /^#(gm|join|edit)=([A-Za-z0-9_-]+)$/.exec(readHash());
    if (m) return { kind: m[1], token: m[2] };
    m = /^#campaign=([A-Za-z0-9-]+)(?:&character=([A-Za-z0-9-]+))?$/.exec(readHash());
    if (m) return Object.assign({ kind: "gm", token: null, campaign: m[1] }, m[2] ? { open: m[2] } : {});
    m = /^#mine=([A-Za-z0-9-]+)(&build)?$/.exec(readHash());
    if (m) return Object.assign({ kind: "edit", token: null, character: m[1], mine: true }, m[2] ? { build: true } : {});
    // A character of a solo adventure, opened from its journal (ADR 0006): by the adventure's link, or signed in.
    m = /^#(adventure|id)=([A-Za-z0-9_-]+)&character=([A-Za-z0-9-]+)(&advance)?$/.exec(readHash());
    return m ? { kind: "edit", token: m[1] === "id" ? null : m[2], campaign: m[2], character: m[3], journal: "/solo#" + m[1] + "=" + m[2], advance: !!m[4] } : null; // advance: straight to spending AP, from a debrief
  }
  // How the Worker knows this page: its link, or the Campaign it opened while signed in.
  function linkHeaders() {
    if (!link) return {};
    if (link.mine) return { "x-character": link.character }; // the cookie says whose
    return Object.assign(link.token ? { "x-link-token": link.token } : { "x-campaign": link.campaign }, link.character ? { "x-character": link.character } : {});
  }
  // A link that has lost its token or has something odd inside it: say so, rather than treat it as no link.
  function damagedKind() {
    var m = /^#(gm|join|edit)(=|$)/.exec(readHash());
    return m && !readLink() ? m[1] : null;
  }
  link = readLink();
${RECENT_SCRIPT}${ACCOUNT_SCRIPT}${START_SCRIPT}  // Pasting a link into a tab already on this page only changes the fragment, so the page does not
  // reload and this script would keep the old link: reload when the link in the address changes.
  window.addEventListener("hashchange", function () {
    var next = readLink();
    if (JSON.stringify(next) !== JSON.stringify(link) || readSignIn() || damagedKind()) location.reload();
  });

  var status = document.createElement("button");
  status.id = "ts-host-status";
  status.type = "button";
  status.setAttribute("role", "status");
  // The bar along the bottom holds every button the host adds: what to open on the left, the mode and status on the right.
  var bar = document.createElement("div");
  bar.id = "ts-bar";
  var barLeft = document.createElement("div"), barRight = document.createElement("div");
  bar.append(barLeft, barRight);
  function barButton(id, text, onClick) {
    var b = document.createElement("button");
    b.type = "button"; b.id = id; b.textContent = text;
    b.addEventListener("click", onClick);
    barLeft.appendChild(b);
    return b;
  }
  var noPrint = document.createElement("style");
  noPrint.textContent = "@media print{#ts-bar,#ts-host-status,#ts-mode,#ts-party-btn,#ts-party-dialog,#ts-host-dialog,#ts-pick,#ts-host-conflict,#ts-host-problem{display:none!important}}" +
    "@media screen{body{padding-bottom:calc(var(--ts-bar,44px) + 8px)}#bld{height:auto;bottom:var(--ts-bar,44px)}}" +
    "#ts-bar{position:fixed;left:0;right:0;bottom:0;z-index:30;display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;padding:6px 8px;pointer-events:none}" +
    "#ts-bar>div{display:flex;flex-wrap:wrap;gap:6px;align-items:center}#ts-bar>div:last-child{margin-left:auto;justify-content:flex-end}" +
    "#ts-bar button{pointer-events:auto;min-height:32px;border:0;border-radius:0;padding:4px 10px;font:600 12px Orbitron,sans-serif;background:#111;color:#fff;cursor:pointer}#ts-bar button:focus-visible{outline:3px solid #00aeef;outline-offset:1px}" +
    "#ts-mode{display:flex}#ts-bar #ts-mode [aria-pressed=true]{background:#fff;color:#111;box-shadow:inset 0 0 0 2px #111}" +
    "#ts-host-conflict,#ts-host-problem{position:fixed;left:8px;right:8px;bottom:calc(var(--ts-bar,44px) + 8px);z-index:40;max-width:40rem;margin:0 auto;font:14px/1.5 Orbitron,sans-serif;background:#fff;color:#111;border:2px solid #a00;padding:12px 16px}#ts-host-conflict p,#ts-host-problem p{margin:0 0 8px}" +
    "#ts-host-dialog,#ts-party-dialog,#ts-pick,#ts-roll-log{box-sizing:border-box;max-width:min(34rem,calc(100vw - 16px));max-height:calc(100dvh - 16px);overflow:auto;font:14px/1.5 Orbitron,sans-serif;color:#111;border:2px solid #111;padding:16px}" +
    "#ts-host-dialog input{width:100%;box-sizing:border-box;min-height:40px;padding:4px 8px;border:1px solid #111;font:13px monospace;margin:4px 0 8px}#ts-host-dialog h2,#ts-party-dialog h2,#ts-pick h2,#ts-roll-log h2{margin-top:0;white-space:normal}" +
    "#ts-host-dialog button,#ts-party-dialog button,#ts-pick button,#ts-roll-log button,#ts-host-conflict button,#ts-host-problem button{min-height:40px;margin:0 8px 8px 0;padding:4px 14px;border:1px solid #111;border-radius:0;background:#fff;color:#111;font:600 13px Orbitron,sans-serif;cursor:pointer}" +
    "#ts-host-dialog button.ts-main{background:#111;color:#fff}#ts-host-dialog #ts-save{margin-top:20px}#ts-roll-log-body{margin-bottom:12px}#ts-host-dialog :focus-visible,#ts-party-dialog :focus-visible,#ts-pick :focus-visible,#ts-roll-log :focus-visible{outline:3px solid #00aeef;outline-offset:1px}#ts-host-dialog button:disabled{opacity:.4}" +
    "html.ts-starting #ts-bar{display:none}@media(max-width:760px){#ts-bar{background:#e8e8e8;border-top:1px solid #111}" +
    // One set of buttons that fills each row from edge to edge, however many there are.
    "#ts-bar>div{display:contents}#ts-bar button{flex:1 1 auto;padding:4px 8px;white-space:nowrap}#ts-mode{flex:1 1 auto}#ts-bar #ts-host-status{min-width:72px}}@media(max-width:359px){#ts-bar{gap:4px;padding:6px 4px}#ts-bar button{padding:4px;font-size:11px}#ts-bar #ts-host-status{min-width:58px}}@media (pointer:coarse){#ts-bar button{min-height:40px}#ts-host-dialog input{font-size:16px}}";
  document.head.appendChild(noPrint);
  barRight.appendChild(status);
  document.body.appendChild(bar);
  if (window.ResizeObserver) new ResizeObserver(function () { document.documentElement.style.setProperty("--ts-bar", bar.offsetHeight + "px"); }).observe(bar);

  // A character lives on the server, not in this browser: stop the sheet's own localStorage
  // save before anything is applied, drop any copy the standalone sheet left, and clear the
  // sheet it restored from that copy.
  if (link) {
    TSSheet.localSave = false;
    try { localStorage.removeItem("terminal-state-sheet"); } catch (e) { /* storage unavailable: nothing to remove */ }
    TSSheet.apply({});
  }

  function setStatus(text, state) {
    status.textContent = text;
    status.dataset.state = state || "";
    status.style.background = state === "failed" || state === "conflict" ? "#a00" : "";
    status.style.cursor = state === "failed" ? "pointer" : "default";
  }

  function api(path, init) {
    init = init || {};
    var headers = new Headers(init.headers || {});
    var own = linkHeaders();
    Object.keys(own).forEach(function (k) { headers.set(k, own[k]); });
    return fetch(path, Object.assign({}, init, { headers: headers }));
  }

  // window.TSHost: { link: {kind, token, campaign?} | null, api(path, init), setStatus(text) }
  window.TSHost = {
    get link() { return link; },
    api: api,
    setStatus: function (text) { setStatus(text); }
  };

  function httpError(res) { return Object.assign(new Error("HTTP " + res.status), { status: res.status }); }
  // What to do about a link that opens nothing. It covers the page: a blank sheet behind it would look like lost work.
  function linkProblem(kind) {
    if (link && link.journal) kind = "solo";
    else if (link && link.mine) kind = "mine";
    else if (link && !link.token) { location.reload(); return; } // signed out: the start page asks them to sign in again
    else if (link) forgetUrl(link.token);
    setStatus("This link does not work", "failed");
    var d = document.createElement("dialog"), h = document.createElement("h2"), p = document.createElement("p"), home = document.createElement("button");
    d.id = "ts-host-dialog";
    h.textContent = kind === "solo" || kind === "mine" ? "This sheet did not open" : "This link does not work";
    p.textContent = kind === "solo" ? "The character may have left the crew, or you may be signed out. Open it again from the journal."
      : kind === "mine" ? "You may be signed out, or the character was deleted. Sign in on the start page and open it from your list."
      : kind === "join" ? "Check that you copied all of the Join link. If you did, your Referee may have replaced it or deleted the Campaign: ask them."
      : kind === "edit" ? "Check that you copied all of the link. If you did, your Referee may have replaced it, or deleted the character or the Campaign. Ask your Referee: they can send you a new link or put it back."
      : "Check that you copied all of the Referee link. If you did, it was replaced by a newer one, or the Campaign was deleted. Whoever has it in their campaigns can put it back from the start page.";
    d.addEventListener("cancel", function (e) { e.preventDefault(); });
    home.type = "button"; home.className = "ts-main"; home.textContent = kind === "solo" ? "Back to the journal" : "Go to the start page";
    home.addEventListener("click", function () { location.replace(kind === "solo" ? link.journal : location.pathname); });
    d.append(h, p, home);
    document.body.appendChild(d);
    d.showModal();
  }
  function forgetUrl(token) {
    recentLinks().forEach(function (r) { if (r.url.split("=").pop() === token) forgetLink(r.key); });
  }

  // The character's own Edit link: name the tab after it, so bookmarks can be told apart, and remember it on this device.
  var character = null; // { id, campaign: { id, name, partyView } }
  function nameTab(name) {
    var campaign = character ? character.campaign.name : gmCampaign;
    document.title = [name || (character ? "Unnamed character" : ""), campaign, "Terminal State"].filter(Boolean).join(" - ");
    if (character && link.token && !link.journal) rememberLink({ key: "edit:" + character.id, kind: "edit", name: name || "", campaign: character.campaign.name, campaignId: character.campaign.id, url: ownLink() });
  }
  function ownLink() { return location.origin + "/#" + link.kind + "=" + link.token; }
  var gmCampaign = ""; // the Campaign's name, on a GM link

  // ---- Edit link: load, then autosave ----
  // rev is the revision of the stored character our copy is based on. A save states it;
  // the server answers 409 if the character has moved on (see the conflict banner below).
  var timer = null, saving = false, dirty = false, rev = null, conflicted = false;
  var characterPath = "/api/character"; // the GM dashboard points this at the opened character
  // The path whose character is on the sheet right now (loaded, and listened to), or null.
  // save() only ever runs for the character that was loaded, so a sheet that was never loaded
  // for characterPath (a failed load) is never written over it.
  var loadedPath = null;
  var retryLoad = null; // what the badge does after a failed load: load again (the GM dashboard reopens)
  var afterSave = null;                 // run once, when the pending save has succeeded
  function save(overwrite) {
    if (loadedPath !== characterPath) return;
    if (saving) { dirty = true; return; }
    if (conflicted && overwrite !== true) return; // autosave stays paused until the user chooses
    saving = true; dirty = false;
    setStatus("Saving...", "saving");
    var sheet = TSSheet.collect();
    api(characterPath, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.assign({ sheet: sheet }, overwrite === true ? { overwrite: true } : { baseRev: rev }))
    }).then(function (res) {
      if (res.status === 409) {
        return res.json().then(function () { saving = false; afterSave = null; showConflict(); });
      }
      if (!res.ok) throw httpError(res);
      return res.json().then(function (body) {
        rev = body.rev;
        nameTab(sheet.name);
        hideConflict();
        saving = false;
        if (dirty) save();
        else {
          setStatus("Saved", "saved");
          var next = afterSave; afterSave = null;
          if (next) next();
        }
      });
    }).catch(function (e) {
      saving = false; afterSave = null;
      if (e.status === 401) showProblem((link.token ? "This link stopped working" : "You were signed out") + " while the character was open, so your latest changes are not saved. Use Save to file, under More, to keep a copy, then " +
        (link.journal ? "open this sheet again from the journal." : link.kind === "edit" && link.token ? "ask your Referee for a new link." : link.token ? "open the newer Referee link." : "sign in again from the start page."));
      if (conflicted) {
        // A failed overwrite: the banner stays usable (Reload latest, or Overwrite again) and the badge retries it.
        setBusy(false);
        setStatus("Overwrite failed, click to retry", "failed");
      } else setStatus("Save failed, click to retry", "failed");
    });
  }
  function scheduleSave() {
    clearTimeout(timer);
    if (conflicted) return; // local edits stay in the sheet; the banner is the way forward
    setStatus("Unsaved", "saving");
    timer = setTimeout(save, SAVE_DELAY_MS);
  }
  status.addEventListener("click", function () {
    if (!link) { openStart(); return; } // not connected: the badge goes back to the start page
    if (status.dataset.state !== "failed") return;
    if (loadedPath !== characterPath) { if (retryLoad) retryLoad(); return; } // nothing loaded: load, never save
    if (conflicted) { setBusy(true); save(true); return; } // resend the overwrite the user chose
    save();
  });
  window.addEventListener("beforeunload", function (e) {
    if (loadedPath === null) return; // no character on the sheet: nothing to lose
    var s = status.dataset.state;
    if (s === "saving" || s === "failed" || s === "conflict") { e.preventDefault(); e.returnValue = ""; }
  });

  // ---- Save conflict: changed elsewhere since this sheet was loaded ----
  var banner = null;
  function showConflict() {
    clearTimeout(timer);
    conflicted = true;
    setStatus("Conflict: not saved", "conflict");
    if (banner) { banner.querySelectorAll("button").forEach(function (b) { b.disabled = false; }); return; }
    banner = document.createElement("div");
    banner.id = "ts-host-conflict";
    banner.setAttribute("role", "alert");
    var msg = document.createElement("p");
    msg.textContent = "This character was changed somewhere else since you opened it, so your latest changes were not saved. Your edits are still on this sheet and nothing is saved until you choose. Reload discards your unsaved edits and loads the newer version. Overwrite keeps your version and replaces the newer one.";
    var reload = document.createElement("button");
    reload.type = "button";
    reload.textContent = "Reload latest";
    reload.addEventListener("click", reloadLatest);
    var over = document.createElement("button");
    over.type = "button";
    over.textContent = "Overwrite with mine";
    over.addEventListener("click", function () { setBusy(true); save(true); });
    banner.append(msg, reload, over);
    document.body.appendChild(banner);
  }
  function setBusy(busy) {
    if (banner) banner.querySelectorAll("button").forEach(function (b) { b.disabled = busy; });
  }
  function hideConflict() {
    conflicted = false;
    if (banner) { banner.remove(); banner = null; }
  }
  function reloadLatest() {
    setBusy(true);
    api(characterPath).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (body) {
      TSSheet.apply(body.sheet); // does not fire onChange
      showStyle();
      rev = body.rev;
      hideConflict();
      setStatus("Saved", "saved");
    }, function () {
      setBusy(false); // still conflicted, local edits kept
    });
  }

  var stopListening = null;
  // Puts a loaded character on the sheet and starts autosave. If the sheet cannot show it, nothing
  // is subscribed and nothing is marked loaded, so the stored copy is never overwritten by a blank sheet.
  function startEditing(body) {
    if (stopListening) { stopListening(); stopListening = null; }
    loadedPath = null;
    try {
      TSSheet.apply(body.sheet);
    } catch (e) {
      TSSheet.apply({});
      showProblem("This character's data could not be shown on the sheet. It has not been changed, and its link still works. Nothing will be saved from this page.");
      setStatus("Could not show this character", "failed");
      return;
    }
    rev = body.rev;
    loadedPath = characterPath;
    stopListening = TSSheet.onChange(scheduleSave);
    setStatus("Saved", "saved");
    if (body.campaign) {
      character = { id: body.id, campaign: body.campaign };
      addPartyButton();
    }
    nameTab(body.sheet.name);
    // An existing character opens locked. A blank one has nothing to protect.
    enterMode((link.journal || link.mine) && !Object.keys(body.sheet).length ? "edit" : "play");
    if (link.build) {
      history.replaceState(null, "", location.pathname + location.search + "#mine=" + link.character); // a reload should not start again
      link = readLink();
      if (!Object.keys(body.sheet).length) startBuilder();
    }
    if (link.advance) {
      history.replaceState(null, "", location.href.replace(/&advance.*$/, "")); // a reload should not open it again
      link = readLink();
      TSSheet.spendAp();
    }
  }
  // The GM and the Player often have the same character open. In Play mode, with nothing unsaved, take the other's
  // changes as they come, so the next tick does not meet a conflict.
  function refreshSheet() {
    function idle() { return !document.hidden && loadedPath !== null && loadedPath === characterPath && modeOn && mode === "play" && !saving && !conflicted && status.dataset.state === "saved"; }
    if (!idle()) return;
    var path = loadedPath, was = rev;
    api(path).then(function (res) { return res.ok ? res.json() : null; }).then(function (body) {
      if (!body || !idle() || loadedPath !== path || rev !== was || body.rev === was) return;
      TSSheet.apply(body.sheet); // does not fire onChange
      showStyle();
      rev = body.rev;
      nameTab(body.sheet.name);
      applyLock();
    }).catch(function () { /* the next save or refresh will tell */ });
  }
  // Runs now and then, and at once when the person comes back to the tab.
  function whenBack(run, everyMs) {
    setInterval(run, everyMs);
    document.addEventListener("visibilitychange", run);
  }
  whenBack(refreshSheet, 30000);
  // Leaves the character on the sheet: no more autosave, nothing marked loaded, sheet cleared.
  function stopEditing() {
    if (stopListening) { stopListening(); stopListening = null; }
    clearTimeout(timer); timer = null;
    loadedPath = null;
    leaveMode();
    TSSheet.apply({});
  }
  // A message that stays on screen until dismissed, for problems the badge is too small for.
  function showProblem(text) {
    var old = document.getElementById("ts-host-problem");
    if (old) old.remove();
    var box = document.createElement("div");
    box.id = "ts-host-problem";
    box.setAttribute("role", "alert");
    var p = document.createElement("p");
    p.textContent = text;
    var ok = document.createElement("button");
    ok.type = "button";
    ok.textContent = "Dismiss";
    ok.addEventListener("click", function () { box.remove(); });
    box.append(p, ok);
    document.body.appendChild(box);
  }

  function loadCharacter() {
    loadedPath = null;
    setStatus("Loading...", "saving");
    return api(characterPath).then(function (res) {
      if (!res.ok) throw httpError(res);
      return res.json();
    }).then(function (body) {
      startEditing(body);
    }, function (e) {
      if (e.status === 401) { linkProblem(link.kind); return; }
      // Nothing is marked loaded (loadedPath stays null) and nothing is subscribed, so save() refuses
      // to run: a failed load can never write another character's sheet over this one. The badge
      // retries the load.
      setStatus("Could not load this character, click to retry", "failed");
    });
  }

  // ---- Join link: create, show the Edit link, build ----
  // words (optional): { title, text, button } to reword the dialog, as the GM dashboard does.
  function showEditLink(editLink, done, words) {
    words = words || {};
    var d = document.createElement("dialog");
    d.id = "ts-host-dialog";
    var h = document.createElement("h2");
    h.textContent = words.title || "Your character is ready";
    var p = document.createElement("p");
    p.textContent = words.text || "This is your private link to the character. It opens it on any phone or computer, so save it now: bookmark this page or send the link to yourself. Do not share it, because anyone who has it can edit your character. If you lose it, your Referee can make you a new one.";
    var input = document.createElement("input");
    input.readOnly = true;
    input.setAttribute("value", editLink);
    input.setAttribute("aria-label", words.title || "Edit link");
    input.addEventListener("focus", function () { input.select(); });
    var go = document.createElement("button");
    go.type = "button";
    go.textContent = words.button || "I have saved it, start building";
    go.addEventListener("click", function () { d.close(); d.remove(); done(); });
    d.addEventListener("cancel", function (e) { e.preventDefault(); });
    var copy = makeCopy(input, editLink, "Copy link");
    copy.className = "ts-main";
    d.append(h, p, input, copy, go);
    addShare(d, words.title || "My Terminal State character", editLink);
    document.body.appendChild(d);
    d.showModal();
    copy.focus();
  }
  // Phones and some computers can hand the link straight to a chat app.
  function addShare(parent, title, url) {
    if (!navigator.share) return;
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = "Share";
    b.addEventListener("click", function () { navigator.share({ title: title, url: url }).catch(function () { /* closed without sharing */ }); });
    parent.appendChild(b);
  }

  // Reads a chosen sheet JSON file (the standalone sheet's "Save to file" output) and
  // resolves with the parsed object, or rejects when it is not a JSON object.
  function readSheetFile(file) {
    return file.text().then(function (text) {
      var sheet = JSON.parse(text);
      if (typeof sheet !== "object" || sheet === null || Array.isArray(sheet)) throw new Error("not a sheet");
      return sheet;
    });
  }
  function fileInput(id) {
    var input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.id = id;
    input.style.display = "none";
    document.body.appendChild(input);
    return input;
  }
  // A POST init that carries an imported sheet or { from: id } to copy a character, or neither for a blank one.
  function postInit(sheet, from) {
    return sheet || from ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(from ? { from: from } : { sheet: sheet }) } : { method: "POST" };
  }

  // The first thing a Player sees on a Join link. The link is checked first, so a dead one never offers to build.
  function openJoin() {
    retryLoad = openJoin;
    setStatus("Loading...", "saving");
    api("/api/join").then(function (res) {
      if (!res.ok) throw httpError(res);
      return res.json();
    }).then(function (campaign) {
      setStatus("Joining " + campaign.name);
      chooseJoin(campaign);
    }, function (e) {
      if (e.status === 401) linkProblem("join");
      else setStatus("Could not open the Join link, click to retry", "failed");
    });
  }
  // Back to a character made on this device, build a new character or import a file.
  function chooseJoin(campaign, problem) {
    document.title = "Join " + campaign.name + " - Terminal State";
    var mine = recentLinks().filter(function (r) { return r.kind === "edit" && r.campaignId === campaign.id; });
    var d = document.createElement("dialog");
    d.id = "ts-host-dialog";
    var title = document.createElement("h2");
    title.textContent = "Join " + campaign.name;
    var text = document.createElement("p");
    text.textContent = mine.length ? "You already have a character in this Campaign on this device."
      : "Make your character for this Campaign. You get your own private link to it, and there is no account to create.";
    var again = document.createElement("p");
    mine.forEach(function (r) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "ts-main ts-join-continue";
      b.textContent = "Continue as " + (r.name || "your unnamed character");
      b.addEventListener("click", function () { location.href = r.url; }); // the new fragment reloads the page
      again.appendChild(b);
    });
    var msg = document.createElement("p");
    msg.setAttribute("role", "alert");
    msg.textContent = problem || "";
    var build = document.createElement("button");
    build.type = "button"; build.id = "ts-join-build"; build.textContent = "Build a new character";
    if (!mine.length) build.className = "ts-main";
    var imp = document.createElement("button");
    imp.type = "button"; imp.id = "ts-join-import"; imp.textContent = "Import a sheet file";
    var input = fileInput("ts-join-file");
    var party = document.createElement("button");
    party.type = "button"; party.id = "ts-join-party"; party.textContent = "See the party";
    party.addEventListener("click", showParty);
    d.append(title, text, again, build, imp, msg);
    // Only for someone signed in who has characters elsewhere: other Players have no account and need not hear of one.
    accountCall("GET", "characters").then(function (own) {
      if (!own.characters.some(function (c) { return c.campaignId !== campaign.id; })) return;
      var copy = document.createElement("button");
      copy.type = "button"; copy.id = "ts-join-own"; copy.textContent = "Import from my characters";
      copy.addEventListener("click", function () {
        pickCharacter(campaign.id, function (c) { d.close(); d.remove(); input.remove(); joinCampaign(null, campaign, c); });
      });
      imp.after(copy);
    }, function () { /* the other ways in still work */ });
    if (campaign.partyView) imp.after(party);
    d.addEventListener("cancel", function (e) { e.preventDefault(); });
    build.addEventListener("click", function () { d.close(); d.remove(); joinCampaign(null, campaign); });
    imp.addEventListener("click", function () { input.click(); });
    input.addEventListener("change", function () {
      var f = input.files[0];
      input.value = "";
      if (!f) return;
      readSheetFile(f).then(function (sheet) {
        d.close(); d.remove(); input.remove();
        joinCampaign(sheet, campaign);
      }, function () { msg.textContent = "That file could not be read as a character sheet."; });
    });
    document.body.appendChild(d);
    d.showModal();
  }

  // The builder asks to confirm clearing the sheet; this is for a brand new one, so accept.
  function startBuilder() {
    var realConfirm = window.confirm;
    window.confirm = function () { return true; };
    try { document.getElementById("bb").click(); } finally { window.confirm = realConfirm; }
  }

  // sheet: an imported sheet object, or null to build a new character. own (optional): the character to copy instead.
  function joinCampaign(sheet, campaign, own) {
    retryLoad = function () { joinCampaign(sheet, campaign, own); };
    setStatus("Creating your character...", "saving");
    api("/api/join", postInit(sheet, own && own.id)).then(function (res) {
      if (!res.ok) throw httpError(res);
      return res.json();
    }).then(function (body) {
      // Switch to the Edit link straight away, so a reload cannot create a second character
      // and the address bar always holds the link.
      var token = /#edit=([A-Za-z0-9_-]+)$/.exec(body.editLink)[1];
      history.replaceState(null, "", location.pathname + location.search + "#edit=" + token);
      link = readLink();
      characterPath = "/api/character";
      retryLoad = loadCharacter;
      addRoller();
      character = { id: body.id, campaign: campaign };
      nameTab((sheet || own || {}).name);
      addPartyButton();
      addMyLinkButton();
      setStatus("Your character is created", "saved");
      // The Edit link comes first: whatever happens to the sheet after this, the Player has the link.
      showEditLink(body.editLink, function () {
        if (own) { loadCharacter(); return; } // the copy was made on the server, so fetch it
        // Applying can still fail for an odd imported file. Then nothing is subscribed (autosave
        // would overwrite the stored import with a blank sheet) and the Edit link stays valid.
        try {
          TSSheet.apply(sheet || {});
        } catch (e) {
          TSSheet.apply({});
          showProblem("The imported sheet could not be opened. Your character was created with that data and your Edit link works: open it again from the link, or ask the Referee. Nothing will be saved from this page.");
          setStatus("Could not show this character", "failed");
          return;
        }
        rev = 1;
        loadedPath = characterPath;
        stopListening = TSSheet.onChange(scheduleSave);
        setStatus("Saved", "saved");
        enterMode("edit"); // a new character opens unlocked
        if (sheet) return; // imported: the sheet is already built
        startBuilder();
      }, sheet || own ? { button: "I have saved it, open my character" } : null);
    }, function (e) {
      if (e.status === 401) { linkProblem("join"); return; }
      if (e.status === 400 || e.status === 413 || e.status === 404) {
        setStatus("Joining " + campaign.name);
        chooseJoin(campaign, own ? "That character could not be copied. It may have been deleted, or you may be signed out." : "That file could not be used as a character sheet.");
        return;
      }
      setStatus("Could not create your character, click to retry", "failed");
    });
  }

  // ---- Party view (Players) ----
  // A read-only list of the Campaign's characters, if the GM has shared it. Names are player
  // input, so everything goes in with textContent.
  function showParty() {
    var old = document.getElementById("ts-party-dialog");
    if (old) old.remove();
    var d = document.createElement("dialog");
    d.id = "ts-party-dialog";
    var h = document.createElement("h2");
    h.textContent = "The party";
    var body = document.createElement("div");
    body.textContent = "Loading...";
    var close = document.createElement("button");
    close.type = "button"; close.textContent = "Close";
    close.addEventListener("click", function () { d.close(); d.remove(); });
    d.append(h, body, close);
    document.body.appendChild(d);
    d.showModal();
    api("/api/party").then(function (res) {
      if (res.status === 403) { body.textContent = "The Referee has not shared the party view."; return null; }
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (data) {
      if (!data) return;
      body.textContent = "";
      if (!data.characters.length) { body.textContent = "No characters yet."; return; }
      var ul = document.createElement("ul");
      ul.style.cssText = "list-style:none;padding:0;margin:0 0 12px";
      data.characters.forEach(function (c) {
        var li = document.createElement("li");
        li.style.cssText = "padding:6px 0;border-bottom:1px solid #CDCBD8";
        var name = document.createElement("b");
        name.textContent = (c.name || "(unnamed)") + (c.mine ? " (you)" : "");
        var rest = [c.concept, c.profession, c.humanityType].filter(Boolean).join(" / ");
        li.append(name, document.createTextNode(rest ? " - " + rest : ""));
        ul.appendChild(li);
      });
      body.appendChild(ul);
    }, function () { body.textContent = "Could not load the party. Try again."; });
  }
  // Only when the GM shares the party, so there is no button that says no.
  function addPartyButton() {
    if (character.campaign.partyView && !document.getElementById("ts-party-btn")) barButton("ts-party-btn", "Party", showParty);
  }
  // A solo character has no link of its own, only the way back. Changes still being saved go first.
  // It comes first in the bar at the top, which stays in view; on a phone only this button does, so the sheet has room.
  // The builder covers it on a phone, so then the bottom bar has it too.
  // Back to where this sheet was opened from: the journal, or the start page for a character on the shelf.
  function addBackButton() {
    var home = link.journal || "/", words = link.journal ? "Back to journal" : "Back to start page";
    function toJournal() {
      if (loadedPath === null || status.dataset.state === "saved") { location.href = home; return; }
      afterSave = function () { location.href = home; };
      clearTimeout(timer); save();
    }
    var back = el("button", "\u2190 " + words, { type: "button", id: "ts-to-journal" });
    back.addEventListener("click", toJournal);
    document.querySelector(".bar").prepend(back);
    barButton("ts-journal-btn", words, toJournal);
    document.head.appendChild(el("style", ".bar #ts-to-journal{background:#00aeef;font-size:13px;margin-right:auto;padding:7px 18px}.bar #ts-to-journal:hover,.bar #ts-to-journal:focus-visible{background:#fff}#ts-journal-btn{display:none}" +
      "@media(max-width:760px){.bar{position:static;padding-top:56px}.bar #ts-to-journal{position:fixed;top:0;left:0;right:0;z-index:6;min-height:48px;clip-path:none}body.bo #ts-journal-btn{display:block}}"));
  }
  // The way back to the link later, above all in apps that hide the address bar.
  function addMyLinkButton() {
    barButton("ts-mylink-btn", "My link", function () {
      showEditLink(ownLink(), function () { /* the dialog closes itself */ }, {
        title: "Your Edit link",
        text: "This opens your character on any phone or computer. Keep it private: anyone who has it can edit your character. If you lose it, your Referee can make you a new one.",
        button: "Close"
      });
    });
  }

  // ---- Edit and Play modes (Edit links and the GM's opened character) ----
  // In Play mode the sheet's text, number, select and dice fields (everything with data-k that is
  // not a tick box or toggle, which carries the class tg) are locked from here; the standalone sheet
  // knows nothing of this. Inputs become read-only (aria-readonly), selects disabled. Tick boxes stay
  // clickable and still autosave. The lock marks what it touched (data-ts-lock) so Edit mode undoes
  // exactly that, and a MutationObserver re-applies it when the sheet re-renders fields.
  var mode = "edit";
  var modeOn = false;
  var modeBox = null;
  var lockQueued = false;
  function applyLock() {
    var play = modeOn && mode === "play";
    // Clear sheet and Recalculate could wipe a locked character: only in Edit mode.
    ["ra", "clr"].forEach(function (id) { var b = document.getElementById(id); if (b) b.style.display = play ? "none" : ""; });
    document.querySelectorAll("[data-k]:not(.tg)").forEach(function (f) {
      var locked = f.hasAttribute("data-ts-lock");
      if (play && !locked) {
        // Already read-only or disabled (derived values, the sheet's own choice): not ours, so never marked or undone.
        if (f.tagName === "SELECT") { if (f.disabled) return; f.disabled = true; f.setAttribute("aria-disabled", "true"); }
        else if (f.readOnly) return;
        else { f.readOnly = true; f.setAttribute("aria-readonly", "true"); }
        f.setAttribute("data-ts-lock", "1");
      } else if (!play && locked) {
        if (f.tagName === "SELECT") { f.disabled = false; f.removeAttribute("aria-disabled"); }
        else { f.readOnly = false; f.removeAttribute("aria-readonly"); }
        f.removeAttribute("data-ts-lock");
      }
    });
    applyTargets();
  }
  // In Play mode each attribute (its die row), skill row and check (Armor rating, Firewall, Ammo, Cred) is a
  // click target that rolls at once (see "Dice roller"); Edit mode and links without a roller have none. Marked with data-ts-roll.
  var rollerOn = false;
  function rollTargets() {
    var out = [];
    Object.keys(ROLL_ATT).forEach(function (att) {
      var f = document.querySelector('select[data-k="' + att + '"]');
      var row = f && f.closest(".ah");
      if (row) out.push({ row: row, key: att, label: att.toUpperCase() });
      ROLL_ATT[att].forEach(function (skill) {
        var sf = document.querySelector('[data-k="' + skill + '"]');
        var sr = sf && sf.closest(".sk");
        if (sr) out.push({ row: sr, key: skill, label: skill.toUpperCase() });
      });
    });
    var drive = document.querySelector('[data-k="mv"]').closest(".hl");
    if (drive) out.push({ row: drive, key: "mv", label: "DRIVE" });
    Object.keys(ROLL_CHECKS).forEach(function (check) {
      var f = document.querySelector('[data-k="' + ROLL_CHECKS[check].field + '"]');
      var row = f && f.closest(".hl");
      if (row) out.push({ row: row, key: check, label: ROLL_CHECKS[check].label });
    });
    // The condensed view names what each of its rows rolls.
    document.querySelectorAll("#p0 [data-r]").forEach(function (row) {
      var key = row.getAttribute("data-r");
      out.push({ row: row, key: key, label: ROLL_CHECKS[key] ? ROLL_CHECKS[key].label : key === "mv" ? "DRIVE" : key.toUpperCase() });
    });
    return out;
  }
  function applyTargets() {
    var on = rollerOn && modeOn && mode === "play";
    var wanted = on ? rollTargets() : [];
    // Drop marks from rows that are no longer targets or whose key or label changed; re-mark the rest.
    document.querySelectorAll("[data-ts-roll]").forEach(function (r) {
      var keep = wanted.some(function (t) { return t.row === r && t.key === r.getAttribute("data-ts-roll") && ("Roll " + t.label) === r.getAttribute("aria-label"); });
      if (keep) return;
      ["data-ts-roll", "tabindex", "role", "aria-label"].forEach(function (a) { r.removeAttribute(a); });
      r.classList.remove("ts-target");
    });
    wanted.forEach(function (t) {
      if (t.row.hasAttribute("data-ts-roll")) return;
      t.row.setAttribute("data-ts-roll", t.key);
      t.row.setAttribute("tabindex", "0");
      t.row.setAttribute("role", "button");
      t.row.setAttribute("aria-label", "Roll " + t.label);
      t.row.classList.add("ts-target");
    });
    // One tab stop per target: the locked fields inside leave the tab order (restored when not a target).
    document.querySelectorAll("[data-ts-tab]").forEach(function (f) {
      if (f.closest("[data-ts-roll]")) return;
      f.removeAttribute("tabindex"); f.removeAttribute("data-ts-tab");
    });
    document.querySelectorAll("[data-ts-roll] [data-k]:not(.tg)").forEach(function (f) {
      if (f.hasAttribute("data-ts-tab")) return;
      f.setAttribute("tabindex", "-1"); f.setAttribute("data-ts-tab", "1");
    });
    showDice();
  }
  function openTarget(row) {
    var key = row.getAttribute("data-ts-roll");
    if (ROLL_CHECKS[key]) { rollCheck(key); return; }
    if (ROLL_ATT[key]) { rollSkill(key.toUpperCase(), key, null); return; }
    if (key === "mv") { rollSkill("DRIVE", null, "mv"); return; }
    Object.keys(ROLL_ATT).forEach(function (att) {
      if (ROLL_ATT[att].indexOf(key) >= 0) rollSkill(key.toUpperCase(), att, key);
    });
  }
  // Capture phase, so the read-only die inside a locked skill row still reaches the row. Tick boxes
  // (the Condition toggle in an attribute row) keep their own click.
  document.addEventListener("click", function (e) {
    var row = e.target.closest && e.target.closest("[data-ts-roll]");
    if (row && !e.target.closest(".tg")) openTarget(row);
  }, true);
  document.addEventListener("keydown", function (e) {
    var row = e.target.closest && e.target.closest("[data-ts-roll]");
    if ((e.key === "Enter" || e.key === " ") && row && !e.target.closest(".tg")) {
      e.preventDefault();
      openTarget(row);
    }
  }, true);
  function setMode(next) {
    if (next !== mode) resetDice();
    mode = next;
    // The condensed view has no fields to type in, so Edit shows the full sheet; Play goes back to the view the player chose.
    // Until they choose one, a phone gets the condensed view: on the full sheet the skills are two screens down.
    TSSheet.view = next === "edit" ? "full" : TSSheet.chosenView || (window.matchMedia("(max-width:760px)").matches ? "condensed" : "full");
    if (modeBox) modeBox.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.mode === next)); });
    applyLock();
  }
  function ensureToggle() {
    if (modeBox) { modeBox.style.display = ""; return; }
    modeBox = el("div", null, { id: "ts-mode", role: "group", "aria-label": "Sheet mode" });
    ["edit", "play"].forEach(function (m) {
      var b = el("button", m === "edit" ? "Edit" : "Play", { type: "button", id: "ts-mode-" + m, "data-mode": m, title: m === "edit" ? "Unlocks the sheet so you can change it." : "Locks the sheet so that pressing a skill or attribute rolls it." });
      b.addEventListener("click", function () { setMode(m); });
      modeBox.appendChild(b);
    });
    barRight.prepend(modeBox);
  }
  // Choosing the condensed view while editing goes to Play, where its rows roll.
  document.addEventListener("click", function (e) {
    if (modeOn && mode === "edit" && e.target.closest && e.target.closest('[data-view="condensed"]')) setMode("play");
  });
  // The builder's last button goes to Play, where the dice panel says how to roll.
  TSSheet.onBuilt = function () { if (modeOn) { setMode("play"); window.scrollTo(0, 0); } };
  // New session and New scenario work in Play too, where a stray press should cost nothing: ask first.
  var ASK_FIRST = {
    ns: "Start a new session? Style goes back to its start, and credit checks and Pride are ready again." + (link && link.journal ? " Playing solo, you decide when a session starts. The start of a new job is a good moment." : ""),
    nc: "Start a new scenario? This rolls your Cost of Living, which can lower your Cred."
  };
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("#ns,#nc");
    if (b && modeOn && mode === "play" && !window.confirm(ASK_FIRST[b.id])) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  // Fields appear again when the sheet re-renders: lock them too. Only the sheet's pages are watched
  // (not the body), the tree and never attributes, so locking does not trigger itself.
  var observer = null;
  function watchSheet() {
    var page = document.querySelector(".page");
    if (observer || !page) return;
    observer = new MutationObserver(function () {
      if (lockQueued || !modeOn || mode !== "play") return;
      lockQueued = true;
      Promise.resolve().then(function () { lockQueued = false; applyLock(); });
    });
    observer.observe(page.parentNode, { childList: true, subtree: true });
  }
  // The builder and loading a file write into the sheet, so they open Edit mode first (not remembered),
  // once the action goes ahead. One delegated capture listener each, so late or re-rendered buttons work.
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("#bb");
    if (!b || !modeOn || mode === "edit") return;
    // The sheet asks to confirm clearing; switch only if that is accepted (or no question is asked).
    var realConfirm = window.confirm, asked = false;
    window.confirm = function () {
      asked = true;
      var ok = realConfirm.apply(window, arguments);
      if (ok) setMode("edit");
      return ok;
    };
    setTimeout(function () {
      window.confirm = realConfirm;
      if (!asked) setMode("edit");
    }, 0);
  }, true);
  document.addEventListener("change", function (e) {
    if (e.target.id === "fi" && e.target.files && e.target.files.length && modeOn) setMode("edit");
  }, true);
  // Every character opens in the given mode: Edit for a new one, Play for an existing one. Nothing is remembered.
  function enterMode(startMode) {
    resetDice();
    modeOn = true;
    ensureToggle();
    watchSheet();
    setMode(startMode);
  }
  function leaveMode() {
    modeOn = false;
    resetDice();
    if (observer) { observer.disconnect(); observer = null; }
    if (modeBox) modeBox.style.display = "none";
    applyLock();
  }

  // ---- Dice roller (Edit and GM links) ----
  // Clicking an attribute, skill or check on the sheet in Play mode rolls it at once, in the dice panel
  // (#ts-dice) in the corner. The dice come from TSSheet.collect() (the attribute die stepped down for its
  // Condition, as the sheet shows it; weapon dice from the weapon's Acc/Rel and Ammo) and go to
  // POST /api/rolls: the Worker rolls and applies the rules, so the shared log can be trusted, and the 3D dice
  // only show its result. What a roll does to Style and Conditions is then marked on the sheet (applyToSheet). Names and labels are player input, so
  // everything goes in with textContent.
  var ROLL_ATT = { body: ["endure", "force", "melee"], flex: ["agility", "shoot", "stealth"], tech: ["datamine", "fix", "heal"], cool: ["observe", "persuade", "street"] };
  // DRIVE rolls on the vehicle's or drone's Mnvr instead of an attribute (core p.63).
  var ROLL_CHECKS = { armor: { field: "arr", label: "ARMOR" }, firewall: { field: "fw", label: "FIREWALL" }, ammo: { field: "rwam", label: "AMMO" }, credit: { field: "cred", label: "CREDIT CHECK" } };
  var ROLL_DICE = ["D6", "D8", "D10", "D12"];
  var MAX_HELPERS = ${MAX_HELPERS};
  var MAX_STEPS = ${MAX_STEPS};
  var MAX_STYLE_SPEND = ${MAX_STYLE_SPEND};
  var MAX_FIREWALL = ${MAX_FIREWALL};
  var DIE_SIZES = ${JSON.stringify(DIE_SIZES)};
  // The sheet's dice always show a value, so a blank or unknown one means no die (untrained): null.
  function dieSize(value) {
    var i = ROLL_DICE.indexOf(value);
    return i < 0 ? null : 6 + 2 * i;
  }
  // Weapon and armor dice are typed by hand: D8, d8 and 8 all mean a D8; anything else is no die.
  function typedDie(value) {
    var n = /^[ dD]*([0-9]+) *$/.exec(value || "");
    return n && DIE_SIZES.indexOf(Number(n[1])) >= 0 ? Number(n[1]) : null;
  }
  // The attribute's current die as a size, or null when its Condition steps it below D6.
  function currentAttributeDie(sheet, att) {
    var i = ROLL_DICE.indexOf(sheet[att]);
    if (i < 0) return null;
    if (sheet[att + "c"] === true) i -= 1;
    return i < 0 ? null : 6 + 2 * i;
  }
  // Broken at no Health, no Resolve or all four Conditions (core p.244). A blank maximum counts as fine.
  function isBroken(sheet) {
    function spent(max, ticks) {
      var total = parseInt(sheet[max], 10);
      if (!(total > 0)) return false;
      for (var i = 0; i < Math.min(total, 10); i++) if (sheet[ticks + i] !== true) return false;
      return true;
    }
    return spent("hp", "hpt") || spent("rs", "rst") || Object.keys(ROLL_ATT).every(function (a) { return sheet[a + "c"] === true; });
  }
  // What stands in for the attribute: the usual one, or one a talent allows (core p.68 to 73), whichever die is bigger now.
  // DRIVE starts from the vehicle's Mnvr, or the drone's, which is no attribute.
  function rollBase(sheet, att, skill) {
    var perks = TSSheet.perks;
    var own = att === null
      ? { att: null, size: next.drive === "drone" || !typedDie(sheet.vMnvr) ? typedDie(sheet.dMnvr) : typedDie(sheet.vMnvr) }
      : { att: att, size: currentAttributeDie(sheet, att) };
    function worth(b) {
      var steps = b.att ? (perks.up[b.att] || []).reduce(function (sum, p) { return sum + p.n; }, 0) : 0;
      return (b.size || 4) + 2 * steps;
    }
    if (next.swap === "own" && own.size) return own;
    return (perks.swaps[skill] || []).map(function (s) { return { att: s.att, size: currentAttributeDie(sheet, s.att), name: s.name }; })
      .reduce(function (best, s) { return worth(s) > worth(best) ? s : best; }, own);
  }
  function rollDice(sheet, a, skill) {
    var dice = [];
    if (a !== null) dice.push(a);
    var k = skill ? dieSize(sheet[skill]) : null;
    if (k !== null) dice.push(k);
    return dice;
  }
  function openedCharacterId() {
    // Written without regex escapes, which a template literal would eat.
    var parts = characterPath.split("/");
    return parts.length === 5 && parts[2] === "roster" ? parts[4] : null;
  }
  function describeRoll(entry) {
    var r = entry.result;
    // Kinds other than base are named in text: D10=7 (accuracy).
    var parts = r.dice.map(function (d) { return "D" + d.size + "=" + d.value + (d.kind && d.kind !== "base" ? " (" + d.kind + ")" : ""); }).join(" ");
    var request = entry.request || {};
    if (request.check) return entry.roller + ", " + entry.label + ": " + parts + ", " + checkOutcome(entry).join(", ");
    var text = entry.roller + ", " + entry.label + ": " + parts + ", " + r.successes + (r.successes === 1 ? " success" : " successes") + (r.success ? "" : " (failed)");
    if (r.zeroDice) text += ", zero dice (2D6, both must succeed)";
    if (isMishap(r.dice)) text += ", mishap";
    if (request.styleSpent) text += ", " + request.styleSpent + " from Style";
    if (r.ammo) text += ", " + ammoText(r.ammo);
    if (r.passive) text += ", passive (cannot be pushed)";
    if (r.style > 0 && !entry.npc) text += ", Style +" + r.style;
    if (r.push) text += ". " + describePush(r.push, entry.npc);
    return text;
  }
  function glitchText(glitch) { return "Glitch: D10" + (glitch.bonus ? " +" + glitch.bonus : "") + " on the table (p.124)"; }
  function describePush(p, npc) {
    // Each die as before -> after, with its kind unless base: D8: 3 -> 7. Kept dice show the same value twice.
    var parts = p.after.map(function (d, i) {
      var was = p.before && p.before[i] ? p.before[i].value : d.value;
      return "D" + d.size + (d.kind && d.kind !== "base" ? " (" + d.kind + ")" : "") + ": " + was + " -> " + d.value;
    }).join(", ");
    var text = "Pushed: " + parts + "; " + p.successes + (p.successes === 1 ? " success" : " successes") + (p.success ? "" : " (failed)");
    if (p.noIllEffect) text += ", no ill effect";
    if (p.success && p.surplusSuccesses > 0 && !npc) text += ", " + p.surplusSuccesses + " surplus " + (p.surplusSuccesses === 1 ? "success" : "successes") + " can buy Style";
    if (!p.success && !npc) text += ", " + (p.condition ? p.condition + " Condition" : "a Condition") + ", Style +" + p.styleGained;
    if (p.fumble) text += ", fumble";
    if (p.jam) text += ", jam";
    if (p.glitch) text += ", " + glitchText(p.glitch);
    if (p.reliability) text += ", reliability die D" + p.reliability.die + "=" + p.reliability.value + (p.reliability.drops ? " (reliability drops one Step)" : " (reliability holds)");
    return text;
  }
  // Both base dice, or the only one, show a 1 (core p.224). Read from the dice, because rolls logged before
  // this rule was corrected stored a mishap for any 1.
  function isMishap(dice) {
    var base = dice.filter(function (d) { return d.kind === "base"; });
    return base.length > 0 && base.every(function (d) { return d.value === 1; });
  }
  function ammoText(ammo) {
    return "ammo die D" + ammo.die + "=" + ammo.value + (ammo.empty ? " (empty: reload, and it drops one Step)" : " (holds)");
  }
  function stepsText(n) { return n + (n === 1 ? " Step" : " Steps"); }
  // What a check means: the headline, then what its 1s cost.
  function checkOutcome(entry) {
    var r = entry.result, check = entry.request.check;
    if (check === "armor") return [r.successes ? "stops " + r.successes + " damage" : "stops no damage"].concat(r.drop ? ["armor drops " + stepsText(r.drop) + " if any gets through"] : []);
    if (check === "firewall") return [r.successes ? "cancels " + r.successes + " of the hack" : "cancels none of the hack"].concat(r.drop ? [r.drop + " Breach if it gets through"] : []);
    var name = check === "ammo" ? "ammo die" : "Cred";
    return [r.drop ? name + " drops " + stepsText(r.drop) : name + " holds"];
  }
  // A roll can be pushed once, or twice with some talents; the Worker enforces the same rules.
  function canPush(entry) {
    var r = entry.result;
    var q = entry.request || {};
    if ((r.push && (q.pushes !== 2 || r.firstPush)) || q.passive || q.fabricantLowSkill || q.check || q.styleSpent || q.pride || q.attack === "auto" || q.attack === "follow") return false;
    return !isMishap(r.dice);
  }
  function pushButton(entry, onDone) {
    var b = el("button", entry.npc ? "Reroll for ${NPC_REROLL} Edge" : entry.result.push ? "Push again" : "Push", { type: "button", "class": "ts-roll-push" });
    b.addEventListener("click", function () {
      b.disabled = true;
      api("/api/rolls/" + entry.id + "/push", { method: "POST" }).then(function (res) {
        return res.json().then(function (data) { return { ok: res.ok, data: data }; });
      }).then(function (out) {
        if (!out.ok) { b.disabled = false; onDone(null, out.data.error || "The push could not be made."); return; }
        applyToSheet(out.data);
        onDone(out.data);
      }, function () { b.disabled = false; onDone(null, "The push could not be made. Try again."); });
    });
    return b;
  }
  // A roll for an NPC stays with the Referee until they press this.
  function showButton(entry, onDone) {
    var b = el("button", "Show players", { type: "button", "class": "ts-roll-show", "aria-label": "Show players the roll " + entry.label });
    b.addEventListener("click", function () {
      b.disabled = true;
      api("/api/rolls/" + entry.id + "/show", { method: "POST" }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        entry.hidden = false;
        onDone();
      }).catch(function () { b.disabled = false; b.textContent = "Not shown. Try again"; });
    });
    return b;
  }
  // Pride (core p.31): once a session, a failed skill roll is made again with an extra D12. Whether it fits is the player's call.
  function canPride(entry) {
    var q = entry.request, r = entry.result, sheet = freeRoll ? {} : TSSheet.collect();
    return !q.check && !q.pride && !q.styleSpent && !(r.push || r).success && !!sheet.pd && sheet.pdx !== true;
  }
  function prideButton(entry) {
    var b = el("button", "Use Pride", { type: "button", id: "ts-roll-pride" });
    b.addEventListener("click", function () {
      if (rolling) return;
      sheetBox("pdx").click();
      var body = { label: (entry.label + " with Pride").slice(0, 100), modifier: 0, pride: true }, q = entry.request;
      ["dice", "modifier", "attribute", "gear", "reliabilityDie", "accuracyDie", "datalinkDie", "helpers", "passive", "fabricantLowSkill", "attack", "ammoDie"].forEach(function (k) { if (q[k] != null) body[k] = q[k]; });
      sendRoll(body);
    });
    return b;
  }
  // The stored state of one roll, from the log; null when it cannot be loaded.
  function fetchEntry(id) {
    return api("/api/rolls").then(function (res) {
      return res.ok ? res.json() : null;
    }).then(function (data) {
      return data ? data.rolls.filter(function (r) { return r.id === id; })[0] || null : null;
    }, function () { return null; });
  }
  function rollDialog(id, title) {
    var old = document.getElementById(id);
    if (old) old.remove();
    var d = el("dialog", null, { id: id });
    d.appendChild(el("h2", title));
    d.addEventListener("close", function () { d.remove(); });
    return d;
  }
  function dieSelect(id, none) {
    var s = el("select", null, id ? { id: id } : {});
    s.appendChild(el("option", none, { value: "" }));
    DIE_SIZES.forEach(function (n) { s.appendChild(el("option", "D" + n, { value: String(n) })); });
    return s;
  }
  // ---- The dice panel ----
  var dice = null; // the panel's elements, built once
  var next = null; // options for the next roll
  var freeRoll = false; // the Referee's roll with no character, for an NPC
  var rolling = 0; // the roll in progress, or 0; a roll whose panel was reset is dropped
  var rollCount = 0;
  var trayReady = null; // a promise of the 3D tray, or of null when it cannot run
  function newOptions() { return { steps: 0, style: 0, passive: false, helpers: [], shoot: "normal", melee: "normal", thrown: "", drive: "vehicle", swap: "", shown: false, datalink: next ? next.datalink : "" }; }
  function choice(id, options) {
    var s = el("select", null, { id: id });
    options.forEach(function (o) { s.appendChild(el("option", o[1], { value: o[0] })); });
    return s;
  }
  function line(name, id) {
    var row = el("div", null, { "class": "ts-line" });
    row.appendChild(id ? el("label", name, { "for": id }) : el("span", name));
    for (var i = 2; i < arguments.length; i++) row.append(arguments[i]);
    return row;
  }
  function stepper(name, key, min, max) {
    var value = el("b", "0", { id: "ts-dice-" + key });
    function button(text, by, label) {
      var b = el("button", text, { type: "button", "aria-label": label, id: "ts-dice-" + key + (by > 0 ? "-up" : "-down") });
      b.addEventListener("click", function () { next[key] = Math.max(min, Math.min(max, next[key] + by)); showOptions(); });
      return b;
    }
    return line(name, null, button("-", -1, "Fewer " + name), value, button("+", 1, "More " + name));
  }
  function buildDice() {
    document.head.appendChild(el("style", "#ts-dice{position:fixed;right:8px;bottom:calc(var(--ts-bar,44px) + 4px);width:330px;max-width:calc(100vw - 16px);max-height:calc(100dvh - var(--ts-bar,44px) - 16px);overflow:auto;box-sizing:border-box;z-index:25;background:#fff;color:#111;border:2px solid #111;padding:4px 10px;font:12px Orbitron,sans-serif}" +
      "#ts-dice *{box-sizing:border-box}#ts-dice [hidden]{display:none!important}#ts-dice button,#ts-dice select,#ts-dice input{font:600 12px Orbitron,sans-serif;color:#111;background:#fff;border:1px solid #111;border-radius:0;min-height:36px;min-width:36px;padding:0 6px}" +
      "#ts-dice button{cursor:pointer}#ts-dice button:hover{background:#e3f5fd}#ts-dice button:disabled{opacity:.35;cursor:default}#ts-dice :focus-visible{outline:3px solid #00aeef;outline-offset:1px}" +
      "#ts-dice-tray{position:relative}#ts-dice-box{height:150px;position:relative;overflow:hidden;border:1px solid #111}#ts-dice-box.ts-many{height:210px}#ts-dice-box canvas{display:block}#ts-dice .ts-mishap{border-color:#a00}#ts-dice strong.ts-mishap{color:#a00}" +
      "#ts-dice #ts-dice-hide{position:absolute;right:1px;top:1px;z-index:1;border:0;font-size:18px;background:none}#ts-dice-box[hidden]+#ts-dice-out{padding-right:44px}#ts-dice-out{display:flex;gap:10px;align-items:center;padding:8px 0;min-height:52px}#ts-dice-out>div:first-child{flex:1;min-width:0;overflow-wrap:anywhere}#ts-dice-out:has(#ts-roll-pride){display:block}#ts-roll-pride{margin-top:8px}#ts-roll-pride+p{padding:6px 0 10px}#ts-reroll{padding-bottom:8px}#ts-reroll p{padding-bottom:6px}#ts-reroll label{display:flex;align-items:center;gap:8px;padding-bottom:6px}#ts-dice #ts-reroll input{min-height:20px;min-width:20px;margin:0}#ts-reroll button+button{margin-left:6px}#ts-dice-head{display:block;font:800 16px Orbitron,sans-serif;text-transform:uppercase}" +
      "#ts-dice #ts-roll-push-slot button{background:#111;color:#fff;min-height:44px;padding:0 14px}.ts-line{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-top:6px}.ts-line>:first-child{width:64px}.ts-line select,.ts-line input{flex:1;min-width:0}.ts-line b{min-width:24px;text-align:center}" +
      // At rest the panel is one row, Style beside the folded options, so that it covers little of the sheet on a phone.
      "#ts-dice-row{display:flex;flex-wrap:wrap;align-items:center;column-gap:14px}#ts-dice-row .ts-line{margin-top:0}#ts-dice-options .ts-line{margin-top:6px}#ts-dice-style-line>:first-child{width:auto}#ts-dice-style-line.ts-none>:not(:first-child),#ts-dice-set.ts-standard{display:none}#ts-dice-options{flex:1;min-width:110px}#ts-dice-options[open],#ts-dice-options:has(#ts-dice-set:not(.ts-standard)){flex-basis:100%}" +
      "#ts-dice #ts-dice-style-note,#ts-dice #ts-dice-how{padding:4px 0}@media (max-width:1279px){#ts-dice:not(:has(#ts-dice-options[open]))>#ts-dice-how{display:none}}" +
      "#ts-roll-show-label{display:flex;align-items:center;gap:6px;margin-left:8px}#ts-dice #ts-roll-shown{flex:none;min-width:20px;min-height:20px;margin:0}#ts-dice-tray:not([hidden])~div>#ts-roll-npc-how{display:none}#ts-dice #ts-dice-talent{width:100%;margin-bottom:4px}#ts-dice summary{cursor:pointer;min-height:36px;padding-top:10px;font-weight:600}#ts-dice-set{float:right;font-weight:400;max-width:190px;text-align:right}" +
      "#ts-dice p{margin:0;font-size:12px}#ts-dice #ts-dice-tray:not([hidden])+#ts-dice-how,#ts-push-cost{display:none}#ts-dice-out:has(.ts-roll-push)+#ts-push-cost{display:block;padding-bottom:8px}" + // each line only while it helps
      "@media screen{body.ts-dice-on{padding-bottom:380px}}@media screen and (min-width:1280px){body.ts-dice-on{padding-right:346px}body.ts-dice-on .bar{margin-right:-346px}}@media print{#ts-dice{display:none!important}}"));
    var p = el("aside", null, { id: "ts-dice", "aria-label": "Dice" });
    var tray = el("div", null, { id: "ts-dice-tray" });
    var box = el("div", null, { id: "ts-dice-box", "aria-hidden": "true" });
    var hide = el("button", "\u00d7", { type: "button", id: "ts-dice-hide", "aria-label": "Hide the dice" });
    hide.addEventListener("click", function () { if (!rolling) tray.hidden = true; });
    var out = el("div", null, { id: "ts-dice-out" });
    var words = el("div", null, { role: "status", id: "ts-roll-result" });
    var head = el("strong", null, { id: "ts-dice-head" });
    var detail = el("span", null, { id: "ts-dice-detail" });
    var push = el("div", null, { id: "ts-roll-push-slot" }), cost = el("p", "", { id: "ts-push-cost" });
    words.append(head, detail);
    out.append(words, push);
    tray.append(hide, box, out, cost);
    var again = el("div", null, { id: "ts-reroll" });
    tray.append(again);
    tray.hidden = true;
    var how = el("p", "Press a skill or an attribute on the sheet to roll it.", { id: "ts-dice-how" });

    var label = el("input", null, { id: "ts-roll-label", type: "text", maxlength: "100" });
    var freeA = dieSelect("ts-roll-free-a", "none"), freeB = dieSelect("ts-roll-free-b", "none");
    var go = el("button", "Roll", { type: "button", id: "ts-roll-go" });
    go.addEventListener("click", rollFree);
    var close = el("button", "Close", { type: "button", id: "ts-roll-free-close" });
    close.addEventListener("click", function () { freeRoll = false; resetDice(); showDice(); });
    var free = el("div");
    var weapon = dieSelect("ts-roll-free-weapon", "none"), shown = el("input", null, { id: "ts-roll-shown", type: "checkbox" });
    shown.addEventListener("change", function () { next.shown = shown.checked; });
    var show = el("label", null, { id: "ts-roll-show-label" });
    show.append(shown, "Show players");
    free.append(el("p", "For an NPC, or anything else without a sheet. Roll only for what affects a character directly (core p.227). Only you see it, unless you show it.", { id: "ts-roll-npc-how" }), line("Who, what", "ts-roll-label", label), line("Dice", "ts-roll-free-a", freeA, freeB), line("Weapon", "ts-roll-free-weapon", weapon), line("", null, go, close, show));

    var options = el("details", null, { id: "ts-dice-options" });
    var summary = el("summary", "Next roll");
    var set = el("span", null, { id: "ts-dice-set" });
    summary.appendChild(set);
    var shoot = choice("ts-dice-shoot", [["normal", "Normal: 1 weapon die"], ["rare", "Rare weapon: 2 dice"], ["quick", "Quick shot: no weapon die"], ["burst", "Burst: 2 dice, then ammo"], ["called", "Called shot: 2 dice"], ["auto", "Full auto: 1 Step down"], ["follow", "Full auto, next: ammo die"]]);
    var melee = choice("ts-dice-melee", [["normal", "Armed: 1 weapon die"], ["rare", "Rare weapon: 2 dice"], ["none", "Unarmed: no weapon die"]]);
    var datalink = choice("ts-dice-datalink", [["", "No"], ["6", "Street datalink: D6"], ["8", "Consumer datalink: D8"], ["10", "Military datalink: D10"], ["12", "Rare datalink: D12"]]);
    var thrown = choice("ts-dice-thrown", [["", "No weapon die"], ["mw", "Melee weapon's die"], ["rw", "Ranged weapon's die"]]);
    var drive = choice("ts-dice-drive", [["vehicle", "The vehicle"], ["drone", "The drone"]]);
    var swap = choice("ts-dice-swap", [["", "A talent's, if better"], ["own", "The skill's own"]]);
    [[shoot, "shoot"], [melee, "melee"], [thrown, "thrown"], [drive, "drive"], [swap, "swap"], [datalink, "datalink"]].forEach(function (pair) {
      pair[0].addEventListener("change", function () { next[pair[1]] = pair[0].value; showOptions(); });
    });
    var passive = el("input", null, { id: "ts-dice-passive", type: "checkbox" });
    passive.addEventListener("change", function () { next.passive = passive.checked; showOptions(); });
    var helpers = line("Helpers", null);
    var helperButtons = DIE_SIZES.map(function (n) {
      var b = el("button", "D" + n, { type: "button", "class": "ts-dice-helper", "data-size": n });
      b.addEventListener("click", function () { if (next.helpers.length < MAX_HELPERS) next.helpers.push(n); showOptions(); });
      helpers.appendChild(b);
      return b;
    });
    var clear = el("button", "Clear", { type: "button", id: "ts-dice-clear" });
    clear.addEventListener("click", function () { next.helpers = []; showOptions(); });
    helpers.appendChild(clear);
    var weapons = el("div");
    weapons.append(line("Shoot", "ts-dice-shoot", shoot), line("Melee", "ts-dice-melee", melee), line("Thrown", "ts-dice-thrown", thrown), el("div", "Thrown or sneak attacks: adds the die to Agility or Stealth."), line("Drive", "ts-dice-drive", drive), line("Attribute", "ts-dice-swap", swap), line("Hacking", "ts-dice-datalink", datalink), el("div", "Hacking adds to Datamine, Persuade and Drive, but not for a bought app."));
    options.append(summary, stepper("Steps", "steps", -MAX_STEPS, MAX_STEPS), weapons, helpers, el("div", "Press the skill die of each person who helps you, up to 3. Their successes add to yours. Helping costs them the same kind of action, slow or fast."), line("Passive", "ts-dice-passive", passive, el("span", "Reacting, not acting: cannot be pushed.")));
    options.insertBefore(el("div", "Each Step up raises your higher die first. Each Step down lowers your lower die first."), weapons);
    // Always in view, outside the folded options: players looked for it when about to press a skill.
    var style = stepper("Style", "style", 0, MAX_STYLE_SPEND);
    style.id = "ts-dice-style-line";
    // Above the buttons, so that they stay under the finger when it appears.
    var note = el("p", "", { id: "ts-dice-style-note" });
    var row = el("div", null, { id: "ts-dice-row" });
    row.append(style, options);
    var talent = el("button", "", { type: "button", id: "ts-dice-talent" });
    talent.addEventListener("click", spendOnTalent);
    p.append(tray, how, free, note, talent, row);
    document.body.appendChild(p);
    dice = { panel: p, tray: tray, box: box, head: head, detail: detail, push: push, again: again, free: free, label: label, freeA: freeA, freeB: freeB, options: options, set: set, shoot: shoot, melee: melee, thrown: thrown, drive: drive, swap: swap, datalink: datalink, passive: passive, helperButtons: helperButtons, clear: clear, weapons: weapons, talent: talent, cost: cost, weapon: weapon, shown: shown, style: style, note: note };
    dice.how = how;
    next = newOptions();
    showOptions();
    TSSheet.onChange(showStyle);
  }
  // Style can be set up to what the sheet has left, so this follows every change to the sheet. The Referee's roll has no sheet, and NPCs have no Style (core p.257).
  function showStyle() { if (dice) showOptions(); }
  function showOptions() {
    var has = freeRoll ? 0 : styleBoxes(true).length, set = [];
    next.style = Math.min(next.style, has);
    document.getElementById("ts-dice-style-up").disabled = next.style >= Math.min(has, MAX_STYLE_SPEND);
    dice.style.classList.toggle("ts-none", !has);
    dice.style.firstChild.textContent = has ? "Style" : "No Style to spend";
    dice.note.hidden = !next.style;
    dice.note.textContent = (next.style === has && has < MAX_STYLE_SPEND ? "That is all the Style you have: " : "Style: ") + "1 success each, but no push.";
    // Once some Style is set, so that the idle panel stays small. A solo character's Style for a talent is spent in the
    // journal's Crew panel, where the system's Edge is.
    dice.talent.hidden = freeRoll || !!link.journal || !next.style;
    dice.talent.textContent = "Spend " + next.style + " Style on a talent, not a roll";
    if (next.steps) set.push((next.steps > 0 ? "+" : "") + next.steps + (Math.abs(next.steps) === 1 ? " Step" : " Steps"));
    if (!freeRoll) {
      dice.shoot.value = next.shoot; dice.melee.value = next.melee; dice.datalink.value = next.datalink;
      // Points out the die of the sheet's own datalink. It stays a choice, as only some rolls are hacks.
      var own = window.TSSheet && window.TSSheet.datalinkDie;
      [].forEach.call(dice.datalink.options, function (o) { o.textContent = o.textContent.replace(" (yours)", "") + (o.value && Number(o.value) === own ? " (yours)" : ""); });
      dice.thrown.value = next.thrown; dice.drive.value = next.drive; dice.swap.value = next.swap;
      [dice.shoot, dice.melee].forEach(function (s) { if (s.value !== "normal") set.push(s.selectedOptions[0].textContent.split(":")[0]); });
      if (next.thrown) set.push("Weapon die");
      if (next.drive === "drone") set.push("Drone");
      if (next.swap) set.push("Own attribute");
      if (next.datalink) set.push("Hacking D" + next.datalink);
    }
    if (next.helpers.length) set.push("Helpers " + next.helpers.map(function (n) { return "D" + n; }).join(" "));
    if (next.passive) set.push("Passive");
    dice.passive.checked = next.passive;
    dice.shown.checked = next.shown;
    dice.set.textContent = set.join(", ") || "Standard";
    dice.set.classList.toggle("ts-standard", !set.length);
    document.getElementById("ts-dice-steps").textContent = (next.steps > 0 ? "+" : "") + next.steps;
    document.getElementById("ts-dice-style").textContent = next.style;
    dice.helperButtons.forEach(function (b) { b.disabled = next.helpers.length >= MAX_HELPERS; });
    dice.clear.hidden = !next.helpers.length;
  }
  // The panel shows with the sheet's roll targets, or for the Referee's roll for an NPC.
  function showDice() {
    var on = freeRoll || (rollerOn && modeOn && mode === "play");
    if (on && !dice) buildDice();
    if (!dice) return;
    dice.panel.hidden = !on;
    dice.free.hidden = !freeRoll;
    dice.how.hidden = dice.style.hidden = freeRoll;
    dice.weapons.hidden = freeRoll;
    document.body.classList.toggle("ts-dice-on", on);
  }
  // Another character, or another mode: forget the last result and the options.
  function resetDice() {
    rolling = 0;
    if (modeOn) freeRoll = false;
    if (!dice) return;
    next = null;
    next = newOptions();
    dice.tray.hidden = true;
    dice.options.open = false;
    showOptions();
  }
  function script(src) {
    return new Promise(function (resolve, reject) {
      var s = el("script", null, { src: src });
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  // Loads the 3D tray on the first roll. Without WebGL, or with reduced motion, there are only the words.
  function loadTray() {
    if (!trayReady) {
      trayReady = (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? Promise.reject(new Error("reduced motion")) :
        script("/dice-box-threejs-1.1.0.js").then(function () { return script("/dice-tray.js"); }).then(function () { return window.TSDiceTray.create("#ts-dice-box"); })
      ).catch(function () { dice.box.hidden = true; return null; });
    }
    return trayReady;
  }
  // Shows the dice landing, but never holds the result back for long if the 3D is slow or fails.
  function throwDice(rolled) {
    dice.box.classList.toggle("ts-many", rolled.length > 4);
    var late = new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 10000); });
    var thrown = loadTray().then(function (tray) { return tray && tray.roll(rolled).then(function () { return tray; }); }).catch(function () { return null; });
    return Promise.race([thrown, late]);
  }
  function say(headText, detailText, mishap) {
    dice.head.textContent = headText;
    dice.detail.textContent = detailText;
    dice.head.classList.toggle("ts-mishap", !!mishap);
    dice.box.classList.toggle("ts-mishap", !!mishap);
  }
  function startRoll(label) {
    rolling = ++rollCount;
    dice.tray.hidden = false;
    dice.options.open = false;
    dice.push.textContent = dice.again.textContent = "";
    say("Rolling", label);
    return rolling;
  }
  function refuse(message) { tell("Not rolled", message); }
  function tell(head, message) {
    dice.tray.hidden = false;
    dice.push.textContent = dice.again.textContent = "";
    say(head, message);
  }
  function sentence(parts) {
    return parts.filter(Boolean).map(function (t) { return t.charAt(0).toUpperCase() + t.slice(1); }).join(". ") + ".";
  }
  function diceText(list) {
    return list.map(function (d) { return (d.kind === "base" ? "" : (d.kind === "accuracy" ? "weapon" : d.kind) + " ") + "D" + d.size + " = " + d.value; }).join(", ");
  }
  var NPC_MISHAP = "a PC would take a Condition: for an NPC it is your call";
  function showResult(entry, note) {
    var r = entry.result, p = r.push, q = entry.request;
    var outcome, parts;
    var marked = marksSheet(entry), mishap = !p && !q.check && isMishap(r.dice), takes = takesCondition(entry);
    if (q.check) {
      outcome = checkOutcome(entry);
      parts = [entry.label + ": " + diceText(r.dice)].concat(outcome.slice(1));
      say(outcome[0], sentence(parts.concat(note)));
    } else {
      var n = p ? p.successes : r.successes;
      parts = [entry.label + (p ? " pushed" : "") + ": " + diceText(p ? p.after : r.dice) + (q.styleSpent ? ", " + q.styleSpent + " from Style" + (marked ? ", now off the sheet" : "") : "")];
      if (entry.systemEdge != null) parts.push("the system gains " + q.styleSpent + " Edge, now " + entry.systemEdge + (entry.systemEdge >= ${ARMED_AT} ? ": armed" : ""));
      if (q.pressure) parts.push(q.pressure.meter + " " + q.pressure.level + " takes " + stepsText(q.pressure.steps) + " off");
      if (r.zeroDice) parts.push("no dice left, so both D6 must succeed");
      if (r.style && !entry.npc) parts.push((marked ? "" : "gain ") + r.style + " Style from spare Steps" + (marked ? ", now on the sheet" : ""));
      if (p) {
        if (!p.success && marked) parts.push((takes ? CONDITION[takes] + " and " : "") + p.styleGained + " Style, now on the sheet");
        if (!p.success && marked && !q.attribute) parts.push("take a Condition: the book names none for a vehicle's Mnvr");
        if (!p.success && entry.npc) parts.push(NPC_MISHAP);
        else if (!p.success && !marked) parts.push("take a " + (p.condition ? p.condition + " " : "") + "Condition, and gain " + p.styleGained + " Style");
        if (p.reliability) parts.push("reliability D" + p.reliability.die + " = " + p.reliability.value + (p.reliability.drops ? ", drops 1 Step" : ", holds"));
        if (p.jam) parts.push("jam: a fast action to clear");
        if (p.fumble) parts.push("fumble: lose " + (entry.npc ? "the" : "your") + " next fast action");
        if (p.glitch) parts.push(glitchText(p.glitch));
      } else {
        if (r.ammo) parts.push(ammoText(r.ammo));
        if (mishap) {
          var physical = q.attribute === "body" || q.attribute === "flex";
          if (entry.npc) parts.push(NPC_MISHAP, "a mishap cannot be rolled again");
          else if (marked && takes) parts.push(CONDITION[takes] + ", now on the sheet", "a mishap cannot be pushed");
          else parts.push((q.attribute ? "take a " + (physical ? "physical" : "mental") + " Condition" : "take a Condition") + (q.gear ? " or drop the item's reliability 1 Step" : ""), "a mishap cannot be pushed");
        } else if (q.fabricantLowSkill && !q.styleSpent) parts.push("a Fabricant can only push a skill of D8 or better");
      }
      say(n ? n + (n === 1 ? " success" : " successes") + (mishap ? ", mishap" : "") : mishap ? "Mishap" : "Failed", sentence(parts.concat(n || mishap || r.zeroDice ? [] : "No success: you need 6 or higher on at least one die", note)), mishap);
    }
    if (!q.check && q.pride && !r.success) dice.detail.textContent += " Your Pride failed you: remove it, and play a full session before you choose another (p.31).";
    dice.push.textContent = "";
    dice.cost.textContent = entry.npc ? "The Referee pays ${NPC_REROLL} Edge to roll again for an NPC, except the weapon die (core p.257). The new result stands."
      : "Roll again, except accuracy and datalink dice. The new result stands. If it fails, you suffer a Condition and gain 1 Style. Any 1 is a fumble: you lose your next fast action, or your gear jams.";
    showReroll(entry);
    if (entry.npc && link.kind === "gm") {
      var seenBy = function () { dice.again.replaceChildren(el("p", "Players can see this in the Roll log.")); };
      if (entry.hidden) dice.again.append(showButton(entry, seenBy), " Only you can see this.");
      else seenBy();
    }
    if (canPride(entry)) dice.push.append(prideButton(entry), el("p", "If your Pride fits this moment, roll again with an extra D12, once a session. If it still fails, you lose your Pride."));
    if (!canPush(entry)) return;
    dice.push.appendChild(pushButton(entry, function (pushed, message) {
      if (pushed) { land(pushed, startRoll(entry.label)); return; }
      var mine = rollCount;
      fetchEntry(entry.id).then(function (fresh) { if (mine === rollCount && !dice.tray.hidden) showResult(fresh || entry, message); });
    }));
  }
  // The dice land, then the words appear. id: the roll this belongs to; a newer or reset one wins.
  function land(entry, id) {
    var shown = entry.result.push ? entry.result.push.after : entry.result.dice;
    return throwDice(shown).then(function (tray) {
      if (rolling !== id) return;
      rolling = 0;
      showResult(entry, "");
      if (tray) tray.mark(!entry.result.push && !entry.request.check && isMishap(entry.result.dice));
    });
  }
  // ---- The sheet does its own bookkeeping (ADR 0016) ----
  // Style and Conditions are ticked on the sheet as if by hand, so they save and show as always, and can be unticked.
  var CONDITION = ${JSON.stringify(CONDITIONS)};
  function sheetBox(key) { return document.querySelector('[data-k="' + key + '"]'); }
  function styleBoxes(on) {
    var sheet = TSSheet.collect(), found = [];
    for (var i = 0; i < 10; i++) if ((sheet["st" + i] === true) === on) found.push("st" + i);
    return found;
  }
  function takesCondition(entry) {
    var q = entry.request, p = entry.result.push;
    if (!q.attribute || q.check) return null;
    // After a mishap with an item in hand, the player may drop its reliability instead (core p.224).
    return (p ? !p.success : isMishap(entry.result.dice) && !q.gear) ? q.attribute : null;
  }
  var applied = []; // the boxes the last roll or push set, so a reroll can set them back
  // An Edit link only makes and pushes its own character's rolls. A Referee can push anyone's from the log, and roll with no
  // character at all, so there only what was rolled from the sheet on screen is marked on it.
  var rolledFrom = {}; // a roll's id: the path of the sheet it was made on
  function marksSheet(entry) { return loadedPath !== null && (link.kind === "edit" || rolledFrom[entry.id] === loadedPath); }
  function applyToSheet(entry) {
    if (!marksSheet(entry)) return;
    applied = [];
    function set(key) { sheetBox(key).click(); applied.push({ key: key, on: TSSheet.collect()[key] === true }); }
    var q = entry.request, p = entry.result.push, change = p ? p.styleGained : (entry.result.style || 0) - (q.styleSpent || 0);
    (change < 0 ? styleBoxes(true).slice(change) : styleBoxes(false).slice(0, change)).forEach(set);
    var attribute = takesCondition(entry);
    if (attribute && TSSheet.collect()[attribute + "c"] !== true) set(attribute + "c");
  }
  // ---- Rolling again, solo only (ADR 0014) ----
  // The Worker takes the roll and its Edge back and rolls again; then the sheet's boxes follow. One the player changed since stays.
  function showReroll(entry) {
    dice.again.textContent = "";
    if (!link.journal) return;
    var pushed = !!entry.result.push, spent = entry.request.styleSpent || 0;
    dice.again.append(button(pushed ? "Reroll the push" : "Reroll", warn, "ts-reroll-ask"));
    function button(text, run, id) { var b = el("button", text, { type: "button", id: id }); b.addEventListener("click", run); return b; }
    function warn() {
      var says = applied.map(function (a) { return a.key; }), conditions = says.filter(function (k) { return /c$/.test(k); }).map(function (k) { return CONDITION[k.slice(0, -1)]; });
      var gained = applied.filter(function (a) { return /^st/.test(a.key) && a.on; }).length;
      var back = [spent && "you get back the " + spent + " Style spent, and the system loses that Edge", gained && "the " + gained + " Style gained goes", conditions.length && conditions[0] + " is cleared"].filter(Boolean);
      var tick = el("input", null, { type: "checkbox", id: "ts-reroll-style" }), label = el("label");
      label.append(tick, "Spend the " + spent + " Style again");
      dice.again.textContent = "";
      dice.again.append(el("p", "Playing solo, you should usually go with the dice. A bad result is often where the story turns."), el("p", (back.length ? sentence(["everything goes back to how it was before the " + (pushed ? "push" : "roll") + ": " + back.join(", ")]) + " " : "") + "Anything you marked by hand stays."),
        spent ? label : "", button("Keep the roll", function () { showReroll(entry); document.getElementById("ts-reroll-ask").focus(); }, "ts-reroll-keep"), button("Reroll", function () { reroll(entry, tick.checked); }, "ts-reroll-go"));
      document.getElementById("ts-reroll-keep").focus();
    }
  }
  function reroll(entry, style) {
    if (rolling) return;
    var id = startRoll(entry.label);
    api("/api/rolls/" + entry.id + "/reroll", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ style: style }) }).then(function (res) {
      return res.json().then(function (data) { if (!res.ok) throw new Error(data.error); return data; });
    }).then(function (fresh) {
      applied.forEach(function (a) { if ((TSSheet.collect()[a.key] === true) === a.on) sheetBox(a.key).click(); });
      applyToSheet(fresh);
      return rolling === id ? land(fresh, id) : null;
    }).catch(function (e) {
      if (rolling !== id) return;
      rolling = 0;
      showResult(entry, "Not rolled again. " + (e.message || "Try again."));
    });
  }
  function sendRoll(body) {
    var id = startRoll(body.label);
    var as = freeRoll ? null : openedCharacterId();
    var from = freeRoll ? null : loadedPath;
    if (as) body.characterId = as;
    api("/api/rolls", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (entry) {
      rolledFrom[entry.id] = from;
      if (from === loadedPath) applyToSheet(entry); // before the dice land, so that leaving early loses nothing
      return rolling === id ? land(entry, id) : null;
    }).catch(function () {
      if (rolling !== id) return;
      rolling = 0;
      say("Not rolled", "The roll could not be made. Try again.");
    });
  }
  // The options that apply to any roll, used up by it.
  function withOptions(body) {
    body.modifier = next.steps;
    if (next.helpers.length) body.helpers = next.helpers;
    if (next.style) body.styleSpent = next.style;
    if (next.passive) body.passive = true;
    next = newOptions();
    showOptions();
    return body;
  }
  // Style spent on what the app does not roll: a talent, a talent Boosted for one use (core p.65), a kill shot (p.244).
  // It feeds the Referee's Edge like any other (p.257).
  function spendOnTalent() {
    if (rolling) return;
    var n = next.style, from = loadedPath, as = openedCharacterId(), body = { style: n };
    if (as) body.characterId = as;
    if (!window.confirm("Spend " + n + " Style on a talent, or on anything else that is not a roll? It comes off the sheet, and the Referee gains " + n + " Edge.")) return;
    dice.talent.disabled = true;
    api("/api/style", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      if (from !== loadedPath) return;
      styleBoxes(true).slice(-n).forEach(function (key) { sheetBox(key).click(); });
      next.style = 0;
      showOptions();
      tell(n + " Style spent", "It is off the sheet, and the Referee gains " + n + " Edge.");
    }).catch(function () { if (from === loadedPath) tell("Not spent", "The Style is still on the sheet. Check your connection and try again."); })
      .then(function () { dice.talent.disabled = false; });
  }
  function rollSkill(label, att, skill) {
    if (rolling) return;
    var sheet = TSSheet.collect();
    var fabricant = sheet.ht === "Fabricant";
    // A Broken Fabricant keeps operating (core p.249); ENDURE stays open for a lethal injury or fire (pp.245, 251).
    if (!fabricant && skill !== "endure" && isBroken(sheet)) { refuse("Broken: no skill rolls until you recover, except ENDURE to survive."); return; }
    var base = rollBase(sheet, att, skill), perks = TSSheet.perks;
    if (skill === "mv" && !base.size) { refuse("Fill in the vehicle's or drone's Mnvr die on the sheet first."); return; }
    var body = { label: label, dice: rollDice(sheet, base.size, skill) }, notes = [];
    if (base.att) body.attribute = base.att;
    if (base.name) notes.push(base.att.toUpperCase() + " by " + base.name);
    if (fabricant && !(dieSize(sheet[skill]) >= 8)) body.fabricantLowSkill = true;
    var attack = skill === "shoot" ? next.shoot : skill === "melee" ? next.melee : next.thrown && (skill === "agility" || skill === "stealth") ? "normal" : "none";
    if (attack !== "none") {
      var prefix = skill === "shoot" ? "rw" : skill === "melee" ? "mw" : next.thrown;
      var weapon = typedDie(sheet[prefix + "a"]);
      var ammo = skill === "shoot" ? typedDie(sheet.rwam) : null;
      if (skill !== "shoot" && skill !== "melee" && !weapon) { refuse("Fill in that weapon's Acc/Rel die on the sheet first."); return; }
      if (attack === "follow" && !ammo) { refuse("Fill in the ranged weapon's Ammo die on the sheet first."); return; }
      if (weapon || ammo || attack !== "normal") {
        body.attack = attack;
        body.gear = true;
      }
      if (weapon) { body.accuracyDie = weapon; body.reliabilityDie = weapon; }
      // Carbines and PDWs fire bursts without the ammo roll (core p.88).
      if (ammo && !(attack === "burst" && /carbine|pdw/i.test(sheet.rwn + " " + sheet.rwt))) body.ammoDie = ammo;
    }
    if (next.datalink && (skill === "datamine" || skill === "persuade" || skill === "mv")) body.datalinkDie = Number(next.datalink);
    // Steps that always apply. A Targeting Eye does nothing for a quick shot (core p.80).
    var always = (skill && perks.up[skill] || []).concat(base.att && perks.up[base.att] || []).filter(function (p) { return !(attack === "quick" && p.name === "Targeting Eye"); });
    always.forEach(function (p) { notes.push(p.name + (p.n > 0 ? " +" : " ") + p.n); });
    if (perks.twice.indexOf(base.att) >= 0 || perks.twice.indexOf(skill) >= 0) body.pushes = 2;
    withOptions(body);
    body.modifier = Math.max(-MAX_STEPS, Math.min(MAX_STEPS, always.reduce(function (sum, p) { return sum + p.n; }, body.modifier)));
    if (notes.length) body.label = (label + " (" + notes.join(", ") + ")").slice(0, 100);
    sendRoll(body);
  }
  function rollCheck(check) {
    if (rolling) return;
    var sheet = TSSheet.collect();
    var sizes = [];
    if (check === "firewall") {
      var points = parseInt(sheet.fw, 10) || 0;
      for (var i = 0; i < 10; i++) if (sheet["fwt" + i] === true) points--; // each Breach takes one
      for (var n = 0; n < Math.min(points, MAX_FIREWALL); n++) sizes.push(6);
    } else {
      var size = typedDie(sheet[ROLL_CHECKS[check].field]);
      if (size) sizes = [size, size];
    }
    if (!sizes.length) { refuse(check === "firewall" ? "No Firewall points left." : "There is no die in this box on the sheet."); return; }
    sendRoll({ label: ROLL_CHECKS[check].label, check: check, dice: sizes, modifier: 0 });
  }
  function rollFree() {
    if (rolling) return;
    var label = dice.label.value.trim();
    if (!label) { refuse("Say who or what the roll is for."); return; }
    var sizes = [dice.freeA.value, dice.freeB.value].filter(function (v) { return v !== ""; }).map(Number).sort(function (a, b) { return b - a; });
    var body = { label: label, dice: sizes, hidden: !next.shown };
    if (dice.weapon.value) body.accuracyDie = Number(dice.weapon.value);
    sendRoll(withOptions(body));
  }
  function rollForNpc() { resetDice(); freeRoll = true; showDice(); showOptions(); dice.label.focus(); }
  function showRollLog() {
    var d = rollDialog("ts-roll-log", "Roll log");
    var note = el("div", null, { id: "ts-roll-log-note", role: "status" });
    var body = el("div", "Loading...", { id: "ts-roll-log-body" });
    var refresh = el("button", "Refresh", { type: "button", id: "ts-roll-log-refresh" });
    var close = el("button", "Close", { type: "button" });
    close.addEventListener("click", function () { d.close(); });
    function load() {
      api("/api/rolls").then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      }).then(function (data) {
        body.textContent = "";
        if (!data.rolls.length) { body.textContent = "No rolls yet."; return; }
        var ul = el("ul");
        ul.style.cssText = "list-style:none;padding:0;margin:0 0 12px";
        data.rolls.forEach(function (entry) {
          var li = el("li", describeRoll(entry) + " (" + new Date(entry.createdAt).toLocaleTimeString() + ")");
          li.style.cssText = "padding:6px 0;border-bottom:1px solid #CDCBD8";
          if (canPush(entry)) {
            li.appendChild(document.createTextNode(" "));
            li.appendChild(pushButton(entry, function (pushed, message) {
              note.textContent = pushed ? "" : message;
              load();
            }));
          }
          if (entry.hidden) li.append(" Only you can see this. ", showButton(entry, load));
          ul.appendChild(li);
        });
        body.appendChild(ul);
      }, function () { body.textContent = "Could not load the roll log. Try again."; });
    }
    refresh.addEventListener("click", load);
    d.append(note, body, refresh, close);
    document.body.appendChild(d);
    d.showModal();
    load();
  }
  function addRoller() {
    if (document.getElementById("ts-roll-log-btn")) return; // a Join link becomes an Edit link in place
    document.head.appendChild(el("style", "@media print{#ts-roll-log-btn,#ts-roll-free-btn,#ts-roll-log{display:none!important}}.ts-target{cursor:pointer}.ts-target:focus-visible{outline:3px solid #E2643A;outline-offset:2px;border-radius:4px}.ts-target input:not(.tg):not([type=checkbox]):not([type=button]),.ts-target select{pointer-events:none}"));
    rollerOn = true;
    applyTargets();
    barButton("ts-roll-log-btn", "Roll log", showRollLog);
    if (link.kind === "gm") barButton("ts-roll-free-btn", "NPC roll", rollForNpc);
  }

  // ---- GM dashboard ----
  // #ts-gm covers the sheet and holds the Campaign's name and two tabs. #ts-gm-table is for play (ADR 0017): Edge, the
  // Game Meters, each character's state, rolls as they are made, Scenarios. #ts-gm-setup is for the rest: #ts-gm-invite
  // (the Join link), the Roster with #ts-gm-tools, the trash and #ts-gm-links (what replaces a link or clears the log).
  // Opening a character hides it all and shows #ts-gm-back. All text goes in with textContent, because names are player input.
  function el(tag, text, attrs) {
    var e = document.createElement(tag);
    if (text != null) e.textContent = text;
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }

  function startGm() {
    var gmStyle = el("style", "#ts-gm{position:fixed;inset:0;z-index:20;overflow:auto;background:#e8e8e8;color:#111;font:13px/1.5 Orbitron,sans-serif}" +
      "#ts-gm-page{box-sizing:border-box;max-width:1200px;margin:0 auto;min-height:100%;background:#fff;padding:20px 26px calc(var(--ts-bar,44px) + 24px)}" +
      "#ts-gm h1{font:italic 800 26px/1.2 Orbitron,sans-serif;margin:0;overflow-wrap:anywhere}#ts-gm h2{font-size:16px;margin:28px 0 8px;white-space:normal}#ts-gm-home{float:right;color:#111}#ts-gm h2 small{font:400 12px Orbitron,sans-serif;text-transform:none}" +
      "#ts-gm h3{font-size:14px;margin:16px 0 4px}#ts-gm h4{font-size:13px;margin:8px 0 4px}#ts-gm p{margin:4px 0 8px}#ts-gm .empty{color:#555}#ts-gm [hidden]{display:none!important}" +
      "#ts-gm button,#ts-gm-back,#ts-snap-banner button{min-height:36px;padding:4px 12px;border:1px solid #111;border-radius:0;background:#fff;color:#111;font:600 12px Orbitron,sans-serif;cursor:pointer}#ts-gm button:hover{background:#e3f5fd}#ts-gm button:disabled{opacity:.4;cursor:default}#ts-gm button.ts-main{background:#111;color:#fff}" +
      "#ts-gm input[type=text],#ts-gm input[type=email],#ts-gm textarea{box-sizing:border-box;width:100%;min-height:36px;padding:4px 8px;border:1px solid #111;border-radius:0;font:13px Orbitron,sans-serif}#ts-gm textarea{min-height:10rem}#ts-gm input[type=checkbox]{width:18px;height:18px;vertical-align:middle;accent-color:#111}" +
      "#ts-gm :focus-visible{outline:3px solid #00aeef;outline-offset:1px}" +
      ".ts-gm-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0}.ts-gm-row input[readonly]{flex:1 1 16rem;width:auto;min-width:0;font:13px monospace}" +
      "#ts-gm-invite{border:2px solid #111;padding:12px 16px;margin-top:16px}#ts-gm-invite h2{margin-top:0}" +
      "#ts-gm table{border-collapse:collapse;width:100%}#ts-gm th,#ts-gm td{border-bottom:1px solid #ccc;padding:8px;text-align:left}#ts-gm th{font-size:11px}#ts-gm td.num,#ts-gm th.num{text-align:right}#ts-gm td:last-child{white-space:nowrap;text-align:right}" +
      "#ts-gm ul{list-style:none;padding:0;margin:0 0 12px}#ts-gm li{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid #ccc}#ts-gm li span{flex:1 1 12rem}" +
      "#ts-gm form{max-width:40rem}#ts-gm form button{margin:8px 8px 0 0}#ts-gm form label{display:block;margin:6px 0}#ts-gm fieldset{margin:8px 0;border:1px solid #ccc}#ts-gm fieldset label{display:inline-block;margin-right:12px}" +
      // On a phone each character is a card: the labels come from the cells, as the heading row is hidden.
      "@media(max-width:760px){#ts-gm-page{padding-left:14px;padding-right:14px}#ts-gm li span{flex-basis:100%}#ts-gm button{min-height:40px}#ts-gm tr:first-child{display:none}#ts-gm tr{display:flex;flex-wrap:wrap;gap:0 16px;padding:10px 0;border-bottom:1px solid #111}" +
      "#ts-gm td,#ts-gm td.num,#ts-gm td:last-child{border:0;padding:2px 0;text-align:left;white-space:normal}#ts-gm td:empty{display:none}#ts-gm td:first-child,#ts-gm td:last-child{flex-basis:100%;font-weight:600}#ts-gm td:last-child button{margin-top:6px}#ts-gm td[data-label]:not(:first-child)::before{content:attr(data-label) ' ';color:#555;font-size:11px}}" +
      "#ts-gm-tabs{display:flex;margin:16px 0;border-bottom:2px solid #111}#ts-gm #ts-gm-tabs button{min-height:44px;min-width:7rem;border-bottom:0}#ts-gm #ts-gm-tabs [aria-pressed=true]{background:#111;color:#fff}" +
      "#ts-gm-gauges{display:flex;flex-wrap:wrap;gap:12px}.ts-gauge{flex:1 1 17rem;border:2px solid #111;padding:10px 14px}.ts-gauge h2{margin:0!important}.ts-gauge p{font-size:12px}.ts-gauge .ts-gm-row{margin:4px 0}.ts-gauge output{font:800 32px/1 Orbitron,sans-serif;min-width:3.5rem;text-align:center}#ts-gm .ts-gauge button{min-width:44px;font-size:16px}" +
      "#ts-gm-rolls .ts-roll-show{float:right;clear:right;margin:4px 0 0 8px}#ts-gm-npc{margin-bottom:8px}#ts-gm-live{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:0 24px}#ts-gm-crew{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(17rem,100%),1fr));gap:12px}" +
      ".ts-pc{border:1px solid #111;padding:10px 12px;display:flex;flex-direction:column;gap:6px}.ts-pc b{font-size:15px;overflow-wrap:anywhere}.ts-pc small{color:#444}.ts-pc dl{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin:0}.ts-pc dt{font-size:10px;color:#444}.ts-pc dd{margin:0;font-weight:800;font-size:16px}.ts-pc dd.ts-out{color:#a00}" +
      ".ts-tags{display:flex;flex-wrap:wrap;gap:6px}.ts-tags span{border:1px solid #111;padding:1px 8px;font-size:12px;font-weight:600}.ts-tags .ts-broken{background:#a00;border-color:#a00;color:#fff}.ts-pc header{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}" +
      "#ts-gm #ts-gm-rolls li{display:block;border-left:4px solid transparent;padding:6px 0 6px 8px}#ts-gm #ts-gm-rolls li.ts-new{border-left-color:#00aeef;background:#e3f5fd}#ts-gm-rolls strong{float:right;margin-left:8px}#ts-gm-rolls strong.ts-out{color:#a00}#ts-gm-rolls small{display:block;clear:both;color:#444;font-size:12px}" +
      "#ts-gm-cards article{border:2px solid #111;padding:10px 16px;max-width:44rem;margin-top:12px}#ts-gm-cards h3{margin-top:0}#ts-gm select{min-height:36px;max-width:100%;padding:4px 8px;border:1px solid #111;border-radius:0;background:#fff;color:#111;font:13px Orbitron,sans-serif}" +
      "#ts-gm-debrief{border:2px solid #111;padding:12px 16px;margin:12px 0}#ts-gm-debrief h2{margin-top:0}#ts-gm-debrief form{max-width:none}#ts-gm-debrief legend{font-weight:600}#ts-gm-debrief fieldset{border:0;border-bottom:1px solid #ccc;margin:0;padding:0 0 6px}#ts-gm-debrief legend{padding:8px 0 0}#ts-gm-debrief fieldset label{margin:0 20px 0 0;padding:6px 0}#ts-gm-totals{font-weight:600}" +
      "@media(max-width:760px){#ts-gm-live{display:block}.ts-gauge{flex-basis:100%;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;padding:4px 10px}.ts-gauge .ts-gm-row{flex-wrap:nowrap;margin:0}#ts-gm .ts-gauge h2{font-size:13px}.ts-gauge output{min-width:2.5rem;font-size:26px}.ts-gauge p{flex-basis:100%;margin:2px 0!important}}" +
      "#ts-snap-banner{position:fixed;top:0;left:0;right:0;z-index:40;display:flex;gap:12px;align-items:center;background:#a00;color:#fff;font:13px Orbitron,sans-serif;padding:8px 16px}#ts-snap-banner span{flex:1}body.ts-viewing{padding-top:var(--ts-snap,56px)}body.ts-viewing .bar{position:static}@media(max-width:760px){#ts-snap-banner{flex-wrap:wrap;gap:8px;padding:8px 14px;font-size:12px}#ts-snap-banner span{flex-basis:100%}}" +
      "#ts-gm-back{position:fixed;top:4px;left:8px;z-index:30;display:none}@media(max-width:760px){body.ts-gm-open .bar{padding-top:48px}}@media print{#ts-gm,#ts-gm-back,#ts-snap-banner{display:none!important}}");
    document.head.appendChild(gmStyle);

    var page = el("div", null, { id: "ts-gm" });
    var inner = el("div", null, { id: "ts-gm-page" });
    page.appendChild(inner);
    var heading = el("h1", "Your Campaign");
    var editName = el("button", "Change name", { type: "button", id: "ts-gm-rename" });
    editName.addEventListener("click", function () {
      editCampaign({ name: gmCampaign, kind: "campaign" }, linkHeaders(), function (now) {
        gmCampaign = heading.textContent = now.name;
        nameTab("");
      });
    });
    var invite = el("section", null, { id: "ts-gm-invite" });
    var tools = el("div", null, { id: "ts-gm-tools", "class": "ts-gm-row" });
    var add = el("button", "Add character", { type: "button" });
    var importBtn = el("button", "Import from a file", { type: "button", id: "ts-gm-import" });
    var importFile = fileInput("ts-gm-import-file");
    var ownBtn = el("button", "Import from my characters", { type: "button", id: "ts-gm-own" });
    tools.append(add, importBtn, ownBtn);
    var linksHost = el("section", null, { id: "ts-gm-links" });
    var newGm = el("button", "Replace Referee link", { type: "button" });
    var newJoin = el("button", "Replace Join link", { type: "button" });
    var session = el("button", "Start session", { type: "button", id: "ts-gm-session" });
    session.addEventListener("click", startSession);
    var clearLog = el("button", "Clear roll log", { type: "button", id: "ts-gm-clear-rolls" });
    clearLog.addEventListener("click", function () {
      if (!window.confirm("Clear the roll log? Every roll in this Campaign is deleted for everyone. This cannot be undone.")) return;
      clearLog.disabled = true;
      api("/api/rolls", { method: "DELETE" }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        var shown = document.getElementById("ts-roll-log-refresh");
        if (shown) shown.click();
      }).catch(function () { window.alert("Could not clear the roll log. Try again."); })
        .then(function () { clearLog.disabled = false; });
    });
    var linksRow = el("div", null, { "class": "ts-gm-row" });
    linksRow.append(newJoin, newGm, clearLog);
    linksHost.append(el("h2", "Links and log"), el("p", "Replace a link if it reached someone it should not have. The old one stops working at once."), linksRow);
    var partyLabel = el("label", " Players can see each other's name, Concept, Profession and Humanity type");
    var partyBox = el("input", null, { type: "checkbox", id: "ts-gm-party" });
    partyLabel.prepend(partyBox);
    tools.append(partyLabel);
    // The Join link stays here for the whole Campaign, because players join late and lose links.
    function showInvite(joinLink) {
      invite.replaceChildren(el("h2", "Invite players"));
      if (!joinLink) {
        invite.append(el("p", "The Join link you already sent still works, and appears here once a player opens it again. If you no longer have it, make a new one."));
        var make = el("button", "Make a new Join link", { type: "button" });
        make.addEventListener("click", function () { newJoin.click(); });
        invite.append(make);
        return;
      }
      var row = el("div", null, { "class": "ts-gm-row" });
      var input = el("input", null, { type: "text", id: "ts-gm-join", readonly: "", value: joinLink, "aria-label": "Join link" });
      input.addEventListener("focus", function () { input.select(); });
      var copy = makeCopy(input, joinLink, "Copy Join link");
      copy.className = "ts-main";
      row.append(input, copy);
      addShare(row, "Join " + (gmCampaign || "my Campaign"), joinLink);
      invite.append(el("p", "Send this one link to all your players. Each makes a character, gets a private link to it, and appears in the Roster below."), row);
    }
    var campaignId = null;
    function loadCampaign() {
      return api("/api/campaign").then(function (res) {
        if (!res.ok) throw httpError(res);
        return res.json();
      }).then(function (c) {
        gmCampaign = c.name;
        campaignId = c.id;
        heading.textContent = c.name;
        nameTab("");
        partyBox.checked = c.partyView === true;
        showInvite(c.joinLink);
      }).catch(function () { /* the Roster reports a dead link or no connection */ });
    }
    partyBox.addEventListener("change", function () {
      var want = partyBox.checked;
      partyBox.disabled = true;
      api("/api/campaign/party-view", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ on: want }) })
        .then(function (res) { if (!res.ok) throw new Error("HTTP " + res.status); return res.json(); })
        .then(function (b) { partyBox.checked = b.partyView; }, function () { partyBox.checked = !want; message.textContent = "Could not change the party view. Try again."; })
        .then(function () { partyBox.disabled = false; });
    });
    var message = el("p", "", { role: "alert" });
    var tableHost = el("div");
    var scenariosHost = el("section", null, { id: "ts-gm-scenarios" });
    var trashHost = el("section", null, { id: "ts-gm-trash" });
    var keep = link.token ? "Bookmark this page: its address is your Referee link. Keep it to yourself, because anyone who has it runs this Campaign."
      : "You opened it by signing in. Next time, sign in on the start page and open it from your list.";
    var setup = el("div", null, { id: "ts-gm-setup" });
    setup.append(el("p", "Referee dashboard. " + keep), editName, invite, el("h2", "Roster"), tools, tableHost, trashHost, linksHost, saveBox("Campaign", linkHeaders));

    // ---- The table (ADR 0017) ----
    var table = el("div", null, { id: "ts-gm-table" }), gauges = el("div", null, { id: "ts-gm-gauges" });
    var crewHost = el("div", null, { id: "ts-gm-crew" }), rollsHost = el("ul", null, { id: "ts-gm-rolls", role: "log", "aria-label": "Rolls" });
    var live = el("p", "", { role: "status", id: "ts-gm-state" });
    // A number with a button each side. The change is sent, not the total, so nothing that arrives meanwhile is lost.
    function gauge(key, title, most) {
      var box = el("section", null, { "class": "ts-gauge", id: "ts-gm-" + key }), row = el("div", null, { "class": "ts-gm-row" }), out = el("output", "0"), about = el("p");
      var less = el("button", "\u2212", { type: "button", "aria-label": title + " down 1" }), more = el("button", "+", { type: "button", "aria-label": title + " up 1" });
      less.addEventListener("click", function () { var by = {}; by[key] = -1; change(by); });
      more.addEventListener("click", function () { var by = {}; by[key] = 1; change(by); });
      row.append(less, out, more);
      box.append(el("h2", title), row, about);
      gauges.append(box);
      return { box: box, show: function (n, text) { out.textContent = n; about.textContent = text; less.disabled = n <= 0; more.disabled = n >= most; } };
    }
    var edge = gauge("edge", "Edge", 99), meters = { surveillance: gauge("surveillance", "Surveillance", ${MAX_METER}), survival: gauge("survival", "Survival", ${MAX_METER}) };
    var LEVEL = { surveillance: ["Watch", "Warning", "Alert"], survival: ["Moderate", "Stressful", "Harsh"] }, WORST = { surveillance: "Lockdown", survival: "Collapse" }, WEIGHS = { surveillance: "TECH and COOL", survival: "BODY and FLEX" };
    var metersLabel = el("p"), metersText = el("label", " Use Surveillance and Survival (optional, core p.258). From level 3 they take Steps off your players' rolls."), metersBox = el("input", null, { type: "checkbox", id: "ts-gm-meters" });
    metersText.prepend(metersBox);
    metersLabel.append(metersText);
    metersBox.addEventListener("change", function () { change({ meters: metersBox.checked }); });
    var sessionAt = null, debriefed = null; // times, as last told
    var asked = 0; // goes up with each change, so an answer that set out before it is not shown
    function change(body) { tell("PATCH", "", body); }
    function tell(method, path, body) {
      var mine = ++asked;
      api("/api/table" + path, { method: method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }).then(lifecycleJson).then(function (state) {
        message.textContent = "";
        if (mine === asked) showState(state);
      }).catch(function (e) { message.textContent = e.reason ? e.reason + "." : "Not changed. Check your connection and try again."; refresh(); });
    }
    function showState(state) {
      edge.show(state.edge, "Rises as players spend Style, on rolls or on talents. Take off what you spend (core p.257).");
      showCard(state);
      sessionAt = state.sessionAt;
      debriefed = state.debriefedAt;
      since.textContent = debriefed && debriefed > (sessionAt || 0) ? "Session ended. Press Start session when you next play." : sessionAt ? "Session started " + new Date(state.sessionAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "Press it when you begin: Edge lasts one session.";
      metersBox.checked = !!state.meters;
      ["surveillance", "survival"].forEach(function (m) {
        meters[m].box.hidden = !state.meters;
        if (!state.meters) return;
        var n = state.meters[m];
        meters[m].show(n, (n > 5 ? WORST[m] + ": " : LEVEL[m][n] || "") + (n > 2 ? stepsText(Math.min(n - 2, 3)) + " off " + WEIGHS[m] + " rolls" : ""));
      });
    }
    // ---- End of session: the core book's debrief (p.274) ----
    // One question at a time with a tick for each character, as a group talks it through. The questions come from the Worker.
    var endButton = el("button", "End session", { type: "button", id: "ts-gm-end" }), debriefHost = el("section", null, { id: "ts-gm-debrief" });
    debriefHost.hidden = true;
    endButton.addEventListener("click", function () {
      if (!rosterCharacters.length) { message.textContent = "No characters yet."; return; }
      endButton.disabled = true;
      message.textContent = "";
      api("/api/table/debrief").then(scenarioJson).then(showDebrief, function () { message.textContent = "Could not open the debrief. Check your connection and try again."; })
        .then(function () { endButton.disabled = false; });
    });
    function signed(n) { return !n ? "0" : (n < 0 ? "\u2212" : "+") + Math.abs(n); }
    function showDebrief(questions) {
      var form = el("form"), who = rosterCharacters.slice(), last = debriefed;
      var totals = el("p", "", { role: "status", id: "ts-gm-totals" }), problem = el("p", "", { role: "alert" });
      function ask(kind, i, text, gives) {
        var set = el("fieldset");
        set.append(el("legend", text + " (" + gives + ")"));
        who.forEach(function (c) {
          var label = el("label", " " + characterLabel(c));
          label.prepend(el("input", null, { type: "checkbox", "data-kind": kind, "data-row": i, "data-id": c.id }));
          set.append(label);
        });
        return set;
      }
      function rows(kind, id) { return [].map.call(form.querySelectorAll('input[data-kind="' + kind + '"][data-id="' + id + '"]:checked'), function (b) { return Number(b.dataset.row); }); }
      function add() {
        totals.textContent = who.map(function (c) {
          return characterLabel(c) + ": AP " + signed(rows("ap", c.id).length) + ", Rep " + signed(rows("rep", c.id).reduce(function (sum, i) { return sum + questions.rep[i].change; }, 0));
        }).join(". ") + ".";
      }
      form.append(el("h2", "Debrief"), el("p", "Talk through the session together, and tick who can answer yes. The AP and Rep go on the sheets when you finish. You have the last say: to give more, open the sheet afterwards (core p.274)."));
      if (last && last > (sessionAt || 0)) form.append(el("p", "This session already had its debrief, at " + whenText(last) + ". What you tick now is added to that."));
      form.append(el("h3", "Advancement Points"));
      questions.ap.forEach(function (q, i) { form.append(ask("ap", i, q, "AP +1")); });
      form.append(el("h3", "Reputation"));
      questions.rep.forEach(function (q, i) { form.append(ask("rep", i, q.text, "Rep " + signed(q.change))); });
      var give = el("button", "Finish: put AP and Rep on the sheets", { type: "submit", "class": "ts-main" }), cancel = el("button", "Not yet", { type: "button" });
      cancel.addEventListener("click", function () { close(); });
      form.append(totals, problem, give, cancel);
      form.addEventListener("change", add);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        give.disabled = true;
        problem.textContent = "";
        api("/api/table/debrief", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ last: last, members: who.map(function (c) { return { id: c.id, ap: rows("ap", c.id), rep: rows("rep", c.id) }; }) }) }).then(lifecycleJson).then(function (done) {
          asked++;
          showState(done);
          close(done.members);
          refresh();
        }, function (err) {
          give.disabled = false;
          problem.textContent = err.reason ? err.reason + ". Reload this page to see the sheets as they are." : "Not saved. Check your connection and try again. If a character was deleted meanwhile, press Not yet and start again.";
        });
      });
      function close(members) {
        debriefHost.replaceChildren();
        liveHost.hidden = cardsHost.hidden = scenariosHost.hidden = false;
        debriefHost.hidden = !members;
        if (members) debriefHost.append(el("h2", "Session over"), el("p", "Now on the sheets: " + members.map(function (m) { return characterLabel(m) + ", AP " + signed(m.ap) + " and Rep " + signed(m.rep); }).join("; ") + ". Your players can press Spend AP on their sheets. Edge is back to 0."));
        endButton.focus();
      }
      add();
      debriefHost.replaceChildren(form);
      debriefHost.hidden = false;
      liveHost.hidden = cardsHost.hidden = scenariosHost.hidden = true; // one thing at a time
      form.querySelector("input").focus();
    }
    // ---- Encounter cards and Downtime Events (core pp.257 and 268) ----
    var cardsHost = el("section", null, { id: "ts-gm-cards" }), cardShown = el("div", null, { "aria-live": "polite" }), cardRow = el("div", null, { "class": "ts-gm-row" });
    var place = el("select", null, { id: "ts-gm-place" }), placeLabel = el("label", "Where the characters are ", { "for": "ts-gm-place" });
    [["terminals", "Terminal or arcoplex, such as the Hub"], ["stations", "Orbital station or the NOR"], ["net", "Mesh, Overnet or Deep Web"], ["zones", "Zones or wastelands"]].forEach(function (p) { place.append(el("option", p[1], { value: p[0] })); });
    function cardButton(text, id, method, path, body) {
      var b = el("button", text, { type: "button", id: id });
      b.addEventListener("click", function () { tell(method, path, body && body()); });
      return b;
    }
    var drawEdge = cardButton("Draw for 1 Edge", "ts-gm-draw", "POST", "/encounter", function () { return { place: place.value }; });
    cardRow.append(drawEdge, cardButton("Draw for free", "ts-gm-draw-free", "POST", "/encounter", function () { return { place: place.value, free: true }; }), cardButton("Roll a Downtime Event", "ts-gm-downtime", "POST", "/downtime"));
    cardsHost.append(el("h2", "Encounters and downtime"), el("p", "About one random encounter a shift is usual, and you may add more for Edge. Only you see the card."), placeLabel, place, cardRow, cardShown);
    var cardNow = "";
    function showCard(state) {
      var c = state.card, now = JSON.stringify(c);
      drawEdge.disabled = state.edge < 1;
      if (now === cardNow) return;
      cardNow = now;
      cardShown.replaceChildren();
      if (!c) return;
      var box = el("article"), moves = ["surveillance", "survival"].filter(function (m) { return c[m]; }).map(function (m) { return (m === "survival" ? "Survival " : "Surveillance ") + signed(c[m]); }).join(", ");
      box.append(el("h3", c.name + (c.card ? " " + c.card : "")), el("p", c.text));
      if (c.about) box.append(el("p", c.about));
      if (moves) box.append(el("p", moves + (state.meters ? ", already counted above." : ". You are not using the meters, so this changes nothing.")));
      box.append(cardButton("Put away", "ts-gm-card-away", "DELETE", "/card"));
      cardShown.append(box);
    }
    // Replaces what is in host, and puts the keyboard back on the same button.
    function redraw(host, items) {
      var on = host.contains(document.activeElement) && document.activeElement.getAttribute("aria-label");
      host.replaceChildren.apply(host, items);
      if (on) [].forEach.call(host.querySelectorAll("button"), function (b) { if (b.getAttribute("aria-label") === on) b.focus(); });
    }
    function showCrew(characters) {
      redraw(crewHost, characters.length ? characters.map(function (c) {
        var card = el("section", null, { "class": "ts-pc" }), stats = el("dl"), tags = el("div", null, { "class": "ts-tags" });
        [["Health", c.health, c.healthMax], ["Resolve", c.resolve, c.resolveMax], ["Firewall", c.firewall, c.firewallMax], ["Style", c.style]].forEach(function (s) {
          var pair = el("div");
          pair.append(el("dt", s[0]), el("dd", s[1] == null ? "none" : s[1] + (s[2] ? "/" + s[2] : ""), s[1] === 0 && s[0] !== "Style" ? { "class": "ts-out" } : {}));
          stats.append(pair);
        });
        if (c.health === 0 || c.resolve === 0 || c.conditions.length === 4) tags.append(el("span", "Broken", { "class": "ts-broken" }));
        c.conditions.forEach(function (a) { tags.append(el("span", CONDITION[a])); });
        var open = el("button", "Open", { type: "button", "aria-label": "Open the sheet of " + (c.name || "unnamed character") });
        open.addEventListener("click", function () { openCharacter(c.id); });
        var top = el("header"), who = el("div");
        who.append(el("b", characterLabel(c)), el("br"), el("small", [c.concept, c.profession].filter(Boolean).join(" / ")));
        top.append(who, open);
        card.append(top, stats);
        if (tags.childNodes.length) card.append(tags);
        return card;
      }) : [el("p", "No characters yet. Send your players the Join link, under Setup.", { "class": "empty" })]);
    }
    var seen = null; // the rolls already shown, by id, so that new ones stand out
    function showRolls(rolls) {
      var before = seen;
      seen = {};
      redraw(rollsHost, rolls.length ? rolls.map(function (entry) {
        var r = entry.result, n = (r.push || r).successes, start = entry.roller + ", " + entry.label + ": ";
        var outcome = entry.request.check ? checkOutcome(entry)[0] : n ? n + (n === 1 ? " success" : " successes") : !r.push && isMishap(r.dice) ? "Mishap" : "Failed";
        var li = el("li", null, before && before[entry.id] !== (r.push ? 2 : 1) ? { "class": "ts-new" } : {});
        seen[entry.id] = r.push ? 2 : 1;
        if (entry.hidden) li.append(showButton(entry, refresh));
        li.append(el("strong", outcome, !entry.request.check && !n ? { "class": "ts-out" } : {}), el("b", entry.roller), " " + entry.label + (entry.hidden ? " (only you see this)" : ""), el("small", new Date(entry.createdAt).toLocaleTimeString() + " " + describeRoll(entry).slice(start.length)));
        return li;
      }) : [el("li", "No rolls yet this session. They appear here as your players make them.", { "class": "empty" })]);
    }

    var tabs = el("div", null, { id: "ts-gm-tabs" }), tabButtons = {}, tab = null;
    function openTab(name) {
      tab = name;
      table.hidden = name !== "table";
      setup.hidden = name !== "setup";
      Object.keys(tabButtons).forEach(function (k) { tabButtons[k].setAttribute("aria-pressed", String(k === name)); });
    }
    [["table", "Table"], ["setup", "Setup"]].forEach(function (t) {
      tabButtons[t[0]] = el("button", t[1], { type: "button", id: "ts-gm-tab-" + t[0] });
      tabButtons[t[0]].addEventListener("click", function () { openTab(t[0]); });
      tabs.append(tabButtons[t[0]]);
    });
    var liveHost = el("div", null, { id: "ts-gm-live" }), crewSide = el("section"), rollSide = el("section"), sessionRow = el("div", null, { "class": "ts-gm-row" }), since = el("span");
    crewSide.append(el("h2", "Characters"), crewHost);
    var npc = el("button", "Roll for an NPC", { type: "button", id: "ts-gm-npc" });
    npc.addEventListener("click", rollForNpc);
    rollSide.append(el("h2", "Rolls"), npc, rollsHost);
    liveHost.append(crewSide, rollSide);
    sessionRow.append(session, endButton, since);
    table.append(live, sessionRow, debriefHost, gauges, metersLabel, liveHost, cardsHost, scenariosHost);
    openTab("table");
    inner.append(el("a", "Start page", { id: "ts-gm-home", href: "/" }), heading, message, tabs, table, setup);
    var back = el("button", "Back to Roster", { type: "button", id: "ts-gm-back" });
    document.body.append(page, back);

    var COLUMNS = [
      ["Name", function (c) { return c.name || "(unnamed)"; }],
      ["Concept / Profession", function (c) { return [c.concept, c.profession].filter(Boolean).join(" / "); }],
      ["Humanity type", function (c) { return c.humanityType; }],
      ["Social status", function (c) { return c.socialStatus; }],
      ["Health", function (c) { return c.health; }, true],
      ["Resolve", function (c) { return c.resolve; }, true],
      ["Firewall", function (c) { return c.firewall; }, true],
      ["Rep", function (c) { return c.rep; }, true],
      ["Cred", function (c) { return c.cred; }],
      ["Last saved", function (c) { return new Date(c.updatedAt).toLocaleString(); }]
    ];

    var rosterCharacters = [];
    function renderRoster(characters) {
      rosterCharacters = characters;
      tableHost.textContent = "";
      if (!characters.length) {
        tableHost.appendChild(el("p", "No characters yet. Players appear here as they join with the Join link above. You can also add one yourself.", { class: "empty" }));
        return;
      }
      var table = el("table");
      var head = el("tr");
      COLUMNS.forEach(function (c) { head.appendChild(el("th", c[0], c[2] ? { class: "num" } : {})); });
      head.appendChild(el("th", ""));
      table.appendChild(head);
      characters.forEach(function (c) {
        var row = el("tr");
        COLUMNS.forEach(function (col) {
          var value = col[1](c);
          row.appendChild(el("td", value == null ? "" : String(value), Object.assign({ "data-label": col[0] }, col[2] ? { class: "num" } : {})));
        });
        var open = el("button", "Open", { type: "button", "aria-label": "Open " + (c.name || "unnamed character") });
        open.addEventListener("click", function () { openCharacter(c.id); });
        var exp = el("button", "Export", { type: "button", "aria-label": "Export " + (c.name || "unnamed character") });
        exp.addEventListener("click", function () { exportCharacter(c); });
        var reissue = el("button", "New Edit link", { type: "button", "aria-label": "New Edit link for " + (c.name || "unnamed character") });
        reissue.addEventListener("click", function () {
          reissueLink(reissue, "/api/roster/characters/" + encodeURIComponent(c.id) + "/reissue", "editLink",
            "Replace the Edit link for " + (c.name || "this character") + "? The old link stops working immediately, so the player cannot open the character until you send them the new one.",
            { title: "New Edit link", text: "Send this link to the player now. It is shown to you once, and the old link no longer works.", button: "I have copied it" });
        });
        var del = el("button", "Delete", { type: "button", "aria-label": "Delete " + (c.name || "unnamed character") });
        del.addEventListener("click", function () {
          moveToTrash(del, "/api/roster/characters/" + encodeURIComponent(c.id),
            "Delete " + (c.name || "this character") + "? It goes to the trash for " + TRASH_DAYS + " days and can be restored from there. Its Edit link stops working until then. After " + TRASH_DAYS + " days the character and its Snapshots are permanently removed, including from Scenarios that are still in use.",
            showRoster);
        });
        var cell = el("td");
        cell.append(open, " ", exp, " ", reissue, " ", del);
        row.appendChild(cell);
        table.appendChild(row);
      });
      tableHost.appendChild(table);
    }

    // ---- Scenarios (ticket 8) ----
    // A list in creation order under the Roster, a name box to create one, and an
    // editor form (name, notes, one tick box per Roster character) with an
    // explicit Save. Separate from #ts-gm-tools.
    var scenarioMessage = el("p", "", { role: "alert" });
    function scenarioFail(text) { scenarioMessage.textContent = text; }
    function scenarioJson(res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }
    // Like scenarioJson, but a 409 carries the server's reason (for example a participant in the trash).
    function lifecycleJson(res) {
      if (res.ok) return res.json();
      return res.json().then(function (b) { return b; }, function () { return {}; }).then(function (b) {
        var e = new Error("HTTP " + res.status);
        if (res.status === 409 && b && typeof b.error === "string") e.reason = b.error;
        throw e;
      });
    }
    function showScenarios() {
      api("/api/scenarios").then(scenarioJson).then(function (body) {
        renderScenarios(body.scenarios);
      }, function () { scenarioFail("Could not load the Scenarios."); });
    }
    function characterLabel(c) { return c.name || "(unnamed)"; }
    function renderScenarios(scenarios) {
      scenariosHost.textContent = "";
      scenarioMessage.textContent = "";
      scenariosHost.appendChild(el("h2", "Scenarios"));
      if (!scenarios.length) scenariosHost.appendChild(el("p", "No Scenarios yet. A Scenario saves each character as they are at the start and at the end.", { class: "empty" }));
      var ul = el("ul");
      scenarios.forEach(function (sc) {
        var li = el("li");
        var count = sc.participants.length;
        li.append(el("span", sc.name + " (" + count + (count === 1 ? " character)" : " characters)")));
        var open = el("button", "Open", { type: "button", "aria-label": "Open Scenario " + sc.name });
        open.addEventListener("click", function () { renderEditor(sc); });
        li.appendChild(open);
        ul.appendChild(li);
      });
      scenariosHost.appendChild(ul);
      var form = el("form");
      var label = el("label", "New Scenario name ");
      var name = el("input", null, { type: "text", maxlength: "100", required: "required" });
      label.appendChild(name);
      var create = el("button", "Create Scenario", { type: "submit" });
      form.append(label, create);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        create.disabled = true;
        api("/api/scenarios", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: name.value })
        }).then(scenarioJson).then(function (sc) {
          renderEditor(sc);
        }, function () { scenarioFail("Could not create the Scenario (a name of 1 to 100 characters is needed)."); create.disabled = false; });
      });
      scenariosHost.append(form, scenarioMessage);
    }
    var STATUS_WORDS = { not_started: "Not started", running: "Running", ended: "Ended" };
    function renderEditor(sc) {
      scenariosHost.textContent = "";
      scenariosHost.appendChild(el("h2", "Scenario"));
      scenariosHost.appendChild(el("p", "Status: " + STATUS_WORDS[sc.status], { class: "scenario-status" }));
      var form = el("form");
      var nameLabel = el("label", "Name ");
      var name = el("input", null, { type: "text", maxlength: "100", required: "required" });
      name.value = sc.name;
      nameLabel.appendChild(name);
      var notesLabel = el("label", "Notes ");
      var notes = el("textarea", null, { maxlength: "20000" });
      notes.value = sc.notes;
      notesLabel.appendChild(notes);
      var who = el("fieldset");
      who.appendChild(el("legend", "Characters taking part"));
      var boxes = [];
      if (!rosterCharacters.length) who.appendChild(el("span", "No characters in the Roster yet.", { class: "empty" }));
      rosterCharacters.forEach(function (c) {
        var l = el("label");
        var box = el("input", null, { type: "checkbox" });
        box.checked = sc.participants.indexOf(c.id) !== -1;
        box.disabled = sc.status !== "not_started"; // fixed once started: every participant has both Snapshots
        boxes.push([c.id, box]);
        l.append(box, document.createTextNode(" " + characterLabel(c)));
        who.appendChild(l);
      });
      var saveButton = el("button", "Save Scenario", { type: "submit" });
      var close = el("button", "Back to Scenarios", { type: "button" });
      close.addEventListener("click", showScenarios);
      var msg = el("p", "", { role: "status" });
      var delScenario = el("button", "Delete Scenario", { type: "button" });
      delScenario.addEventListener("click", function () {
        moveToTrash(delScenario, "/api/scenarios/" + encodeURIComponent(sc.id),
          "Delete the Scenario " + sc.name + "? It goes to the trash for " + TRASH_DAYS + " days and can be restored from there.",
          function () { showScenarios(); showTrash(); });
      });
      var startButton = el("button", "Start Scenario", { type: "button", id: "ts-scn-start" });
      var endButton = el("button", "End Scenario", { type: "button", id: "ts-scn-end" });
      startButton.hidden = sc.status !== "not_started";
      endButton.hidden = sc.status !== "running";
      form.append(nameLabel, notesLabel, who, saveButton, close, startButton, endButton, delScenario, msg);
      // Participants are only sent while the Scenario has not started (the server refuses them after).
      function patchForm() {
        var body = { name: name.value, notes: notes.value };
        if (sc.status === "not_started") {
          body.participants = boxes.filter(function (b) { return b[1].checked; }).map(function (b) { return b[0]; });
        }
        return api("/api/scenarios/" + encodeURIComponent(sc.id), {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body)
        }).then(scenarioJson);
      }
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        saveButton.disabled = true;
        msg.textContent = "Saving...";
        patchForm().then(function (saved) {
          sc = saved;
          name.value = saved.name;
          msg.textContent = "Saved";
        }, function () { msg.textContent = "Could not save the Scenario. Check the name (1 to 100 characters) and try again."; })
          .then(function () { saveButton.disabled = false; });
      });

      // Start and End save the form first, then freeze the Snapshots on the server in one step.
      function lifecycle(action, question) {
        if (!window.confirm(question)) return;
        saveButton.disabled = startButton.disabled = endButton.disabled = true;
        msg.textContent = action === "start" ? "Starting..." : "Ending...";
        patchForm().then(function () {
          return api("/api/scenarios/" + encodeURIComponent(sc.id) + "/" + action, { method: "POST" });
        }).then(lifecycleJson).then(renderEditor, function (e) {
          msg.textContent = e && e.reason ? e.reason : "Could not " + action + " the Scenario. It may have changed; go back to the list and open it again.";
          saveButton.disabled = startButton.disabled = endButton.disabled = false;
        });
      }
      startButton.addEventListener("click", function () {
        lifecycle("start", "Start " + name.value + "? A start Snapshot of each ticked character is frozen now, and the characters taking part cannot be changed afterwards.");
      });
      endButton.addEventListener("click", function () {
        lifecycle("end", "End " + name.value + "? An end Snapshot of each participant is frozen now. This cannot be undone.");
      });
      scenariosHost.appendChild(form);

      var snapHost = el("section", null, { id: "ts-gm-snapshots" });
      scenariosHost.appendChild(snapHost);
      if (sc.status === "not_started") snapHost.appendChild(el("p", "Snapshots are frozen when the Scenario starts and ends.", { class: "empty" }));
      else showSnapshots(sc, snapHost);
    }

    // ---- Snapshots (ticket 10) ----
    // Per participant, their start and end Snapshots with View (a read-only sheet) and
    // Restore (replaces the live character, after a confirmation).
    function whenText(ms) { return new Date(ms).toLocaleString(); }
    function showSnapshots(sc, host) {
      host.appendChild(el("h3", "Snapshots"));
      var msg = el("p", "", { role: "status" });
      api("/api/scenarios/" + encodeURIComponent(sc.id) + "/snapshots").then(scenarioJson).then(function (body) {
        if (!body.snapshots.length) host.appendChild(el("p", "No participants, so no Snapshots.", { class: "empty" }));
        sc.participants.forEach(function (characterId) {
          var found = rosterCharacters.filter(function (c) { return c.id === characterId; })[0];
          var label = found ? characterLabel(found) : "(unknown character)";
          host.appendChild(el("h4", label));
          var ul = el("ul");
          ["start", "end"].forEach(function (kind) {
            var snap = body.snapshots.filter(function (s) { return s.characterId === characterId && s.kind === kind; })[0];
            if (!snap) return;
            var li = el("li");
            var word = kind === "start" ? "Start" : "End";
            li.append(el("span", word + " Snapshot, taken " + whenText(snap.takenAt) + " (revision " + snap.rev + ")"));
            var view = el("button", "View", { type: "button", "aria-label": "View " + word + " Snapshot of " + label });
            view.addEventListener("click", function () { viewSnapshot(sc, snap, label, msg); });
            var restore = el("button", "Restore", { type: "button", "aria-label": "Restore " + label + " from " + word + " Snapshot" });
            restore.addEventListener("click", function () { restoreSnapshot(snap, label, word, restore, msg); });
            li.append(view, restore);
            ul.appendChild(li);
          });
          host.appendChild(ul);
        });
        host.appendChild(msg);
      }, function () { host.appendChild(el("p", "Could not load the Snapshots.", { role: "alert" })); });
    }

    function restoreSnapshot(snap, label, word, button, msg) {
      if (!window.confirm("Restore " + label + " from the " + word.toLowerCase() + " Snapshot taken " + whenText(snap.takenAt) +
        "? This replaces the live sheet with the Snapshot. Changes made since are lost from the live sheet (the Snapshot is kept), and anyone with the character open will be asked to reload.")) return;
      button.disabled = true;
      msg.textContent = "Restoring...";
      api("/api/snapshots/" + encodeURIComponent(snap.id) + "/restore", { method: "POST" }).then(scenarioJson).then(function (body) {
        msg.textContent = "Restored " + label + " from the " + word.toLowerCase() + " Snapshot (now revision " + body.rev + ").";
        return readTable();
      }).catch(function () { msg.textContent = "Could not restore " + label + "."; })
        .then(function () { button.disabled = false; });
    }

    // Read-only view: the Snapshot is loaded into the sheet with every input disabled,
    // clicks and edits swallowed, and no change listener, so nothing is ever saved.
    var viewing = null;
    function blockEdits(e) {
      if (viewing && !e.target.closest('[id^="ts-"]')) { e.stopImmediatePropagation(); e.preventDefault(); }
    }
    ["click", "input", "change"].forEach(function (t) { window.addEventListener(t, blockEdits, true); });

    function viewSnapshot(sc, snap, label, msg) {
      msg.textContent = "Loading Snapshot...";
      api("/api/snapshots/" + encodeURIComponent(snap.id)).then(scenarioJson).then(function (body) {
        msg.textContent = "";
        page.style.display = "none";
        back.style.display = "none";
        stopEditing(); // no character is open, so nothing listens or saves while a Snapshot is shown
        TSSheet.view = "full"; // a Snapshot is a record, and the view cannot be switched while clicks are swallowed
        TSSheet.apply(body.sheet);
        var disabled = [];
        document.querySelectorAll("input,select,textarea,button").forEach(function (c) {
          if (c.closest('[id^="ts-"]') || c.disabled) return;
          c.disabled = true; disabled.push(c);
        });
        var builder = document.getElementById("bld");
        var builderDisplay = builder ? builder.style.display : "";
        if (builder) builder.style.display = "none";
        var banner = el("div", null, { id: "ts-snap-banner", role: "alert" });
        var word = snap.kind === "start" ? "start" : "end";
        banner.append(el("span", "Read-only Snapshot: " + label + ", " + word + " of " + sc.name + ", taken " + whenText(snap.takenAt) + ". This is not the live character and cannot be edited."));
        var done = el("button", "Back to Scenario", { type: "button" });
        banner.appendChild(done);
        document.body.classList.add("ts-viewing");
        document.body.appendChild(banner);
        document.body.style.setProperty("--ts-snap", banner.offsetHeight + "px"); // the sheet starts below it, however it wraps
        setStatus("Viewing a Snapshot (read-only)");
        viewing = true;
        done.addEventListener("click", function () {
          viewing = null;
          banner.remove();
          document.body.classList.remove("ts-viewing");
          disabled.forEach(function (c) { c.disabled = false; });
          stopEditing(); // clear the Snapshot off the sheet: it is never shown as a live character
          if (builder) builder.style.display = builderDisplay;
          page.style.display = "";
          setStatus("Roster loaded");
          api("/api/scenarios/" + encodeURIComponent(sc.id)).then(scenarioJson).then(renderEditor, showScenarios);
        });
      }, function () { msg.textContent = "Could not load that Snapshot."; });
    }

    // ---- Trash (ticket 11) ----
    // Delete asks first, then moves the item to the trash. The Trash section lists
    // deleted characters and Scenarios with the days left, each with a Restore button.
    var TRASH_DAYS = 30;
    function moveToTrash(button, path, question, done) {
      if (!window.confirm(question)) return;
      button.disabled = true;
      api(path, { method: "DELETE" }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        done();
      }, function () { message.textContent = "Could not delete that item."; })
        .then(function () { button.disabled = false; });
    }
    function showTrash() {
      api("/api/trash").then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      }).then(function (body) {
        trashHost.textContent = "";
        trashHost.hidden = !body.items.length;
        trashHost.appendChild(el("h2", "Trash"));
        var ul = el("ul");
        body.items.forEach(function (item) {
          var isCharacter = item.kind === "character";
          var label = (isCharacter ? "Character: " : "Scenario: ") + (item.name || "(unnamed)");
          var li = el("li");
          var left = item.daysLeft + (item.daysLeft === 1 ? " day left" : " days left");
          var note = isCharacter ? "; after that the character and its Snapshots are permanently removed" : "";
          li.appendChild(el("span", label + " (" + left + note + ")"));
          var restore = el("button", "Restore", { type: "button", "aria-label": "Restore " + label });
          restore.addEventListener("click", function () {
            restore.disabled = true;
            api("/api/trash/" + (isCharacter ? "characters/" : "scenarios/") + encodeURIComponent(item.id) + "/restore", { method: "POST" }).then(function (res) {
              if (!res.ok) throw new Error("HTTP " + res.status);
              showRoster();
            }, function () { message.textContent = "Could not restore that item."; restore.disabled = false; });
          });
          li.appendChild(restore);
          ul.appendChild(li);
        });
        trashHost.appendChild(ul);
      }, function () { message.textContent = "Could not load the trash."; });
    }

    // Downloads the stored sheet, nothing else: the file the standalone "Load from file" accepts.
    function exportCharacter(c) {
      api("/api/roster/characters/" + encodeURIComponent(c.id)).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      }).then(function (body) {
        var a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify(body.sheet)], { type: "application/json" }));
        a.download = (c.name || "character").replace(/[^\\w-]+/g, "_") + ".terminal-state.json";
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
      }, function () { message.textContent = "Could not export that character."; });
    }

    function showRoster() {
      stopEditing();
      back.style.display = "none";
      page.style.display = "";
      message.textContent = "";
      document.body.classList.remove("ts-gm-open");
      retryLoad = showRoster;
      setStatus("Loading Roster...", "saving");
      loadCampaign();
      readTable().then(function (body) {
        if (!opened) openTab(body.characters.length ? "table" : "setup"); // nobody to watch yet: invite them first
        opened = true;
        setStatus("Roster loaded");
        showScenarios();
        showTrash();
      }, function (e) {
        if (e.status === 401) { linkProblem("gm"); return; }
        message.textContent = "Could not load the Roster. Check your connection.";
        setStatus("Could not load the Roster, click to retry", "failed");
      });
    }
    // Players join, roll and change while the Referee watches: ask for the table every few seconds, less often once
    // nothing has happened for a while, and never from a hidden tab (ADR 0017).
    var opened = false, shown = "", shownRolls = "", changedAt = Date.now(), asking = false, ticks = 0;
    function readTable() {
      var mine = asked;
      return api("/api/table").then(function (res) {
        if (!res.ok) throw httpError(res);
        return res.json();
      }).then(function (body) {
        if (mine === asked) showState(body);
        var now = JSON.stringify(body.characters), rolls = JSON.stringify(body.rolls);
        if (now !== shown || rolls !== shownRolls) changedAt = Date.now();
        if (now !== shown) { shown = now; renderRoster(body.characters); showCrew(body.characters); }
        if (rolls !== shownRolls) { shownRolls = rolls; showRolls(body.rolls); }
        live.textContent = "";
        return body;
      });
    }
    function refresh() {
      if (document.hidden || page.style.display === "none" || !opened || asking) return;
      var known = rosterCharacters.map(function (c) { return c.id; });
      asking = true;
      readTable().then(function (body) {
        var joined = body.characters.filter(function (c) { return known.indexOf(c.id) < 0; });
        if (joined.length && page.style.display !== "none") setStatus(joined.length === 1 ? (joined[0].name || "A new character") + " joined" : joined.length + " characters joined");
      }).catch(function () { live.textContent = "Not up to date: the connection was lost. Trying again."; }).then(function () { asking = false; });
    }
    setInterval(function () { if (Date.now() - changedAt < 600000 || ++ticks % 5 === 0) refresh(); }, 3000);
    document.addEventListener("visibilitychange", refresh);

    function openCharacter(id) {
      characterPath = "/api/roster/characters/" + encodeURIComponent(id);
      retryLoad = function () { openCharacter(id); };
      hideConflict();
      stopEditing(); // nothing of a previous character or Snapshot stays on the sheet
      page.style.display = "none";
      back.style.display = "block";
      document.body.classList.add("ts-gm-open");
      loadCharacter().then(function () {
        if (status.dataset.state !== "failed") return;
        page.style.display = ""; back.style.display = "none";
        if (!shown) showRoster(); // the page started at this character
      });
    }

    // What New session does on one sheet, for every character. The sheet works out each starting Style, and only what a
    // session resets is changed. The sheet is behind the dashboard and nothing listens to it, so using it saves nothing.
    var SESSION_KEYS = /^(st[0-9]|cc[0-5]|pdx)$/;
    function resetForSession(id, tries) {
      var path = "/api/roster/characters/" + encodeURIComponent(id);
      return api(path).then(scenarioJson).then(function (body) {
        TSSheet.apply(body.sheet);
        TSSheet.newSession();
        var after = TSSheet.collect(), sheet = body.sheet;
        TSSheet.apply({});
        Object.keys(after).forEach(function (k) { if (SESSION_KEYS.test(k)) sheet[k] = after[k]; });
        return api(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ sheet: sheet, baseRev: body.rev }) });
      }).then(function (res) {
        if (res.status === 409 && tries > 1) return resetForSession(id, tries - 1); // the player saved in between: read it again
        if (!res.ok) throw httpError(res);
      });
    }
    function startSession() {
      var all = rosterCharacters.slice(), failed = [];
      if (!all.length) { message.textContent = "No characters yet."; return; }
      if (!window.confirm("Start a new session for " + (all.length === 1 ? characterLabel(all[0]) : "all " + all.length + " characters") + "? Style goes back to its start, credit checks and Pride are ready again, and your Edge goes to 0.")) return;
      page.inert = true; // the sheets go through the page one by one, so nothing may be opened meanwhile
      setStatus("Starting the session...", "saving");
      api("/api/table/session", { method: "POST" }).then(scenarioJson).then(function (state) {
        asked++;
        debriefHost.hidden = true;
        showState(state);
        return all.reduce(function (before, c) {
          return before.then(function () { return resetForSession(c.id, 3); }).catch(function () { failed.push(characterLabel(c)); });
        }, Promise.resolve());
      }).then(function () {
        page.inert = false;
        refresh();
        message.textContent = failed.length ? "Not reset: " + failed.join(", ") + ". Press Start session again, or New session on their sheet." : "";
        setStatus(failed.length ? "Session started, but not for everyone" : "Session started", failed.length ? undefined : "saved");
      }, function () {
        page.inert = false;
        message.textContent = "The session was not started. Check your connection and try again.";
        setStatus("Session not started", "");
      });
    }

    // Leaves the opened character only once its edits are saved; a failed save or an
    // open conflict banner has to be dealt with first.
    back.addEventListener("click", function () {
      if (status.dataset.state === "failed" || conflicted) {
        if (!conflicted) showProblem("Your last changes to this character are not saved yet. Click the red button at the bottom to save them, then go back.");
        return;
      }
      if (stopListening) { stopListening(); stopListening = null; }
      if (timer) { clearTimeout(timer); timer = null; }
      if (saving || dirty || status.dataset.state === "saving") {
        afterSave = showRoster;
        if (!saving) save();
      } else showRoster();
    });

    // sheet (optional): an imported sheet object; without it a blank character is added.
    // from (optional): the id of one of the GM's other characters, to copy instead.
    function addCharacter(sheet, from) {
      add.disabled = importBtn.disabled = ownBtn.disabled = true;
      api("/api/roster/characters", postInit(sheet, from)).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      }).then(function (body) {
        showEditLink(body.editLink, showRoster, {
          title: "Edit link for the new character",
          text: "If a player will play this character, send them this link now. It is shown to you once. You can always open the character yourself from the Roster.",
          button: "I have copied it"
        });
      }, function () {
        message.textContent = sheet || from ? "Could not import that character." : "Could not add a character.";
      }).then(function () { add.disabled = importBtn.disabled = ownBtn.disabled = false; });
    }
    add.addEventListener("click", function () { addCharacter(null); });
    importBtn.addEventListener("click", function () { importFile.click(); });
    ownBtn.addEventListener("click", function () { pickCharacter(campaignId, function (c) { addCharacter(null, c.id); }); });
    importFile.addEventListener("change", function () {
      var f = importFile.files[0];
      importFile.value = "";
      if (!f) return;
      readSheetFile(f).then(addCharacter, function () {
        message.textContent = "That file could not be read as a character sheet.";
      });
    });

    // Re-issue a link: confirm (the old link dies at once), call the API, show the new link once.
    // field is the response field: gmLink, joinLink or editLink. onNew gets the new link first.
    function reissueLink(button, path, field, question, words, onNew) {
      if (!window.confirm(question)) return;
      button.disabled = true;
      api(path, { method: "POST" }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      }).then(function (body) {
        if (onNew) onNew(body[field]);
        showEditLink(body[field], function () { /* nothing to do, the dialog closes itself */ }, words);
      }, function () {
        message.textContent = "Could not replace the link.";
      }).then(function () { button.disabled = false; });
    }
    newGm.addEventListener("click", function () {
      reissueLink(newGm, "/api/reissue/gm", "gmLink",
        "Replace the Referee link? The old Referee link stops working immediately. You will be shown the new one once and must save it.",
        { title: "New Referee link", text: "This is the new Referee link. It is shown once. The old Referee link no longer works. Save it now (bookmark it); anyone who has it can run this Campaign.", button: "I have saved it" },
        function (newLink) {
          if (!link.token) return; // signed in: this page does not use the link
          // The token this page holds is dead now: switch to the new one.
          var token = /#gm=([A-Za-z0-9_-]+)$/.exec(newLink)[1];
          history.replaceState(null, "", location.pathname + location.search + "#gm=" + token);
          link = readLink();
        });
    });
    newJoin.addEventListener("click", function () {
      reissueLink(newJoin, "/api/reissue/join", "joinLink",
        "Replace the Join link? The old Join link stops working immediately, so nobody can join with it. Existing characters are not affected.",
        { title: "New Join link", text: "Send this link to the players who should join. It stays on the dashboard, and the old one no longer works.", button: "Close" },
        showInvite);
    });

    if (link.open) {
      // Reloading, or going back to the Roster, should not lead here again: the address becomes the dashboard's own.
      var first = link.open;
      history.replaceState(null, "", location.pathname + location.search + "#campaign=" + link.campaign);
      link = readLink();
      loadCampaign();
      openCharacter(first);
    } else showRoster();
  }

  // ---- No link: offer to create a Campaign ----
  function makeCopy(input, value, label) {
    var copy = document.createElement("button");
    copy.type = "button";
    copy.textContent = label || "Copy";
    copy.addEventListener("click", function () {
      input.select();
      var ok = navigator.clipboard ? navigator.clipboard.writeText(value) : Promise.reject();
      ok.then(function () { copy.textContent = "Copied"; }, function () {
        try { document.execCommand("copy"); copy.textContent = "Copied"; } catch (e) { copy.textContent = "Press Ctrl+C to copy"; }
      });
    });
    return copy;
  }
  function linkRow(d, caption, value) {
    var c = document.createElement("p");
    c.textContent = caption;
    var input = document.createElement("input");
    input.readOnly = true;
    input.setAttribute("value", value);
    input.setAttribute("aria-label", caption);
    input.addEventListener("focus", function () { input.select(); });
    d.append(c, input, makeCopy(input, value));
  }
  function openCreate() {
    if (document.getElementById("ts-host-dialog")) return; // one dialog at a time
    var d = document.createElement("dialog");
    d.id = "ts-host-dialog";
    var h = document.createElement("h2");
    h.textContent = "Create a Campaign";
    var p = document.createElement("p");
    p.textContent = "A Campaign holds your group's characters. You get a Referee link to run it and a Join link to send to your players.";
    var name = document.createElement("input");
    name.maxLength = 100;
    name.placeholder = "Campaign name";
    name.setAttribute("aria-label", "Campaign name");
    var msg = document.createElement("p");
    msg.setAttribute("role", "alert");
    var create = document.createElement("button");
    create.type = "button";
    create.textContent = "Create Campaign";
    var skip = document.createElement("button");
    skip.type = "button";
    skip.textContent = "Cancel";
    function close() { d.close(); d.remove(); }
    skip.addEventListener("click", close);
    d.addEventListener("cancel", function () { setTimeout(function () { if (d.parentNode) d.remove(); }, 0); }); // Esc dismisses the form
    create.addEventListener("click", function () {
      var n = name.value.trim();
      if (!n) { msg.textContent = "Give the Campaign a name."; name.focus(); return; }
      msg.textContent = "";
      create.disabled = true;
      accountCall("POST", "campaigns", {}, { name: n }).then(function (body) {
        // The GM link is shown once: Esc must not lose it, so this view cannot be cancelled.
        d.replaceChildren();
        d.addEventListener("cancel", function (e) { e.preventDefault(); });
        var h2 = document.createElement("h2");
        h2.textContent = "Your Campaign links";
        var w = document.createElement("p");
        w.textContent = "Your Referee link runs the Campaign. Bookmark the dashboard, because its address is your Referee link, and keep it to yourself. The Join link is always on the dashboard, ready to send to your players.";
        var go = document.createElement("button");
        go.type = "button";
        go.textContent = "Open the Referee dashboard";
        go.addEventListener("click", function () {
          history.replaceState(null, "", location.pathname + location.search + "#gm=" + gmToken);
          location.reload();
        });
        d.append(h2, w);
        linkRow(d, "Referee link (keep it secret, it runs the Campaign)", body.gmLink);
        linkRow(d, "Join link (send it to your players)", body.joinLink);
        var gmToken = /#gm=([A-Za-z0-9_-]+)$/.exec(body.gmLink)[1];
        d.append(saveBox("Campaign", function () { return { "x-link-token": gmToken }; }), go);
      }, function (e) {
        msg.textContent = e.message + ".";
        create.disabled = false;
      });
    });
    d.append(h, p, name, msg, create, skip);
    document.body.appendChild(d);
    d.showModal();
    name.focus();
  }

  if (!link && damagedKind()) linkProblem(damagedKind());
  else if (!link) {
    if (readSignIn()) openSignIn(readSignIn());
    else openStart();
  }
  else if (link.kind === "edit") { addRoller(); if (!link.token || link.journal) addBackButton(); else addMyLinkButton(); retryLoad = loadCharacter; loadCharacter(); }
  else if (link.kind === "join") openJoin();
  else if (link.token) { addRoller(); startGm(); }
  else {
    // Signed in, not holding a link: if that has run out, the dashboard would only show errors.
    setStatus("Loading...");
    api("/api/campaign").then(function (res) {
      if (res.ok) { addRoller(); startGm(); return; }
      history.replaceState(null, "", location.pathname + location.search);
      link = null;
      openStart("Sign in, then open the Campaign from your list. If it is not there, use the address you added it with.");
    }, function () { setStatus("No connection. Reload the page to try again.", "failed"); });
  }
})();
</script>`;
