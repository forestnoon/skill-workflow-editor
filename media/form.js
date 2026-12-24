(() => {
  const INPUT_DELAY_MS = 300;
  const END_ID = 'end';
  const SECTIONS = {
    overview: { label: '前提条件', hint: '始める前に揃っている必要があるもの。1行に1つ、「- 」で始めて書きます。' },
    notes: { label: '注意事項', hint: 'Skill全体に関わる注意。特定のステップだけの注意は、そのステップの内容に書きます。' },
    examples: { label: '例', hint: '入力と、期待する結果の例。' },
    references: { label: '参照資料', hint: '複数のステップで使う資料の一覧。' },
  };

  const vscode = acquireVsCodeApi();
  const outline = document.getElementById('outline');
  const form = document.getElementById('form');

  let state;
  let shownKey;
  /** 表示中のフォームを、最新の値に合わせる関数。 */
  let syncers = [];
  let sequence = 0;
  const pending = new Map();

  const post = (message) => vscode.postMessage(message);

  window.addEventListener('message', ({ data }) => {
    if (data.type === 'state') {
      state = data.state;
      render();
    } else if (data.type === 'result') {
      pending.get(data.seq)?.(data.error);
      pending.delete(data.seq);
    }
  });

  document.body.addEventListener('click', (event) => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action) post({ type: action });
  });

  function render() {
    document.getElementById('empty').hidden = Boolean(state);
    document.getElementById('editor').hidden = !state;
    if (!state) {
      shownKey = undefined;
      return;
    }
    document.getElementById('file').textContent = (state.dirty ? '● ' : '') + state.file;
    document.getElementById('save').disabled = !state.dirty;
    renderOutline();
    if (shownKey !== state.key) {
      shownKey = state.key;
      syncers = [];
      form.replaceChildren(...buildForm());
      window.scrollTo(0, 0);
    }
    syncers.forEach((sync) => sync());
    if (state.focusTitle) {
      const title = form.querySelector('input');
      title?.focus();
      title?.select();
    }
  }

  // ---- 構成の一覧 ----

  function renderOutline() {
    // 描き直しても、キーボードで操作中の位置を保つ。
    const focused = outline.contains(document.activeElement) ? document.activeElement.dataset.focus : undefined;
    const section = (name) => {
      const { exists } = state.form.sections.find((candidate) => candidate.name === name);
      return item({ kind: 'section', name }, SECTIONS[name].label, { missing: !exists });
    };
    outline.replaceChildren(
      item({ kind: 'basic' }, '基本情報'),
      section('overview'),
      h('div', { className: 'group' }, [
        h('span', {}, ['ステップ']),
        h('button', {
          className: 'add',
          title: 'ステップを追加（つながりは「次の進み先」で決めます）',
          ariaLabel: 'ステップを追加',
          textContent: '＋',
          dataset: { action: 'addStep', focus: 'addStep' },
        }),
      ]),
      h(
        'ol',
        {},
        state.form.steps.map((step, index) =>
          h('li', {}, [item({ kind: 'step', id: step.id }, `${index + 1}. ${step.title}`)]),
        ),
      ),
      section('notes'),
      section('examples'),
      section('references'),
    );
    if (focused) outline.querySelector(`[data-focus="${CSS.escape(focused)}"]`)?.focus();
  }

  function item(selection, label, { missing = false } = {}) {
    const key = JSON.stringify(selection);
    const button = h('button', {
      className: missing ? 'item missing' : 'item',
      textContent: missing ? `＋ ${label}` : label,
      title: missing ? `${label}を追加` : label,
      dataset: { focus: key },
    });
    if (key === JSON.stringify(state.selection)) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => post({ type: 'select', selection }));
    return button;
  }

  // ---- フォーム ----

  function buildForm() {
    const { selection } = state;
    if (selection.kind === 'basic') return buildBasic();
    if (selection.kind === 'section') return buildSection(selection.name);
    return buildStep();
  }

  function buildBasic() {
    return [
      h('h2', {}, ['基本情報']),
      field({
        label: '名前（name）',
        hint: '小文字の英数字とハイフン。フォルダーの名前と揃えます。',
        read: () => state.form.name,
        edit: (value) => ({ field: 'name', value }),
      }),
      field({
        label: '説明（description）',
        hint: '何をするSkillで、いつ使うのか。AIはこの説明を見て、使うかどうかを判断します。',
        multiline: true,
        read: () => state.form.description,
        edit: (value) => ({ field: 'description', value }),
      }),
      field({
        label: '図のタイトル',
        read: () => state.form.title,
        edit: (value) => ({ field: 'title', value }),
      }),
      links(),
    ];
  }

  function buildSection(name) {
    const { label, hint } = SECTIONS[name];
    const parts = [
      h('h2', {}, [label]),
      field({
        label: '内容',
        hint: `${hint}空にすると、見出しごと取り除きます。`,
        multiline: true,
        read: () => state.form.sections.find((section) => section.name === name).content,
        edit: (value) => ({ field: 'section', name, value }),
      }),
    ];
    if (name === 'references') parts.push(button('＋ ファイルを追加', () => post({ type: 'addReference' })));
    return [...parts, links()];
  }

  /** 名前の変更でidが変わるため、送るときに毎回最新の値を使う。 */
  const stepId = () => state.selection.id;
  const currentStep = () => state.form.steps.find((step) => step.id === stepId());
  const titleOf = (id) =>
    id === END_ID ? '終了' : (state.form.steps.find((step) => step.id === id)?.title ?? `見つからないステップ（#${id}）`);

  function buildStep() {
    const references = h('ul', { className: 'plain' });
    const incoming = h('ul', { className: 'plain' });
    syncers.push(() => {
      const step = currentStep();
      references.replaceChildren(
        ...step.references.map(({ label, path }) => h('li', { title: path }, [label === path ? path : `${label}（${path}）`])),
      );
      incoming.replaceChildren(
        ...step.incoming.map(({ from, label }) => {
          const go = button(`${titleOf(from)}${label ? `：${label}` : ''}`, () =>
            post({ type: 'select', selection: { kind: 'step', id: from } }),
          );
          go.className = 'link';
          return h('li', {}, [go]);
        }),
      );
      // 最初のステップは「開始」から進むため、どこからもつながっていなくてよい。
      const loose = !step.incoming.length && step !== state.form.steps[0];
      if (loose) incoming.replaceChildren(h('li', { className: 'notice' }, ['どこからもつながっていません。']));
      incoming.parentElement.hidden = !step.incoming.length && !loose;
    });

    const remove = button('このステップを削除', () => post({ type: 'removeStep', id: stepId() }));
    remove.className = 'danger';
    return [
      h('h2', {}, ['ステップ']),
      field({
        label: '名前',
        hint: '「内容を確認する」のように、何をするかが分かる名前。',
        read: () => currentStep().title,
        edit: (value) => ({ field: 'stepTitle', id: stepId(), value }),
      }),
      field({
        label: '内容',
        hint: 'AIへの指示。Markdownで書けます。',
        multiline: true,
        read: () => currentStep().content,
        edit: (value) => ({ field: 'stepContent', id: stepId(), value }),
      }),
      h('fieldset', {}, [
        h('legend', {}, ['参照資料']),
        references,
        button('＋ ファイルを追加', () => post({ type: 'addReference', step: stepId() })),
      ]),
      buildConnectors(),
      h('fieldset', {}, [h('legend', {}, ['このステップへ進む元']), incoming]),
      links(remove),
    ];
  }

  function buildConnectors() {
    const undecided = h('p', { className: 'notice' }, ['まだ決まっていません。ここで終わるときは「終了」を選びます。']);
    const inline = h('p', { className: 'hint' });
    const rows = h('div', { className: 'connectors' });
    const add = h('select', { className: 'picker', ariaLabel: '進み先を追加' });
    const error = h('p', { className: 'error', role: 'alert' });
    let rowSyncers = [];
    let count = -1;

    add.addEventListener('keydown', (event) => {
      // 閉じたまま矢印や文字のキーで選ばれて、意図しない進み先が加わるのを防ぐ。
      if (!event.altKey && (/^Arrow|^Page|^Home$|^End$/.test(event.key) || /^\S$/.test(event.key))) event.preventDefault();
    });
    add.addEventListener('change', () => {
      const to = add.value;
      add.value = '';
      send({ field: 'newConnector', id: stepId(), to }, (reason) => {
        error.textContent = reason ?? '';
        if (!reason) [...rows.querySelectorAll('.condition:not([hidden])')].find((input) => !input.value)?.focus();
      });
    });

    syncers.push(() => {
      const { connectors, inlineConnectors } = currentStep();
      undecided.hidden = connectors.length + inlineConnectors.length > 0;
      inline.hidden = !inlineConnectors.length;
      inline.textContent = `内容の中のリンク：${inlineConnectors
        .map(({ label, to }) => `${label || '条件なし'} → ${titleOf(to)}`)
        .join('、')}（「内容」の欄で編集します）`;

      if (count !== connectors.length) {
        count = connectors.length;
        const built = connectors.map((_, index) => connectorRow(index));
        rowSyncers = built.map((row) => row.sync);
        rows.replaceChildren(...built.map((row) => row.element));
      }
      rowSyncers.forEach((sync) => sync());

      if (!isEditing(add)) fillChoices();
    });
    const fillChoices = () =>
      add.replaceChildren(
        h('option', { value: '', textContent: '＋ 進み先を追加' }),
        ...destinations().map((id) => h('option', { value: id, textContent: titleOf(id) })),
      );
    add.addEventListener('blur', fillChoices);

    return h('fieldset', {}, [h('legend', {}, ['次の進み先']), undecided, inline, rows, add, error]);
  }

  const destinations = () => [...state.form.steps.map((step) => step.id), END_ID];

  /** 1つの進み先。条件の欄は、進み先が2つ以上あるか、条件がすでに書かれているときだけ表示する。 */
  function connectorRow(index) {
    const label = h('input', { type: 'text', className: 'condition', placeholder: '条件を入力', ariaLabel: '条件' });
    const to = h('select', { ariaLabel: '進み先' });
    const error = h('p', { className: 'error', role: 'alert' });
    let busy = false;
    const read = () => currentStep().connectors[index] ?? { label: '', to: '' };

    const sync = () => {
      const value = read();
      const current = to.value;
      const ids = destinations();
      if (!ids.includes(value.to)) ids.unshift(value.to);
      const keep = busy || error.textContent;
      if (!isEditing(to)) {
        to.replaceChildren(...ids.map((id) => h('option', { value: id, textContent: titleOf(id) })));
        to.value = keep && ids.includes(current) ? current : value.to;
      }
      to.title = titleOf(to.value);
      if (!keep && !isEditing(label)) label.value = value.label;
      label.title = label.value;
      const { connectors, inlineConnectors } = currentStep();
      label.hidden = connectors.length + inlineConnectors.length < 2 && !value.label && !label.value;
    };
    const commit = () => {
      const value = { label: label.value.trim(), to: to.value };
      const before = read();
      if (value.label === before.label && value.to === before.to) return setError('');
      busy = true;
      send({ field: 'connector', id: stepId(), index, ...value }, (reason) => {
        busy = false;
        setError(reason);
        if (!reason) sync();
      });
    };
    const setError = (reason) => {
      error.textContent = reason ?? '';
    };
    label.addEventListener('change', commit);
    label.addEventListener('blur', sync);
    to.addEventListener('change', commit);
    to.addEventListener('blur', sync);

    const discard = button('×', () => post({ type: 'removeConnector', id: stepId(), index }));
    discard.className = 'discard';
    discard.title = 'この進み先を削除';
    discard.ariaLabel = discard.title;
    const element = h('div', { className: 'connector' }, [
      h('div', { className: 'route' }, [
        label,
        h('div', { className: 'destination' }, [h('span', { ariaHidden: 'true' }, ['→']), to]),
      ]),
      discard,
      error,
    ]);
    return { element, sync };
  }

  let fieldCount = 0;

  /**
   * 1つの入力欄。1行の欄は確定したとき、複数行の欄は入力が止まるたびに反映する。
   * 反映できない値は、欄に残したまま理由を表示する。
   */
  function field({ label, hint, multiline = false, read, edit }) {
    const id = `field-${++fieldCount}`;
    const input = h(multiline ? 'textarea' : 'input', { id, spellcheck: false });
    const error = h('p', { className: 'error', role: 'alert', id: `${id}-error` });
    input.setAttribute('aria-describedby', `${id}-hint ${id}-error`);
    let sent;
    let timer;
    let inFlight = 0;

    const sync = () => {
      if (isEditing(input) || timer || inFlight || error.textContent) return;
      sent = read();
      if (input.value !== sent) input.value = sent;
      resize();
    };
    const commit = () => {
      clearTimeout(timer);
      timer = undefined;
      if (input.value === sent) return;
      sent = input.value;
      inFlight++;
      send(edit(input.value), (reason) => {
        inFlight--;
        error.textContent = reason ?? '';
        input.setAttribute('aria-invalid', String(Boolean(reason)));
        if (!reason) sync();
      });
    };
    const resize = () => {
      if (!multiline) return;
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight + 2}px`;
    };

    if (multiline) {
      input.addEventListener('input', (event) => {
        resize();
        clearTimeout(timer);
        // 日本語の変換が確定するまでは反映しない。
        timer = event.isComposing ? undefined : setTimeout(commit, INPUT_DELAY_MS);
      });
      input.addEventListener('compositionend', () => {
        clearTimeout(timer);
        timer = setTimeout(commit, INPUT_DELAY_MS);
      });
    }
    input.addEventListener('change', commit);
    input.addEventListener('blur', () => {
      commit();
      sync();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      clearTimeout(timer);
      timer = undefined;
      error.textContent = '';
      input.setAttribute('aria-invalid', 'false');
      sent = read();
      input.value = sent;
      resize();
    });

    syncers.push(sync);
    return h('div', { className: 'field' }, [
      h('label', { htmlFor: id }, [label]),
      input,
      error,
      ...(hint ? [h('p', { className: 'hint', id: `${id}-hint` }, [hint])] : []),
    ]);
  }

  function links(...extra) {
    return h('div', { className: 'links' }, [
      button('Markdownを表示', () => post({ type: 'openMarkdown' })),
      ...extra,
    ]);
  }

  // ---- 共通 ----

  function send(edit, done) {
    const seq = ++sequence;
    pending.set(seq, done);
    post({ type: 'edit', seq, edit });
  }

  /** エディタ側を操作している間は、フォーカスが残っていても入力中とみなさない。 */
  function isEditing(element) {
    return document.hasFocus() && document.activeElement === element;
  }

  function button(label, onClick) {
    const element = h('button', { textContent: label });
    element.addEventListener('click', onClick);
    return element;
  }

  function h(tag, { dataset, role, ...properties } = {}, children = []) {
    const element = Object.assign(document.createElement(tag), { ...(tag === 'button' && { type: 'button' }), ...properties });
    if (role) element.setAttribute('role', role);
    Object.assign(element.dataset, dataset);
    element.append(...children);
    return element;
  }

  post({ type: 'ready' });
})();
