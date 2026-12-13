# Design

How ORYN's interface looks and works, why, and how to change it without breaking it.

## The idea: registration

A printer lays one ink over another. When the plates line up they are *in register* and the print
is sharp. When they drift, you see the separate inks. ORYN does this with screens:

| Ink | Meaning | Token |
|---|---|---|
| Red | **Then**: only on the old screen | `--then #E8432C` |
| Blue | **Now**: only on today's screen | `--now #2447F0` |
| Near-black | **Both**: red and blue multiplied, so nothing changed here | `--ink #211329` |

The overprint colour is also the text colour, so the whole page is built from the same two inks.
Red and blue are never decoration. They have one more use each, which fits their meaning: the main
button is blue because it leads to the current version, and errors and *Reject* are red.

We compared three directions before building:

| Direction | For | Against |
|---|---|---|
| Observatory: dark space, glowing controls | Impressive for five seconds | Looks like many other demos, and the glow says nothing about the data |
| Light table: film slides and loupes | Warm, tactile | Nostalgic, and weak at showing what changed |
| **Registration** (chosen) | The style *is* the comparison. Agreement and change can be seen without a legend | Needs care with contrast and colour blindness |

## The moment that matters

Press **Find the new path** and the page acts out what the engine did, with the real result:

1. **Read.** Both screenshots stand side by side. Every label OCR found gets a box.
2. **Register.** The two sheets slide into one. Black agrees. Red and blue changed.
3. **Follow.** The sheets part again and each control the step names is cut out of the old
   screenshot and carried along a thread to where it is now.

Each outcome looks different because the data is different: a moved control lands elsewhere, a
replaced one turns into another, an ambiguous one hangs between its candidates, and a removed one
falls to the floor beside a dashed gap. Nothing is scripted per example: the same code draws your
own screenshots. The server answers first; the animation only explains the answer, and **Skip**,
a click or any control ends it at once.

## Tokens

They are all at the top of [frontend/styles.css](frontend/styles.css).

- **Colour**: the two inks, `--paper` (page), `--sheet` (surfaces), `--mute` (secondary text),
  `--then-text` and `--now-text` (the inks darkened for small text). On paper the text colours
  measure 14.8, 6.0, 5.2 and 5.5 to 1. The inks stay distinguishable in the common kinds of colour
  blindness, and every use also has a word, a number or a position.
- **Type**: one variable font, Archivo. Wide for headings (`--wide`), normal for text, narrow for
  labels (`--tight`). It is self-hosted because the page may not load anything from other sites.
- **Space**: `--s1` to `--s8`. Corners are 3 px or square.
- **Motion**: critically damped springs in 3D, `--ease` in CSS. Nothing bounces. Nothing moves in
  a loop, except while the server is working.

Rules that keep it from looking generic: no cards inside cards, no shadows except where
something really floats, no icons where a word works, no number that the server did not send.

## Files

```
frontend/
  index.html            every screen, as plain HTML
  styles.css            tokens, components, breakpoints, print
  js/app.js             screens, the server workflow, guides
  js/core.js            pure helpers, unit tested
  js/results.js         draws one comparison
  js/page.js            state, DOM helpers, server calls
  js/stage/stage.js     the 3D view: poses, the timeline, chips, threads, picking
  js/stage/shaders.js   ink, film, floor, threads
  js/stage/gl.js        small WebGL2 helpers, camera, springs
  js/cursor/            the cursor, with every setting in config.js
```

No framework, no build step and no 3D library. A library such as three.js would add several hundred KB
for a scene that is two sheets, a floor, some tubes and some boxes. Ours is about 80 KB with the
cursor, unminified.

### The 3D view

- One canvas moves between the landing, reading and results screens, so the sheets travel with it.
- **Two-ink printing** uses real multiply blending: each sheet is drawn once as backing and once
  as ink.
- It **draws only when something moves**. At rest it uses no GPU time.
- It starts **after the first paint** and adapts: if frames take too long it lowers its resolution,
  and if that is not enough it hands over to the flat view.
- **Everything in it is also text.** The canvas is hidden from screen readers; the findings list
  carries the same facts.

### The cursor

A small glass bead that holds the two inks. Moving fast pulls them apart; stopping brings them
back into register. Over a button or link it opens into a ring, and over a screenshot in the side
by side view it becomes a lens that shows the same spot on the *other* screenshot.

- A separate dot marks the exact position with no delay, so aiming stays precise.
- It never takes clicks, keeps the normal cursor over text fields, file pickers and disabled
  controls, and stops drawing about 2.6 seconds after the pointer rests.
- Settings are in [frontend/js/cursor/config.js](frontend/js/cursor/config.js). Set
  `enabled: false` to remove it.
- Markup hooks: `data-cursor="link|button|orbit|lens|slide|native"`, `data-cursor-label="…"`,
  `data-magnetic`, `data-lens-src="/path.png"`.

## When things are missing

| Situation | What happens |
|---|---|
| No WebGL2, or only a software version | Flat overprint on the landing page, side by side view for results, normal cursor |
| The graphics driver resets | Side by side takes over; "In depth" comes back when the driver does |
| Reduced motion set in the system, or **Motion off** in the header | No animation, the result appears at once, normal cursor. The choice is remembered |
| Touch screen | Normal touch behaviour, no cursor, larger text box, stacked layout |
| JavaScript error in the 3D code | The page keeps working with the flat view |

## Changing it safely

- The page's security policy forbids inline scripts and styles. Set styles from JS with
  `element.style`, and add text with `textContent` only.
- Show confidence as the word the server sent. Candidate scores are drawn as bars with the words
  none, weak, partly, strong. Never as percentages.
- `headline()` in `core.js` says "probably" for anything below High until a person confirms it.
  Keep that.
- A new screen needs a `<section class="screen">`, its name in `SCREENS` in `app.js`, and a focusable
  `h1`. Give it a `STAGE_HOSTS` entry only if it shows the 3D view.
- A new change type needs an entry in `core.js` and, if it should look different in 3D, a branch in
  `pathFor()` and `solveItems()` in `stage.js`.

## What changed in this redesign

- `index.html` and `styles.css` were rewritten. `app.js` moved to `js/app.js` and was split into the
  modules above.
- New: 3D view, overprint view, cursor, drag and drop, paste a screenshot, "Motion" switch, the
  proof table on the landing page, favicon, unit tests for the helpers.
- Kept: every workflow, every API call and its data, the fixed wording for a missing control.
- The wipe slider now runs from Then on the left to Now on the right. Before, it was the other way round.
- **The backend was not touched.**
- No image or 3D generation tools were used. The shapes come from code and the screenshots are the
  project's own test pairs.
