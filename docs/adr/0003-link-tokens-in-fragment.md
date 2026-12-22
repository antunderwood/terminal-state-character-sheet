# Link tokens travel in the URL fragment

The GM link, Join link and Edit links carry their token in the URL fragment (for example `https://terminal-state.flying-ant.uk/#gm=<token>`), and the host script sends it to the API in an `x-link-token` request header. The fragment is never sent to the server, so a token does not appear in request URLs, Workers logs or Referer headers; the API ignores tokens in query strings. Tokens are random 128-bit values stored only as SHA-256 hashes in an indexed column. We rejected tokens in the path or query string because Workers observability records request URLs. The cost is that links only work in a browser running the host script, which is the only client we serve.

## Addendum: the Join link can be shown again

The Join link's token is now also stored in readable form (`link.token`, migration 0011), so the GM dashboard can always show the link. Players join late and lose messages, and until now the only answer was to replace the link, which broke it for everyone who still had it. The cost is that someone who reads the database could join a Campaign as a new Player; they could already read its characters there. A CHECK keeps the column empty for every other kind of link: GM and Edit tokens are still stored only as hashes.

## Addendum: Edit links remembered on the device

The browser keeps the Edit links opened on it, with the character's and Campaign's name but never the sheet (`localStorage` key `ts-recent`), so a returning Player finds their character from the Join link. The browser's history already holds the same address. GM links are not kept, because one runs a whole Campaign.
