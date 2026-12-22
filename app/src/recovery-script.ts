// The browser side of GM link recovery, placed inside the host script's function (host-script.ts), whose
// el, linkRow and setStatus it uses. String concatenation only: it lives in a template literal.
//
// #confirm=<token> and #recover=<token> come from emails. They are not links to a Campaign, so the page
// keeps link null and leaves the standalone sheet and its saved copy alone. Each acts on a button press.
export const RECOVERY_SCRIPT = `
  // ---- GM link recovery ----
  function readRecovery() {
    var m = /^#(confirm|recover)=([A-Za-z0-9_-]+)$/.exec(location.hash);
    return m ? { kind: m[1], token: m[2] } : null;
  }
  // Resolves with the JSON body (null for 204); rejects with the server's message.
  function recoveryCall(method, path, token, body) {
    var headers = { "content-type": "application/json" };
    if (token) headers["x-link-token"] = token;
    return fetch("/api/recovery/" + path, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined }).then(function (res) {
      if (res.status === 204) return null;
      return res.json().then(function (data) {
        if (!res.ok) throw new Error(data.error);
        return data;
      });
    });
  }
  function failed(message) {
    return function (e) { message.textContent = (e && e.message || "Something went wrong") + "."; };
  }
  function recoveryDialog(title, text) {
    var d = el("dialog", null, { id: "ts-host-dialog" });
    var message = el("p", null, { role: "alert" });
    d.append(el("h2", title), el("p", text), message);
    d.addEventListener("cancel", function () { setTimeout(function () { d.remove(); }, 0); });
    document.body.appendChild(d);
    d.showModal();
    return { d: d, message: message, close: function () { d.close(); d.remove(); } };
  }

  // The recovery email of one Campaign: on the GM dashboard, and beside the links of a new Campaign.
  // getToken returns the GM token, which changes when the GM link is replaced.
  function recoveryEmailBox(getToken) {
    var box = el("section", null, { id: "ts-recovery" });
    var state = el("p", "Loading...", { role: "status" });
    var input = el("input", null, { type: "email", maxlength: "254", placeholder: "you@example.com", "aria-label": "Recovery email" });
    var save = el("button", "Send confirmation email", { type: "button" });
    var remove = el("button", "Remove", { type: "button" });
    var message = el("p", null, { role: "alert" });
    input.style.cssText = "width:100%;max-width:24rem;box-sizing:border-box;display:block;margin:8px 0";
    function show(s) {
      input.hidden = save.hidden = !s.available;
      input.style.display = s.available ? "block" : "none";
      remove.hidden = !s.email && !s.pending;
      var text = s.email ? "If you lose the GM link, " + s.email + " can be used to make a new one."
        : s.available ? "Add your email and you can make a new GM link if you lose this one. It is used for nothing else, and you can remove it at any time."
        : "Email is not set up on this site, so a lost GM link cannot be recovered.";
      if (s.pending) text += " Waiting for you to open the email sent to " + s.pending + ".";
      state.textContent = text;
    }
    function load() { return recoveryCall("GET", "email", getToken()).then(show, function () { state.textContent = "Could not load the recovery email."; }); }
    function act(work) {
      message.textContent = "";
      save.disabled = remove.disabled = true;
      work.catch(failed(message)).then(function () { save.disabled = remove.disabled = false; });
    }
    save.addEventListener("click", function () {
      act(recoveryCall("PUT", "email", getToken(), { email: input.value }).then(function (s) { input.value = ""; show(s); }));
    });
    remove.addEventListener("click", function () {
      if (!window.confirm("Remove the recovery email? A lost GM link could then not be recovered.")) return;
      act(recoveryCall("DELETE", "email", getToken()).then(load));
    });
    save.hidden = remove.hidden = true;
    input.style.display = "none";
    box.append(el("h2", "Recovery email"), state, input, save, " ", remove, message);
    load();
    return box;
  }

  function openLostLink() {
    var p = recoveryDialog("Lost your GM link?", "Enter the recovery email saved for your Campaign. We will send you a link to make a new GM link.");
    var input = el("input", null, { type: "email", maxlength: "254", placeholder: "you@example.com", "aria-label": "Recovery email" });
    var go = el("button", "Send the email", { type: "button" });
    var close = el("button", "Close", { type: "button" });
    close.addEventListener("click", p.close);
    go.addEventListener("click", function () {
      p.message.textContent = "";
      go.disabled = true;
      recoveryCall("POST", "request", null, { email: input.value }).then(function () {
        p.message.textContent = "If that address is saved for a Campaign, an email is on its way. The link in it works once, for 15 minutes.";
      }, failed(p.message)).then(function () { go.disabled = false; });
    });
    p.d.append(input, go, close);
    input.focus();
  }

  function openConfirm(token) {
    var p = recoveryDialog("Confirm your recovery email", "This address will be able to make a new GM link for the Campaign if the current one is lost.");
    var go = el("button", "Confirm this address", { type: "button" });
    var close = el("button", "Close", { type: "button" });
    close.addEventListener("click", p.close);
    go.addEventListener("click", function () {
      go.disabled = true;
      recoveryCall("POST", "confirm", token).then(function (b) {
        history.replaceState(null, "", location.pathname + location.search);
        go.remove();
        p.message.textContent = "Confirmed: " + b.email + ". You can close this page.";
      }, function (e) { failed(p.message)(e); go.disabled = false; });
    });
    p.d.append(go, close);
  }

  function openRecover(token) {
    var p = recoveryDialog("Recover your GM link", "Continue to see the Campaigns saved with your address. This link works once, so keep the page open until you are done.");
    var go = el("button", "Continue", { type: "button" });
    go.addEventListener("click", function () {
      go.disabled = true;
      recoveryCall("POST", "sign-in", token).then(function (b) {
        history.replaceState(null, "", location.pathname + location.search);
        showCampaigns(b);
      }, function (e) { failed(p.message)(e); go.disabled = false; });
    });
    var again = el("button", "Ask for a new link", { type: "button" });
    again.addEventListener("click", function () { p.close(); openLostLink(); });
    p.d.append(go, again);

    function showCampaigns(b) {
      // Esc would lose the page and any new link on it, so this view cannot be cancelled.
      p.d.addEventListener("cancel", function (e) { e.preventDefault(); });
      p.d.replaceChildren(el("h2", "Your Campaigns"), el("p", b.campaigns.length
        ? "Making a new GM link stops the old one working at once. Players and characters are not affected."
        : "No Campaign uses this address any more."), p.message);
      b.campaigns.forEach(function (c) {
        var row = el("div");
        var make = el("button", "New GM link", { type: "button", "aria-label": "New GM link for " + c.name });
        make.addEventListener("click", function () {
          if (!window.confirm("Make a new GM link for " + c.name + "? The old one stops working immediately.")) return;
          p.message.textContent = "";
          make.disabled = true;
          recoveryCall("POST", "campaigns/" + encodeURIComponent(c.id) + "/gm-link", b.session).then(function (r) {
            row.replaceChildren(el("h3", c.name));
            linkRow(row, "New GM link. It is shown once, so save it now (bookmark it)", r.gmLink);
            row.append(el("a", "Open the GM dashboard", { href: r.gmLink, target: "_blank", rel: "noopener" }));
          }, function (e) { failed(p.message)(e); make.disabled = false; });
        });
        row.append(el("h3", c.name), "Created " + new Date(c.createdAt).toLocaleDateString() + " ", make);
        p.d.append(row);
      });
      var close = el("button", "Done", { type: "button" });
      close.style.marginTop = "16px";
      close.addEventListener("click", p.close);
      p.d.append(el("br"), close);
    }
  }
`;
