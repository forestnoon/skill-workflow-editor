(() => {
  const INPUT_DELAY_MS = 300;
  const END_ID = 'end';
  const SECTIONS = {
    overview: { label: '前提条件', hint: '始める前に揃っている必要があるもの。1行に1つ、「- 」で始めて書きます。' },
    notes: { label: '注意事項', hint: 'Skill全体に関わる注意。特定のステップだけの注意は、そのステップの内容に書きます。' },
    examples: { label: '例', hint: '入力と、期待する結果の例。' },
    references: { label: '参照資料', hint: '複数のステップで使う資料の一覧。' },
  };

  /** frontmatterの、Agent Skillsの仕様にある任意の項目。 */
  const FIELDS = {
    license: { label: 'ライセンス', hint: 'ライセンスの名前か、同梱したファイルの案内。例：MIT、Complete terms in LICENSE.txt' },
    compatibility: { label: '動作環境', hint: '動かすために必要なツールやネットワークなど。500文字まで。例：Requires git and docker' },
    metadata: { label: '付加情報', hint: '1行に1つ「author: 名前」の形で書きます。数字は「version: "1.0"」のように引用符で囲みます。' },
    'allowed-tools': { label: '確認なしで使えるツール', hint: '空白で区切って並べます。例：Read Grep' },
  };
  const OTHER_FIELD_HINT = 'Agent Skillsの仕様にない項目です。claude.aiへのアップロードなど、受け付けられない場合があります。';
  const fieldLabel = (key) => (FIELDS[key] ? `${FIELDS[key].label}（${key}）` : key);
  const fieldHint = (key) => FIELDS[key]?.hint ?? OTHER_FIELD_HINT;

  const vscode = acquireVsCodeApi();
  const outline = document.getElementById('outline');
  const form = document.getElementById('form');

  let state;
  let shownKey;
  let shownSelection;
  /** 表示中のフォームを、最新の値に合わせる関数。 */
  let syncers = [];
  let sequence = 0;
  const pending = new Map();

  const post = (message) => vscode.postMessage(message);

  window.addEventListener('message', ({ data }) => {
    if (data.type === 'state') {
      // 別の項目に切り替わる前に、入力中の値を元の項目へ反映する。
      if (data.state?.key !== shownKey && form.contains(document.activeElement)) document.activeElement.blur();
      state = data.state;
      render();
    } else if (data.type === 'result') {
      pending.get(data.seq)?.(data.error);
      pending.delete(data.seq);
    }
  });

  // サイドバーの幅が変わると、折り返しの数も変わる。
  let formWidth = 0;
  new ResizeObserver(() => {
    if (form.clientWidth === formWidth) return;
    formWidth = form.clientWidth;
    form.querySelectorAll('textarea').forEach(fitHeight);
  }).observe(form);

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
      form.scrollTop = 0;
    }
    syncers.forEach((sync) => sync());
    if (typeof state.focus === 'number') showDetail(state.focus);
    if (state.focus === 'title') {
      const title = form.querySelector('input');
      title?.focus();
      title?.select();
    }
  }

  /** 内容の欄を、選んだH3が上に来る位置まで送る。 */
  function showDetail(index) {
    const detail = currentStep()?.details[index];
    const input = form.querySelector('textarea');
    if (!detail || !input) return;
    // 欄の中での高さは直接調べられないため、見出しの前までの文章だけを入れて測る。
    const { value } = input;
    input.value = value.slice(0, detail.offset) + '#';
    fitHeight(input);
    const line = parseFloat(getComputedStyle(input).lineHeight) || 18;
    const height = input.offsetHeight - line;
    input.value = value;
    fitHeight(input);
    input.focus({ preventScroll: true });
    input.setSelectionRange(detail.offset, detail.offset);
    form.scrollTop += input.getBoundingClientRect().top - form.getBoundingClientRect().top + height - line;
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
          h('li', {}, [
            item({ kind: 'step', id: step.id }, `${index + 1}. ${step.title}`),
            ...(step.details.length ? [h('ul', {}, step.details.map((detail, order) => h('li', {}, [detailItem(step.id, detail.title, order)])))] : []),
          ]),
        ),
      ),
      section('notes'),
      section('examples'),
      section('references'),
    );
    if (focused) outline.querySelector(`[data-focus="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    const key = JSON.stringify(state.selection);
    if (key !== shownSelection) outline.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
    shownSelection = key;
  }

  /** H3はステップの一部のため、選ぶとステップを開き、内容のその場所へ移る。 */
  function detailItem(id, title, order) {
    const button = h('button', { className: 'item detail', textContent: title, title, dataset: { focus: `${id}#${order}` } });
    button.addEventListener('click', () => post({ type: 'select', selection: { kind: 'step', id }, detail: order }));
    return button;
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
      buildFields(),
      field({
        label: '図のタイトル',
        read: () => state.form.title,
        edit: (value) => ({ field: 'title', value }),
      }),
      links(),
    ];
  }

  /** 名前と説明のほかの、frontmatterの項目。 */
  function buildFields() {
    const rows = h('div');
    let rowSyncers = [];
    let shown;
    syncers.push(() => {
      const keys = state.form.fields.map(({ key }) => key);
      if (shown !== keys.join('\n')) {
        shown = keys.join('\n');
        rowSyncers = [];
        rows.replaceChildren(...keys.map((key) => fieldRow(key, (sync) => rowSyncers.push(sync))));
      }
      rowSyncers.forEach((sync) => sync());
    });
    return h('div', {}, [rows, buildNewField()]);
  }

  function fieldRow(key, register) {
    const row = field({
      label: fieldLabel(key),
      hint: fieldHint(key),
      compact: true,
      read: () => state.form.fields.find((candidate) => candidate.key === key)?.value ?? '',
      edit: (value) => ({ field: 'field', key, value }),
      register,
    });
    const discard = button('×', () => send({ field: 'field', key, value: '' }, () => {}));
    discard.className = 'discard';
    discard.title = `「${key}」を削除`;
    discard.ariaLabel = discard.title;
    row.classList.add('removable');
    row.append(discard);
    return row;
  }

  /** 項目を選ぶと入力欄を開き、「追加」を押したときに書き込む。 */
  function buildNewField() {
    const OTHER = '#other';
    const picker = h('select', { className: 'picker', ariaLabel: '項目を追加' });
    const title = h('label', { htmlFor: 'new-field-value' });
    const key = h('input', { type: 'text', placeholder: '項目名（例：model）', ariaLabel: '項目名', spellcheck: false });
    const value = h('textarea', { id: 'new-field-value', className: 'compact', rows: 1, spellcheck: false });
    const hint = h('p', { className: 'hint', id: 'new-field-hint' });
    const error = h('p', { className: 'error', role: 'alert', id: 'new-field-error' });
    value.setAttribute('aria-describedby', 'new-field-hint new-field-error');
    const close = () => {
      draft.hidden = true;
      picker.hidden = false;
      key.value = value.value = error.textContent = '';
    };
    const add = button('追加', () => {
      add.disabled = true;
      send({ field: 'newField', key: key.value, value: value.value }, (reason) => {
        add.disabled = false;
        if (!reason) return close();
        error.textContent = reason;
      });
    });
    add.className = 'primary';
    const draft = h('div', { className: 'field draft', hidden: true }, [
      title,
      key,
      value,
      error,
      hint,
      h('div', { className: 'actions' }, [add, button('やめる', close)]),
    ]);

    value.addEventListener('input', () => fitHeight(value));
    guardPicker(picker);
    picker.addEventListener('change', () => {
      const known = picker.value !== OTHER;
      key.value = known ? picker.value : '';
      key.hidden = known;
      title.textContent = known ? fieldLabel(picker.value) : 'ほかの項目';
      hint.textContent = fieldHint(picker.value);
      picker.value = '';
      picker.hidden = true;
      draft.hidden = false;
      fitHeight(value);
      (known ? value : key).focus();
    });
    syncers.push(() => {
      if (isEditing(picker)) return;
      const used = state.form.fields.map((candidate) => candidate.key);
      picker.replaceChildren(
        h('option', { value: '', textContent: '＋ 項目を追加' }),
        ...Object.keys(FIELDS)
          .filter((name) => !used.includes(name))
          .map((name) => h('option', { value: name, textContent: fieldLabel(name) })),
        h('option', { value: OTHER, textContent: 'ほかの項目…' }),
      );
    });
    return h('div', { className: 'new-field' }, [picker, draft]);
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

    guardPicker(add);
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
   * 1つの入力欄。1行の欄とcompactの欄は確定したとき、multilineの欄は入力が止まるたびに反映する。
   * 反映できない値は、欄に残したまま理由を表示する。
   */
  function field({ label, hint, multiline = false, compact = false, read, edit, register = (sync) => syncers.push(sync) }) {
    const id = `field-${++fieldCount}`;
    const input = h(multiline || compact ? 'textarea' : 'input', { id, spellcheck: false, ...(compact && { className: 'compact', rows: 1 }) });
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
      if (multiline || compact) fitHeight(input);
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
    if (compact) input.addEventListener('input', resize);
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

    register(sync);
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

  /** 選択欄が閉じたまま、矢印や文字のキーで選ばれるのを防ぐ。 */
  function guardPicker(picker) {
    picker.addEventListener('keydown', (event) => {
      if (!event.altKey && (/^Arrow|^Page|^Home$|^End$/.test(event.key) || /^\S$/.test(event.key))) event.preventDefault();
    });
  }

  function fitHeight(input) {
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight + 2}px`;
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
