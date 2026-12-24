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
  let shown = false;

  const reveal = (line) => vscode.postMessage({ type: 'reveal', line: Number(line) });

  window.addEventListener('message', ({ data }) => {
    if (data.type === 'update') {
      // SVGは拡張機能側で文字をエスケープして生成している。
      diagram.innerHTML = data.svg;
      fitDiagram();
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
    // 横にはみ出す図でも、最初は開始のカードが見えるようにする。更新のときは見ていた位置を保つ。
    if (!shown) diagram.querySelector('.add')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    shown = true;
  }

  function highlight(step) {
    for (const card of diagram.querySelectorAll('.step')) {
      card.classList.toggle('selected', card.dataset.id === step);
    }
  }

  function activate(target) {
    const add = target.closest('.add');
    const step = target.closest('.step');
    if (add) vscode.postMessage({ type: 'addStep', after: add.dataset.add });
    else if (step) vscode.postMessage({ type: 'selectStep', id: step.dataset.id });
    return Boolean(add || step);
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
