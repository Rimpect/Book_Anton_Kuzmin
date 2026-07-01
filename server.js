const path = require('path');
const fs = require('fs');
const fs_promises = fs.promises;
const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;

// Корень репозитория (на уровень выше папки app)
const ROOT = path.join(__dirname, '..');

// Где лежат данные каждого раздела (перенесены внутрь app/data)
const DATA_DIRS = {
  problems: path.join(__dirname, 'data', 'problems'),
  answers: path.join(__dirname, 'data', 'answers'),
  drills: path.join(__dirname, 'data', 'drills'),
};

const CODE_DIR = path.join(ROOT, 'code');

const MIME = {
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  json: 'application/json',
  txt: 'text/plain',
};

// ---------- вспомогательное ----------

function dataDirFor(section) {
  return DATA_DIRS[section] || null;
}

// Защита от выхода за пределы базовой папки (path traversal)
function safeJoin(base, ...parts) {
  const target = path.resolve(base, ...parts);
  const rel = path.relative(base, target);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  return target;
}

// Сортировка глав вида "2.3", "2.10" по числовым частям (для drills)
function sortFolders(folders) {
  const grouped = {};
  folders.forEach((folder) => {
    const [lead] = folder.name.split('.');
    (grouped[lead] = grouped[lead] || []).push(folder);
  });

  const result = [];
  Object.keys(grouped)
    .sort((a, b) => Number(a) - Number(b))
    .forEach((lead) => {
      grouped[lead]
        .sort((a, b) => Number(a.name.split('.')[1]) - Number(b.name.split('.')[1]))
        .forEach((folder) => result.push(folder));
    });
  return result;
}

// Список глав + количество упражнений в каждой (для drills)
function readDrillsTree(dir) {
  const items = fs.readdirSync(dir);
  const result = [];
  for (const item of items) {
    const full = path.join(dir, item);
    if (fs.statSync(full).isDirectory()) {
      const jsonFiles = fs.readdirSync(full).filter((f) => f.endsWith('.json'));
      result.push({
        name: item,
        children: jsonFiles.map((_, i) => String(i + 1)),
      });
    }
  }
  return sortFolders(result);
}

// ---------- API: список разделов ----------

// Оглавление problems / answers (массив {chapter, title})
app.get('/api/:section/index', (req, res) => {
  const { section } = req.params;
  const dir = dataDirFor(section);
  if (!dir) return res.status(404).json({ error: 'Неизвестный раздел' });

  try {
    if (section === 'drills') {
      return res.json(readDrillsTree(dir));
    }
    const data = fs.readFileSync(path.join(dir, 'index.json'), 'utf8');
    return res.json(JSON.parse(data));
  } catch (err) {
    return res.status(500).json({ error: 'Не удалось прочитать оглавление' });
  }
});

// Детали practical/answer: /api/problems/item/2.3
app.get('/api/:section/item/:chapterId', async (req, res) => {
  const { section, chapterId } = req.params;
  const dir = dataDirFor(section);
  if (!dir) return res.status(404).json({ error: 'Неизвестный раздел' });

  const filePath = safeJoin(dir, chapterId, '1.json');
  if (!filePath) return res.status(400).json({ error: 'Некорректный путь' });

  try {
    const data = await fs_promises.readFile(filePath, 'utf8');
    return res.json(JSON.parse(data));
  } catch (err) {
    return res.status(404).json({ error: 'Файл не найден' });
  }
});

// Детали упражнения: /api/drills/item/2.5/3
app.get('/api/drills/item/:chapterId/:drillId', async (req, res) => {
  const { chapterId, drillId } = req.params;
  const filePath = safeJoin(DATA_DIRS.drills, chapterId, `${drillId}.json`);
  if (!filePath) return res.status(400).json({ error: 'Некорректный путь' });

  try {
    const data = await fs_promises.readFile(filePath, 'utf8');
    return res.json(JSON.parse(data));
  } catch (err) {
    return res.status(404).json({ error: 'Файл не найден' });
  }
});

// ---------- API: вложенные ресурсы (json / images / download) ----------
// Все запрашивают ?filename=&folder=&chapter= внутри data-папки раздела

app.get('/api/:section/json', (req, res) => {
  const { section } = req.params;
  const { filename, folder, chapter } = req.query;
  const dir = dataDirFor(section);
  if (!dir) return res.status(404).json({ error: 'Неизвестный раздел' });
  if (!filename || !folder) return res.status(400).json({ error: "'filename' и 'folder' обязательны" });

  const filePath = safeJoin(dir, String(chapter), String(folder), String(filename));
  if (!filePath) return res.status(400).json({ error: 'Некорректный путь' });

  try {
    const data = fs.readFileSync(filePath, 'utf8');
    return res.json(JSON.parse(data));
  } catch (err) {
    return res.status(404).json({ error: 'Файл не найден или не JSON' });
  }
});

app.get('/api/:section/images/:format', (req, res) => {
  const { section, format } = req.params;
  const { filename, folder, chapter } = req.query;
  const dir = dataDirFor(section);
  if (!dir) return res.status(404).send('Неизвестный раздел');
  if (!filename || !folder) return res.status(400).send("'filename' и 'folder' обязательны");
  if (!String(filename).endsWith(`.${format}`)) return res.status(400).send('Неверный формат файла');

  const imgPath = safeJoin(dir, String(chapter), String(folder), String(filename));
  if (!imgPath) return res.status(400).send('Некорректный путь');

  fs.readFile(imgPath, (err, data) => {
    if (err) return res.status(404).send('Файл не найден');
    res.type(MIME[format] || 'application/octet-stream');
    res.send(data);
  });
});

app.get('/api/:section/download', (req, res) => {
  const { section } = req.params;
  const { filename, folder, chapter } = req.query;
  const dir = dataDirFor(section);
  if (!dir) return res.status(404).json({ error: 'Неизвестный раздел' });
  if (!filename || !folder) return res.status(400).json({ error: "'filename' и 'folder' обязательны" });

  const fullPath = safeJoin(dir, String(chapter), String(folder), String(filename));
  if (!fullPath) return res.status(400).json({ error: 'Некорректный путь' });

  fs.access(fullPath, fs.constants.R_OK, (err) => {
    if (err) return res.status(404).json({ error: 'Файл не найден' });
    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename=${filename}`,
    });
    fs.createReadStream(fullPath).pipe(res);
  });
});

// ---------- API: код из книги ----------

// Рекурсивное дерево файлов в code/
function readCodeTree(dir, relBase = '') {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const nodes = [];
  for (const entry of entries) {
    if (entry.name === '.git') continue;
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      nodes.push({ type: 'dir', name: entry.name, path: rel, children: readCodeTree(path.join(dir, entry.name), rel) });
    } else {
      nodes.push({ type: 'file', name: entry.name, path: rel });
    }
  }
  // папки сверху, потом файлы; внутри — по имени
  nodes.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name, 'ru', { numeric: true });
  });
  return nodes;
}

app.get('/api/code/tree', (req, res) => {
  try {
    return res.json(readCodeTree(CODE_DIR));
  } catch (err) {
    return res.status(500).json({ error: 'Не удалось прочитать папку code' });
  }
});

// Содержимое файла кода: текст отдаём как text/plain, картинки — как есть
app.get('/api/code/file', (req, res) => {
  const rel = req.query.path;
  if (!rel) return res.status(400).send("Параметр 'path' обязателен");

  const filePath = safeJoin(CODE_DIR, String(rel));
  if (!filePath) return res.status(400).send('Некорректный путь');

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) return res.status(404).send('Файл не найден');
    const ext = path.extname(filePath).slice(1).toLowerCase();
    if (MIME[ext] && MIME[ext].startsWith('image/')) {
      res.type(MIME[ext]);
      return fs.createReadStream(filePath).pipe(res);
    }
    res.type('text/plain; charset=utf-8');
    fs.createReadStream(filePath).pipe(res);
  });
});

// ---------- статика фронтенда ----------

// офлайн-ассеты highlight.js (подсветка кода)
app.use('/vendor/hljs', express.static(path.join(__dirname, 'node_modules', '@highlightjs', 'cdn-assets')));

app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, () => {
  console.log(`\n  📚 Хаб книги запущен: http://localhost:${PORT}\n`);
});
