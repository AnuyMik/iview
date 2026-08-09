(function runViewer() {
  'use strict';

  const vscode = acquireVsCodeApi();
  const geometry = window.IViewGeometry;
  const CUSTOM_EXTENSIONS = new Set(['.ppm', '.pgm', '.pbm', '.pnm', '.bmp', '.dib']);
  const PNM_EXTENSIONS = new Set(['.ppm', '.pgm', '.pbm', '.pnm']);
  const PREFERENCES_VERSION = 2;
  const elements = Object.fromEntries([
    'position', 'comparisonLabel', 'reloadButton', 'namesToggle', 'gridToggle', 'zoomOut', 'zoomLabel', 'zoomIn',
    'actualSize', 'viewport', 'comparisonGrid', 'loading', 'loadingText', 'empty',
    'coordinates', 'status', 'pixelValues',
  ].map((id) => [id, document.getElementById(id)]));

  const state = {
    entries: [],
    panels: [],
    zoom: 1,
    zoomMode: 'fit',
    centerX: 0,
    centerY: 0,
    dragging: false,
    dragStart: null,
    namesVisible: true,
    gridEnabled: false,
    generation: 0,
    resourceRevision: '',
    activeTasks: new Set(),
    lastPointerCoordinate: null,
    pendingSampleCoordinate: null,
    sampleFrame: null,
  };

  const decoderSource = fetch(window.IVIEW_DECODER_URI).then((response) => {
    if (!response.ok) throw new Error(`Failed to load decoder (${response.status})`);
    return response.text();
  });

  window.addEventListener('message', (event) => {
    const message = event.data;
    if (message?.type === 'initialize') initialize(message);
    if (message?.type === 'reload') void reloadSelection();
    if (message?.type === 'fatalError') showFatalError(message.message);
  });

  function initialize(message) {
    state.entries = Array.isArray(message.entries) ? message.entries : [];
    const persisted = vscode.getState() || {};
    state.namesVisible = persisted.namesVisible ?? state.namesVisible;
    state.gridEnabled = persisted.preferencesVersion === PREFERENCES_VERSION
      ? persisted.gridEnabled ?? state.gridEnabled
      : false;
    updateNamesVisibility();
    updatePixelGrid();
    void loadSelection(false);
  }

  function reloadSelection() {
    return loadSelection(true);
  }

  async function loadSelection(preserveView) {
    state.generation += 1;
    const generation = state.generation;
    state.resourceRevision = `${Date.now()}-${generation}`;
    cancelTasks();
    if (!preserveView) {
      state.zoomMode = 'fit';
      state.lastPointerCoordinate = null;
    } else {
      state.zoomMode = 'manual';
    }
    state.pendingSampleCoordinate = null;
    if (state.sampleFrame !== null) cancelAnimationFrame(state.sampleFrame);
    state.sampleFrame = null;
    if (!state.lastPointerCoordinate) {
      elements.pixelValues.textContent = 'Move the pointer over an image to inspect RGB values.';
    }
    state.panels = [];
    elements.comparisonGrid.replaceChildren();
    elements.empty.hidden = state.entries.length > 0;
    elements.loading.hidden = true;

    if (!state.entries.length) {
      elements.empty.textContent = 'No image files were selected.';
      elements.position.textContent = '0 selected';
      elements.comparisonLabel.textContent = 'Synchronized comparison';
      elements.status.textContent = 'Ready';
      elements.coordinates.textContent = '—';
      return;
    }

    const shape = gridShape(state.entries.length);
    elements.comparisonGrid.style.setProperty('--grid-columns', shape.columns);
    elements.comparisonGrid.style.setProperty('--grid-rows', shape.rows);
    elements.position.textContent = `${state.entries.length} selected`;
    elements.comparisonLabel.textContent = `${state.entries.length}-image synchronized comparison`;

    for (const entry of state.entries) {
      const panel = createPanel(entry);
      state.panels.push(panel);
      elements.comparisonGrid.append(panel.cell);
    }

    const started = performance.now();
    let completed = 0;
    const operation = preserveView ? 'Reloading' : 'Loading';
    elements.status.textContent = `${operation} 0 / ${state.entries.length}…`;
    const results = await Promise.allSettled(state.panels.map(async (panel) => {
      try {
        await loadPanel(panel, generation);
      } catch (error) {
        if (error?.name !== 'AbortError' && generation === state.generation) {
          showPanelError(panel, error instanceof Error ? error.message : String(error));
        }
        throw error;
      } finally {
        completed += 1;
        if (generation === state.generation) {
          elements.status.textContent = `${operation} ${completed} / ${state.entries.length}…`;
        }
      }
    }));

    if (generation !== state.generation) return;
    const loaded = results.filter((result) => result.status === 'fulfilled').length;
    if (loaded && state.zoomMode === 'fit') fitComparison();
    else if (loaded) updateTransforms();
    elements.status.textContent = `${loaded} selected image${loaded === 1 ? '' : 's'} · full resolution · ${Math.round(performance.now() - started)} ms`;
    updateCoordinateLabel();
    if (state.lastPointerCoordinate) queuePixelSample(state.lastPointerCoordinate);
  }

  function gridShape(count) {
    if (count <= 3) return { columns: count, rows: 1 };
    const columns = Math.ceil(Math.sqrt(count));
    return { columns, rows: Math.ceil(count / columns) };
  }

  function createPanel(entry) {
    const cell = document.createElement('section');
    cell.className = 'image-panel';
    cell.tabIndex = 0;
    cell.setAttribute('aria-label', entry.name);

    const surface = document.createElement('div');
    surface.className = 'panel-surface';
    surface.hidden = true;
    const image = document.createElement('img');
    image.draggable = false;
    image.hidden = true;
    image.alt = entry.name;
    const canvas = document.createElement('canvas');
    canvas.hidden = true;
    const pixelGrid = document.createElement('canvas');
    pixelGrid.className = 'pixel-grid';
    surface.append(image, canvas);

    const overlay = document.createElement('div');
    overlay.className = 'panel-overlay';
    const name = document.createElement('button');
    name.className = 'image-name';
    name.textContent = entry.name;
    name.title = `${entry.name} — Reveal in Explorer`;
    name.addEventListener('click', (event) => {
      event.stopPropagation();
      vscode.postMessage({ type: 'reveal', uri: entry.uri });
    });
    name.addEventListener('dblclick', (event) => {
      event.stopPropagation();
      vscode.postMessage({ type: 'openExternal', uri: entry.uri });
    });
    const metadata = document.createElement('span');
    metadata.className = 'image-metadata';
    metadata.textContent = 'Loading…';
    overlay.append(name, metadata);

    const panelState = document.createElement('div');
    panelState.className = 'panel-state';
    panelState.textContent = 'Loading…';
    cell.append(surface, pixelGrid, overlay, panelState);

    const panel = {
      entry,
      cell,
      surface,
      image,
      canvas,
      metadata,
      panelState,
      pixelGrid,
      width: 0,
      height: 0,
      loaded: false,
      pixelContext: null,
      sampleCanvas: null,
      sampleContext: null,
    };
    installPanelInteractions(panel);
    return panel;
  }

  async function loadPanel(panel, generation) {
    const started = performance.now();
    const task = createTask();
    state.activeTasks.add(task);
    try {
      if (CUSTOM_EXTENSIONS.has(panel.entry.extension)) {
        const decoded = await decodeEntry(panel.entry, task);
        if (generation !== state.generation) throw new DOMException('Cancelled', 'AbortError');
        showDecoded(panel, decoded, `${Math.round(performance.now() - started)} ms`);
      } else {
        await showNative(panel, task);
        if (generation !== state.generation) throw new DOMException('Cancelled', 'AbortError');
        panel.metadata.textContent = `${formatNumber(panel.width)} × ${formatNumber(panel.height)} · ${panel.entry.extension.slice(1).toUpperCase()}`;
      }
      if (state.zoomMode === 'fit') requestAnimationFrame(fitComparison);
      else updateTransforms();
    } finally {
      state.activeTasks.delete(task);
    }
  }

  function createTask() {
    return { abortController: new AbortController(), worker: null, reject: null };
  }

  function cancelTasks() {
    for (const task of state.activeTasks) {
      task.abortController.abort();
      task.worker?.terminate();
      task.reject?.(new DOMException('Cancelled', 'AbortError'));
    }
    state.activeTasks.clear();
  }

  async function decodeEntry(entry, task) {
    const [source, response] = await Promise.all([
      decoderSource,
      fetch(refreshedResourceUri(entry.resourceUri), {
        signal: task.abortController.signal,
        cache: 'no-store',
      }),
    ]);
    if (!response.ok) throw new Error(`Unable to read ${entry.name} (${response.status})`);
    const buffer = await response.arrayBuffer();
    if (task.abortController.signal.aborted) throw new DOMException('Cancelled', 'AbortError');

    const blobUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const worker = new Worker(blobUrl);
    URL.revokeObjectURL(blobUrl);
    task.worker = worker;
    return new Promise((resolve, reject) => {
      task.reject = reject;
      worker.onmessage = (event) => {
        worker.terminate();
        task.worker = null;
        task.reject = null;
        if (event.data.ok) resolve(event.data.result);
        else reject(new Error(event.data.error));
      };
      worker.onerror = (event) => {
        worker.terminate();
        task.worker = null;
        task.reject = null;
        reject(new Error(event.message || 'Image decoder worker failed'));
      };
      worker.postMessage({
        id: 1,
        kind: PNM_EXTENSIONS.has(entry.extension) ? 'ppm' : 'bmp',
        buffer,
      }, [buffer]);
    });
  }

  function refreshedResourceUri(resourceUri) {
    const separator = resourceUri.includes('?') ? '&' : '?';
    return `${resourceUri}${separator}iviewReload=${encodeURIComponent(state.resourceRevision)}`;
  }

  function showDecoded(panel, decoded, detail) {
    const context = panel.canvas.getContext('2d', { alpha: true, willReadFrequently: true });
    panel.canvas.width = decoded.width;
    panel.canvas.height = decoded.height;
    context.putImageData(new ImageData(decoded.pixels, decoded.width, decoded.height), 0, 0);
    panel.image.hidden = true;
    panel.canvas.hidden = false;
    panel.pixelContext = context;
    panel.metadata.textContent = `${formatNumber(decoded.width)} × ${formatNumber(decoded.height)} · ${decoded.format} · ${detail}`;
    finishPanel(panel, decoded.width, decoded.height);
  }

  function showNative(panel, task) {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        panel.image.onload = null;
        panel.image.onerror = null;
        task.reject = null;
      };
      task.reject = (error) => {
        cleanup();
        panel.image.removeAttribute('src');
        reject(error);
      };
      panel.image.onload = () => {
        cleanup();
        panel.canvas.width = 1;
        panel.canvas.height = 1;
        panel.canvas.hidden = true;
        panel.image.hidden = false;
        panel.sampleCanvas = document.createElement('canvas');
        panel.sampleCanvas.width = 1;
        panel.sampleCanvas.height = 1;
        panel.sampleContext = panel.sampleCanvas.getContext('2d', { alpha: true, willReadFrequently: true });
        if (panel.sampleContext) panel.sampleContext.imageSmoothingEnabled = false;
        finishPanel(panel, panel.image.naturalWidth, panel.image.naturalHeight);
        resolve();
      };
      panel.image.onerror = () => {
        cleanup();
        reject(new Error(`The browser could not decode ${panel.entry.name}`));
      };
      panel.image.src = refreshedResourceUri(panel.entry.resourceUri);
    });
  }

  function finishPanel(panel, width, height) {
    panel.width = width;
    panel.height = height;
    panel.loaded = true;
    panel.surface.style.width = `${width}px`;
    panel.surface.style.height = `${height}px`;
    panel.surface.hidden = false;
    panel.panelState.hidden = true;
  }

  function showPanelError(panel, message) {
    panel.loaded = false;
    panel.surface.hidden = true;
    panel.panelState.hidden = false;
    panel.panelState.classList.add('error');
    panel.panelState.textContent = message;
    panel.metadata.textContent = 'Decode failed';
  }

  function showFatalError(message) {
    cancelTasks();
    elements.empty.hidden = false;
    elements.empty.textContent = message;
    elements.status.textContent = 'Failed';
  }

  function loadedPanels() {
    return state.panels.filter((panel) => panel.loaded);
  }

  function fitComparison() {
    const panels = loadedPanels();
    if (!panels.length) return;
    const maxWidth = Math.max(...panels.map((panel) => panel.width));
    const maxHeight = Math.max(...panels.map((panel) => panel.height));
    const minCellWidth = Math.min(...panels.map((panel) => panel.cell.clientWidth));
    const minCellHeight = Math.min(...panels.map((panel) => panel.cell.clientHeight));
    state.zoom = Math.min(1, Math.max(0.001, (minCellWidth - 24) / maxWidth), Math.max(0.001, (minCellHeight - 24) / maxHeight));
    state.centerX = maxWidth / 2;
    state.centerY = maxHeight / 2;
    state.zoomMode = 'fit';
    updateTransforms();
  }

  function actualSize() {
    const panels = loadedPanels();
    if (!panels.length) return;
    state.centerX = Math.max(...panels.map((panel) => panel.width)) / 2;
    state.centerY = Math.max(...panels.map((panel) => panel.height)) / 2;
    state.zoom = 1;
    state.zoomMode = 'manual';
    updateTransforms();
  }

  function zoomAt(panel, factor, clientX, clientY) {
    if (!panel.loaded) return;
    const bounds = panel.cell.getBoundingClientRect();
    const pointX = (clientX ?? bounds.left + bounds.width / 2) - bounds.left;
    const pointY = (clientY ?? bounds.top + bounds.height / 2) - bounds.top;
    const nextZoom = Math.max(0.001, Math.min(64, state.zoom * factor));
    const nextView = geometry.zoomAt(state, pointX, pointY, bounds.width, bounds.height, nextZoom);
    state.centerX = nextView.centerX;
    state.centerY = nextView.centerY;
    state.zoom = nextView.zoom;
    state.zoomMode = 'manual';
    updateTransforms();
    if (clientX !== undefined && clientY !== undefined) {
      updateCoordinateLabel(geometry.coordinateAt(
        state,
        pointX,
        pointY,
        bounds.width,
        bounds.height,
      ));
    }
  }

  function zoomFromCenter(factor) {
    const panel = loadedPanels()[0];
    if (panel) zoomAt(panel, factor);
  }

  function updateTransforms() {
    for (const panel of loadedPanels()) {
      const position = geometry.surfacePosition(
        state,
        panel.cell.clientWidth,
        panel.cell.clientHeight,
        Math.abs(state.zoom - 1) < 1e-9,
      );
      panel.surface.style.left = `${position.left}px`;
      panel.surface.style.top = `${position.top}px`;
      panel.surface.style.transform = `scale(${state.zoom})`;
    }
    elements.zoomLabel.textContent = state.zoomMode === 'fit'
      ? `Fit · ${Math.round(state.zoom * 100)}%`
      : `${Math.round(state.zoom * 100)}%`;
    updatePixelGrid();
    updateCoordinateLabel();
  }

  function updatePixelGrid() {
    const appearance = geometry.gridAppearance(state.zoom, state.gridEnabled);
    for (const panel of state.panels) {
      const visible = appearance.visible && panel.loaded;
      panel.pixelGrid.classList.toggle('visible', visible);
      if (visible) drawPixelGrid(panel, appearance.spacing);
    }
    elements.gridToggle.textContent = state.gridEnabled ? 'Grid: ON' : 'Grid: OFF';
    elements.gridToggle.title = !state.gridEnabled
      ? 'Grid OFF · press G to enable'
      : 'Grid ON · visible at all zoom levels (G)';
    elements.gridToggle.setAttribute('aria-pressed', String(state.gridEnabled));
  }

  function drawPixelGrid(panel, spacing) {
    const width = panel.cell.clientWidth;
    const height = panel.cell.clientHeight;
    const pixelRatio = Math.max(1, window.devicePixelRatio || 1);
    const backingWidth = Math.max(1, Math.round(width * pixelRatio));
    const backingHeight = Math.max(1, Math.round(height * pixelRatio));
    if (panel.pixelGrid.width !== backingWidth || panel.pixelGrid.height !== backingHeight) {
      panel.pixelGrid.width = backingWidth;
      panel.pixelGrid.height = backingHeight;
    }

    const context = panel.pixelGrid.getContext('2d');
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, width, height);

    const position = geometry.surfacePosition(state, width, height, false);
    const imageRight = position.left + panel.width * state.zoom;
    const imageBottom = position.top + panel.height * state.zoom;
    const clipLeft = Math.max(0, position.left);
    const clipTop = Math.max(0, position.top);
    const clipRight = Math.min(width, imageRight);
    const clipBottom = Math.min(height, imageBottom);
    if (clipRight <= clipLeft || clipBottom <= clipTop) return;

    const deviceAligned = (value) => (Math.round(value * pixelRatio) + 0.5) / pixelRatio;
    context.save();
    context.beginPath();
    context.rect(clipLeft, clipTop, clipRight - clipLeft, clipBottom - clipTop);
    context.clip();
    context.beginPath();
    for (const x of geometry.gridLinePositions(position.left, spacing, clipLeft, clipRight)) {
      const aligned = deviceAligned(x);
      context.moveTo(aligned, clipTop);
      context.lineTo(aligned, clipBottom);
    }
    for (const y of geometry.gridLinePositions(position.top, spacing, clipTop, clipBottom)) {
      const aligned = deviceAligned(y);
      context.moveTo(clipLeft, aligned);
      context.lineTo(clipRight, aligned);
    }
    context.strokeStyle = 'rgba(48, 48, 48, 0.9)';
    context.lineWidth = 1 / pixelRatio;
    context.stroke();
    context.restore();
  }

  function updateCoordinateLabel(pointer) {
    if (pointer) {
      state.lastPointerCoordinate = pointer;
      queuePixelSample(pointer);
    }
    const effective = pointer || state.lastPointerCoordinate;
    const x = effective?.x ?? state.centerX;
    const y = effective?.y ?? state.centerY;
    const label = effective ? 'Pointer' : 'Center';
    elements.coordinates.textContent = loadedPanels().length
      ? `${label}: (${Math.floor(x)}, ${Math.floor(y)}) · synchronized`
      : '—';
  }

  function queuePixelSample(coordinate) {
    state.pendingSampleCoordinate = coordinate;
    if (state.sampleFrame !== null) return;
    const generation = state.generation;
    state.sampleFrame = requestAnimationFrame(() => {
      state.sampleFrame = null;
      if (generation !== state.generation || !state.pendingSampleCoordinate) return;
      renderPixelSamples(state.pendingSampleCoordinate);
    });
  }

  function renderPixelSamples(coordinate) {
    const fragments = [];
    for (const [index, panel] of state.panels.entries()) {
      const sample = document.createElement('span');
      sample.className = 'pixel-sample';
      const point = panel.loaded
        ? geometry.pixelCoordinate(coordinate, panel.width, panel.height)
        : null;
      const rgb = point ? readRgb(panel, point.x, point.y) : null;
      if (rgb) {
        const swatch = document.createElement('span');
        swatch.className = 'pixel-swatch';
        swatch.style.backgroundColor = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
        sample.append(swatch);
      }
      const label = document.createElement('span');
      const prefix = `${index + 1}. ${panel.entry.name}`;
      label.textContent = rgb
        ? `${prefix}: RGB(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`
        : `${prefix}: ${!panel.loaded ? 'not loaded' : point ? 'RGB unavailable' : 'out of bounds'}`;
      sample.title = label.textContent;
      sample.append(label);
      fragments.push(sample);
    }
    elements.pixelValues.replaceChildren(...fragments);
  }

  function readRgb(panel, x, y) {
    try {
      if (panel.pixelContext) {
        return Array.from(panel.pixelContext.getImageData(x, y, 1, 1).data.subarray(0, 3));
      }
      if (panel.sampleContext) {
        panel.sampleContext.clearRect(0, 0, 1, 1);
        panel.sampleContext.drawImage(panel.image, x, y, 1, 1, 0, 0, 1, 1);
        return Array.from(panel.sampleContext.getImageData(0, 0, 1, 1).data.subarray(0, 3));
      }
    } catch (error) {
      console.warn(`iView could not sample ${panel.entry.name}:`, error);
    }
    return null;
  }

  function installPanelInteractions(panel) {
    panel.cell.addEventListener('wheel', (event) => {
      event.preventDefault();
      zoomAt(panel, Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY);
    }, { passive: false });
    panel.cell.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !panel.loaded || event.target.closest('button')) return;
      state.dragging = true;
      state.dragStart = {
        x: event.clientX,
        y: event.clientY,
        centerX: state.centerX,
        centerY: state.centerY,
      };
      panel.cell.setPointerCapture(event.pointerId);
      elements.viewport.classList.add('dragging');
    });
    panel.cell.addEventListener('pointermove', (event) => {
      const bounds = panel.cell.getBoundingClientRect();
      if (state.dragging) {
        state.centerX = state.dragStart.centerX - (event.clientX - state.dragStart.x) / state.zoom;
        state.centerY = state.dragStart.centerY - (event.clientY - state.dragStart.y) / state.zoom;
        state.zoomMode = 'manual';
        updateTransforms();
      }
      updateCoordinateLabel(geometry.coordinateAt(
        state,
        event.clientX - bounds.left,
        event.clientY - bounds.top,
        bounds.width,
        bounds.height,
      ));
    });
    const stopDragging = () => {
      state.dragging = false;
      elements.viewport.classList.remove('dragging');
    };
    panel.cell.addEventListener('pointerup', stopDragging);
    panel.cell.addEventListener('pointercancel', stopDragging);
    panel.cell.addEventListener('dblclick', (event) => {
      if (!event.target.closest('button')) fitComparison();
    });
  }

  function toggleNames() {
    state.namesVisible = !state.namesVisible;
    updateNamesVisibility();
    persistPreferences();
  }

  function toggleGrid() {
    state.gridEnabled = !state.gridEnabled;
    updatePixelGrid();
    persistPreferences();
  }

  function persistPreferences() {
    vscode.setState({
      preferencesVersion: PREFERENCES_VERSION,
      namesVisible: state.namesVisible,
      gridEnabled: state.gridEnabled,
    });
  }

  function updateNamesVisibility() {
    elements.viewport.classList.toggle('names-hidden', !state.namesVisible);
    elements.namesToggle.textContent = state.namesVisible ? 'Names: On' : 'Names: Off';
    elements.namesToggle.setAttribute('aria-pressed', String(state.namesVisible));
  }

  function formatNumber(value) {
    return new Intl.NumberFormat().format(value);
  }

  elements.zoomOut.addEventListener('click', () => zoomFromCenter(1 / 1.25));
  elements.zoomIn.addEventListener('click', () => zoomFromCenter(1.25));
  elements.zoomLabel.addEventListener('click', fitComparison);
  elements.actualSize.addEventListener('click', actualSize);
  elements.reloadButton.addEventListener('click', () => void reloadSelection());
  elements.namesToggle.addEventListener('click', toggleNames);
  elements.gridToggle.addEventListener('click', toggleGrid);

  window.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const actions = {
      '+': () => zoomFromCenter(1.25),
      '=': () => zoomFromCenter(1.25),
      '-': () => zoomFromCenter(1 / 1.25),
      '0': actualSize,
      f: fitComparison,
      F: fitComparison,
      n: toggleNames,
      N: toggleNames,
      g: toggleGrid,
      G: toggleGrid,
      r: () => void reloadSelection(),
      R: () => void reloadSelection(),
    };
    const action = actions[event.key];
    if (action) {
      event.preventDefault();
      action();
    }
  });

  const resizeObserver = new ResizeObserver(() => {
    if (state.zoomMode === 'fit') fitComparison();
    else updateTransforms();
  });
  resizeObserver.observe(elements.viewport);
  vscode.postMessage({ type: 'ready' });
})();
