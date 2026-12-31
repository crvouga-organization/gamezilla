# Third-party notices

The product's own code is proprietary ([`LICENSE`](LICENSE)). Third-party material keeps its own license:

| Material | License & notice |
| --- | --- |
| [Microsoft Fluent Emoji 3D](https://github.com/microsoft/fluentui-emoji/tree/1ffb34c752ecf5d402f04cfb4b392c77f57c54bc/assets) | MIT — [`platform/ui/ui-client/assets/fluent-emoji/LICENSE`](platform/ui/ui-client/assets/fluent-emoji/LICENSE) |
| [Microsoft Fluent UI System Icons Regular](https://github.com/microsoft/fluentui-system-icons) (npm 1.1.347) | MIT — [`platform/ui/ui-client/assets/fluent-icons/LICENSE`](platform/ui/ui-client/assets/fluent-icons/LICENSE) |
| Social sign-in button font/assets | SIL OFL 1.1 — [`platform/ui/ui-client/src/social-sign-in-button/license.txt`](platform/ui/ui-client/src/social-sign-in-button/license.txt) |
| Sound effects (`platform/sounds/sounds-shared/sounds.lock.json`) | CC0-1.0 & project-original — multi-take studio foley from [Kenney Audio Packs](https://kenney.nl/assets/category:Audio) (`Impact Sounds`, `Interface Sounds`, `Casino Audio`, `RPG Audio`, `Sci-Fi Sounds`; evidence in `platform/sounds/sounds-shared/licenses/kenney-cc0.json`) and original D-major motifs (`platform/sounds/sounds-shared/licenses/project-original.json`); third-party automation restricted to CC0-1.0 (`https://creativecommons.org/publicdomain/zero/1.0/`) |
| [Lichess puzzle database](https://database.lichess.org/#puzzles) (positions, solutions, ratings, themes and opening tags). The [selector](product/games/chess/chess-puzzle-server/scripts/select-library.ts) used the 6,217,718-row export with SHA-256 `5ca83388981ff2f480ebc2e18f532bef820ec89312ec0583cd5c19a9d52ef12a`. | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Chess piece artwork (`Cburnett` by Colin M.L. Burnett, from `lichess-org/lila`) | CC BY-SA 3.0 / GFDL (Wikimedia Commons); GPLv2+ (`lichess-org/lila`) — do not modify the SVGs |
| [DeepMind Boxoban levels](https://github.com/google-deepmind/boxoban-levels) (`78011d8c86ad423bfb2e1005012393b4c3c24409`) | Apache-2.0 — [`product/games/sokoban/sokoban-shared/src/catalog/boxoban-levels-license.txt`](product/games/sokoban/sokoban-shared/src/catalog/boxoban-levels-license.txt). Credit: Guez et al., *An investigation of Model-free planning: boxoban levels*, 2018 |
| [Tsunagi Numberlink levels](https://github.com/johnmorrisdotca/tsunagi) (`dce56fa4e72ce006d2e259d1a5db7d51dce8b7ca`) | MIT — Copyright (c) 2026 John Morris (full notice below) |
| Move evaluations and turn times of 1,200 rated chess games without names, from the [Lichess open database](https://database.lichess.org/) (standard rated games, January 2024) | CC0-1.0 — `product/games/chess/chess-fair-play-shared/tests/fixtures/engine-agreement.json`, `product/play/game-session-server/tests/fixtures/honest-clocks.json` |
| ENABLE word list (`enable1.txt`, ENABLE2K by Alan Beale & M. Cooper) | Public domain |
| Sharp, FFmpeg (`ffmpeg-static`), npm dependencies | Upstream licenses ship in `node_modules` |
| Infrastructure-map logos | CC0 / CC BY 4.0 — credited in `product/infrastructure/infra-shared/src/infra-render.ts` |

## MIT License — Tsunagi Numberlink levels

```text
MIT License

Copyright (c) 2026 John Morris

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
