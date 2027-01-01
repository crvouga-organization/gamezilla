# Monetization strategy

**Purpose:** Fund improvements for everyone while more friends return to play together.

**Decision:** Keep one optional recurring subscription with a customizable dinosaur as the signature perk.

**Test:** If the last subscriber in a group stops paying, can the same friends start the same game tomorrow, play under the same conditions and revisit their history?

## Promise

### Everyone

- Free play and hosting without ads across all games and modes
- Equal invitations, matchmaking, rematches, analysis, puzzles, hints and shared history
- Dinosaur greetings, play, dances and celebrations in shared lobbies for all players
- Accessible boards, privacy controls, safety, data export and recovery

### Boundaries

- Compare the same account with and without a subscription. Sign-in and host permissions still apply.
- Change play limits for everyone together, including the limit of one unfinished matched game.
- Never sell an advantage, queue priority, paid visibility, early game access or extra insight.
- Keep invitations, games, results, rematches and shared history free of sales prompts.
- No compulsory branding, rankings by spend, expiring collectibles or advertising.

### Evidence

- `product/permissions/permissions-shared/tests/policy-matrix.test.ts`
- `product/billing/billing-client/tests/offer-benefits.test.ts`
- `product/profile/profile-harness/tests/profile-appearance.test.ts`
- `product/profile/specs/profile-edit.feature`
- `product/spaces/spaces-shared/tests/dinosaur-meetup.test.ts`
- `product/developer-tools/storybook-harness/tests/storybook/dinosaur-studio/integration.checks.ts`

## Current offer

- **Identity:** `product/brand/product-identity-shared/src/access-content.ts`
- **Catalog:** `product/billing/billing-shared/src/subscription-offer.ts`
- **Terms:** Monthly by default. Yearly gives the same benefits. Show the full annual charge next to any monthly equivalent. Use regional prices, applicable tax and native store quotes. Keep existing subscribers on their agreed terms.
- **Example:** A player names a mint triceratops Pip and gives it a crown and a star charm. They can keep Pip private or use its look next to their handle across the app. Tapping Pip makes it smile and show hearts. The badge stays off either way.

### Benefits

- One neutral dinosaur avatar for every player and full customization for Supporters
- A separate optional badge, hidden until the person chooses to show it

### Dinosaur

- **Catalog:** `product/permissions/permissions-shared/src/dinosaur.ts`
- **Selection:** Choose Soft, Classic or Bold, personality, species, body and accent colors, eyes, markings, mood, hat, neckwear, charm, backdrop and a moderated name.
- **Visibility:** Start private. Share only the look in public avatars. Profile privacy governs the nickname. The badge is independent.
- **Preview:** Everyone can try poses, zoom, adjust face and body proportions, try presets, shuffle, undo and redo. Only Supporters can save a custom look.
- **Rendering:** Use interactive 3D with rotation where supported. Offer a lighter illustrated view with the same choices and still poses. Switch automatically on constrained devices or graphics failures. Keep the draft intact when switching views.
- **Interactions:** Send short-lived invitations to another player in the lobby. Only the recipient can accept. Other available players see the pair after acceptance. Declines are private and players can mute interactions.
- **Personality:** Every dinosaur has a temperament. A shared look includes the saved temperament. Private looks and nicknames stay out of room signals.
- **Lobby:** Only available players take part in ambient greetings. One pair at a time notices, approaches, responds and settles. Repeated encounters wind down. Explicit invitations take priority and require consent.
- **Presentation:** Keep pets off the board and out of the way of game controls. Respect reduced motion.
- **Lifecycle:** When access ends, keep the last shared portrait, hide the nickname and badge, and disable custom saves. Anyone can reset to neutral at any time.
- **Boundaries:** No upkeep, streaks, paid accessories, limited drops, randomized purchases or penalties for time away.

### Copy

- Use the configured name. Explain that subscribing helps keep the same games free without ads.
- Describe a recurring subscription. Avoid implying a donation or a charge to remove ads.
- Prefer one `access.copy.summary` override. An explicit `access.copy.description` wins in the catalog.
- Review both fields together if supplied. Keep variable prices, trials and personal benefits separate.
- Check localized Billing, provider checkout, portal, receipts and separately managed store listings.
- Production billing sync reconciles configured providers. Local validation cannot verify a live listing.

## Experience goals

- **Discovery:** Make the offer easy to find from Billing and appearance settings without interrupting play.
- **Preview:** Show only benefits this account would gain. Preview privately before any trial or purchase.
- **Checkout:** Explain the first charge, date, interval, tax and cancellation route before confirmation.
- **Welcome:** Thank the person once. Offer a return to appearance settings or play. Apply nothing automatically.
- **Renewal:** Publish occasional examples of improvements everyone received. Use verified costs and outcomes.
- **Exit:** Keep cancellation easy. Ask for optional feedback only afterwards. Show the end date. When benefits expire, keep the shared portrait until reset and keep saved choices, spaces and history. Hide the dinosaur’s nickname and the profile badge.

## Funding example

- **Status:** Illustrative US mix and budget. Replace assumptions with actual settlements and expenses.
- **Model:** `product/infrastructure/infra-cost-shared/src/infra-cost-projection.ts`
- **Model version:** 2027-01-v24
- **Monthly price:** $7
- **Yearly price:** $60
- **Annual share:** 0.5
- **Fees and losses share:** 0.15
- **Monthly work budget:** $5,000
- **Monthly net per subscriber:** $5.10
- **Calculation:** Spread annual revenue over twelve months and weight both prices by their share of paying accounts. Deduct fees and losses. Divide hosting plus the work budget by the resulting monthly net amount and round up to whole subscribers.

| Monthly players | Hosting (USD) | Subscribers for hosting only | Subscribers including work |
|---:|---:|---:|---:|
| 10,000 | 13.54 | 3 | 984 |
| 100,000 | 210.05 | 42 | 1,022 |
| 1,000,000 | 2,428.38 | 477 | 1,457 |

**Interpretation:** These are scale scenarios. Offline and guest players may be unable to subscribe. The required share of eligible accounts can be much higher. Separate cash receipts from monthly revenue and exclude trials from paying accounts.

## Proposed measures

- **Repeat play:** Share of first-time pairs finishing another game together within 28 days, across any games.
- **Budget coverage:** Net recurring income divided by hosting, development, design, support and other costs.
- **Trial conversion:** Share of trials with a successful first payment by 14 days after scheduled trial end.
- **Renewal:** Share of first renewals due that were collected within 14 days. Split monthly and yearly.
- **Safeguards:** Track invitation completion, payment failures, refunds, disputes and unexpected renewal reports.

### Interpretation

- Use complete observation windows. Report counts and rates. A first annual payment proves no renewal.
- Separate voluntary cancellation and failed collection. Review optional reasons with the response rate.
- The billing feedback report contains private comments and identifiers. Share only aggregate findings.
- Treat missing data as unknown. Use consented walkthroughs where aggregate reports are unavailable.
- Review privacy before new measurement. Keep payment records separate from play history.

## First 90 days

| Days | Action | Question | Decision |
|---|---|---|---|
| 1–14 | Verify enabled provider pages, record actual costs and billing counts, then invite five groups. | Can hosts and guests explain what remains free, try the dinosaur designer and find cancellation? | Resolve misunderstandings before testing another invitation to subscribe. |
| 15–45 | Watch players name and dress their dinosaur on a phone, pet it and decide who can see it. Check contrast, reduced motion and privacy. | Do players revisit their dinosaur voluntarily after two gatherings? | Fix discoverability and privacy issues first. Expand the wardrobe only when returning players want more ways to express themselves. |
| 46–90 | Test preview placement before pricing against its current position if volume permits. | Does it raise net subscription income per eligible account assigned over 60 days? | Include non-buyers. Allocate annual income over service months. Define minimum useful gain, sample size and acceptable effects on invitations and repeat play up front. Wait for full follow-up even past day 90. Keep the current offer if inconclusive. |

## Decision rules

- **Stop:** Roll back gameplay restrictions, misleading charges, involuntary badges or broken cancellation immediately.
- **Expand:** Require income above incremental cost and healthy play and billing safeguards.
- **Budget:** Review trailing three-month coverage. Cap recurring art spend while the full budget is unfunded.
- **Art:** At the example net rate, a $600 design needs 118 additional subscriber-months to recover its cost. Count only new or retained months attributable to the design.
- **Trial:** If people report unexpected charges, fix disclosures immediately. If informed players prefer contributing right away, compare direct subscription with the existing trial for new buyers. Keep previewing free and honor every trial already offered.
- **Price:** Test only after evidence of price friction. At equal percentage costs and retention, cutting the monthly price from $7 to $5 requires 40% more monthly subscribers to break even on the change.
- **Occasional support:** If renewal deters willing contributors, test demand for a non-renewing gift month. Resolve consent, delivery, overlap, expiry and refunds first. Exclude gifts from recurring income. Avoid a lifetime promise for a service with ongoing costs.

## Comparisons

- [Lichess patron](https://lichess.org/patron): Recognize support while keeping play free and explaining costs.
- [Discord Nitro](https://support.discord.com/hc/en-us/articles/115000435108-What-are-Nitro-Nitro-Basic): Let one person contribute something their whole group can enjoy.
