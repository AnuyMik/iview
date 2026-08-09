'use strict';

const vscode = require('vscode');
const { IMAGE_EXTENSIONS, extensionOf, selectedImageUris, uriBasename } = require('./selection');

const VIEW_TYPE = 'iview.imagePreview';

class ImageDocument {
  constructor(uri) {
    this.uri = uri;
  }

  dispose() {}
}

class ImagePreviewProvider {
  constructor(context) {
    this.context = context;
    this.selections = new Map();
    this.sessions = new Map();
    this.panels = new Set();
  }

  setSelection(anchor, uris) {
    const key = anchor.toString();
    this.selections.set(key, uris);
    for (const refresh of this.sessions.get(key) || []) void refresh();
  }

  async openCustomDocument(uri) {
    return new ImageDocument(uri);
  }

  async resolveCustomEditor(document, panel) {
    this.panels.add(panel);
    const documentKey = document.uri.toString();
    const selectedUris = () => this.selections.get(documentKey) || [document.uri];
    const configureRoots = () => {
      const rootsByKey = new Map(selectedUris().map((uri) => {
        const root = vscode.Uri.joinPath(uri, '..');
        return [root.toString(), root];
      }));
      panel.webview.options = {
        enableScripts: true,
        localResourceRoots: [
          ...rootsByKey.values(),
          vscode.Uri.joinPath(this.context.extensionUri, 'media'),
        ],
      };
    };
    configureRoots();

    panel.webview.html = this.getHtml(panel.webview);

    const sendState = async () => {
      try {
        configureRoots();
        const entries = this.getSelectedImages(selectedUris(), document.uri, panel.webview);
        await panel.webview.postMessage({
          type: 'initialize',
          currentUri: document.uri.toString(),
          entries,
        });
      } catch (error) {
        await panel.webview.postMessage({
          type: 'fatalError',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    };
    const sessionRefreshers = this.sessions.get(documentKey) || new Set();
    sessionRefreshers.add(sendState);
    this.sessions.set(documentKey, sessionRefreshers);

    const messageSubscription = panel.webview.onDidReceiveMessage(async (message) => {
      switch (message?.type) {
        case 'ready':
          await sendState();
          break;
        case 'openExternal': {
          const entry = message.uri && vscode.Uri.parse(message.uri);
          if (entry) {
            await vscode.commands.executeCommand('vscode.openWith', entry, VIEW_TYPE);
          }
          break;
        }
        case 'reveal':
          await vscode.commands.executeCommand(
            'revealInExplorer',
            message.uri ? vscode.Uri.parse(message.uri) : document.uri,
          );
          break;
      }
    });

    panel.onDidDispose(() => {
      this.panels.delete(panel);
      messageSubscription.dispose();
      sessionRefreshers.delete(sendState);
      if (sessionRefreshers.size === 0) {
        this.sessions.delete(documentKey);
        this.selections.delete(documentKey);
      }
    });
  }

  async reloadActive() {
    const panel = Array.from(this.panels).find((candidate) => candidate.active);
    if (!panel) return false;
    await panel.webview.postMessage({ type: 'reload' });
    return true;
  }

  getSelectedImages(uris, currentUri, webview) {
    const currentKey = currentUri.toString();
    return uris.map((uri) => {
      const name = uriBasename(uri);
      return {
        name,
        extension: extensionOf(name),
        uri: uri.toString(),
        resourceUri: webview.asWebviewUri(uri).toString(),
        current: uri.toString() === currentKey,
      };
    });
  }

  getHtml(webview) {
    const nonce = createNonce();
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'viewer.css'));
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'viewer.js'));
    const geometryUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'geometry.js'));
    const decoderUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'decoder.js'));

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} blob: data:; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'; connect-src ${webview.cspSource}; worker-src blob:;">
  <link rel="stylesheet" href="${styleUri}">
  <title>iView</title>
</head>
<body>
  <header class="toolbar" aria-label="Image controls">
    <div class="toolbar-group selection-summary"><span id="position" class="position">—</span></div>
    <div id="comparisonLabel" class="comparison-label">Synchronized comparison</div>
    <div class="toolbar-group zoom-controls">
      <button id="reloadButton" class="text-button" title="Reload selected files (R)">Reload</button>
      <button id="namesToggle" class="text-button names-toggle" title="Toggle file names (N)">Names: On</button>
      <button id="gridToggle" class="text-button grid-toggle" title="Grid OFF · press G to enable" aria-pressed="false">Grid: OFF</button>
      <button id="zoomOut" class="icon-button" title="Zoom out (-)" aria-label="Zoom out">&#x2212;</button>
      <button id="zoomLabel" class="zoom-label" title="Reset to fit">Fit</button>
      <button id="zoomIn" class="icon-button" title="Zoom in (+)" aria-label="Zoom in">+</button>
      <button id="actualSize" class="text-button" title="Actual pixels (0)">1:1</button>
    </div>
  </header>
  <main id="viewport" class="viewport" tabindex="0">
    <div id="comparisonGrid" class="comparison-grid"></div>
    <div id="loading" class="loading" hidden>
      <div class="spinner"></div>
      <span id="loadingText">Loading…</span>
    </div>
    <div id="empty" class="empty" hidden></div>
  </main>
  <footer class="statusbar">
    <span id="coordinates">—</span>
    <span id="status">Initializing…</span>
    <div id="pixelValues" class="pixel-values">Move the pointer over an image to inspect RGB values.</div>
  </footer>
  <script nonce="${nonce}">window.IVIEW_DECODER_URI = ${JSON.stringify(decoderUri.toString())};</script>
  <script nonce="${nonce}" src="${geometryUri}"></script>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

function createNonce() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let value = '';
  for (let index = 0; index < 32; index += 1) {
    value += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  }
  return value;
}

function activate(context) {
  const provider = new ImagePreviewProvider(context);
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, provider, {
      supportsMultipleEditorsPerDocument: true,
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('iview.open', async (uri, selectedUris) => {
      let images = selectedImageUris(uri, selectedUris);
      if (!images.length) {
        const selected = await vscode.window.showOpenDialog({
          canSelectFiles: true,
          canSelectFolders: false,
          canSelectMany: true,
          filters: {
            Images: Array.from(IMAGE_EXTENSIONS, (extension) => extension.slice(1)),
          },
          title: 'Select images to compare with iView',
        });
        images = selectedImageUris(selected);
      }
      if (images.length) {
        const anchor = images.find((image) => uri && image.toString() === uri.toString()) || images[0];
        provider.setSelection(anchor, images);
        try {
          await vscode.commands.executeCommand('vscode.openWith', anchor, VIEW_TYPE);
        } catch (error) {
          provider.selections.delete(anchor.toString());
          throw error;
        }
      }
    }),
    vscode.commands.registerCommand('iview.reload', async () => {
      if (!await provider.reloadActive()) {
        void vscode.window.showInformationMessage('Open or focus an iView tab to reload its selected images.');
      }
    }),
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
