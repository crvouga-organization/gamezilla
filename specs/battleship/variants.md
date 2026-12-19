# Battleship feature audit and delivery order

## Baseline and benchmarks

- [Hasbro](https://instructions.hasbro.com/en-us/instruction/Battleship-Classic-Board-Game-Strategy-Game) describes multi-attack Salvo. The first increment adds a simultaneous queue alongside alternating turns and bonus shots on hit. No evidence establishes a popularity ranking for this variant.
- [Papergames](https://papergames.io/en/battleship/) offers random placement on a 10×10 grid and friend, robot and random opponents. Gamezilla supports private setup, randomization, bots, matchmaking with clocks and manual placement. Test agreed options through both private setup paths.
- [Board Game Arena strategy notes](https://en.doc.boardgamearena.com/Tips_battleship) discuss varying openings and searching viable lanes. Gamezilla already has a lesson, checkerboard hints, unresolved hit follow-up and a density bot. Density weights compatible placements, so it is a relative score, not a calibrated probability.
- [Sea Battle 2](https://apps.apple.com/us/app/sea-battle-2/id913173849) offers classic and advanced play including mines and radar. Gamezilla's optional row, column and cross attacks are local patterns. They do not scan for contacts or sweep an entire line.

## Acceptance criteria in priority order

1. Keep classic saves readable. Salvo queues distinct targets before disclosing results, spends one shot per surviving ship capped at open water, and stops on victory. With spacing enabled, forbid even diagonal contact. After a volley, exclude unshot neighbors of each wreck from future fire, bots and replay without adding misses to statistics.
2. Replace fixed cell, fleet and hull identifiers in codecs, setup, density, keyboard navigation, artwork and victory checks with a shared versioned preset. Cover Quick 8×8, Classic 10×10 (5,4,3,3,2), Russian 10×10 (4,3,3,2,2,2,1,1,1,1) and Armada 12×12. Validate custom fleets for feasibility. Disable parity advice when singletons remain. Match only equal presets and clocks.
3. Extend drag, keyboard movement, rotation and randomization with reversible mirror, clear and locally saved formations. Revalidate saved layouts against the selected preset and spacing.
4. Add a once-per-match 3×3 scan with clipped edges and contact count. Record the public count for replay, keep locations private and exclude zero-contact cells. Test interactions with streaks and Salvo.
5. Add optional density shading using only the viewer's shot history. Measure bot shot counts across paired seeded fleets. Extend the move history with shot-level review, hits per shot and shots beyond the fleet size. Gate both-fleet reveal on a terminal result and authorized setup delivery.
6. Verify dual grids on narrow and wide screens, keyboard labels, reduced motion, muted sound and distinct miss, hit and sink feedback. Record each shipped change in Storybook before review.

### Formation controls

On an unlocked board the preset button cycles through Perimeter, Scattered, Fortress and Ambush. Mirror and Flip reflect the occupied cells, including partial fleets. Clear returns every hull to port. Undo layout exchanges the current and previous layout. Save fleet stores one completed formation on the device. Load fleet checks the current spacing rule before restoring it.

### Density guide

The guide starts off and uses only public shots. On the firing turn, Show density marks open cells in four relative tiers. The label reports the tier out of four. No compatible placements means no dot. Wrecks, inferred water, existing results and staged targets take precedence. A hit changes the explanation from alternating squares to extending unresolved hits.

### Review after a fleet sinks

A completed match supports first, previous, next and final shot controls. Each step updates the two grids, the shooter and coordinate, hit count, misses, sinkings and rounded hit percentage. A volley can be inspected one shot at a time. Inferred water does not count as a shot.

Only a server-resolved fleet victory includes both formations in the last action. Validate those formations against the shot history and spacing rules before showing surviving ships during review. A timeout, resignation, earlier position or legacy match supplies no additional layout. Downloaded shot records omit the review data.

### Bot calibration

The existing strength test pairs the same 30 classic fleet seeds across difficulties. In self-play the mean combined shot counts to victory were 186.3 on Easy, 91.8 on Medium and 77.0 on Hard. Easy samples open cells, Medium hunts alternating squares and extends runs of hits, and Hard ranks compatible placements. These measurements describe full two-player games. They do not estimate a human player's win rate.
