// The host script injected into the served sheet (see docs/adr/0001 and 0003).
// It reads the link from the URL fragment, so the token never reaches the
// server in a URL, and sends it to the API in a request header. Saving and
// loading through window.TSSheet (collect, apply, onChange) come in later
// tickets; this version only exposes the link and a small status element.
export const HOST_SCRIPT = `<script>
(function () {
  var KINDS = ["gm", "join", "edit"];
  var link = null;
  var m = /^#(gm|join|edit)=([A-Za-z0-9_-]+)$/.exec(location.hash);
  if (m && KINDS.indexOf(m[1]) >= 0) link = { kind: m[1], token: m[2] };

  var status = document.createElement("div");
  status.id = "ts-host-status";
  status.setAttribute("role", "status");
  status.style.cssText = "position:fixed;right:8px;bottom:8px;font:12px sans-serif;padding:2px 8px;background:#161026;color:#F0F0F7;border-radius:10px;opacity:.85";
  var noPrint = document.createElement("style");
  noPrint.textContent = "@media print{#ts-host-status{display:none!important}}";
  document.head.appendChild(noPrint);
  document.body.appendChild(status);

  // window.TSHost: { link: {kind, token} | null, api(path, init), setStatus(text) }
  // Usage (later tickets): TSSheet.onChange(function () { TSHost.api("/api/...", { method: "PUT", body: JSON.stringify(TSSheet.collect()) }); });
  window.TSHost = {
    link: link,
    api: function (path, init) {
      init = init || {};
      var headers = new Headers(init.headers || {});
      if (link) headers.set("x-link-token", link.token);
      return fetch(path, Object.assign({}, init, { headers: headers }));
    },
    setStatus: function (text) { status.textContent = text; }
  };
  window.TSHost.setStatus(link ? "Link: " + link.kind : "Not connected to a Campaign");
})();
</script>`;
