# A solo story is shared by a view-only link

An adventure's own link lets its holder play it, so it is no way to show the story to a friend. A player can now make a second link, `/solo#view=<token>`, and turn it off again.

- **It is off until asked for**, and turning it off and on again gives a new link, so an old one never comes back.
- **It opens one endpoint, `GET /api/solo/view`, and nothing else.** The token is in its own column and no other lookup reads it, so it cannot play, save or open a sheet.
- **The Worker leaves out what the player still holds back**: the job's lie and a scenario's secrets until they surface, the notes on a track's other steps, and the ids and sheets of the crew. The page never receives them, so its source gives nothing away.
- **The token is stored readable**, as a Join link's is (ADR 0003), so the player can copy it again.

We rejected a copy frozen at the moment of sharing: a reader would have to be sent a new link after every session.

## Backup files

A backup is the whole adventure as JSON, what is held back included, and starting an adventure from one makes a separate copy. Only an address on the solo list can do that, as with any new adventure. In the file an event is `e<number>` and a character `c<number>`, because the copy gets ids of its own; a restored adventure therefore gives the same file again.
