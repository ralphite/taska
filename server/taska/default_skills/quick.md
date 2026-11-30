Small change: make it and ship it, with no plan and no questions.

- When the user uses /quick, do exactly what it says: make the change, run type checks, lint and unit tests, ship, then report.
- No plan, no ask, no heavy tests.
- Change only the place mentioned and keep everything else as it is.
- If it turns out not to be small (it needs a real design choice, could lose data, or touches a core flow), stop, say why, and handle it as a normal task.
- Organizer: file a /quick input under the related task (create one if there is none) and hand it to the agent to do directly.
