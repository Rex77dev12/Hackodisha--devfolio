# ORYN test sheet

A hands-on checklist for testing ORYN in a web browser before the demo.

Each line is one thing to do. Under it, **Good** is what should happen and **Bad** is what counts as a bug. If you see a Bad result, or anything else that looks wrong, write down the step number, what you saw, and take a screenshot.

Words used here:
- **Server**: the ORYN program running on your laptop. The web page talks to it.
- **Old screenshot**: a picture of the app as the tutorial showed it.
- **Current screenshot**: a picture of the app as it looks today.
- **Step**: one line of tutorial text, like "Click Settings, then select Billing."
- **Guide**: several steps kept together so they download as one page.

## 1. Start the server

1.1 Get the code with `git clone https://github.com/Rex77dev12/Hackodisha--devfolio.git`, open a terminal in the `Hackodisha--devfolio` folder, and run `make install`.
- Good: it finishes without a red error. The first time it downloads about 470 MB, so it can take several minutes.
- Bad: it stops with an error. Copy the last 20 lines of the error.

1.2 Run `make run`.
- Good: the terminal shows a line with `http://127.0.0.1:8000` and keeps running.
- Bad: it exits, or says the port is already in use. (If the port is busy, close the other program using it and try again.)

1.3 Open `http://127.0.0.1:8000` in Chrome or Firefox.
- Good: the ORYN start page appears with the title "Find where the button went" and two buttons: "Find the new path" and "Use my own screenshots".
- Bad: a blank page, a browser error page, or missing buttons.

## 2. The demo example

2.0 Look at the first page before pressing anything, then move the mouse over it.
- Good: a light page with a red sheet and a blue sheet standing in 3D, one behind the other. They turn slightly with the mouse. The mouse pointer is a small glass bead with a dot in the middle.
- Bad: no styling, text you can't read, an empty space where the sheets should be, or a pointer that lags behind the dot so you miss what you aim at.

2.0a Scroll down to "Six ways a screen can change" and move the mouse over the list.
- Good: the picture on the right changes to the pair you point at. Red and blue text slide together.
- Bad: the picture does not change, or stays blurred.

2.1 Press "Find the new path".
- Good: a "Reading both screens" page shows for up to about 15 seconds the first time. Then the two sheets slide into one, part again, and two small pieces of the old screen fly along a line to the current one. A line under the heading says it is a prepared example.
- Bad: it spins for more than a minute, or shows an error.

2.1a Run it again and press "Skip" while it plays.
- Good: it jumps to the end within about a second.
- Bad: nothing happens, or the picture breaks.

2.1b Drag the 3D view. Then move the slider under it from "Now" to "Then" and back. Then press "Reset view".
- Good: the view turns with the mouse. The pieces travel back to the old screen and out again. Reset brings back the first view.
- Bad: it jumps, or you cannot get back.

2.1c Press "Overprint" and move the mouse over the picture.
- Good: both screens lie exactly on top of each other. Around the mouse a round window shows one screen only. The slider fades from one screen to the other.
- Bad: text that did not change looks doubled after two seconds.

2.2 Press "Side by side" and look at the two screenshots.
- Good: the old screenshot has solid outlines around the Settings gear and Billing. The current screenshot has outlines around the "PN" avatar and "Plans & payments".
- Bad: outlines sit on the wrong thing, or no outlines at all.

2.3 Untick "Changed areas".
- Good: the hatched areas disappear. The solid outlines stay. Tick it again and they come back.
- Bad: nothing changes, or the solid outlines disappear too.

2.3a Under the screenshots, find "Wipe from then to now" and drag the slider left and right (or click it and use the arrow keys).
- Good: the current screenshot wipes over the old one up to a thin line that follows the slider. Far left ("Then") shows only the old screenshot, far right ("Now") only the current one.
- Bad: the slider does nothing, the line does not move, or a screenshot is missing.

2.4 Read the two findings under "Why ORYN thinks so", then click one.
- Good: one says Settings was "Replaced" by PN, the other says Billing was "Renamed" to Plans & payments. Both say "Medium", not "High". Clicking one opens what was observed and what was inferred, and the 3D view leans towards that control. The heading at the top says "probably".
- Bad: either says "High", one is missing, or you see a percentage next to a confidence label. (Percentages for how clearly the text was read are fine.)

2.5 Read the box under "The new step".
- Good: the proposed step reads: Open your profile menu (the "PN" avatar in the top-right corner), then select Plans & payments.
- Bad: empty, or it still talks about a Settings gear.

2.6 Open "Change history for this step".
- Good: one line with a time and "Compared the screenshots".
- Bad: the box is missing or empty.

2.7 Press "Accept".
- Good: the "Updated step" page shows the new step and the old step under it.
- Bad: an error, or the old step is shown as the updated one.

2.8 Press "Download as HTML" and open the file.
- Good: a page with the updated step, the original step crossed out, both screenshots with outlines, and a "Change history" section you can open that now also lists "accepted".
- Bad: the download fails, images are missing, or the page is blank.

2.9 Press "Download as JSON".
- Good: a .json file downloads. Opened in a text editor, it contains the updated step text.
- Bad: the download fails or the file is empty.

2.10 Press "Print or save as PDF" on the Updated step page.
- Good: the browser print window opens. The preview shows the step text without the site header, footer or buttons. Choosing "Save as PDF" makes a readable PDF.
- Bad: nothing opens, or the preview is mostly buttons and menus.

2.11 Press "Start over".
- Good: you land on an empty "Compare two screenshots" page with "Ready for a new comparison."
- Bad: the old files or text are still filled in.

## 3. The other five examples

Press "New comparison" at the top. Scroll down to "Or try an example pair". Press each one below. "Card" means a finding under "Why ORYN thinks so".

3.1 "Moved: Export left the toolbar for the sidebar".
- Good: one card saying "Moved" with "High" confidence. Proposed step: Click Export at the bottom of the left sidebar.
- Bad: not "Moved", or not "High".

3.2 "Renamed: Log out became Sign out".
- Good: one card saying "Renamed", "Medium". Proposed step: Click Sign out at the bottom of the sidebar.
- Bad: "No match", or the step still says Log out.

3.3 "Removed: Archive has no equivalent".
- Good: one card saying "Missing", "No match". In the 3D view the Archive button falls to the floor. No proposed step. The message reads: The original control was not found in the current screenshot. The workflow may have changed. Please inspect the current product or provide another screenshot.
- Bad: ORYN invents a replacement for Archive.

3.4 "Ambiguous: two Share buttons now".
- Good: one card saying "Uncertain", "Low", with a message asking you to choose. The "Accept" button is greyed out until you choose.
- Bad: ORYN picks one of the two Share buttons by itself.

3.5 On that same Ambiguous card, find "Share file" in the list of possible matches and press "Use this one".
- Good: the card now shows Share file as the match, and the hanging piece in the 3D view flies to it. The proposed step mentions Share file. "Accept" now works. The change history gets a line "Picked a match by hand (Share file)".
- Bad: nothing changes, or it picks Share project.

3.6 Run "Moved" again, click the finding, press "See the scores or choose a different match", and press "None of these match".
- Good: the card changes to "Missing", "No match". The proposed step goes away and the "control was not found" message appears instead.
- Bad: it still shows Export as the match.

3.7 "Major redesign: top navigation replaced by a dark sidebar".
- Good: a boxed notice says the layout changed. One card "Renamed", "Medium". Proposed step: Open Analytics near the top of the left sidebar.
- Bad: no layout notice, or "High" confidence.

## 4. Accept, edit and reject

Use any example that has a proposed step (for example "Moved").

4.1 Change the text in the proposed step box, then press "Accept".
- Good: a hint appears as soon as you type, saying "Save my edit" keeps your changes. After Accept, the Updated step page shows ORYN's wording, not yours.
- Bad: no hint, or Accept keeps your typed text.

4.2 Go back, change the text, then press "Save my edit".
- Good: the Updated step page shows exactly your text. The history lists "Saved an edited step".
- Bad: your text is lost or changed.

4.3 Clear the box completely and press "Save my edit".
- Good: a red message: "Type the step as it should read before saving."
- Bad: it saves an empty step.

4.4 Press "Reject".
- Good: the page says you rejected the step and there is nothing to export. There is a "Review again" button.
- Bad: download buttons still appear.

4.5 Press "Review again".
- Good: back on the Comparison page with the same screenshots and cards.
- Bad: an error, or an empty page.

## 5. Your own uploads

Press "New comparison" and use the file pickers.

5.1 Press "Compare" with nothing filled in.
- Good: red messages under each empty field: "Choose a screenshot." for both pictures and "Type the old instruction from the tutorial." The cursor jumps to the first problem.
- Bad: it sends anyway, or shows a server error.

5.2 Pick a PNG or JPEG for both screenshots.
- Good: a small preview of each picture appears under its field.
- Bad: no preview, or the wrong picture.

5.3 Pick a file that is not a picture (switch the file picker to "All files" and choose a .txt or .pdf).
- Good: red message "Use a PNG or JPEG image." under that field.
- Bad: no message, or a crash.

5.2a Drop a picture from your computer onto one of the two frames. For the other, copy a screenshot and press Ctrl+V.
- Good: the frame lights up while you hold the picture over it, then shows the picture. The pasted one lands in the empty frame.
- Bad: the browser opens the picture instead, or nothing happens.

5.4 Rename a text file to end in .png and pick it. Then fill everything else and press "Compare".
- Good: a message under the field says the file could not be opened as an image. After Compare, a dark box at the top: "The old file is not a readable PNG or JPEG image." (or "new file" for the second one).
- Bad: a long technical error, or the page freezes.

5.5 Pick a picture bigger than 8 MB.
- Good: red message "This file is larger than 8 MB."
- Bad: it uploads anyway.

5.6 Type more than 600 characters in the instruction box.
- Good: the box stops at 600 and the counter shows "600 / 600 characters".
- Bad: it lets you type more, or the counter is wrong.

5.7 Upload two real screenshots of an app you know (two versions of the same screen) with a short step like "Click Settings".
- Good: ORYN either finds the control with outlines in both pictures, or says plainly it could not find it. Write down which, and whether it was right.
- Bad: it outlines something unrelated and calls it "High".

5.8 Read the privacy note above the Compare button.
- Good: it says screenshots stay in the server's memory for about 30 minutes and are not saved to disk.
- Bad: the note is missing.

## 6. The example guide (several steps)

6.1 On the start page, under the list of examples, press "Open the example guide with 3 steps".
- Good: after up to about 30 seconds, a page titled "Example: Kettle Studio help: change your plan and profile" lists 3 steps, all "Not reviewed yet". Step 3 has a boxed note saying ORYN could not find a control.
- Bad: fewer than 3 steps, or an error.

6.2 Look at step 2.
- Good: it shows the suggestion: Open your profile menu (the "PN" avatar in the top-right corner), then choose Your profile. Under it: "Uses the same screenshots as the step before it."
- Bad: step 2 still talks about the Settings menu.

6.3 Look at the download buttons before approving anything.
- Good: both download buttons are greyed out and the note says to approve at least one step first.
- Bad: the buttons work and download a guide.

6.4 Press "Review" on step 1, then "Accept", then "Back to the guide".
- Good: step 1 now says "Accepted". The summary says "1 of 3 steps reviewed and approved". The download buttons now work.
- Bad: the status did not change, or "Back to the guide" is missing.

6.5 Press "Download guide (HTML)" and open it.
- Good: one page with all 3 steps. Step 1 shows the new wording. Steps 2 and 3 show their original wording with a note that they were not reviewed. The screenshots appear only once, not once per step.
- Bad: steps 2 or 3 show ORYN's unapproved wording as if it were final.

6.6 Press "Move down" on step 1.
- Good: it becomes step 2 and the numbers update. "Move up" on the new first step is enabled, and on the top step it is greyed out.
- Bad: the order does not change, or the numbers are wrong.

6.7 Press "Remove" on any step.
- Good: the browser asks you to confirm. After "OK", the step disappears and the others renumber. "Cancel" leaves it in place.
- Bad: it deletes without asking, or deletes the wrong step.

6.8 Press "Print or save as PDF" on the guide page.
- Good: the print preview shows the steps without buttons.
- Bad: the preview is mostly buttons.

6.9 Press "Delete this guide" and confirm.
- Good: you land on the empty upload page. The guide is gone.
- Bad: the guide is still listed, or an error.

## 7. Building your own guide

7.1 Press "New comparison", open "Updating several steps? Start a guide", type a name, press "Start the guide".
- Good: a guide page with your name, no steps, and "This guide has no steps yet. Add the first one."
- Bad: an error, or the name is missing.

7.2 Press "Add a step".
- Good: the upload page shows "Adding step 1 to the guide …". The "Start a guide" box is hidden.
- Bad: no guide message.

7.3 Upload two screenshots and a step, press Compare, then Accept, then "Back to the guide".
- Good: the guide lists step 1 as Accepted.
- Bad: the step is missing from the guide.

7.4 Press "Add a step" again.
- Good: a new box appears: "Use the same screenshots as the previous step".
- Bad: the box is missing on the second step.

7.5 Tick that box, leave both file fields empty, type a new step, press Compare.
- Good: it compares using the screenshots from step 1, without asking for files.
- Bad: red "Choose a screenshot." messages, or the error "Add both screenshots: the old one and the current one."

7.6 Inside a guide, look for the "Start over" button on the result and Updated step pages.
- Good: it is replaced by "Back to the guide", so you cannot lose a step by accident.
- Bad: "Start over" is there and removes the step.

7.7 Add steps until there are 20.
- Good: at 20, "Add a step" greys out and the page says this is the most steps allowed. (Optional: this takes a while.)
- Bad: it lets you add a 21st step.

## 8. Time limit and clean-up

ORYN forgets everything after 30 minutes without use. To test this quickly, stop the server (Ctrl+C) and start it with a 1-minute limit: in the `backend` folder run `ORYN_SESSION_TTL_MINUTES=1 uv run uvicorn app.main:app --port 8000`. (On Windows PowerShell, first run `$env:ORYN_SESSION_TTL_MINUTES=1`, then `uv run uvicorn app.main:app --port 8000`.)

8.1 Run the demo example, wait 2 minutes doing nothing, then press "Accept".
- Good: a dark box: "This comparison has expired or was deleted. Please start over." with a "Start over" button that works.
- Bad: a technical error, or it accepts anyway.

8.2 Start the example guide, wait 2 minutes, then press "Review" on a step.
- Good: a clear message that it expired, with a way to start again.
- Bad: the page gets stuck with buttons greyed out.

8.3 Stop the server while the page is open, then press any button.
- Good: a dark box: "Could not reach the ORYN server. Check that it is running and try again."
- Bad: nothing happens, or the page freezes.

Restart with plain `make run` when done.

## 9. Keyboard only

Put the mouse aside for this part.

9.1 Press Tab from the top of the start page.
- Good: the first Tab shows a "Skip to content" link. Each Tab moves to the next button with a visible outline around it.
- Bad: you cannot see where you are, or Tab skips buttons.

9.2 Run the demo using only Tab, Enter and Space.
- Good: you can open the demo, pick matches, accept, and download without the mouse.
- Bad: any button you cannot reach or press.

9.3 Do the example guide with the keyboard: Review, Move up, Move down, Remove.
- Good: every button works with Enter.
- Bad: any guide button you cannot reach.

9.4 Tab to the 3D view on a result and press the arrow keys.
- Good: a frame shows around it and the view turns.
- Bad: the page scrolls instead.

9.5 Press "Motion on" in the header so it says "Motion off", then run the demo.
- Good: nothing moves by itself, the result is there at once, and your normal mouse pointer is back. Reload the page: it still says "Motion off".
- Bad: anything still slides or fades.

## 10. Phone-sized screen

In Chrome press F12, then the phone icon (device toolbar), and choose a phone like "iPhone 12".

10.1 Go through the demo example.
- Good: the heading, the 3D view and the new step come one below the other. Under "Side by side" the two screenshots stack. Text does not run off the side. Outlines still sit on the right controls.
- Bad: you have to scroll sideways, or outlines are shifted.

10.2 Open the example guide.
- Good: the steps and their buttons fit the screen and wrap onto new lines.
- Bad: buttons overlap or are cut off.

## 11. Optional: Claude vision

Only if someone has put a Claude API key in `.env` and started the server with `make run-vision`. Using it costs a little money per comparison.

11.1 Tick "Also ask Claude vision for a second opinion" and run the demo example.
- Good: "How this comparison was made" mentions Claude. The suggestions are the same or better, and never name a control that is not in the screenshot.
- Bad: an error, or Claude suggests a control you cannot see in the picture.

11.2 Without a key, look at the same tickbox.
- Good: it is greyed out with the note "Claude vision is off: no ANTHROPIC_API_KEY is set on the server."
- Bad: you can tick it and get an error.

## What to send back

For each Bad result: the step number, what you saw, and a screenshot. Also note anything that felt slow or confusing, even if it worked.
