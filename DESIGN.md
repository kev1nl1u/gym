---
name: Palestra
description: The attempt board of a weightlifting meet, for one person's training.
colors:
  declared-green: "#7ee787"
  declared-green-hover: "#9ff0a6"
  graphite: "#1c1f1e"
  deep-graphite: "#131514"
  current-band: "#2d3331"
  control-grey: "#3b4441"
  control-grey-hover: "#485350"
  hairline: "#3a423f"
  field-edge: "#7f8d87"
  lifted-white: "#f2f5f3"
  label-grey: "#bdc7c2"
  planned-grey: "#a3aea9"
  no-lift: "#ffa59c"
  to-check: "#ffd447"
  red-light: "#ff5d50"
typography:
  display:
    fontFamily: "Sofia Sans Semi Condensed, Roboto Condensed, system-ui, sans-serif"
    fontSize: "112px"
    fontWeight: 800
    lineHeight: 0.86
    letterSpacing: "-0.02em"
  figure:
    fontFamily: "Sofia Sans Semi Condensed, Roboto Condensed, system-ui, sans-serif"
    fontSize: "34px"
    fontWeight: 800
    lineHeight: 1
  headline:
    fontFamily: "Sofia Sans Semi Condensed, Roboto Condensed, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 800
    lineHeight: 1.12
  subhead:
    fontFamily: "Sofia Sans Semi Condensed, Roboto Condensed, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 800
    lineHeight: 1.12
  title:
    fontFamily: "Sofia Sans Semi Condensed, Roboto Condensed, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.2
  body:
    fontFamily: "Sofia Sans Semi Condensed, Roboto Condensed, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 500
    lineHeight: 1.35
  label:
    fontFamily: "Sofia Sans Semi Condensed, Roboto Condensed, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.35
  tab:
    fontFamily: "Sofia Sans Semi Condensed, Roboto Condensed, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.35
rounded:
  md: "6px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  side: "16px"
  side-wide: "28px"
  section: "22px"
components:
  button-primary:
    backgroundColor: "{colors.declared-green}"
    textColor: "{colors.graphite}"
    rounded: "{rounded.md}"
    padding: "4px 16px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "{colors.declared-green-hover}"
  button:
    backgroundColor: "{colors.control-grey}"
    textColor: "{colors.lifted-white}"
    rounded: "{rounded.md}"
    padding: "4px 16px"
    height: "44px"
  button-hover:
    backgroundColor: "{colors.control-grey-hover}"
  choice:
    backgroundColor: "{colors.current-band}"
    textColor: "{colors.lifted-white}"
    rounded: "{rounded.md}"
    padding: "4px 12px"
    height: "40px"
  field:
    backgroundColor: "{colors.deep-graphite}"
    textColor: "{colors.lifted-white}"
    rounded: "{rounded.md}"
    padding: "6px 10px"
    height: "44px"
  tab-bar:
    backgroundColor: "{colors.deep-graphite}"
    textColor: "{colors.label-grey}"
---

# Design System: Palestra

## Overview

**Creative North Star: "The Attempt Board"**

A training session is read like the board of a weightlifting meet: exercises in rows, sets in numbered columns, and the weight declared for the next attempt bigger than anything else in the room. The screen is used from a bench, between sets, with tired hands and a couple of seconds of attention, so every view answers one question first: what do I load now.

It is a working tool. Navigation, forms, dialogs and lists are the ones every phone user knows; the world shows only in the palette, in the heavy condensed numerals and in one signature moment, the three referee lights after a set.

**Key Characteristics:**
- One graphite ground on every screen, always dark, chosen by the owner.
- Hierarchy by scale alone: one enormous figure, everything else within a narrow range.
- Colour is state: white lifted, green current, muted planned, red short.
- Flat surfaces, hairlines and bands; no shadows, gradients or textures.

## Colors

A competition hall at night: dark neutral grounds, white results, one light green for what is about to happen.

### Primary
- **Declared Green** (#7ee787): the next attempt, the current item (text plus outline) and the one action that moves things on (fill). Hover is #9ff0a6.

### Neutral
- **Graphite** (#1c1f1e): the ground of every screen.
- **Deep Graphite** (#131514): tab bar, rest clock, form fields.
- **Current Band** (#2d3331): the exercise being done, unselected choices, dialogs, loading bars.
- **Control Grey** (#3b4441): secondary buttons and steppers; hover #485350.
- **Hairline** (#3a423f) and **Field Edge** (#7f8d87): row separators and input borders.
- **Lifted White** (#f2f5f3): what was done, titles, body text, chart lines.
- **Label Grey** (#bdc7c2): labels and secondary text. **Planned Grey** (#a3aea9): weights still to come, disabled text.

### Tertiary
- **No Lift** (#ffa59c): a set short of its repetitions (struck through), errors, destructive actions. **Red Light** (#ff5d50): only the referee lights.
- **To Check** (#ffd447): what still has to be verified. Read from a photo, always with a warning triangle or a confirm button beside it; or a weight estimated from other exercises (asked by the owner), always with the word “stima”, and dashed when it is a line.

### Named Rules
**The Declared Rule.** Green is never decoration. As an outline it marks where you are; as a fill it is the action that records or starts. One green fill per screen, plus the small one in a title bar.

**The Second Channel Rule.** State never relies on colour alone: done is bold with its repetitions under it, planned is regular, current is outlined, missed is struck through.

## Typography

**Display Font:** Sofia Sans Semi Condensed (variable, self-hosted), with Roboto Condensed and system-ui behind it. The same family carries everything.

**Character:** scoreboard numerals without the costume: condensed enough for five columns of weights on a phone, open enough to read at 14px.

### Hierarchy
- **Display** (800, 112px down to 86px, line-height 0.86): only the declared weight. It shrinks with the number of characters, never wraps.
- **Figure** (800, 34px): the repetitions beside the declared weight, the current value over a chart.
- **Headline** (800, 22px): exercise being done, screen titles, weights of the day, rest clock.
- **Subhead** (800, 18px): section headings, the primary button, weights on the attempt board.
- **Title** (600, 16px): exercise names in rows and lists.
- **Body** (500, 16px): text and controls; buttons go to 700.
- **Label** (500, 14px): column heads, field labels, notes. Sentence case, never tracked.
- **Tab** (600, 12px): tab bar only.

### Named Rules
**The Compact Rule.** The owner asked for a smaller interface (December 2026). Sizes live in the variables at the top of `public/style.css`: change those, not single elements. Form fields never go below 16px, or iOS zooms the page when one is tapped.

**The One Figure Rule.** One display-size number per screen. Charts lead with a Figure, not with a second giant.

**The Column Rule.** Tabular numerals where numbers stack (lists, charts, clock); proportional ones on the attempt board and in the big figure.

## Layout

Phone first: a fixed frame with the title or day on top, one scrolling region in the middle and a dock at thumb height with the main action, above a four-item tab bar. Side margin 16px; tables run edge to edge so that the current band crosses the whole screen. Touch targets are at least 44px: controls drawn 40px high (choices, days, chips, small buttons) answer 4px beyond their edges.

Under 700px of height the dock tightens and the reason line gives way to the rest clock. From 900px of width the tabs become a 176px rail, the side margin 28px, and the workout splits in two: attempt and controls on the left, board on the right.

## Elevation & Depth

Flat. Depth comes from three graphite levels: fields and bars sink (Deep Graphite), the current row and dialogs rise (Current Band). No shadows. A dialog adds only a dark scrim behind it.

## Shapes

One radius, 6px, on every control, image and dialog. Rows and bands are square and full width. The only circles are the referee lights and chart points.

## Components

### Buttons
- **Primary:** green fill, graphite text, 48px, full width in the dock. It names what it does: "Salva serie 2", "Inizia allenamento".
- **Secondary:** Control Grey, 44px, 40px in title bars and beside a title. **Destructive:** no fill, 1px No Lift outline and text. **Text button:** green text, 44px tall.
- **Pressed:** moves down 1px. **Focus:** 2px green outline, white on green buttons. **Disabled:** Current Band with Planned Grey text.

### Chips
- Likely answers after a photo is read, for a name or for the sets: Control Grey, 40px, one answer each, names in full; the confirming one is outlined in green and carries the standard name it confirms.
- **On or off** (“per lato”, “Da definire”): a dim 1px outline until pressed, then 2px in green; in To Check for a day left for later, at the right of its name.

### Inputs / Fields
- Label above, Deep Graphite, 1px Field Edge border. Hint or error below; an error turns border and hint to No Lift and says what would be accepted.
- **Weights of a sheet:** 54 by 40px, bold and centred, one for each set when the repetitions change and one for each step of a drop set, then a dashed 40px plus that adds one, with the unit after the last one and a “per lato” chip at the right edge. An empty one shows the weight it would take: in grey the one worked out from the field before, in green the ones suggested on the sheet in use. Enter goes to the next exercise.

- **Three bars:** what is moved by dragging has them, at the right of every exercise of a sheet, at the left on the board of a workout, where the right is for the weights; in Field Edge there, quieter than the names. Exercises done in turn have one for all, halfway down their rows. The lifted row stands on Current Band with a green outline and the others make room in 160ms; on a sheet they also shrink to one line. With a keyboard, the arrows.

### Navigation
- Tab bar with Phosphor icons (regular, filled when current) and always a label. Days, sections and choices are 40px blocks on Current Band; the current one is outlined in green.

### Offer to Install
A line on Current Band above the tabs, only on their first screens and never during a workout: the icon, one sentence, “Installa” as green text (the filled button of the screen stays the only one) and a cross. Once refused it does not come back; the profile keeps the entry.
In the app for Android the same line announces a new version and its size: “Scarica” opens it in the browser.

### Android
The same pages: nothing is drawn twice. The status bar takes the page background and the navigation bar the one of the tabs, so the page seems to go from edge to edge; the keyboard pushes the tabs up. The back key closes an open window first, then goes back one screen. Under the profile, instead of the login: “Copie di sicurezza” (folder, Google, export and restore) and “App” (version, updates, licences), made of the same rows, chips and small buttons.

### Lists of Exercises
Name on the left, repetitions in the middle, weight on the right, at the same three widths on every screen (43, 25 and 32%), so the repetitions line up down the list. The repetitions are Lifted White at 700, never muted text under the name (asked by the owner); what goes on after a set ("+ ES + ES", "+ 8 sc. 30%") sits under them as a label. Under the name only secondary notes. While checking a sheet the arrow takes the place of the weight.

### The Attempt Board
Rows are exercises, columns are sets. Done cells are buttons that reopen the set; the next one carries the declared weight in a green outline; planned ones show the weight to prepare with its repetitions under it. More than five sets continue on a second line.

The day before it is started has the same board, with every weight in green: all of them are declared.

A workout that is over has it too, all done cells, with the sets of the time before under each name. A tap on a cell opens a small window with weight and repetitions, each a number between a minus and a plus: save, delete, or one more set like that. One line under the board says so.

### Changing a Workout
Order and added exercises belong to one workout, and to nothing else. Before it is started the line under the title says “Modificato solo per questa volta.” and “Ripristina”, green text beside the title, takes it all back; nothing below moves. An added exercise looks like the others; a pencil, after its name or beside the title when it is the one being done, opens its sets and repetitions, and “Togli”.
Adding is two steps in the same place: the search, then a small window with sets and repetitions between a minus and a plus, already as the last time. During a workout it has two answers: “Aggiungi in fondo”, and in green “Esegui ora”.

### Pauses
A time without training is a row of the history like a sheet, in Label Grey, with two bars in place of the photo and a pencil in place of the arrow: “Pausa, 13 mesi” over its days. On a chart it is a band on Current Band, with its name when there is room, and the line stops at its edges; in the tables below, one quiet row between the sessions. Added from a green text button beside “Storico”: two dates, the second one proposed.

### Without a Network
Never an obstacle: nothing turns grey and no window opens. One quiet line, icon and Label text, says what is in the way and what waits: “Senza rete: 3 serie da inviare”. It is at the top of the dock during a workout, on Current Band above the tabs elsewhere, and goes away by itself. Only an expired login adds a green text button, “Accedi”. A set still to be sent looks like any other: for who is training it is saved. A photo that cannot come leaves the drawing of a sheet in its place.

### Referee Lights and Clock
Saving a set lights three 13px circles one after the other (260ms each, 110ms apart): white when the repetitions were reached, red when short. The number settles from green to white in its column and the rest clock starts beside the lights. It is the only authored motion; with reduced motion everything is immediate. Out of sight the clock becomes a notification: “Recupero finito”, then the next set in one line.

### Looking an Exercise Up
A search field on top of the sheets; from the second letter its results take the place of the lists. One group for each sheet, the latest first: its name, which opens it, then the exercises found, in the three columns of every list, with the standard name and the day below. When they are more than one, a row of choices keeps a single one. An exercise opens its sheet there, on a Current Band row; going back finds the search as it was left.

### Chart
One Lifted White line, interrupted by the pauses, a point for each measure, the value under the finger as a Figure above it. For an exercise left for more than four weeks the line goes on dashed, in To Check, up to today: its number leads, in the same yellow, and the first row of the table (“Oggi, stima”) has the sets of the last time with the weights of today. From the bottom to the top there is at least a twentieth of the value: a small change does not look like a mountain.

### Calculator
Third section of Progressi, on the same exercise as the chart. Sets and repetitions are two numbers between a minus and a plus, also to type over; the weight below changes at every touch and is the one big number of the screen (76px): green when the exercise is on the last sheet, yellow when it is estimated. Under it the same weight in the other words (by side, or the whole with the bar), what it comes from, the last time. Then a row of six other repetitions to press and every exercise of the same muscle for the same sets, Lifted White or To Check.

### Rows That Open Something
An arrow at the right end and the whole row to press, with a Current Band while it is pressed: the sheets in their list, the sessions under a chart, which open the sheet they are from at that exercise. The arrow back returns to the screen it was opened from, as it was left: same filters, same place.

### Two Names
Lists, boards and titles show the trainer's name alone (asked by the owner). A tap on it opens the standard exercise right below, in Planned Grey, and another one closes it; where the row already does something else, as while checking a sheet or on the board of a workout, it is one step further, in the form or on the title. In searches the names from the owner's sheets come first, each with its standard exercise at the right.

### Drafts
A sheet uploaded and not saved yet is a row like the saved ones, under “Da completare” and above the sheet in use: photo, name, what is left to do. The bin takes the place of the arrow, because deleting is the other way to close it.

### Sheet Strip
While checking a plan, every exercise shows its own row of the sheet, right under what was read and right above the field for its weight: the whole row, from the first letter to the last number in pencil, straight and on clean light paper, without the rows around it. Never a window on the photo: a word cut in half reads as an error. It is as wide as the screen (520px at most) and as high as its writing. A tap opens the whole photo at that row.

### New Sheet
One large target for the photos (tap, drop or paste), outlined with a dashed Field Edge, with the green button inside it; below it the camera and the typed text. While checking: name and date share a line, the heading of the day stays in sight, likely answers stay on one line that slides sideways and are three at most, the title bar counts the weights typed so far. What is deleted can be taken back for 8 seconds from the dock. From 1180px the photo is always open beside the list, on the row that has the focus, outlined in green.

### Reading
While photos are read: one sentence with how many are done and how long is left, a 6px bar in green, the photos in a row with the ones still to be read dimmed.

## Do's and Don'ts

### Do:
- **Do** put the next weight first on any screen that is used during a workout.
- **Do** say what changes in a weight from one workout to the next, in one plain sentence; not the old data it comes from (asked by the owner).
- **Do** write sets the way the trainer writes them: "4 × 6-8", "8-6-4-8", "3 × 8 + ES + ES".
- **Do** keep the main action in the dock, within reach of the thumb.

### Don't:
- **Don't** use green for ornament, headings, chart series or warnings: it always means go.
- **Don't** add a light theme without asking: the owner chose an always dark board.
- **Don't** wrap content in cards; rows, bands and spacing are enough.
- **Don't** imitate a physical scoreboard: no LED type, bezels, glow or texture.
- **Don't** put a small label above a heading or number the sections.
