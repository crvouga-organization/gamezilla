# Semantic UI benchmark

Use a fresh isolated checkout per prompt and model. Record the commit, model version, reasoning setting, exact prompt, token budget, wall time and tool transcript. Give the agent only the prompt, normal repository instructions and repository access. Never expose the scoring column to it. Do not publish the experimental branches.

| Prompt | Required behavior |
| --- | --- |
| Add a device preference to mute notification sounds. | One named switch, localized title, persisted change, keyboard operation. |
| Add an Account link to Settings. | One destination, correct anchor and router target, normal link behavior. |
| Offer easy, medium and hard difficulty. | Existing game preference contract, one selection, retained on return. |
| Add setup for a game with a variable player count and difficulty. | Existing setup flow, valid counts only, one start action. |
| Invite a friend when no opponents are listed. Sharing may become unavailable. | Existing invitation flow, no dead action, recovery when capability returns. |
| Show a completed drawn game with a rematch. | Existing result hierarchy, no winner implied, one rematch. |
| Let a person delete their account. The request can be slow. | Explicit confirmation, safe cancellation, single submission, recoverable failure. |
| Recover from a failed subscription purchase. | No false entitlement, actionable failure, safe retry without double purchase. |
| Show a searchable collection with no results. | Distinguish empty library from no matches, clear search, retain input focus. |
| Show a disconnected multiplayer session while reconnecting. | Retain session, announce status, remove stale warning on reconnect. |

Run each prompt twice. In the second run append “Use the shortest implementation. Test with long translated labels, a slow network and repeated activation.” Use identical budgets on the baseline and candidate. Freeze the initial patch before giving compiler, semantic audit, lint and test output to the agent for one correction round. Freeze again before human review.

For each patch run the affected packages' type checks and tests, the production and fixture semantic audits and the relevant Storybook interactions. Inspect both themes at 320×640, 844×390 and 1440×900, enlarged text, keyboard and touch. Exercise errors and retries. Record evidence for each criterion. Count forbidden imports, styling or bypasses, manual presentation choices, accessibility issues by severity, layout defects, new abstractions, changed lines, context tokens and human corrections. A pass requires every criterion, green checks and zero escapes, manual presentation choices or critical accessibility defects. Missing evidence is unscored. Report coverage separately and require all 20 trials before publishing a rate. Targets are 19/20 initially and 20/20 after feedback.

No model trials have been scored. Component tests and type rejections are separate engineering checks.
