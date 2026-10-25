// The host script injected into the served sheet (see docs/adr/0001 and 0003).
// It reads the link from the URL fragment, so the token never reaches the
// server in a URL, and sends it to the API in a request header.
//
// #join=<token>: creates a character, shows its Edit link once, switches the
//   fragment to #edit=<token> and starts the character builder.
// #edit=<token>: loads the character into the sheet (TSSheet.apply, which does
//   not fire onChange) and autosaves about 800 ms after each change.
//
// This is thin page code: the Worker tests cover the API, not this script.
// Written with plain string concatenation because it lives in a template literal.
export const HOST_SCRIPT = `<script>
(function () {
  var SAVE_DELAY_MS = 800;
  var link = null;
  function readLink() {
    var m = /^#(gm|join|edit)=([A-Za-z0-9_-]+)$/.exec(location.hash);
    return m ? { kind: m[1], token: m[2] } : null;
  }
  link = readLink();

  var status = document.createElement("button");
  status.id = "ts-host-status";
  status.type = "button";
  status.setAttribute("role", "status");
  status.style.cssText = "position:fixed;right:8px;bottom:8px;z-index:30;border:0;font:12px sans-serif;padding:2px 8px;background:#161026;color:#F0F0F7;border-radius:10px;opacity:.85;cursor:default";
  var noPrint = document.createElement("style");
  noPrint.textContent = "@media print{#ts-host-status,#ts-host-dialog{display:none!important}}#ts-host-dialog{max-width:32rem;font:14px sans-serif;border:2px solid #161026;border-radius:8px;padding:16px}#ts-host-dialog input{width:100%;box-sizing:border-box;font:12px monospace;margin:8px 0}#ts-host-dialog button{margin-right:8px}";
  document.head.appendChild(noPrint);
  document.body.appendChild(status);

  function setStatus(text, state) {
    status.textContent = text;
    status.dataset.state = state || "";
    status.style.background = state === "failed" ? "#BA335C" : "#161026";
    status.style.cursor = state === "failed" ? "pointer" : "default";
  }

  function api(path, init) {
    init = init || {};
    var headers = new Headers(init.headers || {});
    if (link) headers.set("x-link-token", link.token);
    return fetch(path, Object.assign({}, init, { headers: headers }));
  }

  // window.TSHost: { link: {kind, token} | null, api(path, init), setStatus(text) }
  window.TSHost = {
    get link() { return link; },
    api: api,
    setStatus: function (text) { setStatus(text); }
  };

  // ---- Edit link: load, then autosave ----
  var timer = null, saving = false, dirty = false;
  function save() {
    if (saving) { dirty = true; return; }
    saving = true; dirty = false;
    setStatus("Saving...", "saving");
    api("/api/character", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sheet: TSSheet.collect() })
    }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
    }).then(function () {
      saving = false;
      if (dirty) save(); else setStatus("Saved", "saved");
    }, function () {
      saving = false;
      setStatus("Save failed, click to retry", "failed");
    });
  }
  function scheduleSave() {
    clearTimeout(timer);
    setStatus("Unsaved changes", "saving");
    timer = setTimeout(save, SAVE_DELAY_MS);
  }
  status.addEventListener("click", function () {
    if (status.dataset.state === "failed") save();
  });
  window.addEventListener("beforeunload", function (e) {
    if (status.dataset.state === "saving" || status.dataset.state === "failed") { e.preventDefault(); e.returnValue = ""; }
  });

  function startEditing(sheet) {
    TSSheet.apply(sheet);
    TSSheet.onChange(scheduleSave);
    setStatus("Saved", "saved");
  }

  function loadCharacter() {
    setStatus("Loading...", "saving");
    return api("/api/character").then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (body) {
      startEditing(body.sheet);
    }, function () {
      // Not subscribed to changes, so a failed load never overwrites the stored character.
      setStatus("Could not load this character", "failed");
    });
  }

  // ---- Join link: create, show the Edit link once, build ----
  function showEditLink(editLink, done) {
    var d = document.createElement("dialog");
    d.id = "ts-host-dialog";
    var h = document.createElement("h2");
    h.textContent = "Your Edit link";
    var p = document.createElement("p");
    p.textContent = "This link is the only way to open and edit your character. It is shown once. Save it now (bookmark it or send it to yourself). Anyone who has it can edit your character, and if you lose it the GM has to issue a new one.";
    var input = document.createElement("input");
    input.readOnly = true;
    input.setAttribute("value", editLink);
    input.setAttribute("aria-label", "Edit link");
    input.addEventListener("focus", function () { input.select(); });
    var copy = document.createElement("button");
    copy.type = "button";
    copy.textContent = "Copy link";
    copy.addEventListener("click", function () {
      input.select();
      var ok = navigator.clipboard ? navigator.clipboard.writeText(editLink) : Promise.reject();
      ok.then(function () { copy.textContent = "Copied"; }, function () {
        try { document.execCommand("copy"); copy.textContent = "Copied"; } catch (e) { copy.textContent = "Press Ctrl+C to copy"; }
      });
    });
    var go = document.createElement("button");
    go.type = "button";
    go.textContent = "I have saved it, start building";
    go.addEventListener("click", function () { d.close(); d.remove(); done(); });
    d.addEventListener("cancel", function (e) { e.preventDefault(); });
    d.append(h, p, input, copy, go);
    document.body.appendChild(d);
    d.showModal();
  }

  function joinCampaign() {
    setStatus("Creating your character...", "saving");
    api("/api/join", { method: "POST" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (body) {
      // Switch to the Edit link straight away, so a reload cannot create a second character
      // and the address bar always holds the link.
      var token = /#edit=([A-Za-z0-9_-]+)$/.exec(body.editLink)[1];
      history.replaceState(null, "", location.pathname + location.search + "#edit=" + token);
      link = readLink();
      TSSheet.apply({});
      TSSheet.onChange(scheduleSave);
      setStatus("Saved", "saved");
      showEditLink(body.editLink, function () {
        // The builder asks to confirm clearing the sheet; this sheet is brand new, so accept.
        var realConfirm = window.confirm;
        window.confirm = function () { return true; };
        try { document.getElementById("bb").click(); } finally { window.confirm = realConfirm; }
      });
    }, function () {
      setStatus("Could not join: check the link", "failed");
    });
  }

  if (!link) setStatus("Not connected to a Campaign");
  else if (link.kind === "edit") loadCharacter();
  else if (link.kind === "join") joinCampaign();
  else setStatus("Link: " + link.kind);
})();
</script>`;
