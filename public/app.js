'use strict';

const tabsEl = document.getElementById('tabs');
const sidebarEl = document.getElementById('sidebar');
const contentEl = document.getElementById('content');

let currentSection = null;

// ---------- утилиты ----------

const el = (tag, props = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null) continue;
    node.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return node;
};

const clear = (node) => { node.replaceChildren(); };

async function getJSON(url) {
  const r = await fetch(url);
  const data = await r.json();
  if (data && data.error) throw new Error(data.error);
  return data;
}

function showLoading(target) { clear(target); target.append(el('div', { class: 'loading' }, 'Загрузка…')); }
function showError(target, msg) { clear(target); target.append(el('div', { class: 'error' }, 'Ошибка: ' + msg)); }

// ---------- подсветка синтаксиса ----------

const EXT_LANG = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', json: 'json', html: 'xml', htm: 'xml', xml: 'xml',
  css: 'css', md: 'markdown', sh: 'bash', bat: 'dos', yml: 'yaml', yaml: 'yaml',
};

// <pre><code> с подсветкой. lang не обязателен — иначе автоопределение.
function codeBlock(text, lang) {
  const code = el('code', {}, text);
  if (window.hljs) {
    try {
      const html = lang && hljs.getLanguage(lang)
        ? hljs.highlight(text, { language: lang }).value
        : hljs.highlightAuto(text).value;
      code.innerHTML = html;
      code.classList.add('hljs');
    } catch (e) { /* оставляем как обычный текст */ }
  }
  return el('pre', {}, code);
}

// ---------- состояние «выполнено» (localStorage) ----------

const DONE_KEY = 'doneState';
let doneState = {};
try { doneState = JSON.parse(localStorage.getItem(DONE_KEY)) || {}; } catch (e) { doneState = {}; }

const isDone = (section, id) => !!(doneState[section] && doneState[section][id]);

function setDone(section, id, value) {
  doneState[section] = doneState[section] || {};
  if (value) doneState[section][id] = true;
  else delete doneState[section][id];
  localStorage.setItem(DONE_KEY, JSON.stringify(doneState));
  // отразить в левой панели
  const node = sidebarEl.querySelector(`[data-done-id="${CSS.escape(id)}"]`);
  if (node) node.classList.toggle('done', value);
}

// Чекбокс «Выполнено» для шапки контента
function doneToggle(section, id) {
  const cb = el('input', { type: 'checkbox' });
  cb.checked = isDone(section, id);
  cb.addEventListener('change', () => setDone(section, id, cb.checked));
  return el('label', { class: 'done-toggle' }, cb, el('span', {}, 'Выполнено'));
}

// ---------- рендер вложенных элементов (AdvancedItem) ----------

function renderAdvanced(section, item) {
  if (!item || typeof item !== 'object') return el('p', {}, String(item ?? ''));
  const { type } = item;

  switch (type) {
    case 'text':
      return el('p', {}, item.text || item.title || '');

    case 'code':
      return el('div', { class: 'card' },
        item.title ? el('h4', {}, item.title) : null,
        codeBlock(item.code || '', item.lang || item.language));

    case 'enumeration':
      return el('div', { class: 'card' },
        item.title ? el('h4', {}, item.title) : null,
        el('ol', {}, (item.items || []).map((i) => el('li', {}, i))));

    case 'array':
      return el('div', { class: 'card' },
        item.title ? el('h4', {}, item.title) : null,
        el('ol', {}, (item.array || []).map((sub) =>
          typeof sub === 'object' ? el('li', {}, renderAdvanced(section, sub)) : el('li', {}, sub))));

    case 'image': {
      const format = item.format || 'svg';
      const src = `/api/${section}/images/${format}?filename=${item.name}.${format}&folder=${item.folder}&chapter=${item.chapter}`;
      return el('figure', {},
        item.title ? el('figcaption', {}, item.title) : null,
        el('img', { src, alt: item.title || '', title: item.title || '' }));
    }

    case 'link': {
      const href = `/api/${section}/download?filename=${item.name}.zip&chapter=${item.chapter}&folder=${item.folder}`;
      return el('a', { class: 'dl', href, download: `${item.name}.zip` }, '⬇ ' + (item.title || 'Скачать'));
    }

    case 'json':
      return renderJson(section, item);

    default:
      return el('div');
  }
}

function renderJson(section, item) {
  const box = el('div', { class: 'card' },
    item.title ? el('h4', {}, item.title) : null,
    el('div', { class: 'loading' }, 'Загрузка JSON…'));
  const url = `/api/${section}/json?folder=${item.folder}&chapter=${item.chapter}&filename=${item.name}.json`;
  getJSON(url)
    .then((data) => {
      clear(box);
      if (item.title) box.append(el('h4', {}, item.title));
      box.append(el('pre', {}, JSON.stringify(data, null, 2)));
    })
    .catch((e) => { clear(box); box.append(el('div', { class: 'error' }, e.message)); });
  return box;
}

// массив «инструкций»: строки или объекты
function renderBlocks(section, arr) {
  return (arr || []).map((it) =>
    typeof it === 'object' ? renderAdvanced(section, it) : el('p', {}, it));
}

// ---------- разделы: problems / answers / drills ----------

const bookFooter = () => el('footer', { class: 'crumbs', style: 'margin-top:40px' },
  'Книга «Разработка фронтенд-приложений» · «Питер» · ISBN 978-5-4461-4272-9');

async function loadProblemsAnswers(section, label) {
  showLoading(sidebarEl);
  try {
    const list = await getJSON(`/api/${section}/index`);
    clear(sidebarEl);
    const group = el('div', { class: 'chapter-group' },
      el('div', { class: 'chapter-group__title' }, label));
    list.forEach((entry) => {
      const id = String(entry.chapter);
      const check = el('span', {
        class: 'check',
        title: 'Отметить выполненным',
        onclick: (e) => { e.stopPropagation(); setDone(section, id, !isDone(section, id)); },
      });
      const btn = el('button', {
        class: 'nav-item' + (isDone(section, id) ? ' done' : ''),
        'data-done-id': id,
        onclick: () => {
          sidebarEl.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          openProblemAnswer(section, entry.chapter);
        },
      }, check, el('span', { class: 'nav-item__label' }, entry.title), ' ', el('small', {}, `(${entry.chapter})`));
      group.append(btn);
    });
    sidebarEl.append(group);
  } catch (e) {
    showError(sidebarEl, e.message);
  }
}

async function openProblemAnswer(section, chapter) {
  showLoading(contentEl);
  try {
    const d = await getJSON(`/api/${section}/item/${chapter}`);
    clear(contentEl);
    contentEl.append(el('div', { class: 'content-head' },
      el('div', { class: 'crumbs' }, d.chapter || ''),
      doneToggle(section, String(chapter))));
    contentEl.append(el('h1', {}, d.heading || ''));
    if (d.input_data) {
      contentEl.append(el('h4', {}, 'Краткое описание'));
      contentEl.append(el('p', {}, d.input_data));
    }
    if (Array.isArray(d.objectives)) {
      contentEl.append(el('h4', {}, 'Цели'));
      contentEl.append(el('ol', {}, d.objectives.map((g) => el('li', {}, g))));
    }

    if (section === 'problems') {
      contentEl.append(el('h2', {}, 'Практическое задание'));
      contentEl.append(...renderBlocks(section, d.problem));
      if (d.expected_result) {
        contentEl.append(el('h4', {}, 'Ожидаемый результат'));
        contentEl.append(el('p', {}, d.expected_result));
      }
    } else {
      contentEl.append(el('h2', {}, 'Решение'));
      contentEl.append(...renderBlocks(section, d.answer));
    }

    if (Array.isArray(d.additional_materials) && d.additional_materials.length) {
      contentEl.append(el('h3', {}, 'Дополнительные материалы'));
      contentEl.append(...renderBlocks(section, d.additional_materials));
    }
    contentEl.append(bookFooter());
    contentEl.scrollTop = 0;
  } catch (e) {
    showError(contentEl, e.message);
  }
}

async function loadDrills() {
  showLoading(sidebarEl);
  try {
    const tree = await getJSON('/api/drills/index');
    clear(sidebarEl);
    tree.forEach((chap) => {
      const group = el('div', { class: 'chapter-group' },
        el('div', { class: 'chapter-group__title' }, 'Глава ' + chap.name));
      const chips = el('div', { class: 'drill-chips' });
      chap.children.forEach((child) => {
        const id = `${chap.name}/${child}`;
        const chip = el('button', {
          class: 'drill-chip' + (isDone('drills', id) ? ' done' : ''),
          'data-done-id': id,
          onclick: () => {
            sidebarEl.querySelectorAll('.drill-chip').forEach((c) => c.classList.remove('active'));
            chip.classList.add('active');
            openDrill(chap.name, child);
          },
        }, child);
        chips.append(chip);
      });
      group.append(chips);
      sidebarEl.append(group);
    });
  } catch (e) {
    showError(sidebarEl, e.message);
  }
}

async function openDrill(chapter, drill) {
  showLoading(contentEl);
  try {
    const d = await getJSON(`/api/drills/item/${chapter}/${drill}`);
    clear(contentEl);
    contentEl.append(el('div', { class: 'content-head' },
      el('div', { class: 'crumbs' }, `Глава ${chapter} · упражнение ${drill}`),
      doneToggle('drills', `${chapter}/${drill}`)));
    contentEl.append(el('h1', {}, d.title || ''));
    if (d.training_topic) contentEl.append(el('h3', {}, d.training_topic));

    if (Array.isArray(d.goals)) {
      contentEl.append(el('h4', {}, 'Цели'));
      contentEl.append(el('ol', {}, d.goals.map((g) => el('li', {}, g))));
    }
    if (Array.isArray(d.required_resources)) {
      contentEl.append(el('h3', {}, 'Требуемые ресурсы'));
      contentEl.append(...d.required_resources.map((r) => el('p', {}, r)));
    }
    if (Array.isArray(d.instructions)) {
      contentEl.append(el('h2', {}, 'Шаги упражнения'));
      contentEl.append(...renderBlocks('drills', d.instructions));
    }
    if (Array.isArray(d.additional_materials) && d.additional_materials.length) {
      contentEl.append(el('h3', {}, 'Дополнительные материалы'));
      contentEl.append(...renderBlocks('drills', d.additional_materials));
    }
    if (Array.isArray(d.reflection_questions)) {
      contentEl.append(el('h3', {}, 'Дополнительные вопросы'));
      contentEl.append(...d.reflection_questions.map((q) => el('p', {}, q)));
    }
    if (Array.isArray(d.final_conclusion)) {
      contentEl.append(el('h3', {}, 'Заключение'));
      contentEl.append(...d.final_conclusion.map((c) => el('p', {}, c)));
    }
    contentEl.append(bookFooter());
    contentEl.scrollTop = 0;
  } catch (e) {
    showError(contentEl, e.message);
  }
}

// ---------- раздел: код из книги ----------

async function loadCode() {
  showLoading(sidebarEl);
  try {
    const tree = await getJSON('/api/code/tree');
    clear(sidebarEl);
    sidebarEl.append(renderTree(tree));
    clear(contentEl);
    contentEl.append(el('div', { class: 'placeholder' },
      el('h1', {}, 'Код из книги'),
      el('p', {}, 'Иллюстрации и примеры, которые не поместились в текст. Выберите файл слева.')));
  } catch (e) {
    showError(sidebarEl, e.message);
  }
}

function renderTree(nodes) {
  const frag = document.createDocumentFragment();
  nodes.forEach((node) => {
    if (node.type === 'dir') {
      const childrenBox = el('div', { class: 'tree-children', style: 'display:none' }, renderTree(node.children));
      const caret = el('span', { class: 'caret' }, '▸');
      const toggle = el('button', {
        class: 'tree-toggle',
        onclick: () => {
          const open = childrenBox.style.display === 'none';
          childrenBox.style.display = open ? 'block' : 'none';
          caret.textContent = open ? '▾' : '▸';
        },
      }, caret, '📁 ' + node.name);
      frag.append(el('div', {}, toggle, childrenBox));
    } else {
      const btn = el('button', {
        class: 'tree-toggle tree-file',
        onclick: () => {
          sidebarEl.querySelectorAll('.tree-file').forEach((f) => f.classList.remove('active'));
          btn.classList.add('active');
          openCodeFile(node.path);
        },
      }, el('span', { class: 'caret' }, ''), '📄 ' + node.name);
      frag.append(btn);
    }
  });
  return frag;
}

const IMG_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico'];

async function openCodeFile(relPath) {
  showLoading(contentEl);
  const ext = (relPath.split('.').pop() || '').toLowerCase();
  const url = `/api/code/file?path=${encodeURIComponent(relPath)}`;
  try {
    clear(contentEl);
    contentEl.append(el('div', { class: 'code-view__path' }, 'code/' + relPath));
    if (IMG_EXT.includes(ext)) {
      contentEl.append(el('img', { src: url, style: 'max-width:100%;border-radius:8px' }));
    } else {
      const text = await (await fetch(url)).text();
      contentEl.append(codeBlock(text, EXT_LANG[ext]));
    }
    contentEl.scrollTop = 0;
  } catch (e) {
    showError(contentEl, e.message);
  }
}

// ---------- переключение вкладок ----------

function selectSection(section) {
  if (section === currentSection) return;
  currentSection = section;
  tabsEl.querySelectorAll('.tab').forEach((t) =>
    t.classList.toggle('active', t.dataset.section === section));

  clear(contentEl);
  contentEl.append(el('div', { class: 'placeholder' },
    el('p', {}, 'Выберите элемент слева.')));

  if (section === 'problems') loadProblemsAnswers('problems', 'Практические задания');
  else if (section === 'answers') loadProblemsAnswers('answers', 'Решения');
  else if (section === 'drills') loadDrills();
  else if (section === 'code') loadCode();

  localStorage.setItem('section', section);
}

tabsEl.addEventListener('click', (e) => {
  const btn = e.target.closest('.tab');
  if (btn) selectSection(btn.dataset.section);
});

selectSection(localStorage.getItem('section') || 'problems');
