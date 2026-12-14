# Personalized listening adventures

Status: design for the release after persistent browser sync. OpenAI is the selected provider. No AI requests, child data transfers, or paid generation have been enabled by this document.

## Experience

A child who is still learning to read should be able to choose a companion, hear a short story, play a listening game, and choose a prize using pictures and spoken prompts. Existing stickers remain permanent possessions. Generated art, jokes, and recurring characters give those possessions a place in an ongoing adventure.

The first adventure is **The Missing Music Parade**. A friendly creature has lost the sounds for its parade. Each short practice helps bring back another instrument or friend. The child chooses the route: a bubble lagoon, a dinosaur garden, or a moon train. Those choices change later scenes and prize suggestions.

Example chapter:

1. The companion greets the player by their chosen name and gives a one-sentence recap.
2. Two large illustrated choices ask where to go. Each choice has a speaker button.
3. A 10–20 second scene introduces a small problem: "The dinosaur's trumpet is making bubble sounds! Can you help?"
4. A short listening game uses the parent's current instrument and selected colors. A visual demonstration explains the action. Narration pauses completely during chord playback.
5. Finishing the game moves the story forward. Mistakes receive another demonstration and an encouraging retry; the story never declares that the child failed.
6. The child chooses one of three pictured prizes: a sticker, a silly character accessory, or a special picture. A familiar preference, a variation, and something new make up the choices.
7. The companion tells a short optional joke. The child can tap "again" or skip, using picture controls.
8. A closing scene saves the chapter and offers a natural stopping point. The next visit resumes the same world and companion.

## Personalization and memory

Keep explicit facts and observed choices in the application database, with a parent-visible reset control:

- Profile: chosen name/nickname, companion, pronunciation preference, and parent-approved themes.
- Learning summary: practiced colors, instrument, recent first-answer results, retries, and completed sessions. Game code computes these values.
- Story state: chapter, route, characters met, unresolved story goal, and possessions.
- Preference events: which options were shown, which was selected, what was replayed, and what was explicitly rejected. Do not treat a skipped item as a dislike.
- Collection: existing stickers plus immutable generated prize IDs and their image/audio assets.

Start with transparent preference counts and recent choices; no model fine-tuning is needed. Choosing dinosaurs often should produce more dinosaur options without eliminating trains, robots, or surprises. Parents can remove a preference. Do not infer the child's mood, diagnoses, intelligence, or family circumstances from play behavior.

The narrator receives a compact, current context assembled by the server. A generated summary can help continuity but cannot replace saved choices, scores, or reward records.

## Game authority

The application owns scoring, progression, reward eligibility, difficulty, and the parent's practice limit. OpenAI supplies narration, proposed scenes, jokes, and visual descriptions within those boundaries.

- Never let model output write a score, award a duplicate prize, change the selected chords, or remove a sticker.
- An award uses a stable completion ID. Retrying generation or receiving the same sync event cannot earn it twice.
- Praise should describe a real action: "You listened again!" or "You helped the parade!" Do not invent perfect accuracy.
- Keep practice brief and allow stopping. No lost streaks, expiring prizes, paid random rewards, or guilt from the companion.
- A parent can replay, hide, or regenerate a scene without altering practice history.

## Architecture

Use the shared profile identity introduced by browser sync. Store story state and choice events alongside that profile; store generated media separately with authenticated access. The browser holds no OpenAI API key.

The sync service cannot read the encrypted profile. The browser must explicitly send the small, parent-approved personalization context to the adventure controller when AI is enabled; a pairing token alone does not grant that controller the decryption key. Keep this separate from ordinary encrypted sync.

1. A server-side adventure controller reads validated game results and saved choices.
2. The Responses API returns a structured scene: narration, two or three choices, an approved game reference, a joke, and image briefs. Validate IDs, length limits, allowed themes, and the scene's references before saving it. [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)
3. A background worker generates an illustration or selected prize. The Image API fits individual illustrations; image edits can reuse a saved companion reference for visual continuity. Choose the exact supported image model at implementation time. [Image generation](https://developers.openai.com/api/docs/guides/image-generation)
4. A narration adapter produces spoken scenes and choices, caches completed audio, and supports replay. Current OpenAI documentation directs new speech work toward Realtime; the older speech models have a January 6, 2027 shutdown date. Verify the selected workflow before implementation. Clearly identify the companion's voice as generated. [Speech guidance](https://developers.openai.com/api/docs/guides/text-to-speech)
5. The client renders the saved scene with large picture choices. The chord player has priority over narration. No microphone is needed for the first version.

Use generation jobs keyed by profile, chapter, choice, and content version. Repeated taps reuse the same job. Generate the next scene while the child plays, but generate only the chosen full-size prize. Use cached thumbnails for the choices. Save finished artwork permanently so another browser shows the same prize.

Parent controls include AI on/off, allowed themes, a generation budget, collection export, and deletion of personalization. Rate limits and a hard server-side spend cap apply before calling OpenAI. Do not choose a paid recurring budget implicitly.

## Child data and content

Before sending a child's name, preferences, or performance to OpenAI, verify the API organization's Zero Data Retention setup and endpoint eligibility. OpenAI's under-18 guidance calls for Zero Data Retention before processing personal data of children under 13. `store: false` alone is not that account-level arrangement. This is a launch dependency for the requested personalized mode. [Under-18 API guidance](https://developers.openai.com/api/docs/guides/safety-checks/under-18-api-guidance#regulatory-standards)

Until that is configured, an optional generic mode can use adult-authored fictional story briefs, with the child's name and preference selection applied locally. Do not assume that replacing a name with an ID makes a child's behavioral history anonymous.

Keep the initial interaction choice-based, with parent-entered interests. Review generated text and imagery for age-appropriate content before presenting them. Never solicit secrets, contact details, photos, or private conversations. Avoid arbitrary web links and open-ended tools. If generation is refused, unavailable, or unsuitable, use an authored scene and retain the earned reward.

## Offline and failure behavior

Previously earned stickers and downloaded prizes work offline. Cache the current scene and an authored continuation so the child can keep playing if generation fails. Sync completed chapters and choices when connectivity returns. A generation delay must not erase a reward or block the listening game.

If two browsers make different story choices while offline, keep both completed activities and rewards. Continue one canonical story branch at the next chapter boundary and retain the other completed scene in the storybook; do not silently erase either device's choices.

## First implementation and acceptance

First version: one companion, the Missing Music Parade story, three routes, short narrated chapters, two picture choices per scene, three prize choices, simple preference memory, existing stickers, and saved generated illustrations. Exclude microphone conversations and open-ended child prompts initially.

Acceptance should demonstrate:

- A child can start, replay instructions, choose, finish, and see a prize without reading.
- The same name, companion, earned art, stickers, and story resume on two paired browsers.
- Actual game performance reaches the narrator without giving it control over scores.
- Repeated choices change future options while leaving some variety.
- Duplicate requests, offline play, generation failure, and concurrent browsers preserve earned rewards.
- Narration never obscures a chord; reduced-motion settings and clear replay controls work.
- The parent can inspect/reset personalization and enforce the generation budget.
- API data settings and the supported text/image/audio models are verified before the personalized mode is enabled.
