type Opening = { readonly name: string; readonly line: string };

const OPENINGS: readonly Opening[] = [
  ['Open Game', 'e4 e5'],
  ["King's Knight Opening", 'e4 e5 Nf3'],
  ['Italian Game', 'e4 e5 Nf3 Nc6 Bc4'],
  ['Giuoco Piano', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3'],
  ['Evans Gambit', 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3'],
  ['Two Knights Defense', 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3'],
  ['Fried Liver Attack', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7'],
  ['Ruy Lopez', 'e4 e5 Nf3 Nc6 Bb5'],
  ['Ruy Lopez', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O'],
  ['Ruy Lopez, Exchange Variation', 'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6'],
  ['Ruy Lopez, Berlin Defense', 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4'],
  ['Two Knights Defense', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 d4'],
  ['Two Knights Defense', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5'],
  ['Scotch Game', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nc3 Bb4'],
  ['Four Knights Game', 'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bb4'],
  ['Petrov Defense', 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5'],
  ['Philidor Defense', 'e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6'],
  ["King's Gambit", 'e4 e5 f4 exf4 Nf3 g5'],
  ['Vienna Game', 'e4 e5 Nc3 Nf6 f4 d5'],
  ["Bishop's Opening", 'e4 e5 Bc4 Nf6 d3'],
  ['Center Game', 'e4 e5 d4 exd4 Qxd4'],
  ['Danish Gambit', 'e4 e5 d4 exd4 c3 dxc3 Bc4'],
  ['Sicilian Defense', 'e4 c5'],
  ['Sicilian Defense', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3'],
  [
    'Sicilian, Najdorf Variation',
    'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5',
  ],
  [
    'Sicilian, Dragon Variation',
    'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3',
  ],
  ['Sicilian Defense', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5'],
  ['Sicilian Defense', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6'],
  ['Sicilian, Closed Variation', 'e4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7'],
  ['Sicilian, Alapin Variation', 'e4 c5 c3 d5 exd5 Qxd5 d4'],
  ['French Defense', 'e4 e6'],
  ['French Defense', 'e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7'],
  ['French, Advance Variation', 'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3'],
  ['French, Exchange Variation', 'e4 e6 d4 d5 exd5 exd5'],
  ['French, Tarrasch Variation', 'e4 e6 d4 d5 Nd2 Nf6 e5 Nfd7'],
  ['Caro-Kann Defense', 'e4 c6'],
  ['Caro-Kann Defense', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6'],
  ['Caro-Kann, Advance Variation', 'e4 c6 d4 d5 e5 Bf5 Nf3 e6'],
  ['Caro-Kann, Exchange Variation', 'e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6'],
  ['Scandinavian Defense', 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6'],
  ['Pirc Defense', 'e4 d6 d4 Nf6 Nc3 g6 f4 Bg7'],
  ['Modern Defense', 'e4 g6 d4 Bg7 Nc3 d6'],
  ['Alekhine Defense', 'e4 Nf6 e5 Nd5 d4 d6'],
  ["Queen's Pawn Game", 'd4 d5 Nf3 Nf6 e3 e6 Bd3 c5 c3'],
  ["Queen's Gambit", 'd4 d5 c4'],
  ["Queen's Gambit Declined", 'd4 d5 c4 e6'],
  ["Queen's Gambit Declined", 'd4 Nf6 c4 e6 Nc3 d5'],
  ["Queen's Gambit Declined", 'd4 Nf6 c4 e6 Nf3 d5'],
  ["Queen's Gambit Declined", 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6'],
  [
    "Queen's Gambit Declined, Exchange Variation",
    'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 Be7',
  ],
  ["Queen's Gambit Accepted", 'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5'],
  ['Slav Defense', 'd4 d5 c4 c6'],
  ['Slav Defense', 'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5'],
  ['Semi-Slav Defense', 'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3 Nbd7'],
  ['London System', 'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2'],
  ['London System', 'd4 Nf6 Bf4 g6 e3 Bg7 Nf3'],
  ['London System', 'd4 d5 Nf3 Nf6 Bf4 e6 e3'],
  ["King's Indian Defense", 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5'],
  ['Grünfeld Defense', 'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7'],
  ['Nimzo-Indian Defense', 'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5'],
  ["Queen's Indian Defense", 'd4 Nf6 c4 e6 Nf3 b6 g3 Ba6'],
  ['Catalan Opening', 'd4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3 O-O'],
  ['Benoni Defense', 'd4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6'],
  ['Dutch Defense', 'd4 f5 g3 Nf6 Bg2 e6 Nf3 Be7'],
  ['Trompowsky Attack', 'd4 Nf6 Bg5 e6 e4 h6'],
  ['English Opening', 'c4 e5 Nc3 Nf6 Nf3 Nc6 g3'],
  ['English Opening', 'c4 c5 Nf3 Nf6 Nc3 Nc6'],
  ['English Opening', 'c4 Nf6 Nc3 e6 e4 d5'],
  ['Réti Opening', 'Nf3 d5 c4 e6 g3 Nf6 Bg2'],
  ["King's Indian Attack", 'Nf3 d5 g3 Nf6 Bg2 e6 O-O Be7 d3'],
  ["Bird's Opening", 'f4 d5 Nf3 Nf6 e3 g6'],
  ['Nimzo-Larsen Attack', 'b3 e5 Bb2 Nc6 e3 d5'],
].map(([name = '', line = '']) => ({ name, line }));

function startsWith(line: string, opening: string): boolean {
  return line === opening || line.startsWith(`${opening} `);
}

export function inBook(labels: readonly string[]): boolean {
  const played = labels.join(' ');
  return OPENINGS.some(({ line }) => startsWith(line, played));
}

const NAMED_FROM = 3;

function sharedWith(opening: Opening, labels: readonly string[]): number {
  const line = opening.line.split(' ');
  const parted = line.findIndex((move, index) => labels[index] !== move);
  return parted < 0 ? line.length : parted;
}

function reached(labels: readonly string[]): string | null {
  const played = labels.join(' ');
  return (
    OPENINGS.reduce<Opening | null>(
      (furthest, opening) =>
        startsWith(played, opening.line) &&
        opening.line.length > (furthest?.line.length ?? 0)
          ? opening
          : furthest,
      null
    )?.name ?? null
  );
}

function unmistakable(labels: readonly string[]): string | null {
  const shared = OPENINGS.map((opening) => sharedWith(opening, labels));
  const most = Math.max(...shared);
  if (most < NAMED_FROM) return null;
  const names = new Set(
    OPENINGS.filter((_, index) => shared[index] === most).map(
      ({ name }) => name
    )
  );
  const [name = null] = names;
  return names.size === 1 ? name : null;
}

export function openingName(labels: readonly string[]): string | null {
  if (labels.length < NAMED_FROM) return null;
  return unmistakable(labels) ?? reached(labels);
}

const lichessCc0Positions = [
  'A01|r1bqkbnr/pppp1ppp/2n5/4p3/8/1P6/PBPPPPPP/RN1QKBNR w KQkq -|Nimzo-Larsen Attack: Modern Variation',
  'A01|r1bqkbnr/pppp1ppp/2n5/4p3/8/1P2P3/PBPP1PPP/RN1QKBNR b KQkq -|Nimzo-Larsen Attack: Modern Variation',
  "A07|rnbqkbnr/ppp1pppp/8/3p4/8/5NP1/PPPPPP1P/RNBQKB1R b KQkq -|King's Indian Attack",
  'A09|rnbqkbnr/ppp1pppp/8/3p4/2P5/5N2/PP1PPPPP/RNBQKB1R b KQkq -|Réti Opening',
  "A16|rnbqkb1r/pppppppp/5n2/8/2P5/2N5/PP1PPPPP/R1BQKBNR b KQkq -|English Opening: Anglo-Indian Defense, Queen's Knight Variation",
  'A17|rnbqkb1r/pppp1ppp/4pn2/8/2P5/2N5/PP1PPPPP/R1BQKBNR w KQkq -|English Opening: Anglo-Indian Defense, Hedgehog System',
  "A21|rnbqkbnr/pppp1ppp/8/4p3/2P5/2N5/PP1PPPPP/R1BQKBNR b KQkq -|English Opening: King's English Variation, Reversed Sicilian",
  "A22|rnbqkb1r/pppp1ppp/5n2/4p3/2P5/2N5/PP1PPPPP/R1BQKBNR w KQkq -|English Opening: King's English Variation, Two Knights Variation",
  "A28|r1bqkb1r/pppp1ppp/2n2n2/4p3/2P5/2N2N2/PP1PPPPP/R1BQKB1R w KQkq -|English Opening: King's English Variation, Four Knights Variation",
  "A29|r1bqkb1r/pppp1ppp/2n2n2/4p3/2P5/2N2NP1/PP1PPP1P/R1BQKB1R b KQkq -|English Opening: King's English Variation, Four Knights Variation, Fianchetto Line",
  'A30|rnbqkbnr/pp1ppppp/8/2p5/2P5/5N2/PP1PPPPP/RNBQKB1R b KQkq -|English Opening: Symmetrical Variation',
  'A35|r1bqkb1r/pp1ppppp/2n2n2/2p5/2P5/2N2N2/PP1PPPPP/R1BQKB1R w KQkq -|English Opening: Symmetrical Variation, Four Knights Variation',
  'A45|rnbqkb1r/pppppppp/5n2/8/3P1B2/8/PPP1PPPP/RN1QKBNR b KQkq -|Indian Defense: Accelerated London System',
  'A45|rnbqkb1r/pppppppp/5n2/6B1/3P4/8/PPP1PPPP/RN1QKBNR b KQkq -|Trompowsky Attack',
  'A45|rnbqkb1r/pppp1ppp/4pn2/6B1/3P4/8/PPP1PPPP/RN1QKBNR w KQkq -|Trompowsky Attack: Classical Defense',
  'A45|rnbqkb1r/pppp1ppp/4pn2/6B1/3PP3/8/PPP2PPP/RN1QKBNR b KQkq -|Trompowsky Attack: Classical Defense, Big Center Variation',
  'A50|rnbqkb1r/pppppppp/5n2/8/2PP4/8/PP2PPPP/RNBQKBNR b KQkq -|Indian Defense: Normal Variation',
  'A56|rnbqkb1r/pp1ppppp/5n2/2p5/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -|Benoni Defense',
  'A60|rnbqkb1r/pp1p1ppp/4pn2/2pP4/2P5/8/PP2PPPP/RNBQKBNR w KQkq -|Benoni Defense: Modern Variation',
  'A81|rnbqkbnr/ppppp1pp/8/5p2/3P4/6P1/PPP1PP1P/RNBQKBNR b KQkq -|Dutch Defense: Fianchetto Attack',
  'B00|rnbqkbnr/ppp1pppp/3p4/8/3PP3/8/PPP2PPP/RNBQKBNR b KQkq -|Pirc Defense',
  'B00|rnbqkb1r/ppp1pppp/3p1n2/8/3PP3/8/PPP2PPP/RNBQKBNR w KQkq -|Pirc Defense',
  'B01|rnb1kbnr/ppp1pppp/8/q7/8/2N5/PPPP1PPP/R1BQKBNR w KQkq -|Scandinavian Defense: Main Line',
  'B01|rnb1kb1r/ppp1pppp/5n2/q7/3P4/2N5/PPP2PPP/R1BQKBNR w KQkq -|Scandinavian Defense: Main Line, Mieses Variation',
  'B01|rnb1kbnr/ppp1pppp/8/3q4/8/8/PPPP1PPP/RNBQKBNR w KQkq -|Scandinavian Defense: Mieses-Kotrč Variation',
  'B02|rnbqkb1r/pppppppp/8/3nP3/8/8/PPPP1PPP/RNBQKBNR w KQkq -|Alekhine Defense: Normal Variation',
  'B03|rnbqkb1r/pppppppp/8/3nP3/3P4/8/PPP2PPP/RNBQKBNR b KQkq -|Alekhine Defense',
  'B03|rnbqkb1r/ppp1pppp/3p4/3nP3/3P4/8/PPP2PPP/RNBQKBNR w KQkq -|Alekhine Defense',
  'B06|rnbqk1nr/ppppppbp/6p1/8/3PP3/8/PPP2PPP/RNBQKBNR w KQkq -|Modern Defense',
  'B06|rnbqk1nr/ppp1ppbp/3p2p1/8/3PP3/2N5/PPP2PPP/R1BQKBNR w KQkq -|Modern Defense: Standard Defense',
  'B06|rnbqk1nr/ppppppbp/6p1/8/3PP3/2N5/PPP2PPP/R1BQKBNR b KQkq -|Modern Defense: Standard Line',
  'B07|rnbqkb1r/ppp1pp1p/3p1np1/8/3PP3/2N5/PPP2PPP/R1BQKBNR w KQkq -|Pirc Defense',
  'B09|rnbqkb1r/ppp1pp1p/3p1np1/8/3PPP2/2N5/PPP3PP/R1BQKBNR b KQkq -|Pirc Defense: Austrian Attack',
  'B12|rnbqkbnr/pp1ppppp/2p5/8/3PP3/8/PPP2PPP/RNBQKBNR b KQkq -|Caro-Kann Defense',
  'B12|rnbqkbnr/pp2pppp/2p5/3p4/3PP3/8/PPP2PPP/RNBQKBNR w KQkq -|Caro-Kann Defense',
  'B12|rnbqkbnr/pp2pppp/2p5/3pP3/3P4/8/PPP2PPP/RNBQKBNR b KQkq -|Caro-Kann Defense: Advance Variation',
  'B12|rn1qkbnr/pp2pppp/2p5/3pPb2/3P4/5N2/PPP2PPP/RNBQKB1R b KQkq -|Caro-Kann Defense: Advance Variation, Short Variation',
  'B13|rnbqkbnr/pp2pppp/2p5/3P4/3P4/8/PPP2PPP/RNBQKBNR b KQkq -|Caro-Kann Defense: Exchange Variation',
  'B13|rnbqkbnr/pp2pppp/8/3p4/3P4/8/PPP2PPP/RNBQKBNR w KQkq -|Caro-Kann Defense: Exchange Variation',
  'B15|rnbqkbnr/pp2pppp/2p5/3p4/3PP3/2N5/PPP2PPP/R1BQKBNR b KQkq -|Caro-Kann Defense',
  'B15|rnbqkbnr/pp2pppp/2p5/8/3Pp3/2N5/PPP2PPP/R1BQKBNR w KQkq -|Caro-Kann Defense',
  'B22|rnbqkbnr/pp1ppppp/8/2p5/4P3/2P5/PP1P1PPP/RNBQKBNR b KQkq -|Sicilian Defense: Alapin Variation',
  'B22|rnb1kbnr/pp2pppp/8/2pq4/8/2P5/PP1P1PPP/RNBQKBNR w KQkq -|Sicilian Defense: Alapin Variation, Barmen Defense',
  'B23|rnbqkbnr/pp1ppppp/8/2p5/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq -|Sicilian Defense: Closed',
  'B23|r1bqkbnr/pp1ppppp/2n5/2p5/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq -|Sicilian Defense: Closed, Traditional',
  'B24|r1bqkbnr/pp1ppp1p/2n3p1/2p5/4P3/2N3P1/PPPP1P1P/R1BQKBNR w KQkq -|Sicilian Defense: Closed',
  'B24|r1bqk1nr/pp1pppbp/2n3p1/2p5/4P3/2N3P1/PPPP1PBP/R1BQK1NR w KQkq -|Sicilian Defense: Closed',
  'B24|r1bqkbnr/pp1ppppp/2n5/2p5/4P3/2N3P1/PPPP1P1P/R1BQKBNR b KQkq -|Sicilian Defense: Closed, Fianchetto Variation',
  'B27|rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -|Sicilian Defense',
  'B30|r1bqkbnr/pp1ppppp/2n5/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -|Sicilian Defense: Old Sicilian',
  'B32|r1bqkbnr/pp1ppppp/2n5/2p5/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq -|Sicilian Defense: Open',
  'B32|r1bqkbnr/pp1ppppp/2n5/8/3pP3/5N2/PPP2PPP/RNBQKB1R w KQkq -|Sicilian Defense: Open',
  'B32|r1bqkbnr/pp1ppppp/2n5/8/3NP3/8/PPP2PPP/RNBQKB1R b KQkq -|Sicilian Defense: Open',
  'B33|r1bqkb1r/pp1p1ppp/2n2n2/4p3/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq -|Sicilian Defense: Lasker-Pelikan Variation',
  'B33|r1bqkb1r/pp1ppppp/2n2n2/8/3NP3/8/PPP2PPP/RNBQKB1R w KQkq -|Sicilian Defense: Open',
  'B40|rnbqkbnr/pp1p1ppp/4p3/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -|Sicilian Defense: French Variation',
  'B40|rnbqkbnr/pp1p1ppp/4p3/8/3pP3/5N2/PPP2PPP/RNBQKB1R w KQkq -|Sicilian Defense: French Variation, Open',
  'B41|rnbqkbnr/1p1p1ppp/p3p3/8/3NP3/8/PPP2PPP/RNBQKB1R w KQkq -|Sicilian Defense: Kan Variation',
  'B50|rnbqkbnr/pp2pppp/3p4/2p5/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq -|Sicilian Defense',
  'B50|rnbqkbnr/pp2pppp/3p4/8/3pP3/5N2/PPP2PPP/RNBQKB1R w KQkq -|Sicilian Defense',
  'B50|rnbqkbnr/pp2pppp/3p4/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -|Sicilian Defense: Modern Variations',
  'B54|rnbqkb1r/pp2pppp/3p1n2/8/3NP3/8/PPP2PPP/RNBQKB1R w KQkq -|Sicilian Defense: Modern Variations, Main Line',
  'B70|rnbqkb1r/pp2pp1p/3p1np1/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq -|Sicilian Defense: Dragon Variation',
  'B72|rnbqkb1r/pp2pp1p/3p1np1/8/3NP3/2N1B3/PPP2PPP/R2QKB1R b KQkq -|Sicilian Defense: Dragon Variation',
  'B75|rnbqk2r/pp2ppbp/3p1np1/8/3NP3/2N1BP2/PPP3PP/R2QKB1R b KQkq -|Sicilian Defense: Dragon Variation, Yugoslav Attack, Early Deviations',
  'B90|rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq -|Sicilian Defense: Najdorf Variation',
  'B90|rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N1B3/PPP2PPP/R2QKB1R b KQkq -|Sicilian Defense: Najdorf Variation, English Attack',
  'C00|rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/8/PPP2PPP/RNBQKBNR w KQkq -|French Defense',
  'C00|rnbqkbnr/pppp1ppp/4p3/8/3PP3/8/PPP2PPP/RNBQKBNR b KQkq -|French Defense: Normal Variation',
  'C01|rnbqkbnr/ppp2ppp/4p3/3P4/3P4/8/PPP2PPP/RNBQKBNR b KQkq -|French Defense: Exchange Variation',
  'C02|rnbqkbnr/ppp2ppp/4p3/3pP3/3P4/8/PPP2PPP/RNBQKBNR b KQkq -|French Defense: Advance Variation',
  'C02|rnbqkbnr/pp3ppp/4p3/2ppP3/3P4/8/PPP2PPP/RNBQKBNR w KQkq -|French Defense: Advance Variation',
  'C02|rnbqkbnr/pp3ppp/4p3/2ppP3/3P4/2P5/PP3PPP/RNBQKBNR b KQkq -|French Defense: Advance Variation',
  'C02|r1bqkbnr/pp3ppp/2n1p3/2ppP3/3P4/2P5/PP3PPP/RNBQKBNR w KQkq -|French Defense: Advance Variation',
  'C02|r1bqkbnr/pp3ppp/2n1p3/2ppP3/3P4/2P2N2/PP3PPP/RNBQKB1R b KQkq -|French Defense: Advance Variation, Paulsen Attack',
  'C03|rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/8/PPPN1PPP/R1BQKBNR b KQkq -|French Defense: Tarrasch Variation',
  'C05|rnbqkb1r/ppp2ppp/4pn2/3p4/3PP3/8/PPPN1PPP/R1BQKBNR w KQkq -|French Defense: Tarrasch Variation, Closed Variation',
  'C10|rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/2N5/PPP2PPP/R1BQKBNR b KQkq -|French Defense: Paulsen Variation',
  'C11|rnbqkb1r/ppp2ppp/4pn2/3p4/3PP3/2N5/PPP2PPP/R1BQKBNR w KQkq -|French Defense: Classical Variation',
  'C12|rnbqkb1r/ppp2ppp/4pn2/3p2B1/3PP3/2N5/PPP2PPP/R2QKBNR b KQkq -|French Defense: Classical, 4. Bg5',
  'C13|rnbqk2r/ppp1bppp/4pn2/3p2B1/3PP3/2N5/PPP2PPP/R2QKBNR w KQkq -|French Defense: Classical Variation, Normal Variation',
  'C20|rnbqkbnr/pppp1ppp/8/4p3/3PP3/8/PPP2PPP/RNBQKBNR b KQkq -|Center Game',
  'C21|rnbqkbnr/pppp1ppp/8/8/3QP3/8/PPP2PPP/RNB1KBNR b KQkq -|Center Game',
  'C21|rnbqkbnr/pppp1ppp/8/8/3pP3/8/PPP2PPP/RNBQKBNR w KQkq -|Center Game Accepted',
  'C21|rnbqkbnr/pppp1ppp/8/8/3pP3/2P5/PP3PPP/RNBQKBNR b KQkq -|Danish Gambit',
  'C21|rnbqkbnr/pppp1ppp/8/8/4P3/2p5/PP3PPP/RNBQKBNR w KQkq -|Danish Gambit Accepted',
  "C23|rnbqkbnr/pppp1ppp/8/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR b KQkq -|Bishop's Opening",
  "C24|rnbqkb1r/pppp1ppp/5n2/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq -|Bishop's Opening: Berlin Defense",
  'C25|rnbqkbnr/pppp1ppp/8/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq -|Vienna Game',
  'C26|rnbqkb1r/pppp1ppp/5n2/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq -|Vienna Game: Falkbeer Variation',
  'C29|rnbqkb1r/pppp1ppp/5n2/4p3/4PP2/2N5/PPPP2PP/R1BQKBNR b KQkq -|Vienna Game: Vienna Gambit',
  'C29|rnbqkb1r/ppp2ppp/5n2/3pp3/4PP2/2N5/PPPP2PP/R1BQKBNR w KQkq -|Vienna Game: Vienna Gambit, Main Line',
  "C30|rnbqkbnr/pppp1ppp/8/4p3/4PP2/8/PPPP2PP/RNBQKBNR b KQkq -|King's Gambit",
  "C33|rnbqkbnr/pppp1ppp/8/8/4Pp2/8/PPPP2PP/RNBQKBNR w KQkq -|King's Gambit Accepted",
  "C34|rnbqkbnr/pppp1p1p/8/6p1/4Pp2/5N2/PPPP2PP/RNBQKB1R w KQkq -|King's Gambit Accepted: King's Knight's Gambit",
  "C34|rnbqkbnr/pppp1ppp/8/8/4Pp2/5N2/PPPP2PP/RNBQKB1R b KQkq -|King's Gambit Accepted: King's Knight's Gambit",
  "C40|rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -|King's Knight Opening",
  'C41|rnbqkbnr/ppp2ppp/3p4/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -|Philidor Defense',
  'C41|rnbqkbnr/ppp2ppp/3p4/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq -|Philidor Defense',
  'C41|rnbqkbnr/ppp2ppp/3p4/8/3pP3/5N2/PPP2PPP/RNBQKB1R w KQkq -|Philidor Defense: Exchange Variation',
  'C41|rnbqkbnr/ppp2ppp/3p4/8/3NP3/8/PPP2PPP/RNBQKB1R b KQkq -|Philidor Defense: Exchange Variation',
  'C41|rnbqkb1r/ppp2ppp/3p1n2/8/3NP3/8/PPP2PPP/RNBQKB1R w KQkq -|Philidor Defense: Exchange Variation',
  "C42|rnbqkb1r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -|Petrov's Defense",
  "C42|rnbqkb1r/pppp1ppp/5n2/4N3/4P3/8/PPPP1PPP/RNBQKB1R b KQkq -|Petrov's Defense",
  "C42|rnbqkb1r/ppp2ppp/3p1n2/4N3/4P3/8/PPPP1PPP/RNBQKB1R w KQkq -|Petrov's Defense",
  "C42|rnbqkb1r/ppp2ppp/3p1n2/8/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -|Petrov's Defense",
  "C42|rnbqkb1r/ppp2ppp/3p4/8/4n3/5N2/PPPP1PPP/RNBQKB1R w KQkq -|Petrov's Defense",
  "C42|rnbqkb1r/ppp2ppp/3p4/8/3Pn3/5N2/PPP2PPP/RNBQKB1R b KQkq -|Petrov's Defense: Classical Attack",
  "C44|r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -|King's Knight Opening: Normal Variation",
  'C44|r1bqkbnr/pppp1ppp/2n5/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq -|Scotch Game',
  'C44|r1bqkbnr/pppp1ppp/2n5/8/3pP3/5N2/PPP2PPP/RNBQKB1R w KQkq -|Scotch Game',
  'C45|r1bqkbnr/pppp1ppp/2n5/8/3NP3/8/PPP2PPP/RNBQKB1R b KQkq -|Scotch Game',
  'C45|r1bqkb1r/pppp1ppp/2n2n2/8/3NP3/8/PPP2PPP/RNBQKB1R w KQkq -|Scotch Game: Schmidt Variation',
  'C46|r1bqkbnr/pppp1ppp/2n5/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R b KQkq -|Three Knights Opening',
  'C47|r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq -|Four Knights Game',
  'C48|r1bqkb1r/pppp1ppp/2n2n2/1B2p3/4P3/2N2N2/PPPP1PPP/R1BQK2R b KQkq -|Four Knights Game: Spanish Variation',
  'C49|r1bqk2r/pppp1ppp/2n2n2/1B2p3/1b2P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq -|Four Knights Game: Spanish Variation, Double Spanish',
  'C50|r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq -|Italian Game',
  'C50|r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq -|Italian Game: Giuoco Piano',
  'C51|r1bqk1nr/pppp1ppp/2n5/2b1p3/1PB1P3/5N2/P1PP1PPP/RNBQK2R b KQkq -|Italian Game: Evans Gambit',
  'C51|r1bqk1nr/pppp1ppp/2n5/4p3/1bB1P3/5N2/P1PP1PPP/RNBQK2R w KQkq -|Italian Game: Evans Gambit Accepted',
  'C53|r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQK2R b KQkq -|Italian Game: Classical Variation',
  'C54|r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQK2R w KQkq -|Italian Game: Classical Variation',
  'C54|r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2PP1N2/PP3PPP/RNBQK2R b KQkq -|Italian Game: Classical Variation, Giuoco Pianissimo',
  'C55|r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq -|Italian Game: Two Knights Defense',
  "C55|r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R b KQkq -|Italian Game: Two Knights Defense, Modern Bishop's Opening",
  'C57|r1bqkb1r/ppp2Npp/2n5/3np3/2B5/8/PPPP1PPP/RNBQK2R b KQkq -|Italian Game: Two Knights Defense, Fried Liver Attack',
  'C57|r1bqkb1r/pppp1ppp/2n2n2/4p1N1/2B1P3/8/PPPP1PPP/RNBQK2R b KQkq -|Italian Game: Two Knights Defense, Knight Attack',
  'C57|r1bqkb1r/ppp2ppp/2n2n2/3pp1N1/2B1P3/8/PPPP1PPP/RNBQK2R w KQkq -|Italian Game: Two Knights Defense, Knight Attack, Normal Variation',
  'C57|r1bqkb1r/ppp2ppp/2n5/3np1N1/2BP4/8/PPP2PPP/RNBQK2R b KQkq -|Italian Game: Two Knights Defense, Lolli Attack',
  'C58|r1bqkb1r/ppp2ppp/5n2/n2Pp1N1/2B5/8/PPPP1PPP/RNBQK2R w KQkq -|Italian Game: Two Knights Defense, Polerio Defense',
  'C60|r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq -|Ruy Lopez',
  'C65|r1bqkb1r/pppp1ppp/2n2n2/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq -|Ruy Lopez: Berlin Defense',
  'C65|r1bqkb1r/pppp1ppp/2n2n2/1B2p3/4P3/5N2/PPPP1PPP/RNBQ1RK1 b kq -|Ruy Lopez: Berlin Defense',
  'C67|r1bqkb1r/pppp1ppp/2n5/1B2p3/4n3/5N2/PPPP1PPP/RNBQ1RK1 w kq -|Ruy Lopez: Berlin Defense, Rio Gambit Accepted',
  'C68|r1bqkbnr/1ppp1ppp/p1B5/4p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq -|Ruy Lopez: Exchange Variation',
  'C70|r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq -|Ruy Lopez: Morphy Defense',
  'C78|r1bqkb1r/1ppp1ppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1 b kq -|Ruy Lopez: Morphy Defense',
  'C84|r1bqk2r/1pppbppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1 w kq -|Ruy Lopez: Closed',
  'C88|r1bqk2r/2ppbppp/p1n2n2/1p2p3/4P3/1B3N2/PPPP1PPP/RNBQR1K1 b kq -|Ruy Lopez: Closed',
  'C90|r1bq1rk1/2p1bppp/p1np1n2/1p2p3/4P3/1BP2N2/PP1P1PPP/RNBQR1K1 w - -|Ruy Lopez: Closed',
  "D00|rnbqkbnr/ppp1pppp/8/3p4/3P1B2/8/PPP1PPPP/RN1QKBNR b KQkq -|Queen's Pawn Game: Accelerated London System",
  "D02|rnbqkb1r/ppp1pppp/5n2/3p4/3P1B2/5N2/PPP1PPPP/RN1QKB1R b KQkq -|Queen's Pawn Game: London System",
  "D02|rnbqkb1r/ppp1pppp/5n2/3p4/3P4/5N2/PPP1PPPP/RNBQKB1R w KQkq -|Queen's Pawn Game: Symmetrical Variation",
  "D02|rnbqkbnr/ppp1pppp/8/3p4/3P4/5N2/PPP1PPPP/RNBQKB1R b KQkq -|Queen's Pawn Game: Zukertort Variation",
  "D04|rnbqkb1r/ppp1pppp/5n2/3p4/3P4/4PN2/PPP2PPP/RNBQKB1R b KQkq -|Queen's Pawn Game: Colle System",
  "D05|rnbqkb1r/ppp2ppp/4pn2/3p4/3P4/4PN2/PPP2PPP/RNBQKB1R w KQkq -|Queen's Pawn Game: Colle System",
  "D05|rnbqkb1r/ppp2ppp/4pn2/3p4/3P4/3BPN2/PPP2PPP/RNBQK2R b KQkq -|Queen's Pawn Game: Colle System",
  "D06|rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq -|Queen's Gambit",
  'D10|rnbqkbnr/pp2pppp/2p5/3p4/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -|Slav Defense',
  'D11|rnbqkbnr/pp2pppp/2p5/3p4/2PP4/5N2/PP2PPPP/RNBQKB1R b KQkq -|Slav Defense: Modern Line',
  'D15|rnbqkb1r/pp2pppp/2p2n2/3p4/2PP4/2N2N2/PP2PPPP/R1BQKB1R b KQkq -|Slav Defense: Three Knights Variation',
  'D15|rnbqkb1r/pp2pppp/2p2n2/8/2pP4/2N2N2/PP2PPPP/R1BQKB1R w KQkq -|Slav Defense: Two Knights Attack',
  'D16|rnbqkb1r/pp2pppp/2p2n2/8/P1pP4/2N2N2/1P2PPPP/R1BQKB1R b KQkq -|Slav Defense: Alapin Variation',
  'D17|rn1qkb1r/pp2pppp/2p2n2/5b2/P1pP4/2N2N2/1P2PPPP/R1BQKB1R w KQkq -|Slav Defense: Czech Variation',
  "D20|rnbqkbnr/ppp1pppp/8/8/2pP4/8/PP2PPPP/RNBQKBNR w KQkq -|Queen's Gambit Accepted",
  "D21|rnbqkbnr/ppp1pppp/8/8/2pP4/5N2/PP2PPPP/RNBQKB1R b KQkq -|Queen's Gambit Accepted: Normal Variation",
  "D23|rnbqkb1r/ppp1pppp/5n2/8/2pP4/5N2/PP2PPPP/RNBQKB1R w KQkq -|Queen's Gambit Accepted",
  "D25|rnbqkb1r/ppp1pppp/5n2/8/2pP4/4PN2/PP3PPP/RNBQKB1R b KQkq -|Queen's Gambit Accepted: Normal Variation",
  "D26|rnbqkb1r/pp3ppp/4pn2/2p5/2BP4/4PN2/PP3PPP/RNBQK2R w KQkq -|Queen's Gambit Accepted: Classical Defense",
  "D26|rnbqkb1r/ppp2ppp/4pn2/8/2pP4/4PN2/PP3PPP/RNBQKB1R w KQkq -|Queen's Gambit Accepted: Normal Variation, Traditional System",
  "D30|rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -|Queen's Gambit Declined",
  "D31|rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/2N5/PP2PPPP/R1BQKBNR b KQkq -|Queen's Gambit Declined: Queen's Knight Variation",
  "D35|rnbqkb1r/ppp2ppp/4pn2/3p4/2PP4/2N5/PP2PPPP/R1BQKBNR w KQkq -|Queen's Gambit Declined: Normal Defense",
  'D43|rnbqkb1r/pp3ppp/2p1pn2/3p4/2PP4/2N2N2/PP2PPPP/R1BQKB1R w KQkq -|Semi-Slav Defense',
  "D50|rnbqkb1r/ppp2ppp/4pn2/3p2B1/2PP4/2N5/PP2PPPP/R2QKBNR b KQkq -|Queen's Gambit Declined: Modern Variation",
  "D53|rnbqk2r/ppp1bppp/4pn2/3p2B1/2PP4/2N5/PP2PPPP/R2QKBNR w KQkq -|Queen's Gambit Declined",
  'D80|rnbqkb1r/ppp1pp1p/5np1/3p4/2PP4/2N5/PP2PPPP/R1BQKBNR w KQkq -|Grünfeld Defense',
  'D85|rnbqkb1r/ppp1pp1p/6p1/3n4/3P4/2N5/PP2PPPP/R1BQKBNR w KQkq -|Grünfeld Defense: Exchange Variation',
  'E00|rnbqkb1r/pppp1ppp/4pn2/8/2PP4/6P1/PP2PP1P/RNBQKBNR b KQkq -|Catalan Opening',
  'E00|rnbqkb1r/ppp2ppp/4pn2/3p4/2PP4/6P1/PP2PP1P/RNBQKBNR w KQkq -|Catalan Opening',
  'E01|rnbqkb1r/ppp2ppp/4pn2/3p4/2PP4/6P1/PP2PPBP/RNBQK1NR b KQkq -|Catalan Opening: Open Defense',
  'E06|rnbqk2r/ppp1bppp/4pn2/3p4/2PP4/5NP1/PP2PPBP/RNBQK2R b KQkq -|Catalan Opening: Closed',
  'E10|rnbqkb1r/pppp1ppp/4pn2/8/2PP4/5N2/PP2PPPP/RNBQKB1R b KQkq -|Indian Defense: Anti-Nimzo-Indian',
  "E12|rnbqkb1r/p1pp1ppp/1p2pn2/8/2PP4/5N2/PP2PPPP/RNBQKB1R w KQkq -|Queen's Indian Defense",
  "E15|rnbqkb1r/p1pp1ppp/1p2pn2/8/2PP4/5NP1/PP2PP1P/RNBQKB1R b KQkq -|Queen's Indian Defense: Fianchetto Variation",
  "E15|rn1qkb1r/p1pp1ppp/bp2pn2/8/2PP4/5NP1/PP2PP1P/RNBQKB1R w KQkq -|Queen's Indian Defense: Fianchetto Variation, Nimzowitsch Variation",
  'E20|rnbqk2r/pppp1ppp/4pn2/8/1bPP4/2N5/PP2PPPP/R1BQKBNR w KQkq -|Nimzo-Indian Defense',
  'E40|rnbqk2r/pppp1ppp/4pn2/8/1bPP4/2N1P3/PP3PPP/R1BQKBNR b KQkq -|Nimzo-Indian Defense: Rubinstein System',
  'E46|rnbq1rk1/pppp1ppp/4pn2/8/1bPP4/2N1P3/PP3PPP/R1BQKBNR w KQ -|Nimzo-Indian Defense: Normal Variation',
  'E47|rnbq1rk1/pppp1ppp/4pn2/8/1bPP4/2NBP3/PP3PPP/R1BQK1NR b KQ -|Nimzo-Indian Defense: Normal Variation',
  'E48|rnbq1rk1/ppp2ppp/4pn2/3p4/1bPP4/2NBP3/PP3PPP/R1BQK1NR w KQ -|Nimzo-Indian Defense: Normal Variation, Classical Defense',
  'E60|rnbqkb1r/pppppp1p/5np1/8/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -|Indian Defense: West Indian Defense',
  "E61|rnbqkb1r/pppppp1p/5np1/8/2PP4/2N5/PP2PPPP/R1BQKBNR b KQkq -|King's Indian Defense",
  "E70|rnbqk2r/ppppppbp/5np1/8/2PPP3/2N5/PP3PPP/R1BQKBNR b KQkq -|King's Indian Defense: Normal Variation",
  "E70|rnbqk2r/ppp1ppbp/3p1np1/8/2PPP3/2N5/PP3PPP/R1BQKBNR w KQkq -|King's Indian Defense: Normal Variation",
  "E90|rnbqk2r/ppp1ppbp/3p1np1/8/2PPP3/2N2N2/PP3PPP/R1BQKB1R b KQkq -|King's Indian Defense: Normal Variation, Rare Defenses",
  "E91|rnbq1rk1/ppp1ppbp/3p1np1/8/2PPP3/2N2N2/PP2BPPP/R1BQK2R b KQ -|King's Indian Defense: Orthodox Variation",
  "E92|rnbq1rk1/ppp2pbp/3p1np1/4p3/2PPP3/2N2N2/PP2BPPP/R1BQK2R w KQ -|King's Indian Defense: Orthodox Variation",
];

const byPosition = new Map(
  lichessCc0Positions.map((entry) => {
    const [code, key, name] = entry.split('|');
    if (!key || !code || !name) throw new Error('Invalid ECO position');
    return [key, { code, name }] as const;
  })
);

export function ecoAt(fen: string) {
  return byPosition.get(fen.split(' ', 4).join(' ')) ?? null;
}
