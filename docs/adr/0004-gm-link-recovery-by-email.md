# GM link recovery by email

A lost GM link used to be lost for good, because re-issuing it needs the GM link itself. A Campaign can now have one optional recovery email. Its owner confirms it once, and can later ask for a sign-in link that lists their Campaigns and makes a new GM link for any of them. There are still no accounts or passwords, and links remain the only way into a Campaign (ADR 0002). Links are stored as hashes, so recovery always makes a new link and the old one stops working.

- **The GM link is never emailed.** The mail provider keeps a copy of what it sends. Emails carry a token in the URL fragment (ADR 0003) that works once and expires: 24 hours to confirm an address, 15 minutes to sign in. It is used by pressing a button, so a mail scanner that opens the link does not spend it.
- **Asking reveals nothing.** The answer is the same whether or not the address is known. An existing GM link keeps working until a new one is made, so a stranger's request changes nothing.
- **Sending is limited** per address, per Campaign and per day (`app/src/recovery.ts`), because anyone can create a Campaign and enter any address. Confirmation emails contain no text a stranger can choose.
- **Personal data** is the confirmed address, kept until the GM removes it, and unconfirmed addresses, purged by the daily job after they expire. The mail provider keeps its own copy of each email for a time.

Whoever controls the inbox controls the Campaign. A Campaign with no confirmed address still cannot be recovered through the app.

Emails go through Resend's free plan. We rejected Cloudflare Access as more than this needs, and Cloudflare's own Email Service because sending to any address needs the paid Workers plan.
