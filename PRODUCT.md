# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: PWA instead of a native Android app (the owner asked for an evaluation; a PWA covers camera, home-screen install and wake lock with no APK to sign or update). Node 22 already on the server, no server framework, SQLite through `node:sqlite`. Client: ES modules served as they are, Preact + htm vendored, no build step. OCR: a small Python script (RapidOCR / PP-OCRv6 on the CPU). Runs on the owner's server, behind a proxy that does the login.

## Users

One person: the owner of the server, Italian speaker, who trains in a gym following a plan written by hand on paper. Uses the phone between sets, often one-handed, with seconds of attention at a time; at home, to load a new plan and look at progress.

## Product Purpose

Replace the paper sheet: photograph the handwritten plan, get it as text, then record the weight of every set and always know which weight to load next. Success: logging a set takes a couple of taps, and nobody has to remember last time's weight.

## Positioning

It starts from the owner's own handwritten sheet, not from a library of programs, and when a new plan brings exercises never done before it still proposes a weight, computed from their other lifts, body mass and last session.

## Operating Context

- The plan is a sheet handwritten by a trainer, front and back, dated: days A, B, C and one or two abs blocks, 20 to 30 exercises. Several trainers over the years, some in block capitals, some in hard-to-read cursive; blue pen, or black.
- Trainer's shorthand: "4x6-8", "8-6-4-8" (repetitions of each set, each with its own weight), "12-20" (a range on some exercises, a set of 12 and one of 20 on others: the owner chooses), "3x8+8 sc. 30%" (then 8 more, 30% lighter), "3x8+ES+ES" (then to exhaustion, twice), "2 set a scalare", "4x6+6+6" (lighter and lighter), "3x6+1 set 21", "3x isomix", "3x10 ISO 2"" (isohold: every repetition held 2 seconds in contraction), two exercises in turn with a brace "x3 alt", weights "x lato" or "xp" (per side).
- A sheet lasts about two months. Only that one is followed; the weights are updated along the way; then a new one replaces it and the old one stays in the history with the last weights used.
- Trainers call the same exercise in different ways. The name on the sheet is the only one to show; a tap on it shows the standard exercise that ties history and weights together (confirmed).
- A new sheet is loaded when only some of its days were done: the others wait, marked "Da definire", without holding back the saving (confirmed).
- The owner used to note the weights in pencil on the sheet. They are not read: the owner types them while looking at the row of the photo (confirmed). Once the app has them the pencil is no longer needed.
- Old sheets, from 2022 on, are loaded together: about twenty photos in one go.
- In the gym the phone always has a connection (confirmed), so there is no offline queue.
- The phone is often locked between sets: the end of the rest is then said by a notification; never when the app is in sight (confirmed).
- Between sets: rest timer running, tired hands, bright or uneven light.

## Capabilities and Constraints

- Must have: save exercises and weights; save the photo and the text of the plan; read the photo automatically into an editable plan.
- Secondary: progress charts, body mass log, automatic weight suggestion.
- Reading the photo must use non-AI recognition first (confirmed). AI models are to be evaluated only if that is missing or works badly. What is read is always shown for correction before saving.
- A photo uploaded and not saved yet must stay visible, to be completed or deleted: no orphan files on the server (confirmed).
- Weight suggestions come from an explicit algorithm (estimated one-rep max and progression). Under the weight only what changes from one workout to the next: old data it comes from is not needed there (confirmed).
- Data stays in a database on this server.
- Italian UI copy.
- Compact interface: the first version was judged too large (confirmed).
- No AI service: the reader adapted to the trainers' handwriting is enough, and photos never leave the server. The only thing that does is the encrypted notification at the end of a rest. To be reconsidered only if a new trainer's writing defeats it.

## Evidence on Hand

Twenty photos of nine real sheets (243 rows), provided by the owner and not stored in this repository; transcribed by hand to measure the reader. Names and notations both right: 35% with the first reader, 86% for a sheet of a kind never seen (leaving one sheet out at a time), 93% for the sheets it has learnt from; what is wrong is almost always marked. A photo takes 5 to 14 seconds instead of 25. Strength ratios used for first-time suggestions are rough estimates, not data from a study.

## Product Principles

1. The next weight first: during a workout, what to load and for how many reps is the loudest thing on screen.
2. Never trust the reading blindly: uncertain rows are marked and sit next to the photo.
3. Every suggestion can be overridden in one tap, and says what changed since the last workout, nothing more.
4. History survives everything: changing or deleting a plan never deletes logged sets.
