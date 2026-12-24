// Web only (Stage 5): the browser tab says "Galla full!" once the player has been
// away for the whole earning limit (Game.offline_cap_s(): 2 h, more with the
// CHOWKIDAR and the junior partners), and goes back to the game's name on return.
// The clock is one timer set when the tab is hidden: no work while away.

/** `game`: Game. `doc`, `later`, `cancel` are only for tests. */
export function hook_tab_title(game, doc = document, later = setTimeout, cancel = clearTimeout) {
  const TEXT = 'Galla full!';
  let timer = 0;
  let old = '';
  const back = () => {
    if (timer) cancel(timer);
    timer = 0;
    if (old !== '') doc.title = old;
    old = '';
  };
  doc.addEventListener('visibilitychange', () => {
    back();
    if (!doc.hidden || !game || !game._offline_allowed()) return;
    timer = later(() => {
      timer = 0;
      if (!doc.hidden) return;
      old = doc.title;
      doc.title = game.tr(TEXT);
    }, Math.min(game.offline_cap_s() * 1000, 0x7fffffff));
  });
}
