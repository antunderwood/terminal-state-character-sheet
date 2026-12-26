# Sign-in by email for GMs and solo players

A lost GM link or solo adventure link used to be lost for good, and the bare address could only offer to create something new. GMs and solo players can now sign in with a link sent to their email. A Campaign or adventure can be saved to one address, and whoever signs in with it opens it from the start page without its secret link. This revises ADR 0002: links still work and are still all a group player needs, but they are no longer the only way in.

- **No passwords and no account record.** A person is an address they have shown they can read. Signing in stores only that address, against a session and against what is saved to it. The owner of an inbox controls what is saved to it.
- **Sessions are a cookie** (`HttpOnly`, `Secure`, `SameSite=Lax`, 30 days), stored hashed. The page names what it wants in an `x-campaign` header, which another site cannot make a browser send. Links keep their tokens in the fragment and their own header (ADR 0003), and a request with a link token is judged by that token alone. (One exception: ADR 0009.)
- **Saving never moves.** Someone with a leaked GM link cannot save the Campaign to their own address once it is saved to another, nor remove it, and the GM can sign in and replace the link.
- **Emails carry no secrets worth keeping.** The mail provider keeps a copy, so they hold only a token that works once, for 15 minutes, and never a GM or adventure link. They are used by pressing a button, so a mail scanner does not spend them. They contain no text a stranger could choose.
- **Sending is limited** to three an hour per address and 90 a day in all, with a separate allowance for addresses that have something saved. Past the daily limit the page answers as usual, so it does not reveal which addresses those are.
- **Starting a solo adventure needs a listed address.** PROXIE's tables are sent, one result at a time, to whoever plays an adventure. The addresses that can create one are in the secret `SOLO_EMAILS`, which replaces the earlier owner key. An adventure's link still opens it for anyone who has the link.
- **Creating a Campaign needs a listed address too.** A Referee's page shows encounter card text from the core rulebook. `REFEREE_EMAILS` lists the addresses that can create Campaigns, and everyone in `SOLO_EMAILS` can as well, so an owner who plays solo sets nothing new and another Referee does not have to be given solo play. Only creating is limited: Campaigns that exist, their links and joining them are as before.

Group players do not sign in. Their GM can replace a lost Edit link.

Emails go through Resend's free plan. We rejected Cloudflare Access as more than this needs, and Cloudflare's own Email Service because sending to any address needs the paid Workers plan.
