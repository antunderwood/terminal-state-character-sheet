# Link-based access, no accounts

The campaign app has no sign-in. A character is edited through its secret Edit link, a Campaign is run through the GM link, and players join through a Join link. Tokens are random and stored hashed. This suits a private group and avoids passwords and account recovery, at the cost that a leaked or lost link has to be re-issued by the GM. We rejected email accounts as heavier than a friend group needs.

## Addendum: party view (issue 19)

A Player link still cannot edit another character or read another sheet. The one exception is the GM-switched party view, off by default: with it on, a Join or Edit link can read a summary of the Campaign's live characters (name, Concept, Profession and Humanity type). It never includes sheet data, vitals, Rep, Cred or times, and re-issuing the Join link ends access for the old one.

## Addendum: recovery email

A GM can now add an optional email address to recover a lost GM link. It is not an account: see ADR 0004.
