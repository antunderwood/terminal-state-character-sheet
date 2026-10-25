# One sheet, two hosts

The character sheet stays a single standalone HTML file with no cloud code. The Cloudflare app serves that same file and injects a small host script (cloud toolbar, save and load through the sheet's collect and apply hooks), so rule fixes land in both. We rejected forking the sheet into the app (the two would drift) and an iframe with postMessage (print, sizing and the builder panel need extra handling).
