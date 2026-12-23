/* Live collaboration settings.
   Backlot shares projects through a Firebase Realtime Database. This is the same project the trivia game uses;
   Backlot keeps everything it writes under /backlot, so the two never touch.
   The rules that database needs are in README.md ("Turning on live collaboration").
   Leave databaseURL empty to switch live sharing off. */
globalThis.BACKLOT_CONFIG = {
  databaseURL: 'https://trivia-fec54-default-rtdb.firebaseio.com',
  root: 'backlot/rooms',
};
