# PS Web Games

Free games you can play in your browser or install for offline play.

- [Solitaire](https://pseudosavant.github.io/ps-web-games/solitaire/) plays classic Klondike with Draw 1 and Draw 3. It shares FreeCell's SVG deck and saves your deal and undo history for offline play.
- [FreeCell](https://pseudosavant.github.io/ps-web-games/freecell/) plays on desktop and mobile with an original SVG deck. Its numbered deals, saved game, and settings work offline after the first successful load.
- [Minesweeper](https://pseudosavant.github.io/ps-web-games/minesweeper/) has three difficulty levels, a safe first reveal, and a mobile flag mode.
- [Spider Solitaire](https://pseudosavant.github.io/ps-web-games/spider/) uses the shared SVG deck in one, two, and four suits.
- [Hearts](https://pseudosavant.github.io/ps-web-games/hearts/) plays a four-seat match against three computer opponents.
- [Mahjong Solitaire](https://pseudosavant.github.io/ps-web-games/mahjong/) has two layered layouts, original tile art, and solvable starting boards.
- [Roll the World](https://pseudosavant.github.io/ps-web-games/roll-the-world/) is a desktop 3D game set in Bryant Park. Its map and renderer ship with the game. [Game details](./roll-the-world/README.md)

## Run locally

Run the local static server from the repository root. It serves the same paths as GitHub Pages.

```sh
npm start
```

Open `http://127.0.0.1:4173/ps-web-games/`. Each game has its own install option and service worker. Use the browser's install command or choose **Add to Home Screen** in Safari on iPhone.

GitHub Pages publishes static files from the root of `main`. Keep asset URLs relative to their game. Each service worker owns its own cache and scope. Update its cache version when changing the files it precaches.

## Tests

Run `npm test` for FreeCell's rules and `npm run test:roll` for Roll the World. For browser checks, run `npm ci`, `npx playwright install chromium`, and `npm run test:browser`.

## License

Game code uses the [MIT license](./LICENSE). Roll the World bundles map data and Three.js under their respective licenses. [Roll the World credits](./roll-the-world/credits.html)
