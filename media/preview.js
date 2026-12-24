(() => {
  /** 拡張機能から届いた翻訳。英語で使うときは空になる。 */
  const translations = JSON.parse(document.body.dataset.l10n);
  const t = (message, ...args) => (translations[message] ?? message).replace(/\{(\d+)\}/g, (_, index) => args[index]);

  // 高解像度の画面でも文字がぼやけない倍率。上限はChromiumのcanvasの制限による。
  const PNG_SCALE = 2;
  const MAX_CANVAS_SIZE = 16384;

  // 図をパネルの幅に合わせて縮める下限。これより狭いときは、文字が読めるよう横にスクロールさせる。
  const MIN_SCALE = 0.8;

  /** 「＋」「－」で切り替える倍率。両端は、つまむ操作での限界でもある。 */
  const ZOOM_STEPS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
  /** 1回の操作で変える量の上限。マウスのホイールは、つまむ操作より大きな値を一度に送ってくる。 */
  const MAX_WHEEL_DELTA = 25;

  const PROBLEMS = { error: 'Error (line {0}): {1}', warning: 'Warning (line {0}): {1}' };

  const vscode = acquireVsCodeApi();
  const diagram = document.getElementById('diagram');
  const problems = document.getElementById('problems');
  const openAll = document.getElementById('open-all');
  const zoomLevel = document.getElementById('zoom-level');
  /** 図の倍率。undefinedなら、パネルの幅に合わせる。隠れて作り直されても残るよう、VS Codeに預ける。 */
  let zoom = vscode.getState()?.zoom;
  let shown = false;
  /** 開閉したときに、画面の上で動かさないカード。 */
  let anchor;

  const reveal = (line) => vscode.postMessage({ type: 'reveal', line: Number(line) });

  window.addEventListener('message', ({ data }) => {
    if (data.type === 'update') {
      // SVGは拡張機能側で文字をエスケープして生成している。
      keepPlace(() => {
        diagram.innerHTML = data.svg;
        fitDiagram();
      });
      showOpenAll();
      highlight(data.step);
      showProblems(data.problems);
    } else if (data.type === 'highlight') {
      highlight(data.step);
      diagram.querySelector('.step.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else if (data.type === 'zoom') {
      zoomBy(data.direction);
    } else if (data.type === 'png') {
      toPng(data.svg).then(
        (png) => vscode.postMessage({ type: 'png', id: data.id, data: png }),
        (error) => vscode.postMessage({ type: 'png', id: data.id, error: String(error?.message ?? error) }),
      );
    }
  });

  async function toPng(svg) {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error(t('Could not load the SVG.')));
        image.src = url;
      });
      const { naturalWidth: width, naturalHeight: height } = image;
      const scale = Math.min(PNG_SCALE, MAX_CANVAS_SIZE / width, MAX_CANVAS_SIZE / height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(width * scale);
      canvas.height = Math.floor(height * scale);
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error(t('The diagram is too large to convert to PNG.'));
      return await blob.arrayBuffer();
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function fitDiagram() {
    applyZoom();
    // 横にはみ出す図でも、最初は最初のカードが見えるようにする。更新のときは見ていた位置を保つ。
    if (!shown) diagram.querySelector('.step')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    shown = true;
  }

  /** 属性に書かれた、倍率1のときの幅。 */
  const naturalWidth = (svg) => svg.width.baseVal.value;
  const currentZoom = (svg) => svg.getBoundingClientRect().width / naturalWidth(svg);

  function applyZoom() {
    const svg = diagram.querySelector('svg');
    if (!svg) return;
    const width = naturalWidth(svg);
    svg.style.width = zoom ? `${width * zoom}px` : '';
    svg.style.minWidth = zoom ? '' : `${width * MIN_SCALE}px`;
    svg.style.maxWidth = zoom ? 'none' : '';
    zoomLevel.textContent = `${Math.round(currentZoom(svg) * 100)}%`;
  }

  /** pointの下にあるものが、倍率を変えても同じ場所に見えるようにする。 */
  function setZoom(value, point) {
    const svg = diagram.querySelector('svg');
    if (!svg) return;
    const before = svg.getBoundingClientRect();
    zoom = value && Math.min(Math.max(value, ZOOM_STEPS[0]), ZOOM_STEPS.at(-1));
    vscode.setState({ zoom });
    applyZoom();
    const after = svg.getBoundingClientRect();
    const scale = after.width / before.width;
    diagram.scrollBy(after.left - point.x + (point.x - before.left) * scale, after.top - point.y + (point.y - before.top) * scale);
  }

  /** 1段階ずつ拡大（1）か縮小（-1）し、0なら元の大きさに戻す。 */
  function zoomBy(direction) {
    const svg = diagram.querySelector('svg');
    if (!svg) return;
    const { left, top } = diagram.getBoundingClientRect();
    const center = { x: left + diagram.clientWidth / 2, y: top + diagram.clientHeight / 2 };
    // 表示の端数で、同じ段階に留まらないようにする。
    const now = currentZoom(svg);
    if (direction > 0) setZoom(ZOOM_STEPS.find((step) => step > now + 0.005) ?? now, center);
    else if (direction < 0) setZoom(ZOOM_STEPS.findLast((step) => step < now - 0.005) ?? now, center);
    else setZoom(undefined, center);
  }

  // タッチパッドでつまむ操作は、Ctrlを押しながらのホイールとして届く。
  diagram.addEventListener(
    'wheel',
    (event) => {
      const svg = diagram.querySelector('svg');
      if (!event.ctrlKey || !svg) return;
      event.preventDefault();
      const delta = Math.min(Math.max(event.deltaY, -MAX_WHEEL_DELTA), MAX_WHEEL_DELTA);
      setZoom(currentZoom(svg) * Math.exp(-delta / 100), { x: event.clientX, y: event.clientY });
    },
    { passive: false },
  );
  document.getElementById('zoom').addEventListener('click', (event) => {
    const direction = event.target.closest('button')?.dataset.zoom;
    if (direction) zoomBy(Number(direction));
  });
  new ResizeObserver(applyZoom).observe(diagram);

  const toggleOf = (id) => diagram.querySelector(`.toggle[data-toggle="${CSS.escape(id)}"]`);

  /** 開閉するとカードの大きさと位置が変わるため、押したボタンが同じ場所に見えるようにする。 */
  function keepPlace(draw) {
    const id = anchor;
    anchor = undefined;
    const before = id === undefined ? undefined : toggleOf(id);
    if (!before) return draw();
    const { left, top } = before.getBoundingClientRect();
    const focused = before.contains(document.activeElement);
    draw();
    const after = toggleOf(id);
    if (!after) return;
    const moved = after.getBoundingClientRect();
    diagram.scrollBy(moved.left - left, moved.top - top);
    if (focused) after.focus({ preventScroll: true });
  }

  const toggles = () => [...diagram.querySelectorAll('.toggle')];
  /** まとめて開くものは、同じ資料が何度も並ばないよう、前にも出てきた資料を除く。 */
  const mainToggles = () => toggles().filter((toggle) => toggle.dataset.repeated === undefined);
  const isOpen = (toggle) => toggle.getAttribute('aria-expanded') === 'true';

  function showOpenAll() {
    openAll.hidden = !toggles().length;
    openAll.textContent = mainToggles().every(isOpen) ? t('Close all') : t('Open all');
  }

  openAll.addEventListener('click', () => {
    // 今見えているカードのうち、一番上のものを基準にする。
    const { top } = diagram.getBoundingClientRect();
    anchor = toggles().find((toggle) => toggle.getBoundingClientRect().top >= top)?.dataset.toggle;
    const open = !mainToggles().every(isOpen);
    vscode.postMessage({ type: 'open', ids: (open ? mainToggles() : toggles()).map((toggle) => toggle.dataset.toggle), open });
  });

  document.getElementById('export').addEventListener('click', () => vscode.postMessage({ type: 'export' }));

  function highlight(step) {
    for (const card of diagram.querySelectorAll('.step')) {
      card.classList.toggle('selected', card.dataset.id === step);
    }
  }

  function activate(target) {
    const file = target.closest('.file');
    const toggle = target.closest('.toggle');
    const step = target.closest('.step');
    if (file) {
      vscode.postMessage({ type: 'openFile', path: file.dataset.file, line: file.dataset.line && Number(file.dataset.line) });
    } else if (toggle) {
      anchor = toggle.dataset.toggle;
      vscode.postMessage({ type: 'open', ids: [anchor], open: !isOpen(toggle) });
    } else if (step) {
      vscode.postMessage({ type: 'selectStep', id: step.dataset.id });
    }
    return Boolean(file || toggle || step);
  }

  diagram.addEventListener('click', (event) => activate(event.target));

  diagram.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && activate(event.target)) event.preventDefault();
  });

  function fixButton(label, type) {
    const button = document.createElement('button');
    button.className = 'fix';
    button.textContent = label;
    button.addEventListener('click', () => vscode.postMessage({ type }));
    return button;
  }

  function showProblems(items) {
    if (!items.length) {
      const message = document.createElement('p');
      message.textContent = t('No notation problems found');
      problems.replaceChildren(message);
      return;
    }
    const list = document.createElement('ul');
    for (const item of items.filter(({ severity }) => severity !== 'info')) {
      const button = document.createElement('button');
      button.className = item.severity;
      button.textContent = t(PROBLEMS[item.severity], item.line + 1, item.message);
      button.addEventListener('click', () => reveal(item.line));
      const entry = document.createElement('li');
      entry.append(button);
      if (item.code === 'no-connectors') {
        entry.append(
          fixButton(t('Connect from top to bottom'), 'connectInOrder'),
          // 分岐ややり直しのあるSkillは、順につなぐだけでは正しい流れにならない。
          fixButton(t('Convert with AI'), 'convert'),
        );
      }
      list.append(entry);
    }
    // 注意はカードの上にも表示しているため、ここでは件数だけを知らせる。
    const count = items.filter(({ severity }) => severity === 'info').length;
    if (count) {
      const entry = document.createElement('li');
      entry.className = 'info';
      entry.textContent = t('Unfinished steps: {0} (yellow cards)', count);
      list.append(entry);
    }
    problems.replaceChildren(list);
  }

  vscode.postMessage({ type: 'ready' });
})();
