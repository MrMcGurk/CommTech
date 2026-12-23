# Backlot

Write screenplays, draw storyboards, and plan the shoot, alone or together. It runs in the browser with nothing to install and no build step.

When this folder is on the published branch, it opens at `https://<user>.github.io/<repo>/backlot/`. The trivia game at the site root is separate and unchanged.

## What it does

| Area | Features |
| --- | --- |
| **Script** | Standard screenplay layout in 12 pt Courier, real page breaks, (MORE) and (CONT'D), dual dialogue, scene numbers and locking, revision colors, title page, name and location suggestions, find and replace |
| **Cards** | One card per scene; dragging a card moves the scene in the script |
| **Breakdown** | Select words to tag props, wardrobe, sound and 14 other categories |
| **Boards** | Shot list, drawing pad with a character library (man, woman, boy, girl in 24 poses, as outlines or silhouettes), a Select tool to move, resize, turn and flip anything in the frame, photo frames, timed playback, printing |
| **Locations** | Match places in the script to real ones, with status, contacts, parking, photos and unavailable dates |
| **People** | Characters, actors, crew and the dates they cannot work |
| **Schedule** | Stripboard, automatic schedule, calendar, call sheets, day out of days, clash warnings |
| **Together** | Live editing in the same paragraph, names beside lines, comments with replies, saved versions with comparison, offline catch-up |

Imports Final Draft (`.fdx`), Fountain and plain text. Exports PDF, Final Draft, Fountain and a full project backup.

## Installing it as an app

Open Backlot from the website once while online, then:

- **Chrome or Edge (Windows, Mac, Chromebook):** choose **Install Backlot** on the project list.
- **iPad or iPhone:** open the Share menu and choose **Add to Home Screen**.
- **Safari on a Mac:** choose **File > Add to Dock**.

It gets its own icon and window, and opens without internet. Live collaboration still needs a connection. When online it picks up new versions from the website by itself.

## Where work is kept

Projects are saved in the browser on the device you are using. Clearing browser data erases them, so use **File > Download project backup** for anything important. Sharing a project live also keeps a copy in the online database.

## Turning on live collaboration

Everything except live sharing works without this step.

`config.js` points at the Firebase project the trivia game already uses. That database has to allow Backlot's section:

1. Open the [Firebase console](https://console.firebase.google.com), choose the project, then **Realtime Database > Rules**.
2. Inside `"rules": { ... }`, next to what is already there, add this, with a comma between entries:

   ```json
   "backlot": {
     "rooms": {
       "$room": {
         ".read": "$room.length >= 12",
         ".write": "$room.length >= 12"
       }
     }
   }
   ```

3. Choose **Publish**.

Do not put `".read": true` or `".write": true` directly under `"rules"`. That opens the whole database, and lets anyone list every project code.

### What sharing does and does not protect

- There are no accounts. A project code is 12 random characters, and anyone who has it can open and edit the project.
- "Can view" and "Can comment" links lock the controls in the app. They are a courtesy, not security.
- Leave personal phone numbers and home addresses out of shared projects, especially with students.
- **Stop sharing** erases the online copy. Everyone keeps the copy on their own device.

## For developers

Plain scripts loaded in order by `index.html`:

- `js/core.js`: order keys, three-way merge, project store with undo
- `js/script.js`: element types, pagination, Fountain and FDX
- `js/pdf.js`: PDF writer
- `js/sync.js`: live sync and the Firebase connection
- `js/editor.js`: the writing surface
- `js/figures.js`: storyboard characters, one skeleton per body and one set of joint angles per pose
- `sw.js` and `js/install.js`: offline copy and installing. A new app file must also be listed in `sw.js`
- `js/pad.js`: the drawing pad and its Select tool
- `js/view-*.js`: one file per area

Run the engine tests with `node --test backlot/tests/*.test.cjs` from the repository root.
