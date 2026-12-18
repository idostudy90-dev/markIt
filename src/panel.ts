/**
 * The Markit preview panel — a webview inside the editor, never a new window.
 *
 * It shows the user's dev server in an iframe. It cannot read that iframe
 * (cross-origin), and does not try; everything Markit learns about the page
 * arrives from markit.js running inside it and relaying over postMessage.
 */

import * as vscode from 'vscode';
import type { Mark, PageState } from './types';

export interface PanelHooks {
  onPageState: (page: PageState, first: boolean) => void;
  onMarks: (marks: Mark[]) => void;
  onDeleteMark: (id: string) => void;
  onClearMarks: () => void;
  onDisconnected: () => void;
  log: (message: string) => void;
}

export class MarkitPanel {
  private static current: MarkitPanel | undefined;

  private readonly disposables: vscode.Disposable[] = [];

  static show(
    context: vscode.ExtensionContext,
    url: string,
    snippet: string,
    hooks: PanelHooks,
  ): MarkitPanel {
    const column = vscode.window.activeTextEditor
      ? vscode.ViewColumn.Beside
      : vscode.ViewColumn.One;

    if (MarkitPanel.current) {
      MarkitPanel.current.panel.reveal(column);
      MarkitPanel.current.navigate(url);
      return MarkitPanel.current;
    }

    const panel = vscode.window.createWebviewPanel('markit.preview', 'Markit', column, {
      enableScripts: true,
      // The page keeps running when the tab is hidden, so marks and the
      // connection survive the user switching to a file and back.
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')],
    });

    // Tab icon: the Markit pen, white on dark themes, dark grey on light ones.
    panel.iconPath = {
      dark: vscode.Uri.joinPath(context.extensionUri, 'media', 'icons', 'pen-tab.svg'),
      light: vscode.Uri.joinPath(context.extensionUri, 'media', 'icons', 'pen-tab-light.svg'),
    };

    MarkitPanel.current = new MarkitPanel(context, panel, url, snippet, hooks);
    // Lets keybindings tell "panel open" from "panel closed".
    void vscode.commands.executeCommand('setContext', 'markit.panelOpen', true);
    return MarkitPanel.current;
  }

  private constructor(
    context: vscode.ExtensionContext,
    private readonly panel: vscode.WebviewPanel,
    private readonly url: string,
    private readonly snippet: string,
    private readonly hooks: PanelHooks,
  ) {
    panel.webview.html = this.render(context, panel.webview);

    panel.onDidDispose(() => this.dispose(), null, this.disposables);

    panel.webview.onDidReceiveMessage(
      (message: {
        type: string;
        page?: PageState;
        marks?: Mark[];
        id?: string;
        first?: boolean;
        url?: string;
        message?: string;
      }) => {
        switch (message.type) {
          case 'ready':
            this.hooks.log('panel ready');
            void panel.webview.postMessage({ type: 'snippet', snippet: this.snippet });
            break;
          case 'marks':
            this.hooks.onMarks(message.marks ?? []);
            break;
          case 'deleteMark':
            if (message.id) this.hooks.onDeleteMark(message.id);
            break;
          case 'clearMarks':
            this.hooks.onClearMarks();
            break;
          case 'diagnostic':
            // The panel can see things the extension host cannot — whether the
            // page ever answered, and how long it took.
            this.hooks.log(`panel: ${message.message}`);
            break;
          case 'pageState':
            if (!message.page) break;
            if (message.first) this.hooks.log(`page connected — ${message.page.url}`);
            this.hooks.onPageState(message.page, Boolean(message.first));
            break;
          case 'disconnected':
            this.hooks.log('no page script detected in the previewed page');
            this.hooks.onDisconnected();
            break;
          case 'navigated':
            this.hooks.log(`panel navigated to ${message.url}`);
            break;
          case 'copySnippet':
            void vscode.env.clipboard.writeText(this.snippet);
            void vscode.window.showInformationMessage('Markit: script tag copied.');
            break;
        }
      },
      null,
      this.disposables,
    );
  }

  /** Arms or disarms the pen, as if Mark had been clicked. */
  toggleDraw(): void {
    this.panel.reveal(undefined, true);
    void this.panel.webview.postMessage({ type: 'toggleDraw' });
  }

  /** Live reload: restyle in place, or reload the page. */
  reload(cssOnly: boolean): void {
    void this.panel.webview.postMessage({ type: 'reload', cssOnly });
  }

  navigate(url: string): void {
    void this.panel.webview.postMessage({ type: 'setUrl', url });
  }

  /**
   * Pushes the authoritative mark list into the page. The page holds no state
   * of its own, so a hot reload that wipes the document does not lose marks.
   */
  pushMarks(marks: Mark[]): void {
    void this.panel.webview.postMessage({ type: 'setMarks', marks });
  }

  static get active(): MarkitPanel | undefined {
    return MarkitPanel.current;
  }

  private render(context: vscode.ExtensionContext, webview: vscode.Webview): string {
    const asset = (name: string) =>
      webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'media', name));

    const nonce = Array.from({ length: 32 }, () =>
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'.charAt(
        Math.floor(Math.random() * 62),
      ),
    ).join('');

    // frame-src has to admit the user's dev server explicitly; without these
    // entries the iframe is blocked and the panel renders blank.
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource}`,
      `script-src 'nonce-${nonce}'`,
      `img-src ${webview.cspSource} data:`,
      'frame-src http://localhost:* http://127.0.0.1:* https://localhost:* https://127.0.0.1:*',
    ].join('; ');

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<link rel="stylesheet" href="${asset('panel.css')}">
<title>Markit</title>
</head>
<body>
<div class="app">
  <div class="toolbar">
    <button id="draw" class="mark-btn" data-on="false" title="Scribble on the page">
      <img src="${asset('icons/mark.svg')}" width="14" height="14" alt="">
      <span>Mark</span>
    </button>
    <div class="address">
      <button id="reload" class="icon-btn" title="Reload the page">
        <img src="${asset('icons/refresh.svg')}" width="18" height="18" alt="Reload">
      </button>
      <input id="url" class="url" type="text" value="${escapeHtml(this.url)}"
             spellcheck="false" aria-label="Page address">
    </div>
    <div class="right">
      <button id="clear" class="clear-btn" hidden title="Show your marks">
        <img class="flip" src="${asset('icons/chevron-right.svg')}" width="20" height="20" alt="">
        <span>Clear</span>
      </button>
      <div id="tray" class="tray" hidden>
        <button id="collapse" class="icon-btn" title="Close the tray">
          <img src="${asset('icons/chevron-right.svg')}" width="20" height="20" alt="Close">
        </button>
        <span id="chips" class="chips"></span>
        <button id="clearAll" class="clear-all" title="Remove every mark on this page">clear all</button>
      </div>
      <span id="pill" class="pill" data-state="loading">loading…</span>
    </div>
  </div>

  <div class="stage">
    <iframe id="frame" src="${escapeHtml(this.url)}"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"></iframe>

    <div id="notice" class="notice" data-show="false">
      <h2>Markit can't see this page yet</h2>
      <p>
        The page is showing, but Markit's script hasn't reported in. Add this
        line to your page — anywhere inside <code>&lt;body&gt;</code> works —
        and reload:
      </p>
      <code id="snippet" class="snippet">${escapeHtml(this.snippet)}</code>
      <div class="row">
        <button id="copy">Copy line</button>
        <button id="dismiss" class="ghost">Dismiss</button>
      </div>
      <p class="hint">
        <strong>Already added it?</strong> Then your dev server may be refusing
        to be embedded — some send an <code>X-Frame-Options</code> or
        <code>frame-ancestors</code> header that blocks this panel. Check your
        browser for the page loading normally, and the Markit log for details.
        <br><br>
        Remember to remove the line before you ship the site.
      </p>
    </div>
  </div>
</div>
<script nonce="${nonce}" src="${asset('panel.js')}"
        data-close-icon="${asset('icons/close-small.svg')}"></script>
</body>
</html>`;
  }

  dispose(): void {
    MarkitPanel.current = undefined;
    void vscode.commands.executeCommand('setContext', 'markit.panelOpen', false);
    this.panel.dispose();
    while (this.disposables.length) this.disposables.pop()?.dispose();
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
