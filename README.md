# PS Web Games

Free games you can play in your browser or install for offline play.

- [Solitaire](https://pseudosavant.github.io/ps-web-games/solitaire/) plays classic Klondike with Draw 1 and Draw 3. It shares FreeCell's SVG deck and saves your deal and undo history for offline play.
- [FreeCell](https://pseudosavant.github.io/ps-web-games/freecell/) plays on desktop and mobile with an original SVG deck. Its numbered deals, saved game, and settings work offline after the first successful load.
- [Minesweeper](https://pseudosavant.github.io/ps-web-games/minesweeper/) has three difficulty levels, a safe first reveal, and a mobile flag mode.
- [Spider Solitaire](https://pseudosavant.github.io/ps-web-games/spider/) uses the shared SVG deck in one, two, and four suits.
- [Hearts](https://pseudosavant.github.io/ps-web-games/hearts/) plays a four-seat match against three computer opponents.
- [Mahjong Solitaire](https://pseudosavant.github.io/ps-web-games/mahjong/) has two layered layouts, original tile art, and solvable starting boards.
- [Roll the World](https://pseudosavant.github.io/ps-web-games/roll-the-world/) is a desktop 3D game set in Bryant Park. Its map and renderer ship with the game. [Game details](./roll-the-world/README.md)

## Position links

Use **More → Copy position link** in Klondike, FreeCell, Minesweeper, Spider, Hearts, or Mahjong Solitaire to bookmark a position or share it across devices. The link holds a snapshot. Undo starts with moves made after opening a shared position. In FreeCell and Klondike, **Share deal** links to the starting layout.

Position links include game state that is hidden during play, such as Hearts hands, face-down cards, and planted mines. Minesweeper places its mines on the first reveal, so a link made before that preserves an unplanted board.

## Run locally

Run the local static server from the repository root. It serves the same paths as GitHub Pages.

```sh
npm start
```

Open `http://127.0.0.1:4173/ps-web-games/`. Each game has its own install option and service worker. Use the browser's install command or choose **Add to Home Screen** in Safari on iPhone.

GitHub Pages publishes static files from the root of `main`. Keep asset URLs relative to their game. Each service worker owns its own cache and scope. Update its cache version when changing the files it precaches.

## Online Hearts

Choose **New online game** in Hearts. Create a table and share its invite link or table code with friends. Anyone with the invite can join while the lobby is open and a seat is free. Two to four people can play. Bots fill empty seats.

Open **Chat** in the lobby or during a match to send a message to the players at your table. The first incoming message opens Chat. After you close it, new messages show an unread count. Recent messages stay with the table until the host closes it.

The host browser deals and runs the match. Keep that tab open while playing. If a guest disconnects, the same browser can reclaim the seat. The host can also replace a disconnected guest with a bot.

[PeerJS Cloud](https://peerjs.com/client/faq) introduces the browsers. WebRTC uses public STUN for direct connections. If a network blocks the direct connection, enter credentials from a TURN provider under **Connection settings**, then retry. TURN credentials stay in the current tab. The host can inspect the whole deal, so online tables are suited to play among friends.

## Tests

Run `npm test` for FreeCell's rules and `npm run test:roll` for Roll the World. For browser checks, run `npm ci`, `npx playwright install chromium`, and `npm run test:browser`.

## License

Game code uses the [MIT license](./LICENSE). Roll the World bundles map data and Three.js under their respective licenses. [Roll the World credits](./roll-the-world/credits.html)
