# A voice message's states

A voice message goes from recording, through its words being worked out and being sent, to what its input became.
Every state, every way between them (the event that causes it) and what each place shows in each state are defined
once, in `web/src/model/voiceStates.ts` (T726); every place that shows a voice note's state reads it there. The
diagram and the table below are made from that file, and `web/src/model/voiceStates.test.ts` fails when they differ
from it (its message prints them as they should be).

Before it is sent the note is the page's own: its state is worked out from what the page keeps of it
(`noteState`) and changed only by `noteStep`, which refuses a way the table does not have. Once Taska has it, the
note's record on the server is the truth for its words (`server/taska/domain/voice_states.py`: wait, done, none,
failed, with the steps between them), and what the input became is the input's own state
(`web/src/model/inputStates.ts`, which names the voice state for each of its states); on its way, the outbox's phase
names it (`web/src/model/outgoingStates.ts`). What happens to an input after that: [inputs.md](inputs.md). The Storybook page UI/Input box/Voice/Whole workflow
draws one row for each state, in each place.

While you record, the words show in the box as you speak (T938: Gemini's live model hears the recording as it
is sent to it; at Stop they are the note's fast words at once). Then two models work out the words at once (T687): the
fast words come in about 2 s when none came as you spoke, and the strong model's replace them.
A message can be sent at any time, also before its words are final: it is then "Sent, words to come" or "Sent with
the fast words", and its final words come into it after (silently); the organizer waits for them.

The strong model (gemini-4-hydrogen) that has not answered in as long as nine in ten of its latest answers took
(17 s until it has answered ten times; 20 s on 11-16) has the next one (3.1 Pro) asked beside it, and the first words
win (T822: it never answered after 23 s, and a tenth of the notes waited 30 to 52 s for nothing). When hearing has got
slow, of the latest 30 notes more than one in five first tries unanswered or one note over 60 s, one bug opens in the
taska project with the numbers, and no other while it is open (`services/voice_health.py`; no model is asked).

## States and the ways between them

<!-- made from voiceStates.ts: voiceDiagram() -->
```mermaid
flowchart TD
    start(("start"))
    recording["Recording"]
    uploading["Uploading"]
    transcribing["Transcribing"]
    fastWords["Fast words, confirming"]
    words["Words final"]
    noWords["No words heard"]
    wordsFailed["Writing it out failed"]
    uploadFailed["Upload failed"]
    sending["Sending"]
    offline["Waiting for Taska"]
    notSent["Not sent"]
    sentTranscribing["Sent, words to come"]
    sentFastWords["Sent with the fast words, confirming"]
    organizing["Organizing"]
    created["Created a task"]
    added["Added to a task"]
    forAgent["For an agent"]
    handled["Handled by an agent"]
    organizeFailed["Couldn't organize"]
    cancelled["Recording cancelled"]
    adding["More voice added"]
    start -->|"Record"| recording
    recording -->|"Stop"| uploading
    recording -->|"Stop"| fastWords
    recording -->|"Esc (New input: kept)"| cancelled
    uploading -->|"Upload ok"| transcribing
    uploading -->|"Taska out of reach: tried again"| uploading
    uploading -->|"Upload refused"| uploadFailed
    transcribing -->|"Fast words in"| fastWords
    transcribing -->|"Strong words in"| words
    transcribing -->|"Nothing heard"| noWords
    transcribing -->|"Transcription failed"| wordsFailed
    fastWords -->|"Strong words in · Strong model failed or said the same"| words
    fastWords -->|"Nothing heard"| noWords
    fastWords -->|"Upload ok · Taska out of reach: tried again · Fast words in"| fastWords
    fastWords -->|"Upload refused"| uploadFailed
    recording -->|"Send"| sending
    uploading -->|"Send"| sending
    transcribing -->|"Send"| sending
    fastWords -->|"Send"| sending
    words -->|"Send"| sending
    noWords -->|"Send"| sending
    wordsFailed -->|"Send"| sending
    cancelled -->|"Send"| sending
    sending -->|"Upload ok · Taska out of reach: tried again · Upload refused"| sending
    sending -->|"Taska out of reach"| offline
    offline -->|"Taska back"| sending
    sending -->|"Refused"| notSent
    notSent -->|"Retry"| sending
    sending -->|"Taska has it"| sentTranscribing
    sending -->|"Taska has it"| sentFastWords
    sending -->|"Taska has it"| organizing
    sending -->|"Taska has it"| forAgent
    sentTranscribing -->|"Fast words in"| sentFastWords
    sentTranscribing -->|"Strong words in · Nothing heard · Transcription failed"| organizing
    sentTranscribing -->|"Strong words in · Nothing heard · Transcription failed"| forAgent
    sentFastWords -->|"Strong words in · Strong model failed or said the same · Nothing heard"| organizing
    sentFastWords -->|"Strong words in · Strong model failed or said the same · Nothing heard"| forAgent
    organizing -->|"Made a task"| created
    organizing -->|"Added to a task"| added
    organizing -->|"Left for an agent"| forAgent
    organizing -->|"Handled"| handled
    organizing -->|"Organizer failed"| organizeFailed
    organizeFailed -->|"Retry"| organizing
    forAgent -->|"Added to a task"| added
    forAgent -->|"Handled"| handled
    created -->|"Edited after sending"| organizing
    created -->|"Edited after sending"| forAgent
    added -->|"Edited after sending"| organizing
    added -->|"Edited after sending"| forAgent
    forAgent -->|"Edited after sending"| organizing
    forAgent -->|"Edited after sending"| forAgent
    handled -->|"Edited after sending"| organizing
    handled -->|"Edited after sending"| forAgent
    created -->|"More voice said into it"| adding
    added -->|"More voice said into it"| adding
    forAgent -->|"More voice said into it"| adding
    handled -->|"More voice said into it"| adding
    adding -->|"Taska has it"| sentTranscribing
    cancelled -->|"Fast words in · Strong words in · Nothing heard · Transcription failed"| cancelled
```

## What each place shows

"where it is on its way" is what the page says of anything sent (Sending…, Uploading…, Waiting for Taska…, Not
sent); "what became of it" is the input's line (Organizing…, Created B014, For an agent, ...). The tone in brackets
is the colour: busy blue and pulsing, partial amber, done green, quiet grey, failed red.

<!-- made from voiceStates.ts: voicePlacesTable() -->
| State | the note's chip in the box | the Draft card (the desktop's New input page) | its row in the desktop's New input list | the line over the phone's box (New input) | your bubble in the task's talk |
|---|---|---|---|---|---|
| Recording (`recording`) | — | — | — | — | — |
| Uploading (`uploading`) | Transcribing… (busy) | Transcribing… (busy) | — | — | — |
| Transcribing (`transcribing`) | Transcribing… (busy) | Transcribing… (busy) | — | — | — |
| Fast words, confirming (`fastWords`) | Confirming… (partial) | its words | — | — | — |
| Words final (`words`) | Transcribed (done) | its words | — | — | — |
| No words heard (`noWords`) | No words heard · audio only (quiet) | No words (quiet) | — | — | — |
| Writing it out failed (`wordsFailed`) | No transcript · audio only (quiet) | No words (quiet) | — | — | — |
| Upload failed (`uploadFailed`) | Upload failed (failed) | Upload failed (failed) | — | — | — |
| Sending (`sending`) | — | — | where it is on its way | where it is on its way | where it is on its way |
| Waiting for Taska (`offline`) | — | — | where it is on its way | where it is on its way | where it is on its way |
| Not sent (`notSent`) | — | — | where it is on its way | where it is on its way | where it is on its way |
| Sent, words to come (`sentTranscribing`) | — | — | Transcribing… (busy) | Sent · transcribing… (busy) | transcribing (busy) |
| Sent with the fast words, confirming (`sentFastWords`) | — | — | Confirming… (busy) | Sent · confirming… (busy) | confirming (busy) |
| Organizing (`organizing`) | — | — | what became of it | what became of it | — |
| Created a task (`created`) | — | — | what became of it | what became of it | what became of it |
| Added to a task (`added`) | — | — | what became of it | what became of it | — |
| For an agent (`forAgent`) | — | — | what became of it | what became of it | — |
| Handled by an agent (`handled`) | — | — | what became of it | what became of it | — |
| Couldn't organize (`organizeFailed`) | — | — | what became of it | what became of it | — |
| Recording cancelled (`cancelled`) | — | — | what became of it | — | — |
| More voice added (`adding`) | — | — | Transcribing… (busy) | — | — |
