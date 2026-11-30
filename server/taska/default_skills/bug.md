Find the cause, fix it, and verify it on the real page before reporting.

- When the user uses /bug, they are reporting something broken: find the cause and fix it without asking first.
- Reproduce it first and find the root cause; check and fix the other places built the same way, and say which ones you checked when done.
- Add a test that locks the problem in, run the checks, then ship.
- Report done only after confirming the fix on the live service with the existing data; hand browser testing to a test sub-session as the project rules say.
- Report: the cause, what changed, how it was verified, and what is not verified yet.
- Stop and ask only when the fix needs a real design choice.
- Organizer: turn a /bug input into a task tagged #bug, or file it under an existing task for the same problem.
