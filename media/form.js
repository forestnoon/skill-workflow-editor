(() => {
  /** 拡張機能から届いた翻訳。英語で使うときは空になる。 */
  const translations = JSON.parse(document.body.dataset.l10n);
  const t = (message, ...args) => (translations[message] ?? message).replace(/\{(\d+)\}/g, (_, index) => args[index]);

  const INPUT_DELAY_MS = 300;
  const END_ID = 'end';
  const SECTIONS = {
    overview: { label: t('Prerequisites'), hint: t('What must be in place before starting. Write one per line, starting with "- ".') },
    notes: { label: t('Notes'), hint: t('Notes about the whole skill. Put notes about a single step in the content of that step.') },
    examples: { label: t('Examples'), hint: t('Sample inputs and expected results.') },
    references: { label: t('References'), hint: t('Files used by more than one step.') },
  };

  /** frontmatterの、Agent Skillsの仕様にある任意の項目。 */
  const FIELDS = {
    license: { label: t('License'), hint: t('The license name, or a pointer to a bundled file. Examples: MIT, Complete terms in LICENSE.txt') },
    compatibility: { label: t('Compatibility'), hint: t('Tools, network access, and so on that the skill needs. Up to 500 characters. Example: Requires git and docker') },
    metadata: { label: t('Metadata'), hint: t('Write one "author: name" pair per line. Put numbers in quotes, as in version: "1.0".') },
    'allowed-tools': { label: t('Pre-approved tools (allowed-tools)'), hint: t('Separate with spaces. Example: Read Grep') },
  };
  const OTHER_FIELD_HINT = t('This field is not part of the Agent Skills specification. Some places, such as uploads to claude.ai, may reject it.');
  const fieldLabel = (key) => FIELDS[key]?.label ?? key;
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
      item({ kind: 'basic' }, t('Basics')),
      section('overview'),
      h('div', { className: 'group' }, [
        h('span', {}, [t('Steps')]),
        h('button', {
          className: 'add',
          title: t('Add a step (connect it with "Next steps")'),
          ariaLabel: t('Add a step'),
          textContent: '+',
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
      textContent: missing ? `+ ${label}` : label,
      title: missing ? t('Add {0}', label) : label,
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
      h('h2', {}, [t('Basics')]),
      field({
        label: t('Skill name'),
        hint: t('Lowercase letters, numbers, and hyphens. Must match the folder name.'),
        read: () => state.form.name,
        edit: (value) => ({ field: 'name', value }),
      }),
      field({
        label: t('Description'),
        hint: t('What the skill does and when to use it. The AI decides whether to use the skill from this text.'),
        multiline: true,
        read: () => state.form.description,
        edit: (value) => ({ field: 'description', value }),
      }),
      buildFields(),
      field({
        label: t('Diagram title'),
        read: () => state.form.title,
        edit: (value) => ({ field: 'title', value }),
      }),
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
    discard.title = t('Delete "{0}"', key);
    discard.ariaLabel = discard.title;
    row.classList.add('removable');
    row.append(discard);
    return row;
  }

  /** 項目を選ぶと入力欄を開き、「追加」を押したときに書き込む。 */
  function buildNewField() {
    const OTHER = '#other';
    const picker = h('select', { className: 'picker', ariaLabel: t('Add a field') });
    const title = h('label', { htmlFor: 'new-field-value' });
    const key = h('input', { type: 'text', placeholder: t('Field name (example: model)'), ariaLabel: t('Field name'), spellcheck: false });
    const value = h('textarea', { id: 'new-field-value', className: 'compact', rows: 1, spellcheck: false });
    const hint = h('p', { className: 'hint', id: 'new-field-hint' });
    const error = h('p', { className: 'error', role: 'alert', id: 'new-field-error' });
    value.setAttribute('aria-describedby', 'new-field-hint new-field-error');
    const close = () => {
      draft.hidden = true;
      picker.hidden = false;
      key.value = value.value = error.textContent = '';
    };
    const add = button(t('Add'), () => {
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
      h('div', { className: 'actions' }, [add, button(t('Cancel'), close)]),
    ]);

    value.addEventListener('input', () => fitHeight(value));
    guardPicker(picker);
    picker.addEventListener('change', () => {
      const known = picker.value !== OTHER;
      key.value = known ? picker.value : '';
      key.hidden = known;
      title.textContent = known ? fieldLabel(picker.value) : t('Other field');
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
        h('option', { value: '', textContent: t('+ Add a field') }),
        ...Object.keys(FIELDS)
          .filter((name) => !used.includes(name))
          .map((name) => h('option', { value: name, textContent: fieldLabel(name) })),
        h('option', { value: OTHER, textContent: t('Other field') }),
      );
    });
    return h('div', { className: 'new-field' }, [picker, draft]);
  }

  function buildSection(name) {
    const { label, hint } = SECTIONS[name];
    const parts = [
      h('h2', {}, [label]),
      field({
        label: t('Content'),
        hint: t('{0} Leave it empty to remove the whole section.', hint),
        multiline: true,
        read: () => state.form.sections.find((section) => section.name === name).content,
        edit: (value) => ({ field: 'section', name, value }),
      }),
    ];
    if (name === 'references') parts.push(button(t('+ Add a file'), () => post({ type: 'addReference' })));
    return parts;
  }

  /** 名前の変更でidが変わるため、送るときに毎回最新の値を使う。 */
  const stepId = () => state.selection.id;
  const currentStep = () => state.form.steps.find((step) => step.id === stepId());
  const titleOf = (id) =>
    id === END_ID ? t('End') : (state.form.steps.find((step) => step.id === id)?.title ?? t('Missing step (#{0})', id));

  function buildStep() {
    const references = h('ul', { className: 'plain' });
    syncers.push(() => {
      references.replaceChildren(
        ...currentStep().references.map(({ label, path }) => {
          // 文言がパスのままなら、ファイル名だけを見せる。パスはツールチップで分かる。
          const open = button(label === path ? path.split('/').filter(Boolean).at(-1) : label, () => post({ type: 'openFile', path }));
          open.className = 'link';
          open.title = t('Open {0}', path);
          return h('li', {}, [open]);
        }),
      );
    });

    const remove = button(t('Delete this step'), () => post({ type: 'removeStep', id: stepId() }));
    remove.className = 'danger';
    return [
      h('h2', {}, [t('Step')]),
      field({
        label: t('Step name'),
        hint: t('A name that says what to do, such as "Check the request".'),
        read: () => currentStep().title,
        edit: (value) => ({ field: 'stepTitle', id: stepId(), value }),
      }),
      field({
        label: t('Content'),
        hint: t('Instructions for the AI. You can use Markdown.'),
        multiline: true,
        read: () => currentStep().content,
        edit: (value) => ({ field: 'stepContent', id: stepId(), value }),
      }),
      buildAsks(),
      h('fieldset', {}, [
        h('legend', {}, [t('References')]),
        references,
        button(t('+ Add a file'), () => post({ type: 'addReference', step: stepId() })),
      ]),
      buildConnectors(),
      h('div', { className: 'footer' }, [remove]),
    ];
  }

  /** ユーザーに確認すること。1行に1つずつ書く。 */
  function buildAsks() {
    const element = field({
      label: t('Ask the user'),
      hint: t('What to confirm with the user before going on, such as an unclear amount or an approval. One per line.'),
      multiline: true,
      compact: true,
      read: () => currentStep().asks,
      edit: (value) => ({ field: 'asks', id: stepId(), value }),
    });
    const inline = h('p', { className: 'hint' });
    syncers.push(() => {
      const { inlineAsks } = currentStep();
      inline.hidden = !inlineAsks.length;
      inline.textContent = t('Also written in the content: {0} (edit it under "Content")', inlineAsks.join(' / '));
    });
    element.append(inline);
    return element;
  }

  function buildConnectors() {
    const undecided = h('p', { className: 'notice' }, [t('Not decided yet. If the flow ends here, choose "End".')]);
    const inline = h('p', { className: 'hint' });
    const rows = h('div', { className: 'connectors' });
    const add = h('select', { className: 'picker', ariaLabel: t('Add a next step') });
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
      inline.textContent = t(
        'Links in the content: {0} (edit them under "Content")',
        inlineConnectors.map(({ label, to }) => `${label || t('No condition')} → ${titleOf(to)}`).join(' / '),
      );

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
        h('option', { value: '', textContent: t('+ Add a next step') }),
        ...destinations().map((id) => h('option', { value: id, textContent: titleOf(id) })),
      );
    add.addEventListener('blur', fillChoices);

    return h('fieldset', {}, [h('legend', {}, [t('Next steps')]), undecided, inline, rows, add, error]);
  }

  const destinations = () => [...state.form.steps.map((step) => step.id), END_ID];

  /** 1つの進み先。条件の欄は、進み先が2つ以上あるか、条件がすでに書かれているときだけ表示する。 */
  function connectorRow(index) {
    const label = h('input', { type: 'text', className: 'condition', placeholder: t('Enter a condition'), ariaLabel: t('Condition') });
    const to = h('select', { ariaLabel: t('Next step') });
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
    discard.title = t('Delete this next step');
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
   * 1つの入力欄。multilineの欄は入力が止まるたびに、ほかの欄は確定したときに反映する。compactの欄は、中身に合わせて低くする。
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
