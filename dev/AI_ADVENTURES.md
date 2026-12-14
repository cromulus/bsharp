# Personalized listening adventures

Status: the first playable web implementation is 2026.12.14-adventure.1. It includes approved access, per-child sharing, FSRS scheduling, three authored worlds, local device narration, first-response records, picture prize choices, saved keepsakes, and preference ordering. Existing adventures and stickers remain available. OpenAI scene/joke, selected-image, and Marin narration jobs were enabled in web release 2026.12.14-adventure.2 after owner confirmation of project ZDR and the $50/month budget. Profiles still require parent opt-in.

This document also describes the longer-term target. Single-note assessment, balanced recall reports, per-recording/replay evidence, parent preference reset, companion visual continuity, are not implemented. First-release authored keepsakes use themed emoji illustrations. OpenAI speech is cached and shared through the profile grant; chord playback takes priority. The model receives a small client-computed, validated summary because normal profile sync is encrypted; it never controls the review schedule.

The scheduler is pinned to ts-fsrs 5.4.2, using default parameters and deterministic scheduling without fuzz. Only independent first answers grade a scheduled review; concurrent answers to the same review slot reconcile once. Budget enforcement reserves a configurable amount per job, retains reservations after failures/deletions, and does not claim to meter the provider's actual invoice. See [WEB_OPERATIONS.md](WEB_OPERATIONS.md).

## Purpose and measures of success

The goal is learning absolute pitch: recognizing a pitch without an external reference. The adventure should help the child willingly return to focused listening, build stable sound identities, and remember them between visits. Optimize for retained learning and comfortable practice, not time in the app or images generated.

Chord/color identification is the current teaching task. Completing it is not sufficient evidence that the child can identify individual notes. Sakakibara's longitudinal CIM report included gradual chord learning, maintenance, and separate single-tone assessment. It supports using a structured curriculum as our starting point; it does not establish that BSharp or an AI adventure produces the same result. [Study](https://www.ganbar.us/documents/sakakibara_2012_chord_identification.pdf)

Track three separate things:

| Measure | Evidence | Product response |
| --- | --- | --- |
| Practice participation | Heard the mystery sound and made a first choice | Advance the story and retain earned stickers, including after mistakes |
| Learning | First-answer accuracy per chord, actual trial counts, confusion pairs, and recall on a later visit | Choose useful review within the parent's enabled sound set; show evidence to the parent |
| Absolute-pitch transfer | Later, independently identifying individual notes without a played reference, followed by checks with different recordings and registers | Report this separately from chord matching; add a deliberate single-note curriculum |

The new story and eligible existing practice save first-answer events. Echo sequence responses are recorded as supported practice, outside independent recall grading. Detailed replay counts remain future work. Never reconstruct accuracy from sticker counts. Single-note recordings and playback helpers exist, but the current game flow does not deliver a complete single-note learning or assessment stage.

## Access and sharing

Access to **all of BSharp** requires a QR invitation or an approved QR profile pairing. This applies to ordinary practice as well as AI features. Scanning is a request; approval is required. A new-account invitation and a profile-sync grant are distinct permissions.

Sync is always bidirectional and scoped to an individual child profile. A parent can share Child A with one phone and Child B with another, without sharing either sibling's data or the parent's account authority. Each shared profile carries its own practice, settings, story, preferences, stickers, and prizes. See [ACCESS_AND_SHARING.md](ACCESS_AND_SHARING.md) for the account, approval, and device flows.

## Experience

A child who is still learning to read should be able to choose a companion, hear a short story, play a listening game, and choose a prize using pictures and spoken prompts. Existing stickers remain permanent possessions. Generated art, jokes, and recurring characters give those possessions a place in an ongoing adventure.

The first adventure is **The Missing Music Parade**. A friendly creature has lost the sounds for its parade. Each short practice helps bring back another instrument or friend. The child chooses the route: a bubble lagoon, a dinosaur garden, or a moon train. Those choices change later scenes and prize suggestions.

Example chapter:

1. The companion greets the player by their chosen name and gives a one-sentence recap.
2. Two large illustrated choices ask where to go. Each choice has a speaker button.
3. A 10–20 second scene introduces a small problem: "The dinosaur's trumpet is making bubble sounds! Can you help?"
4. A short listening game uses the parent's current instrument and selected colors. A visual demonstration explains the action. Narration pauses completely during chord playback. Five trials make a small story beat; repeat beats only within the parent's practice target, then finish the chapter. Five trials are a starting interaction design, not a claim of sufficient training dosage.
5. Finishing the game moves the story forward. Mistakes receive another demonstration and an encouraging retry; the story never declares that the child failed.
6. The child chooses one of three pictured prizes: a sticker, a silly character accessory, or a special picture. A familiar preference, a variation, and something new make up the choices.
7. The companion tells a short optional joke. The child can tap "again" or skip, using picture controls.
8. A closing scene saves the chapter and offers a natural stopping point. The next visit resumes the same world and companion.

Keep the opening to roughly one short spoken sentence and a picture choice. Most of a visit should consist of listening and answering. Save the joke and prize choice for the chapter ending; a wrong answer must not trigger a more elaborate reward than a correct one. Children can always stop and resume. Browsing an earned collection never requires another practice session.

## Teaching inside the story

The story's small problems require the same listening task: find the sound that opens the train door, deliver the requested treat, or help a creature recognize its call. Its scenery can change while the underlying chord/color associations remain stable.

- **Before the first response:** play the actual mystery recording; show equally plausible picture controls. Neither generated scenery, a character's color, narration, animation, nor a button highlight may reveal the target. Keep response positions stable in the first version. The LLM does not receive the next hidden answer.
- **After the first response:** record that answer once. Replay the chosen and correct sounds sequentially when correction is useful, with clear visual labels. Comparisons and retries are teaching opportunities, not new successful recognition trials. Allow moving on without an endless retry loop.
- **On a later visit:** begin with a small, balanced recall check of already introduced sounds, before labeled demonstrations. Save the initial responses separately; then provide normal correction. Replaying the mystery is allowed and recorded. Playing a labeled reference before the answer makes a trial supported practice, not independent recall.
- **Within a practice:** use the spaced-review queue below for scheduled recall, with bounded additional teaching practice for confusing pairs. Preserve coverage over time; do not force every known sound into every visit. Do not let theme preferences, prize choices, or the LLM select pitches, change tuning, or introduce new chords.
- **Between levels:** show first-response results with denominators and multiple-session coverage to the parent. A new story location can open after practice; a new musical level needs the parent's decision based on the curriculum. A perfect run with one available answer supplies no recognition evidence.
- **Later transfer:** introduce a separate, parent-guided bridge from learned chords to individual notes and fixed spoken note names. Use picture or keyboard responses while reading is developing. Labeled teaching examples and subsequent no-reference checks remain separate. Validate existing recordings before enabling this stage; do not equate a particular recording's familiarity with pitch-class recognition.

Use verified recordings for the learning task. AI generates illustrations, narration, and jokes; it does not synthesize the notes or chords being taught. No background music, musical celebration, narration, or sound effect overlaps a mystery sound or supplies a reference immediately before a recall check.

The first story arc has three routes—lagoon, dinosaur garden, moon train—with the same musical practice plan. A child who picks dinosaurs repeatedly can meet new dinosaurs without being routed away from a sound he needs to practice. Keep the same companion and earned possessions across chapters.

## Anki-style spaced repetition

Use active recall and spaced repetition as the adventure's learning engine. Anki uses FSRS to schedule reviews from review history; its rating semantics distinguish failure (Again) from successful recall. Implement a version-pinned, tested FSRS library rather than inventing an interval formula in an LLM prompt. Start with library defaults and record the parameter version. Treat this as a scheduling approach to evaluate for BSharp's child-oriented recognition task, not proof of absolute-pitch efficacy. [Anki principles](https://docs.ankiweb.net/manual/background) · [FSRS guidance](https://docs.ankiweb.net/manual/deck-options#fsrs)

Each child owns a separate collection of sound-learning items. Initially an item is a chord identity in a defined instrument/task and curriculum version. Story scenes are presentations of that item, not new cards. Later, individual-note identification and new timbres/registers receive separate evidence and scheduling; knowing a piano chord must not automatically mark a guitar sound or component note as learned. Different recordings of the same item can vary while its sound identity stays fixed.

The child sees a listening adventure, with no written difficulty ratings. Apply this initial product policy automatically:

| Observed response on an eligible review | Scheduling input | Child experience |
| --- | --- | --- |
| Correct first answer, without an answer-revealing hint or labeled reference | Good | Continue the story; the next interval comes from the scheduler |
| Incorrect first answer | Again | Gentle comparison/correction, then an opportunity to relearn sooner |
| Correct after correction, labeled demonstration, or an answer-revealing hint | Teaching event only | Encourage practice without treating the correction as independent recall |
| No answer, failed audio, interrupted trial, or only one possible answer | No review grade | Retry playback, resume later, or explore; do not infer a memory failure |

Replaying the unlabeled mystery sound is allowed and logged; it does not by itself reveal the answer. Do not infer Hard or Easy from response speed, number of taps, or apparent attention. Keep response-choice count and hint/reference use in the evidence, because picture-based recognition allows guessing. Review predictions are scheduling estimates, not a child's mastery score or a guarantee of retained pitch.

Build a short visit from due reviews and due relearning opportunities, with newly introduced sounds only when the parent has enabled them. Spread another attempt after a miss across other sounds where practical; if the session ends first, carry it forward. The parent's session limit wins over queue size. Leave remaining reviews for later without a visible debt counter, broken streak, or punishment. If nothing is due, offer the saved collection, unscored sound exploration, or a natural finish.

Keep extra listening/correction practice separate from scheduled reviews. Repeated immediate correct taps must not keep extending the long-term interval. A finished story beat can still earn its existing participation reward; neither an Again grade nor a missed day removes a sticker. The LLM can bring back a favorite dinosaur to introduce a due sound, but cannot choose its due date or make the task easier to improve engagement metrics.

Persist review events, review-slot IDs, effective review times, scheduler versions, and per-item state with the child profile. Sync bidirectionally through the child's grants. Deduplicate delivery of the same event. Retain independent attempts from different devices as separate learning evidence; if they answer the same scheduled review from the same prior state while offline, reconcile that review once (Again if either valid first response failed, otherwise Good), rather than awarding two interval increases. Derive the agreed schedule deterministically from reconciled events, with validated times and explicit handling of clock errors. Never merge due dates or FSRS stability values by taking the maximum.

Keep fixed balanced recall/transfer checks separate from the adaptive queue when reporting learning: otherwise a change in the mix of easy and hard items can masquerade as improvement. Inspect first-answer recall and review workload over time before tuning parameters. The LLM receives the resulting factual learning summary, never authority over the scheduler.

## Personalization and memory

Keep explicit facts and observed choices in the application database, with a parent-visible reset control:

- Profile: chosen name/nickname, companion, pronunciation preference, and parent-approved themes.
- Learning summary: practiced colors, instrument, recent first-answer results, retries, and completed sessions. Game code computes these values.
- Story state: chapter, route, characters met, unresolved story goal, and possessions.
- Preference events: which options were shown, which was selected, what was replayed, and what was explicitly rejected. Do not treat a skipped item as a dislike.
- Collection: existing stickers plus immutable generated prize IDs and their image/audio assets.

Keep learning memory and entertainment preferences separate. "Often confuses red and yellow" belongs to the deterministic teaching summary. "Chose dinosaurs in three of four offered prize sets" belongs to preferences. Neither observation licenses the model to infer ability, motivation, or mood. Unknown performance stays unknown.

Start with transparent preference counts and recent choices; no model fine-tuning is needed. Choosing dinosaurs often should produce more dinosaur options without eliminating trains, robots, or surprises. Parents can remove a preference. Do not infer the child's mood, diagnoses, intelligence, or family circumstances from play behavior.

The narrator receives a compact, current context assembled by the server. A generated summary can help continuity but cannot replace saved choices, scores, or reward records.

For each request, supply only the approved name, companion/story facts, selected interests, the completed practice summary, and a small set of allowed factual praise statements. For example, the app can permit "You listened again" only if a replay was recorded. The model chooses wording and a scene within that context. A child hears a useful response, not an accuracy report.

For prize recommendations, start with one familiar interest, one variation, and one new option. Store which pictures were offered as well as the choice, so a repeatedly offered dinosaur is not mistaken for an unlimited preference. Generate the selected prize once, keep it permanently, and reuse its visual identity in later chapters. No endless reroll button or escalating prize rarity for longer sessions.

## Game authority

The application owns scoring, progression, reward eligibility, difficulty, and the parent's practice limit. OpenAI supplies narration, proposed scenes, jokes, and visual descriptions within those boundaries.

- Never let model output write a score, award a duplicate prize, change the selected chords, or remove a sticker.
- An award uses a stable completion ID. Retrying generation or receiving the same sync event cannot earn it twice.
- Praise should describe a real action: "You listened again!" or "You helped the parade!" Do not invent perfect accuracy.
- Keep practice brief and allow stopping. No lost streaks, expiring prizes, paid random rewards, or guilt from the companion.
- A parent can replay, hide, or regenerate a scene without altering practice history.

## Architecture

Use an authenticated account/device session and an explicit grant to the shared child profile. A browser-sync capability alone is not an account or authorization to call OpenAI. Store story state and choice events alongside that profile; store generated media separately with profile-authorized access. The browser holds no OpenAI API key.

The sync service cannot read the encrypted profile. The browser must explicitly send the small, parent-approved personalization context to the adventure controller when AI is enabled; a pairing token alone does not grant that controller the decryption key. Keep this separate from ordinary encrypted sync.

1. A server-side adventure controller checks the session, current profile grant, invitation approval, AI opt-in, and spend allowance, then reads validated game results and saved choices. Workers recheck authorization immediately before making a paid request.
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

First version: approved QR access, bidirectional profile grants, one companion, the Missing Music Parade story, three routes, short narrated chapters, two picture choices per scene, three prize choices, simple preference memory, existing stickers, and saved generated illustrations. Exclude microphone conversations and open-ended child prompts initially.

Implement in this order:

1. Account invitation, inviter approval, and profile-scoped device access, including existing-profile migration and revocation. This gates the whole application.
2. Durable first-response events and Anki-style spaced scheduling for adventures. Include profile/trial/event/review-slot IDs, target and first choice, sound set, instrument/recording, game, reference/hint use, replays, effective review time, scheduler version, and curriculum version. Merge events by identity across paired devices; keep two independent attempts as two trials while reconciling shared review slots once. Corrected completion never overwrites the original response. Existing trials without this information remain unknown; do not manufacture review histories from aggregate scores or stickers.
3. One authored, fully playable chapter to validate the listening/choice/correction/prize flow with the child. Record whether controls require adult help and whether decoration distracts from the sound. Keep this fallback even when AI is available.
4. OpenAI narration, preference-driven prize suggestions, and generated art behind the same teaching rules, approved access, data prerequisites, and budget controls. Measure whether more willing practice comes with maintained or improved recall.
5. Build the single-note bridge and independent transfer checks as an explicit curriculum stage. Validate that stage before making claims about achieved absolute pitch.

Acceptance should demonstrate:

- A child can start, replay instructions, choose, finish, and see a prize without reading.
- A rejected or pending QR request cannot open practice or invoke generation; an approved invitation creates a separate account without copying the inviter's profiles.
- A phone granted Child A cannot read or modify Child B. Either paired browser can update Child A, with offline edits and concurrent answers retained.
- The same name, companion, earned art, stickers, and story resume on two paired browsers.
- A wrong first response followed by a correct retry remains a wrong first response in learning statistics; repeat taps, reloads, and sync cannot manufacture successful trials.
- A scheduled miss maps to Again, an independent correct first answer to Good, and teaching/playback failures to no additional review grade. Verify the adapter against the chosen FSRS library's reference cases with a controlled clock.
- Due sounds return across visits, session limits remain enforced, and repeated correction taps cannot inflate intervals. Both paired devices converge on the same schedule after offline reviews; siblings' schedules remain independent.
- Story art and narration do not disclose the next answer. The sound has the child's full attention during playback.
- Parent reports distinguish supported practice, first-answer chord recognition, later recall, and individual-note checks; none use stickers as a mastery measure.
- Actual game performance reaches the narrator without giving it control over scores.
- Repeated choices change future options while leaving some variety.
- Duplicate requests, offline play, generation failure, and concurrent browsers preserve earned rewards.
- Narration never obscures a chord; reduced-motion settings and clear replay controls work.
- The parent can inspect/reset personalization and enforce the generation budget.
- API data settings and the supported text/image/audio models are verified before the personalized mode is enabled.
