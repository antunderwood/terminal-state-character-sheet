// The browser side of sign-in and the start page (ADR 0004). String concatenation only: these live in
// template literals. Both use the el(tag, text, attrs) of the script they are placed in.

// Shared by the host script and the solo page: calls to the Worker, the box that puts a Campaign or
// adventure on the person's list, and the dialog that picks one of the person's characters to copy.
export const ACCOUNT_SCRIPT = `
  // Resolves with the JSON body (null for 204); rejects with the server's message.
  function accountCall(method, path, headers, body) {
    return fetch("/api/" + path, { method: method, headers: Object.assign({ "content-type": "application/json" }, headers), body: body ? JSON.stringify(body) : undefined }).then(function (res) {
      if (res.status === 204) return null;
      return res.json().then(function (data) {
        if (!res.ok) throw new Error(data.error);
        return data;
      });
    }, function () { throw new Error("No connection. Try again"); });
  }
  // A form that emails a sign-in link. getHeaders (optional) names what signing in should also save.
  function signInForm(getHeaders) {
    var form = el("form", null, { "class": "ts-signin" });
    var input = el("input", null, { type: "email", required: "", maxlength: "254", autocomplete: "email", placeholder: "you@example.com", "aria-label": "Your email address" });
    var go = el("button", "Email me a sign-in link");
    var said = el("p", null, { role: "status" });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      said.textContent = "Sending...";
      go.disabled = true;
      accountCall("POST", "sign-in/email", getHeaders ? getHeaders() : {}, { email: input.value }).then(function () {
        said.textContent = "Check your inbox, and your spam folder. The link works once, for 15 minutes.";
      }, function (err) { said.textContent = err.message + "."; }).then(function () { go.disabled = false; });
    });
    form.append(input, go, said);
    return form;
  }
  // what is "Campaign" or "adventure". getHeaders returns how this page reaches it (its link or its id).
  function saveBox(what, getHeaders) {
    var box = el("section", null, { id: "ts-save" });
    function button(text, run) {
      var b = el("button", text, { type: "button" });
      b.addEventListener("click", function () {
        b.disabled = true;
        run().then(function (s) { if (s) show(s); else b.disabled = false; }, function (e) { b.disabled = false; said.textContent = e.message + "."; });
      });
      return b;
    }
    var said = el("p", null, { role: "alert" });
    function show(s) {
      said.textContent = "";
      var parts;
      if (s.mine) {
        parts = [el("p", "This " + what + " is in your campaigns. Sign in as " + s.email + " on any device to open it from the start page."),
          button("Remove from my campaigns", function () {
            if (!window.confirm("Remove this " + what + " from your campaigns? Nothing in it is deleted, but you will then need its secret link to open it.")) return Promise.resolve(null);
            return accountCall("DELETE", "saved", getHeaders());
          })];
      } else if (s.savedTo) {
        parts = [el("p", "This " + what + " is in the campaigns of " + s.savedTo + ", who can open it by signing in.")];
      } else if (s.email) {
        parts = [el("p", "Add this " + what + " to your campaigns and you can open it by signing in, even if you lose its link."),
          button("Add to my campaigns", function () { return accountCall("PUT", "saved", getHeaders()); })];
      } else if (s.available) {
        parts = [el("p", "Sign in to add this " + what + " to your campaigns. You can then open it on any device, even if you lose its link."), signInForm(getHeaders)];
      } else {
        parts = [el("p", "Keep the secret link safe. Email is not set up on this site, so a lost link cannot be replaced.")];
      }
      box.replaceChildren.apply(box, [el("h2", "Your campaigns")].concat(parts, said));
    }
    accountCall("GET", "saved", getHeaders()).then(show, function () { box.replaceChildren(); });
    return box;
  }
  // place (optional) stands for the Campaign's name, such as a link to it.
  function aboutCharacter(c, place) {
    var what = [c.concept, c.profession].filter(Boolean).join(" / "), about = el("small");
    if (c.kind === "shelf") about.append((what ? what + ", not" : "Not") + " in a campaign");
    else about.append(what ? what + ", in " : "In ", place || c.campaign, c.kind === "solo" ? " (solo)" : "");
    return about;
  }
  // A dialog with a title, a line that says what happens, and a Cancel button. Add to box, before close.
  function accountDialog(title) {
    var d = el("dialog", null, { id: "ts-pick", "aria-labelledby": "ts-pick-title" }), box = el("div"), said = el("p", "", { role: "status" });
    var close = el("button", "Cancel", { type: "button" });
    close.addEventListener("click", function () { d.close(); });
    d.addEventListener("close", function () { d.remove(); });
    box.append(el("style", "#ts-pick ul{list-style:none;margin:0 0 12px;padding:0}#ts-pick li{display:flex;gap:12px;align-items:center;padding:8px 0;border-bottom:1px solid #ccc}#ts-pick li div{flex:1;min-width:0;overflow-wrap:anywhere}#ts-pick li b{display:block}#ts-pick li small{font-size:12px;color:#444}#ts-pick li button{margin:0}" +
      "#ts-pick label{display:block;margin:0 0 12px;overflow-wrap:anywhere}#ts-pick label input[type=text],#ts-pick select{display:block;box-sizing:border-box;width:100%;min-height:44px;margin-top:4px;padding:8px;border:1px solid #111;border-radius:0;background:#fff;color:#111;font:400 14px Orbitron,sans-serif}#ts-pick label input[type=checkbox],#ts-pick label input[type=radio]{width:20px;height:20px;min-height:0;margin:0 8px 0 0;vertical-align:middle;accent-color:#111}#ts-pick form button{margin:0 8px 8px 0}#ts-pick [hidden]{display:none}"),
      el("h2", title, { id: "ts-pick-title" }), said, close);
    d.append(box);
    document.body.appendChild(d);
    d.showModal();
    return { d: d, box: box, said: said, close: close };
  }
  // Changes a Campaign's or adventure's name and, where c.partyView is given, whether players see the party.
  // c is { name, kind, partyView }. onDone gets the same with what is now stored.
  function editCampaign(c, headers, onDone) {
    var solo = c.kind === "solo", ui = accountDialog(solo ? "Edit adventure" : "Edit Campaign");
    var form = el("form"), name = el("input", null, { type: "text", maxlength: "100", required: "" }), label = el("label", "Name"), save = el("button", "Save");
    var party = el("input", null, { type: "checkbox" }), partyLabel = el("label");
    name.value = c.name;
    label.append(name);
    party.checked = c.partyView === true;
    partyLabel.append(party, "Players can see each other's name, Concept, Profession and Humanity type");
    form.append(label);
    if (c.partyView !== undefined) form.append(partyLabel);
    form.append(save, ui.close);
    ui.box.append(form);
    if (!solo) ui.said.textContent = "Your players see the new name the next time they open their link. Links do not change.";
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      save.disabled = true;
      var now = { name: c.name, kind: c.kind, partyView: c.partyView };
      accountCall("PUT", solo ? "solo/name" : "campaign/name", headers, { name: name.value }).then(function (r) {
        now.name = r.name;
        if (c.partyView === undefined || party.checked === c.partyView) return;
        return accountCall("PUT", "campaign/party-view", headers, { on: party.checked }).then(function (p) { now.partyView = p.partyView; });
      }).then(function () { ui.d.close(); onDone(now); }, function (err) { save.disabled = false; ui.said.textContent = err.message + "."; });
    });
    name.focus();
    name.select();
  }
  // Lists the signed-in person's characters outside this Campaign or adventure (its id is here). onPick gets the chosen one.
  function pickCharacter(here, onPick) {
    var ui = accountDialog("Import from my characters"), d = ui.d, said = ui.said, list = el("ul");
    said.textContent = "Loading...";
    ui.close.before(list);
    accountCall("GET", "characters").then(function (s) {
      var others = s.characters.filter(function (c) { return c.campaignId !== here; });
      said.textContent = !s.email ? "Sign in on the start page first. Your characters are then listed here."
        : others.length ? "This makes a copy, exactly as the character is now: damage, Conditions, Style and notes included. The original stays where it is, and later changes to one do not reach the other."
        : "Nothing to import yet. This lists your characters from everywhere else. You can make one on the start page. For a character in someone else's Campaign, use Save to file on its sheet and import the file.";
      list.append.apply(list, others.map(function (c) {
        var li = el("li"), text = el("div"), go = el("button", "Import", { type: "button", "aria-label": "Import " + (c.name || "unnamed character") + (c.kind === "shelf" ? "" : " from " + c.campaign) });
        text.append(el("b", c.name || "(unnamed)"), aboutCharacter(c));
        go.addEventListener("click", function () { d.close(); onPick(c); });
        li.append(text, go);
        return li;
      }));
    }, function (e) { said.textContent = e.message + "."; });
  }
`;

// Only in the host script, whose link, setStatus and openCreate it uses.
export const START_SCRIPT = `
  // ---- Start page ----
  // Covers the sheet at the bare address, and after an emailed link (#signin=<token>). That is not a link to
  // a Campaign, so link stays null and the sheet saved in this browser is left alone.
  function readSignIn() {
    var m = /^#signin=([A-Za-z0-9_-]+)$/.exec(location.hash);
    return m ? m[1] : null;
  }
  function closeStart() {
    var page = document.getElementById("ts-start");
    if (page) page.remove();
    document.documentElement.classList.remove("ts-starting");
    setStatus("Not connected (back to the start page)");
    status.style.cursor = "pointer";
  }
  // notice (optional): a line to show at the top.
  function openStart(notice) {
    if (document.getElementById("ts-start")) return;
    if (!document.getElementById("ts-start-style")) document.head.appendChild(el("style",
      "#ts-start{position:fixed;inset:0;z-index:20;overflow:auto;background:#e8e8e8;color:#111;font:400 14px/1.5 Orbitron,Eurostile,'Segoe UI',Arial,sans-serif;letter-spacing:normal}" +
      "html.ts-starting{overflow:hidden}.ts-starting #ts-host-status{display:none}#ts-start *{box-sizing:border-box}#ts-start [hidden]{display:none!important}" +
      "#ts-start header{background:#111;color:#fff;display:flex;flex-wrap:wrap;gap:4px 16px;align-items:center;padding:12px max(16px,calc(50vw - 420px))}" +
      "#ts-start h1{font:italic 800 24px Orbitron,sans-serif;margin:0;flex:1;white-space:nowrap}" +
      "#ts-start header span{font-size:12px;overflow-wrap:anywhere}" +
      "#ts-start main{max-width:840px;margin:0 auto;background:#fff;padding:16px max(16px,min(32px,4vw)) 32px;min-height:calc(100vh - 60px)}" +
      "#ts-start h2{font:italic 800 14px Orbitron,sans-serif;text-transform:uppercase;margin:24px 0 8px;display:flex;align-items:center;gap:8px}" +
      "#ts-start h2::after{content:'';flex:1;height:2px;background:#111;transform:skewX(-35deg)}" +
      "#ts-start p{margin:8px 0}#ts-start .hint{font-size:12px;color:#444}" +
      "#ts-start button,#ts-start input,#ts-start a.go{font:600 13px Orbitron,sans-serif;color:#111;background:#fff;border:1px solid #111;border-radius:0;min-height:44px;padding:8px 12px}" +
      "#ts-start input{font-weight:400;flex:1 1 16rem;min-width:0}#ts-start button,#ts-start a.go{cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center}" +
      "#ts-start button:hover,#ts-start a.go:hover{background:#e3f5fd}#ts-start button:disabled{opacity:.4;cursor:default}" +
      "#ts-start a.main{background:#111;color:#fff}#ts-start a.main:hover{background:#333}" +
      "#ts-start :focus-visible{outline:3px solid #00aeef;outline-offset:1px}" +
      "#ts-start .ts-signin{display:flex;flex-wrap:wrap;gap:8px}#ts-start .ts-signin p{flex-basis:100%;margin:0;min-height:21px;font-weight:600}" +
      "#ts-start ul{list-style:none;margin:0;padding:0}#ts-start li{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;padding:12px 0;border-bottom:1px solid #ccc}" +
      "#ts-start li>div{flex:1 1 14rem;min-width:0;overflow-wrap:anywhere}#ts-start li b{display:block;font-weight:800}#ts-start li small{font-size:12px;color:#444}#ts-start li small a{color:#005f86;display:inline-block;padding:6px 0}" +
      "#ts-start li .go,#ts-start li button{min-width:9rem}#ts-start li button.small{min-width:0}#ts-start li button.small:not(:last-child){margin-right:-8px}" +
      "@media(max-width:480px){#ts-start li>div{flex-basis:100%}#ts-start li a.go{min-width:0;flex:1}#ts-start li a.go,#ts-start li button.small{padding:8px}}" + // so a row's buttons fit on one line
      "#ts-start summary{cursor:pointer;font-weight:600;padding:12px 0}" +
      "@media print{#ts-start{display:none!important}}", { id: "ts-start-style" }));
    var page = el("div", null, { id: "ts-start" });
    var header = el("header");
    var main = el("main");
    header.append(el("h1", "Terminal State"));
    page.append(header, main);
    document.body.appendChild(page);
    document.documentElement.classList.add("ts-starting"); // the sheet behind neither scrolls nor shows its badge
    var said = el("p", notice || "", { role: "status" });
    said.hidden = !notice;
    main.append(said, el("p", "Loading..."));

    function item(name, about, action) {
      var li = el("li"), text = el("div");
      text.append(el("b", name), typeof about === "string" ? el("small", about) : about);
      li.append(text, action);
      return li;
    }
    function openLink(name, href) { return el("a", "Open", { "class": "go main", href: href, "aria-label": "Open " + name }); }
    function list(title, items) {
      var ul = el("ul");
      ul.append.apply(ul, items);
      return [el("h2", title), ul];
    }
    // Links this browser remembers (recent-script.ts, where it is present).
    function recent() {
      if (typeof recentLinks !== "function") return [];
      var items = recentLinks().filter(function (r) { return r.kind === "edit"; }).map(function (r) {
        var forget = el("button", "Forget", { type: "button", "aria-label": "Forget " + (r.name || "unnamed character") });
        var li = item(r.name || "Unnamed character", r.campaign ? "Your character in " + r.campaign : "Your character", openLink(r.name || "unnamed character", r.url));
        forget.addEventListener("click", function () { forgetLink(r.key); li.remove(); });
        li.append(forget);
        return li;
      });
      return items.length ? list("Continue on this device", items) : [];
    }
    // Runs what makes a Campaign, or says why this person cannot. The server decides; this saves filling in a form first.
    function asReferee(s, run) {
      return function () {
        if (s.referee) return run();
        say(s.email ? s.email + " is not on the list of Referees. Ask whoever runs this site to add it. Campaigns you already have still work."
          : s.available ? "New Campaigns are for invited Referees. Sign in first, with your invited email."
          : "New Campaigns need sign-in by email, which is not set up on this site. Referee links you already have still work.");
        var input = page.querySelector(".ts-signin input");
        if (input) input.focus();
      };
    }
    function starters(s) {
      var create = el("button", "Create", { type: "button", "aria-label": "Create a Campaign" });
      create.addEventListener("click", asReferee(s, openCreate));
      var sheet = el("button", "Open", { type: "button", "aria-label": "Open a blank sheet" });
      sheet.addEventListener("click", closeStart);
      return list(s.saved.length ? "Start something new" : "Start here", [
        item("Run a Campaign", "Be the Referee (GM) for a group. You get a link to invite your players. New ones are for invited Referees.", create),
        item("Play solo", "A PROXIE adventure for one. PROXIE answers your yes or no questions when there is no one else to ask. New ones are for invited players.", el("a", "Start", { "class": "go", href: "/solo", "aria-label": "Play solo" })),
        item("Use the sheet on its own", "Fill in, save to a file or print. Nothing is stored online.", sheet)
      ]);
    }
    // Ready-made Campaigns, on staging only (ADR 0015). Each step is what a Referee's or player's page would send.
    function testPoints(s) {
      if (!window.TSGroupPoints) return [];
      return list("Test points (staging only)", window.TSGroupPoints.map(function (point) {
        var make = el("button", "Make it", { type: "button", "aria-label": "Make " + point.name });
        make.addEventListener("click", asReferee(s, function () {
          var links = {}, added = 0, campaign, name = "Test: " + point.name;
          make.disabled = true;
          accountCall("POST", "campaigns", {}, { name: name }).then(function (c) {
            campaign = c;
            links.gm = c.gmLink;
            return point.steps.reduce(function (before, step) {
              return before.then(function () { return accountCall(step[1], step[2].replace("/api/", ""), { "x-link-token": links[step[0]].split("=").pop() }, step[3]); }).then(function (made) {
                if (!made.editLink) return;
                links[added++] = made.editLink;
                rememberLink({ key: "edit:" + made.id, kind: "edit", name: step[3].sheet.name, campaign: name, campaignId: c.id, url: location.origin + "/" + new URL(made.editLink).hash });
              });
            }, Promise.resolve());
          }).then(function () { location.href = "/" + new URL(campaign.gmLink).hash; }, function (e) { make.disabled = false; say(e.message + "."); });
        }));
        return item(point.name, point.try, make);
      }));
    }
    // Asks the server, then shows the page afresh with a line saying what happened.
    function setState(c, state, done) {
      page.querySelectorAll("#ts-campaigns button").forEach(function (b) { b.disabled = true; });
      accountCall("PUT", "saved/" + c.id, {}, { state: state }).then(function () { return done; }, function (e) { return e.message + "."; }).then(refresh);
    }
    function refresh(text) {
      return accountCall("GET", "session").then(show).then(function () { say(text); }).catch(function () { say("No connection. Reload the page to see your campaigns."); });
    }
    function say(text) { said.hidden = false; said.textContent = text; page.scrollTop = 0; }
    function deleteCampaign(c) {
      var who = c.characters === 1 ? "its 1 character" : "its " + c.characters + " characters";
      var question = c.kind === "solo"
        ? "Delete " + c.name + ", with its story and " + who + "? Its links stop working at once, view-only link included."
        : "Delete " + c.name + ", with " + who + "? Every link to it stops working at once, so your players can no longer open their characters. Warn them first: they can keep a copy with Save to file.";
      if (!window.confirm(question + "\\n\\nYou can put it back from Deleted for 30 days. After that it is gone for good. To only tidy your list, use Archive instead.")) return;
      setState(c, "deleted", c.name + " is deleted. You can put it back from Deleted, below your campaigns.");
    }
    function campaignHref(kind, id) { return kind === "solo" ? "/solo#id=" + id : "/#campaign=" + id; }
    // Puts a character in another of the person's campaigns, a new one, or outside any (ADR 0012).
    function placeCharacter(c, s) {
      var who = c.name || "this character", ui = accountDialog("Copy or move " + who);
      var form = el("form"), to = el("select"), toLabel = el("label", "To"), name = el("input", null, { type: "text", maxlength: "100" }), nameLabel = el("label", "Its name");
      var copy = el("input", null, { type: "radio", name: "how", checked: "" }), move = el("input", null, { type: "radio", name: "how" }), copyLabel = el("label"), moveLabel = el("label");
      var about = el("p"), go = el("button", "Copy"), made = {};
      s.saved.forEach(function (t) {
        if (!t.archivedAt && !t.deletedAt && t.id !== c.campaignId) to.append(el("option", t.name + (t.kind === "solo" ? " (solo)" : ""), { value: t.id, "data-kind": t.kind }));
      });
      if (s.referee) to.append(el("option", "A new Campaign", { value: "new", "data-kind": "campaign" }));
      if (s.solo) to.append(el("option", "A new solo adventure", { value: "new", "data-kind": "solo" }));
      if (c.kind !== "shelf") to.append(el("option", "My characters, not in a campaign", { value: "shelf", "data-kind": "shelf" }));
      toLabel.append(to);
      nameLabel.append(name);
      copyLabel.append(copy, "Copy: the original stays where it is");
      moveLabel.append(move, c.kind === "shelf" ? "Move: it is no longer kept on its own" : "Move: it leaves " + c.campaign);
      function explain() {
        var kind = to.selectedOptions[0].dataset.kind;
        nameLabel.hidden = to.value !== "new";
        name.required = to.value === "new";
        go.textContent = move.checked ? "Move" : "Copy";
        var words = "The sheet goes as it is now: damage, Conditions, Style and notes included.";
        if (!move.checked) words += " Later changes to one do not reach the other.";
        else if (c.kind === "solo") words += " The adventure's story keeps what it did there.";
        else if (c.kind === "campaign") words += " Its rolls and Scenario records stay in " + c.campaign + ", whose Trash keeps the original for 30 days. " +
          (kind === "campaign" ? "If a player has its Edit link, that link opens it in the new Campaign." : "If a player has its Edit link, that link stops working, so ask them first.");
        about.textContent = words;
      }
      [to, copy, move].forEach(function (i) { i.addEventListener("change", explain); });
      form.append(toLabel, nameLabel, copyLabel, moveLabel, about, go, ui.close);
      ui.box.append(form);
      explain();
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var kind = to.selectedOptions[0].dataset.kind, moving = move.checked, key = kind + " " + name.value.trim(), target = to.value === "new" ? name.value.trim() : to.selectedOptions[0].textContent;
        go.disabled = true;
        // Tried again after a failure, it uses the campaign already made.
        var ready = to.value !== "new" ? Promise.resolve(to.value)
          : made[key] ? Promise.resolve(made[key])
          : accountCall("POST", kind === "solo" ? "solo" : "campaigns", {}, { name: name.value }).then(function (r) { made[key] = r.id; return r.id; });
        ready.then(function (id) { return accountCall("POST", "characters/" + c.id + "/place", {}, { to: id, move: moving }); }).then(function () {
          ui.d.close();
          refresh((c.name || "The character") + (moving ? " is moved to " : " is copied to ") + target + ".");
        }, function (err) { go.disabled = false; ui.said.textContent = err.message + "."; });
      });
    }
    function savedList(s) {
      if (!s.email) return [];
      function small(text, c, run) {
        var b = el("button", text, { type: "button", "class": "small", "aria-label": text + " " + c.name });
        b.addEventListener("click", run);
        return b;
      }
      function row(c) {
        var kind = c.kind === "solo" ? "Solo adventure" : "Campaign, you are the Referee";
        if (c.deletedAt) {
          var days = Math.max(0, Math.ceil((c.deletedAt + 30 * 86400000 - Date.now()) / 86400000));
          return item(c.name, kind + ", " + days + (days === 1 ? " day" : " days") + " left to put it back", small("Put back", c, function () { setState(c, c.archivedAt ? "archived" : "active", c.name + " is back" + (c.archivedAt ? ", under Archived." : " in your campaigns.")); }));
        }
        var li = item(c.name, kind + ", created " + new Date(c.createdAt).toLocaleDateString(), openLink(c.name, campaignHref(c.kind, c.id)));
        li.append(small("Edit", c, function () {
          editCampaign(c, { "x-campaign": c.id }, function (now) { refresh(now.name === c.name ? now.name + " is saved." : c.name + " is now called " + now.name + "."); });
        }), c.archivedAt ? small("Unarchive", c, function () { setState(c, "active", c.name + " is back in your campaigns."); })
          : small("Archive", c, function () { setState(c, "archived", c.name + " is archived. It still works, and is under Archived, below your campaigns."); }),
          small("Delete", c, function () { deleteCampaign(c); }));
        return li;
      }
      function folded(title, rows, about) {
        if (!rows.length) return [];
        var d = el("details"), ul = el("ul");
        ul.append.apply(ul, rows.map(row));
        d.append(el("summary", title + " (" + rows.length + ")"), el("p", about, { "class": "hint" }), ul);
        return [d];
      }
      var live = s.saved.filter(function (c) { return !c.archivedAt && !c.deletedAt; });
      var box = el("section", null, { id: "ts-campaigns" });
      box.append.apply(box, (live.length ? list("Your campaigns", live.map(row))
        : [el("h2", "Your campaigns"), el("p", s.saved.length ? "None in use." : "Nothing here yet. Start one below, or open the link your Referee sent you.")])
        .concat(folded("Archived", s.saved.filter(function (c) { return c.archivedAt && !c.deletedAt; }), "Out of the way, but everything in them still works, players' links included. Their characters are not listed below, and can still be imported."),
          folded("Deleted", s.saved.filter(function (c) { return c.deletedAt; }), "Nobody can open these. Each is removed for good when its days run out.")));
      return [box];
    }
    function characters(s) {
      var box = el("section", null, { id: "ts-characters" });
      if (!s.email) return box;
      var add = el("button", "Create", { type: "button", "aria-label": "Create a new character" });
      var parts = list("Your characters", [item("New character", "Build one here, on its own. No campaign needed.", add)]), rows = parts[1];
      var problem = el("p", null, { role: "alert" });
      add.addEventListener("click", function () {
        add.disabled = true;
        accountCall("POST", "characters").then(function (made) { location.hash = "#mine=" + made.id + "&build"; }, function (e) { add.disabled = false; problem.textContent = e.message + "."; });
      });
      function row(c) {
        var name = c.name || "(unnamed)", shelf = c.kind === "shelf";
        var li = item(name, aboutCharacter(c, shelf ? null : el("a", c.campaign, { href: campaignHref(c.kind, c.campaignId) })), openLink((c.name || "unnamed character") + (shelf ? "" : " in " + c.campaign), shelf ? "/#mine=" + c.id : (c.kind === "solo" ? "/#id=" : "/#campaign=") + c.campaignId + "&character=" + c.id));
        var put = el("button", "Copy or move", { type: "button", "class": "small", "aria-label": "Copy or move " + name + (shelf ? "" : " from " + c.campaign) });
        put.addEventListener("click", function () { placeCharacter(c, s); });
        if (!shelf || s.referee || s.saved.some(function (t) { return !t.archivedAt && !t.deletedAt; })) li.append(put); // else there is nowhere to put it
        if (!shelf) return li; // the others are deleted where they are played
        var del = el("button", "Delete", { type: "button", "class": "small", "aria-label": "Delete " + name });
        del.addEventListener("click", function () {
          del.disabled = true; problem.textContent = "";
          accountCall("DELETE", "characters/" + c.id).then(function () {
            var back = el("button", "Put back", { type: "button", "aria-label": "Put back " + name }), gone = item(name, "Deleted. You can put it back while this page is open.", back);
            back.addEventListener("click", function () {
              back.disabled = true;
              accountCall("POST", "characters/" + c.id + "/restore").then(function () { gone.replaceWith(row(c)); }, function (e) { back.disabled = false; problem.textContent = e.message + "."; });
            });
            li.replaceWith(gone);
          }, function (e) { del.disabled = false; problem.textContent = e.message + "."; });
        });
        li.append(del);
        return li;
      }
      box.append.apply(box, parts.concat(problem));
      // The rest of the page does not wait for the characters.
      accountCall("GET", "characters").then(function (own) {
        rows.append.apply(rows, own.characters.filter(function (c) { return !c.archived; }).map(row));
        if (own.characters.length) box.append(el("p", "Copy or move puts a character in another campaign or adventure, or a new one.", { "class": "hint" }));
      }, function () { problem.textContent = "Could not load your characters. Reload the page to try again."; });
      return box;
    }
    function show(s) {
      header.replaceChildren(el("h1", "Terminal State"));
      if (s.email) {
        var out = el("button", "Sign out", { type: "button" });
        out.addEventListener("click", function () {
          out.disabled = true;
          accountCall("DELETE", "session").then(function () { page.remove(); openStart("You are signed out."); }, function (e) { out.disabled = false; said.hidden = false; said.textContent = e.message + "."; });
        });
        header.append(el("span", s.email), out);
      }
      var signIn = s.email || !s.available ? [] : [el("h2", "Sign in"), el("p", "For Referees and solo players: open what you have saved, on any device. There is no password. New here? The same link sets you up."), signInForm()];
      var player = el("p", "Joining someone's Campaign? Open the link your Referee sent you. You do not need to sign in.");
      main.replaceChildren.apply(main, [said].concat(s.email ? [] : player, recent(), savedList(s), characters(s), signIn, starters(s), testPoints(s)));
    }
    accountCall("GET", "session").then(show, function () {
      said.hidden = false;
      said.textContent = "Could not check whether you are signed in. Reload the page to try again.";
      show({ available: false, email: null, referee: true, saved: [] }); // not known, so the server answers
    });
  }

  // The emailed link signs in from a button, so a mail scanner that opens it does not use it up.
  function openSignIn(token) {
    var d = el("dialog", null, { id: "ts-host-dialog" });
    var said = el("p", null, { role: "alert" });
    var go = el("button", "Sign in", { type: "button" });
    var cancel = el("button", "Cancel", { type: "button" });
    function leave(notice) {
      history.replaceState(null, "", location.pathname + location.search);
      if (d.open) d.close();
      d.remove();
      openStart(notice);
    }
    go.addEventListener("click", function () {
      go.disabled = true;
      accountCall("POST", "sign-in", { "x-link-token": token }).then(function () { leave(); }, function (e) {
        if (/^No connection/.test(e.message)) { said.textContent = e.message + "."; go.disabled = false; } else leave(e.message + ". Ask for a new one below.");
      });
    });
    cancel.addEventListener("click", function () { leave(); });
    d.addEventListener("cancel", function (e) { e.preventDefault(); leave(); });
    d.append(el("h2", "Sign in to Terminal State"), el("p", "You will stay signed in on this browser for 30 days, or until you sign out. On a shared computer, sign out when you finish."), go, cancel, said);
    document.body.appendChild(d);
    d.showModal();
  }
`;
