/**
 * Runs inside the Markit webview panel.
 *
 * Sits between two worlds that cannot talk to each other directly:
 *
 *   the user's page (in the iframe)  --postMessage-->  here
 *   here  --vscode.postMessage-->  the extension host
 *
 * It deliberately never tries to read the iframe's document. That is blocked
 * cross-origin, and every attempt to work around it is what pushed the
 * previous build into launching a separate browser.
 */

(function () {
  const vscode = acquireVsCodeApi();
  const closeIcon = document.currentScript.dataset.closeIcon;
  const shortcut = /Mac/i.test(navigator.platform) ? '⌘⌥M' : 'Ctrl+Alt+M';

  const el = {
    url: document.getElementById('url'),
    reload: document.getElementById('reload'),
    pill: document.getElementById('pill'),
    frame: document.getElementById('frame'),
    draw: document.getElementById('draw'),
    chips: document.getElementById('chips'),
    clear: document.getElementById('clear'),
    tray: document.getElementById('tray'),
    collapse: document.getElementById('collapse'),
    clearAll: document.getElementById('clearAll'),
    notice: document.getElementById('notice'),
    snippet: document.getElementById('snippet'),
    copy: document.getElementById('copy'),
    dismiss: document.getElementById('dismiss'),
  };

  /** How long to wait for the page to answer before assuming the script is absent. */
  const REPLY_TIMEOUT_MS = 2500;

  let probeTimer = null;
  let connected = false;
  let dismissed = false;
  let drawing = false;
  let markCount = 0;
  let unreadCount = 0;

  /**
   * When the page last said anything. Compared against the moment a probe was
   * armed, so a reply that arrived *before* the probe does not count as an
   * answer to it — the earlier version of this file got that wrong and tore
   * down a perfectly good connection every time the iframe finished loading.
   */
  let lastHeardAt = 0;

  // ----------------------------------------------------------------- status

  function setStatus(state, label) {
    el.pill.dataset.state = state;
    el.pill.textContent = label;
  }

  function showNotice(show) {
    el.notice.dataset.show = show && !dismissed ? 'true' : 'false';
  }

  function report(message) {
    vscode.postMessage({ type: 'diagnostic', message });
  }

  // ------------------------------------------------------------------ probe

  /**
   * Asks the page whether it is there. markit.js answers a ping immediately,
   * so silence past the timeout means the script tag is missing — or the dev
   * server refused to be embedded at all. Those two are indistinguishable from
   * out here, so the notice explains both rather than guessing.
   */
  function probe(reason) {
    clearTimeout(probeTimer);
    const armedAt = Date.now();

    if (!connected) setStatus('loading', 'loading…');

    try {
      // Cross-origin postMessage into the frame is allowed; reading it is not.
      el.frame.contentWindow.postMessage({ __markit: 1, type: 'ping' }, '*');
    } catch (error) {
      report(`could not ping the page (${reason}): ${error && error.message}`);
    }

    probeTimer = setTimeout(() => {
      if (lastHeardAt >= armedAt) return; // the page answered this probe
      connected = false;
      setStatus('waiting', 'script not detected');
      showNotice(true);
      report(`no reply from the page ${REPLY_TIMEOUT_MS}ms after ${reason}`);
      vscode.postMessage({ type: 'disconnected' });
    }, REPLY_TIMEOUT_MS);
  }

  // ------------------------------------------------------------- draw mode

  /** Tells the page to arm or disarm its pen. */
  function setDrawMode(on) {
    drawing = on;
    el.draw.dataset.on = on ? 'true' : 'false';
    el.draw.title = on
      ? 'Drawing is on — the page will not respond to clicks. Click or press Esc to stop.'
      : `Draw on the page (${shortcut})`;
    try {
      el.frame.contentWindow.postMessage({ __markit: 1, type: 'setDrawMode', on }, '*');
    } catch (error) {
      report(`could not set draw mode: ${error && error.message}`);
    }
  }

  el.draw.addEventListener('click', () => setDrawMode(!drawing));

  // Escape anywhere in the toolbar puts the pen down.
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && drawing) setDrawMode(false);
  });

  // The tray is open by default whenever there are marks, so every chip is in
  // view; the arrow folds it back into the Clear button.
  let trayOpen = true;
  function setTray(open) {
    trayOpen = open;
    el.tray.hidden = !open || markCount === 0;
    el.clear.hidden = open || markCount === 0;
  }
  el.clear.addEventListener('click', () => setTray(true));
  el.collapse.addEventListener('click', () => setTray(false));
  el.clearAll.addEventListener('click', () => vscode.postMessage({ type: 'clearMarks' }));

  /**
   * A chip per mark, so colour references have something to read off, and so
   * the user can see which marks an agent has actually taken in. A read mark
   * goes hollow rather than disappearing.
   */
  function renderChips(marks) {
    el.chips.textContent = '';
    for (const mark of marks) {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.dataset.read = mark.readAt ? 'true' : 'false';
      chip.style.setProperty('--dot', mark.colorHex);
      chip.title = mark.readAt
        ? `${mark.id} — ${mark.color}, read by the agent.`
        : `${mark.id} — ${mark.color}, not read yet.`;

      const label = document.createElement('span');
      label.className = 'chip-label';
      label.textContent = shortName(mark.color);

      // The cross is the delete handle: inside the page, draw mode owns the
      // pointer, so an in-page control would fight it.
      const remove = document.createElement('button');
      remove.className = 'chip-x';
      remove.title = `Remove the ${mark.color} mark`;
      const x = document.createElement('img');
      x.src = closeIcon;
      x.width = 18;
      x.height = 18;
      x.alt = 'Remove';
      remove.appendChild(x);
      remove.addEventListener('click', () => {
        vscode.postMessage({ type: 'deleteMark', id: mark.id });
      });

      chip.append(label, remove);
      el.chips.appendChild(chip);
    }
    // First mark after an empty page: open the tray again.
    if (markCount === 0 && marks.length > 0) trayOpen = true;
    markCount = marks.length;
    unreadCount = marks.filter((m) => !m.readAt).length;
    setTray(markCount > 0 && trayOpen);
    refreshPill();
  }

  /** "red" → "Red", "yellow" → "Yel": the three-letter labels from the design. */
  function shortName(color) {
    const name = String(color || '');
    return name.charAt(0).toUpperCase() + name.slice(1, 3);
  }

  /**
   * The pill carries both facts the user needs: whether the page is connected
   * at all, and whether their marks have actually reached an agent.
   */
  function refreshPill() {
    if (!connected) return;
    if (markCount === 0) return setStatus('connected', 'connected');
    if (unreadCount > 0) return setStatus('unread', `${unreadCount} Unread`);
    setStatus('connected', `${markCount} Read`);
  }

  // ------------------------------------------------------- iframe navigation

  function navigate(raw) {
    let next = (raw || '').trim();
    if (!next) return;
    if (!/^https?:\/\//i.test(next)) next = `http://${next}`;

    el.url.value = next;
    dismissed = false;
    connected = false;
    showNotice(false);
    setStatus('loading', 'loading…');

    // Assigning src rather than using location.replace keeps this working
    // across origins, which we have no access to.
    el.frame.src = next;
    vscode.postMessage({ type: 'navigated', url: next });
  }

  el.reload.addEventListener('click', () => navigate(el.url.value));
  el.url.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') navigate(el.url.value);
  });

  el.copy.addEventListener('click', () => vscode.postMessage({ type: 'copySnippet' }));
  el.dismiss.addEventListener('click', () => {
    dismissed = true;
    showNotice(false);
  });

  el.frame.addEventListener('load', () => {
    // Fires for blocked frames too, so it proves nothing on its own. It is
    // simply the earliest moment the page could answer a ping.
    probe('iframe load');
  });

  // ------------------------------------------------- messages from the page

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;

    // Traffic from the extension host arrives on this same channel.
    if (data.type === 'setUrl') return navigate(data.url);
    // From the editor's keybinding.
    if (data.type === 'toggleDraw') return setDrawMode(!drawing);
    if (data.type === 'reload') {
      // Ask the page to do it: a reload from inside keeps its scroll
      // position, and a stylesheet swap avoids reloading at all. If the page
      // is not answering, fall back to reloading the frame from outside.
      if (connected) {
        try {
          el.frame.contentWindow.postMessage(
            { __markit: 1, type: 'reload', cssOnly: Boolean(data.cssOnly) }, '*');
          return;
        } catch (error) {
          report(`could not ask the page to reload: ${error && error.message}`);
        }
      }
      return navigate(el.url.value);
    }
    if (data.type === 'snippet') {
      el.snippet.textContent = data.snippet;
      return;
    }
    if (data.type === 'setMarks') {
      // Host-pushed list is authoritative: it carries read state the page
      // cannot know about.
      renderChips(data.marks || []);
      try {
        el.frame.contentWindow.postMessage(
          { __markit: 1, type: 'setMarks', marks: data.marks || [] }, '*');
      } catch (error) {
        report(`could not push marks: ${error && error.message}`);
      }
      return;
    }

    if (data.__markit !== 1) return;

    // From inside the page: the shortcut pressed while the page had focus
    // (the editor never sees those keys), or Escape while drawing.
    if (data.type === 'toggleDraw') return setDrawMode(!drawing);
    if (data.type === 'stopDraw') return drawing && setDrawMode(false);

    if (data.type === 'marks') {
      const marks = data.marks || [];
      renderChips(marks);
      vscode.postMessage({ type: 'marks', marks });
      return;
    }

    if (data.type !== 'hello' && data.type !== 'page') return;

    lastHeardAt = Date.now();
    clearTimeout(probeTimer);

    // 'hello' is sent only when markit.js boots, i.e. on every fresh page —
    // including a reload while the panel still thinks it is connected. Treat
    // it as a first contact so the host pushes the marks back in.
    const first = !connected || data.type === 'hello';
    connected = true;
    dismissed = false;
    showNotice(false);
    setStatus('connected', 'connected');
    refreshPill();

    // Keep the URL bar honest when the site navigates on its own.
    if (data.page && data.page.url) el.url.value = data.page.url;

    // A reload builds a fresh page with no pen and no marks. Restore both, so
    // the agent editing the user's code does not silently wipe their work.
    if (drawing) setDrawMode(true);
    vscode.postMessage({ type: 'pageState', page: data.page, first });
  });

  // --------------------------------------------------------------- start up

  vscode.postMessage({ type: 'ready' });

  // The panel may open onto a page that has already finished loading, in which
  // case no load event is coming and the probe is the only way to find out.
  probe('panel start');
})();
