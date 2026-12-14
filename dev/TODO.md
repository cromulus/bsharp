# Next release

The agreed direction is in [AI_ADVENTURES.md](AI_ADVENTURES.md) and [ACCESS_AND_SHARING.md](ACCESS_AND_SHARING.md).

- Implement app-wide QR request and inviter approval, independent accounts, and bidirectional grants for individual child profiles. Test owner recovery and preserve existing local progress before enabling the gate.
- Record durable first-answer adventure events, supported attempts, replays, and later recall. Keep sticker completion separate from learning evidence and deduplicate events across devices.
- Add Anki-style FSRS scheduling per child and sound/task: grade eligible first answers automatically, separate correction from recall, cap each visit, and reconcile offline review events bidirectionally without duplicate interval increases. Validate scheduling with controlled-clock reference cases before connecting it to the adventure.
- Build one short narrated adventure chapter with picture choices and existing stickers; observe whether the child can operate it and stay focused on listening.
- Add OpenAI story/joke generation, chosen image prizes, and transparent preference memory after access, child-data eligibility, parent opt-in, and budget controls are ready.
- Implement and validate the later single-note curriculum and no-reference checks before reporting absolute-pitch acquisition.
