(() => {
  // 高解像度の画面でも文字がぼやけない倍率。上限はChromiumのcanvasの制限による。
  const PNG_SCALE = 2;
  const MAX_CANVAS_SIZE = 16384;

  // 図をパネルの幅に合わせて縮める下限。これより狭いときは、文字が読めるよう横にスクロールさせる。
  const MIN_SCALE = 0.8;

  const SEVERITIES = { error: 'エラー', warning: '警告' };

  const vscode = acquireVsCodeApi();
  const diagram = document.getElementById('diagram');
  const problems = document.getElementById('problems');
  const openAll = document.getElementById('open-all');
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
        image.onerror = () => reject(new Error('SVGを読み込めませんでした。'));
        image.src = url;
      });
      const { naturalWidth: width, naturalHeight: height } = image;
      const scale = Math.min(PNG_SCALE, MAX_CANVAS_SIZE / width, MAX_CANVAS_SIZE / height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(width * scale);
      canvas.height = Math.floor(height * scale);
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('図が大きすぎるため、PNGに変換できませんでした。');
      return await blob.arrayBuffer();
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function fitDiagram() {
    const svg = diagram.querySelector('svg');
    svg.style.minWidth = `${svg.width.baseVal.value * MIN_SCALE}px`;
    // 横にはみ出す図でも、最初は最初のカードが見えるようにする。更新のときは見ていた位置を保つ。
    if (!shown) diagram.querySelector('.step')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    shown = true;
  }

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
  const isOpen = (toggle) => toggle.getAttribute('aria-expanded') === 'true';

  function showOpenAll() {
    openAll.hidden = !toggles().length;
    openAll.textContent = toggles().every(isOpen) ? 'すべて閉じる' : 'すべて開く';
  }

  openAll.addEventListener('click', () => {
    // 今見えているカードのうち、一番上のものを基準にする。
    const { top } = diagram.getBoundingClientRect();
    anchor = toggles().find((toggle) => toggle.getBoundingClientRect().top >= top)?.dataset.toggle;
    vscode.postMessage({ type: 'open', ids: toggles().map((toggle) => toggle.dataset.toggle), open: !toggles().every(isOpen) });
  });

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
      vscode.postMessage({ type: 'openFile', path: file.dataset.file });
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

  function showProblems(items) {
    if (!items.length) {
      const message = document.createElement('p');
      message.textContent = '記法の問題は見つかりませんでした';
      problems.replaceChildren(message);
      return;
    }
    const list = document.createElement('ul');
    for (const item of items.filter(({ severity }) => severity !== 'info')) {
      const button = document.createElement('button');
      button.className = item.severity;
      button.textContent = `${SEVERITIES[item.severity]}（${item.line + 1}行目）：${item.message}`;
      button.addEventListener('click', () => reveal(item.line));
      const entry = document.createElement('li');
      entry.append(button);
      if (item.code === 'no-connectors') {
        const connect = document.createElement('button');
        connect.className = 'fix';
        connect.textContent = '上から順につなぐ';
        connect.addEventListener('click', () => vscode.postMessage({ type: 'connectInOrder' }));
        entry.append(connect);
      }
      list.append(entry);
    }
    // 注意はカードの上にも表示しているため、ここでは件数だけを知らせる。
    const count = items.filter(({ severity }) => severity === 'info').length;
    if (count) {
      const entry = document.createElement('li');
      entry.className = 'info';
      entry.textContent = `注意：書きかけのステップが${count}件あります（黄色のカード）`;
      list.append(entry);
    }
    problems.replaceChildren(list);
  }

  vscode.postMessage({ type: 'ready' });
})();
