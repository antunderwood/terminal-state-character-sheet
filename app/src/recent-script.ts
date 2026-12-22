// The links opened on this device, so a returning person finds the way back without the link. Placed inside
// the host script's function (host-script.ts). String concatenation only: it lives in a template literal.
//
// localStorage "ts-recent": a list, newest first, of { key, kind: "gm" | "edit", name, campaign, campaignId, url, at }.
// key is one Campaign or character, so a replaced link takes the old one's place. It holds links and names, never a sheet.
export const RECENT_SCRIPT = `
  // ---- Links opened on this device ----
  var RECENT_KEY = "ts-recent", RECENT_MAX = 20;
  function recentLinks() {
    try {
      var list = JSON.parse(localStorage.getItem(RECENT_KEY));
      return Array.isArray(list) ? list.filter(function (r) { return r && typeof r.key === "string" && typeof r.url === "string"; }) : [];
    } catch (e) { return []; }
  }
  function storeRecent(list) {
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX))); } catch (e) { /* storage unavailable: nothing is remembered */ }
  }
  function forgetLink(key) { storeRecent(recentLinks().filter(function (r) { return r.key !== key; })); }
  function rememberLink(entry) {
    var others = recentLinks().filter(function (r) { return r.key !== entry.key; });
    storeRecent([Object.assign({ at: Date.now() }, entry)].concat(others));
  }
`;
