(function () {
  'use strict';

  var DRAFT_KEY = 'portfolio_draft_v1';
  var GH_SETTINGS_KEY = 'portfolio_github_settings_v1';
  var GH_TOKEN_KEY = 'portfolio_github_token';
  var ORIGINAL_DATA = window.PORTFOLIO_DATA || { profile: {}, projects: [] };

  var data = loadInitialData();
  var pendingImages = new Map();
  var selectedIndex = 0;

  function storageGet(key, session) {
    try {
      return (session ? window.sessionStorage : window.localStorage).getItem(key);
    } catch (err) {
      return null;
    }
  }

  function storageSet(key, value, session) {
    try {
      (session ? window.sessionStorage : window.localStorage).setItem(key, value);
      return true;
    } catch (err) {
      return false;
    }
  }

  function storageRemove(key, session) {
    try {
      (session ? window.sessionStorage : window.localStorage).removeItem(key);
    } catch (err) {
      /* хранилище недоступно */
    }
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function loadInitialData() {
    var raw = storageGet(DRAFT_KEY);
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.profile && Array.isArray(parsed.projects)) {
          return parsed;
        }
      } catch (err) {
        /* повреждённый черновик игнорируем */
      }
    }
    var base = clone(ORIGINAL_DATA);
    if (!base.profile) base.profile = {};
    if (!Array.isArray(base.projects)) base.projects = [];
    return base;
  }

  function h(tag, props) {
    var node = document.createElement(tag);
    var p = props || {};
    Object.keys(p).forEach(function (key) {
      var value = p[key];
      if (value === null || value === undefined || value === false) return;
      if (key === 'class') {
        node.className = value;
      } else if (key === 'text') {
        node.textContent = value;
      } else if (key === 'dataset') {
        Object.keys(value).forEach(function (d) {
          node.dataset[d] = value[d];
        });
      } else if (key.indexOf('on') === 0 && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else {
        node.setAttribute(key, value === true ? '' : String(value));
      }
    });
    for (var i = 2; i < arguments.length; i += 1) {
      appendChildren(node, arguments[i]);
    }
    return node;
  }

  function appendChildren(node, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) {
      child.forEach(function (item) { appendChildren(node, item); });
      return;
    }
    if (child instanceof Node) node.appendChild(child);
    else node.appendChild(document.createTextNode(String(child)));
  }

  function setMessage(text, kind) {
    var node = document.getElementById('editorMessage');
    if (!node) return;
    node.className = 'editor-message' + (kind ? ' is-' + kind : '');
    node.textContent = text || '';
  }

  function setRepoStatus(text, kind) {
    var node = document.getElementById('repoStatus');
    if (!node) return;
    node.textContent = text || '';
    if (kind === 'ok') node.style.color = 'var(--cobalt)';
    else if (kind === 'error') node.style.color = 'var(--accent)';
    else node.style.color = '';
  }

  /* ---------- Вкладки ---------- */

  function switchTab(name) {
    var tabs = { profile: 'tabProfile', works: 'tabWorks', settings: 'tabSettings' };
    var panels = { profile: 'panelProfile', works: 'panelWorks', settings: 'panelSettings' };
    Object.keys(tabs).forEach(function (key) {
      var tab = document.getElementById(tabs[key]);
      var panel = document.getElementById(panels[key]);
      if (tab) tab.setAttribute('aria-selected', key === name ? 'true' : 'false');
      if (panel) panel.hidden = key !== name;
    });
  }

  /* ---------- Профиль ---------- */

  var PROFILE_FIELDS = [
    { key: 'name', label: 'Имя и фамилия', type: 'text', full: true },
    { key: 'role', label: 'Роль / чем занимаетесь', type: 'text', full: true },
    { key: 'eyebrow', label: 'Надпись над именем', type: 'text', hint: 'Например: Личное портфолио · 2026' },
    { key: 'location', label: 'Локация', type: 'text' },
    { key: 'status', label: 'Статус', type: 'text', hint: 'Например: Открыт к новым проектам' },
    { key: 'tools', label: 'Инструменты', type: 'text', full: true },
    { key: 'tagline', label: 'Короткое описание на главной', type: 'textarea', rows: 3, full: true },
    { key: 'about', label: 'Текст «Обо мне»', type: 'textarea', rows: 7, full: true },
    { key: 'email', label: 'Email', type: 'email', hint: 'На него ведут ссылки в разделе контактов.' },
    { key: 'telegram', label: 'Telegram — ссылка', type: 'url', hint: 'Полная ссылка, например https://t.me/username' },
    { key: 'github', label: 'GitHub — ссылка', type: 'url', hint: 'Полная ссылка, например https://github.com/username' },
    { key: 'footer', label: 'Подпись в футере', type: 'text', full: true }
  ];

  function buildProfileForm() {
    var container = document.getElementById('profileForm');
    if (!container) return;
    container.innerHTML = '';
    PROFILE_FIELDS.forEach(function (field) {
      var id = 'profile-' + field.key;
      var control;
      if (field.type === 'textarea') {
        control = h('textarea', {
          id: id,
          rows: field.rows || 4,
          maxlength: field.key === 'about' ? '4000' : '600'
        }, String(data.profile[field.key] || ''));
      } else {
        control = h('input', {
          type: field.type,
          id: id,
          value: String(data.profile[field.key] || ''),
          maxlength: field.type === 'text' ? '300' : '500'
        });
      }
      control.addEventListener('input', function () {
        data.profile[field.key] = control.value;
      });
      var wrap = h('div', { class: 'field' + (field.full ? ' field-full' : '') },
        h('label', { for: id }, field.label),
        control,
        field.hint ? h('p', { class: 'field-hint' }, field.hint) : null
      );
      container.appendChild(wrap);
    });
  }

  /* ---------- Работы: список ---------- */

  function renderWorkList() {
    var list = document.getElementById('workList');
    if (!list) return;
    list.innerHTML = '';
    if (!data.projects.length) {
      list.appendChild(h('p', { class: 'sidebar-hint' }, 'Работ пока нет. Добавьте первую.'));
      return;
    }
    if (selectedIndex < 0 || selectedIndex >= data.projects.length) selectedIndex = 0;
    data.projects.forEach(function (project, index) {
      var item = h('div', {
        class: 'work-item' + (index === selectedIndex ? ' is-active' : ''),
        dataset: { index: String(index) }
      },
        h('button', {
          type: 'button',
          class: 'work-item-main',
          'aria-pressed': index === selectedIndex ? 'true' : 'false',
          onclick: function () {
            selectedIndex = index;
            renderWorkList();
            renderWorkEditor();
          }
        },
          (project.title || 'Без названия'),
          h('small', {}, [project.category || 'Работа', project.year || ''].filter(Boolean).join(' · '))
        ),
        h('div', { class: 'work-item-actions' },
          h('button', {
            type: 'button',
            'aria-label': 'Поднять работу выше',
            title: 'Выше',
            onclick: function () { moveWork(index, -1); }
          }, '↑'),
          h('button', {
            type: 'button',
            'aria-label': 'Опустить работу ниже',
            title: 'Ниже',
            onclick: function () { moveWork(index, 1); }
          }, '↓'),
          h('button', {
            type: 'button',
            'aria-label': 'Удалить работу',
            title: 'Удалить',
            onclick: function () { deleteWork(index); }
          }, '✕')
        )
      );
      list.appendChild(item);
    });
  }

  function moveWork(index, delta) {
    var next = index + delta;
    if (next < 0 || next >= data.projects.length) return;
    var temp = data.projects[index];
    data.projects[index] = data.projects[next];
    data.projects[next] = temp;
    if (selectedIndex === index) selectedIndex = next;
    else if (selectedIndex === next) selectedIndex = index;
    renderWorkList();
  }

  function deleteWork(index) {
    var project = data.projects[index];
    var title = project && project.title ? project.title : 'Без названия';
    if (!window.confirm('Удалить работу «' + title + '»? Это действие можно отменить только до публикации.')) return;
    data.projects.splice(index, 1);
    if (selectedIndex >= data.projects.length) selectedIndex = Math.max(0, data.projects.length - 1);
    renderWorkList();
    renderWorkEditor();
    setMessage('Работа удалена из черновика. Не забудьте опубликовать изменения.', 'ok');
  }

  function addWork() {
    var id = 'work-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5);
    data.projects.push({
      id: id,
      title: 'Новая работа',
      category: 'Проект',
      year: String(new Date().getFullYear()),
      short: '',
      description: '',
      cover: 'assets/placeholder.svg',
      gallery: [],
      video: '',
      tags: [],
      featured: false
    });
    selectedIndex = data.projects.length - 1;
    renderWorkList();
    renderWorkEditor();
    var titleInput = document.getElementById('workTitle');
    if (titleInput) {
      titleInput.focus();
      titleInput.select();
    }
    setMessage('Работа добавлена. Заполните карточку и опубликуйте изменения.', 'ok');
  }

  /* ---------- Работы: форма ---------- */

  function resolveImageSrc(value) {
    if (typeof value !== 'string') return '';
    if (value.indexOf('pending:') === 0) {
      var item = pendingImages.get(value.slice(8));
      return item ? item.dataUrl : '';
    }
    return value;
  }

  function isEmbeddedImage(value) {
    return typeof value === 'string' && /^data:image\//i.test(value);
  }

  function materializeValue(value) {
    if (typeof value === 'string' && value.indexOf('pending:') === 0) {
      var item = pendingImages.get(value.slice(8));
      return item ? item.dataUrl : '';
    }
    if (Array.isArray(value)) return value.map(materializeValue);
    if (value && typeof value === 'object') {
      var out = {};
      Object.keys(value).forEach(function (key) {
        out[key] = materializeValue(value[key]);
      });
      return out;
    }
    return value;
  }

  function allCategories() {
    var cats = ['Видео', 'Фото', 'Проект'];
    data.projects.forEach(function (p) {
      if (p.category && cats.indexOf(p.category) === -1) cats.push(p.category);
    });
    return cats;
  }

  function makeField(id, label, control, options) {
    var opts = options || {};
    return h('div', { class: 'field' + (opts.full ? ' field-full' : '') },
      h('label', { for: id }, label),
      control,
      opts.hint ? h('p', { class: 'field-hint' }, opts.hint) : null
    );
  }

  function renderWorkEditor() {
    var container = document.getElementById('workEditor');
    if (!container) return;
    container.innerHTML = '';

    if (!data.projects.length) {
      container.appendChild(h('div', { class: 'work-editor-empty' }, 'Работ пока нет. Нажмите «+ Добавить», чтобы создать первую.'));
      return;
    }
    if (selectedIndex < 0 || selectedIndex >= data.projects.length) selectedIndex = 0;
    var project = data.projects[selectedIndex];

    container.appendChild(h('div', { class: 'work-editor-head' },
      h('h3', {}, project.title || 'Без названия'),
      h('span', { class: 'work-id' }, 'id: ' + (project.id || '—'))
    ));

    var titleInput = h('input', {
      type: 'text',
      id: 'workTitle',
      value: project.title || '',
      maxlength: '120'
    });
    var categoryInput = h('input', {
      type: 'text',
      id: 'workCategory',
      value: project.category || '',
      list: 'categoryOptions',
      maxlength: '40'
    });
    var categoryList = h('datalist', { id: 'categoryOptions' });
    allCategories().forEach(function (cat) {
      categoryList.appendChild(h('option', { value: cat }));
    });
    var yearInput = h('input', {
      type: 'text',
      id: 'workYear',
      value: project.year || '',
      maxlength: '12'
    });
    var shortInput = h('textarea', { id: 'workShort', rows: '2', maxlength: '280' }, project.short || '');
    var descriptionInput = h('textarea', { id: 'workDescription', rows: '7', maxlength: '6000' }, project.description || '');
    var videoInput = h('input', {
      type: 'text',
      id: 'workVideo',
      value: project.video || '',
      maxlength: '1000',
      placeholder: 'assets/video.mp4 или ссылка YouTube / Rutube / VK Video'
    });

    var coverValue = typeof project.cover === 'string' ? project.cover : '';
    var coverInput = h('input', {
      type: 'text',
      id: 'workCover',
      value: isEmbeddedImage(coverValue) ? '' : coverValue,
      maxlength: '1000',
      placeholder: isEmbeddedImage(coverValue) ? 'Встроенное изображение — загрузится при публикации' : 'assets/обложка.svg'
    });
    var coverFile = h('input', {
      type: 'file',
      id: 'workCoverFile',
      accept: 'image/*',
      'aria-label': 'Загрузить обложку'
    });
    var coverClear = h('button', {
      type: 'button',
      class: 'btn btn-ghost-editor btn-small',
      onclick: function () {
        project.cover = 'assets/placeholder.svg';
        renderWorkEditor();
      }
    }, 'Сбросить');
    var coverPreview = h('img', {
      class: 'image-preview',
      id: 'coverPreview',
      alt: 'Предпросмотр обложки'
    });
    var coverPendingNote = h('span', { class: 'pending-note', id: 'coverPendingNote' }, 'Новое изображение');
    coverPendingNote.hidden = !(typeof project.cover === 'string' && project.cover.indexOf('pending:') === 0);

    function updateCoverPreview() {
      var src = resolveImageSrc(project.cover) || 'assets/placeholder.svg';
      coverPreview.classList.remove('is-broken');
      coverPreview.onerror = function () {
        coverPreview.classList.add('is-broken');
      };
      coverPreview.src = src;
      coverPendingNote.hidden = !(typeof project.cover === 'string' && project.cover.indexOf('pending:') === 0);
    }
    updateCoverPreview();

    var galleryValues = Array.isArray(project.gallery) ? project.gallery : [];
    var galleryTextValue = galleryValues.filter(function (v) { return !isEmbeddedImage(v); }).join('\n');
    var galleryInput = h('textarea', {
      id: 'workGallery',
      rows: '3',
      maxlength: '6000',
      placeholder: 'Один путь или URL на строку: assets/фото-1.svg'
    }, galleryTextValue);
    var galleryFiles = h('input', {
      type: 'file',
      id: 'workGalleryFiles',
      accept: 'image/*',
      multiple: true,
      'aria-label': 'Загрузить фото в галерею'
    });
    var galleryPreviews = h('div', { class: 'gallery-previews', id: 'galleryPreviews' });

    function renderGalleryPreviews() {
      galleryPreviews.innerHTML = '';
      var list = Array.isArray(project.gallery) ? project.gallery : [];
      list.forEach(function (value, index) {
        var imgSrc = resolveImageSrc(value) || 'assets/placeholder.svg';
        var thumb = h('div', { class: 'gallery-thumb' },
          h('img', {
            src: imgSrc,
            alt: 'Фото ' + (index + 1) + ' в галерее',
            loading: 'lazy'
          }),
          h('button', {
            type: 'button',
            'aria-label': 'Убрать фото ' + (index + 1) + ' из галереи',
            title: 'Убрать',
            onclick: function () {
              project.gallery.splice(index, 1);
              renderWorkEditor();
            }
          }, '×')
        );
        var img = thumb.querySelector('img');
        img.addEventListener('error', function () {
          img.src = 'assets/placeholder.svg';
        }, { once: true });
        galleryPreviews.appendChild(thumb);
      });
    }
    renderGalleryPreviews();

    var tagsInput = h('input', {
      type: 'text',
      id: 'workTags',
      value: Array.isArray(project.tags) ? project.tags.join(', ') : '',
      maxlength: '300',
      placeholder: 'видео, природа, наблюдение'
    });

    var featuredInput = h('input', {
      type: 'checkbox',
      id: 'workFeatured',
      checked: !!project.featured
    });

    titleInput.addEventListener('input', function () {
      project.title = titleInput.value;
      var heading = container.querySelector('.work-editor-head h3');
      if (heading) heading.textContent = project.title || 'Без названия';
      var titleEl = document.querySelector('.work-item[data-index="' + selectedIndex + '"] .work-item-main');
      if (titleEl) {
        var small = titleEl.querySelector('small');
        titleEl.textContent = project.title || 'Без названия';
        if (small) titleEl.appendChild(small);
      }
    });

    categoryInput.addEventListener('input', function () {
      project.category = categoryInput.value.trim();
      renderWorkList();
    });

    yearInput.addEventListener('input', function () {
      project.year = yearInput.value.trim();
      renderWorkList();
    });

    shortInput.addEventListener('input', function () {
      project.short = shortInput.value;
    });

    descriptionInput.addEventListener('input', function () {
      project.description = descriptionInput.value;
    });

    videoInput.addEventListener('input', function () {
      project.video = videoInput.value.trim();
    });

    coverInput.addEventListener('input', function () {
      project.cover = coverInput.value.trim() || 'assets/placeholder.svg';
      updateCoverPreview();
    });

    coverFile.addEventListener('change', async function () {
      var file = coverFile.files && coverFile.files[0];
      coverFile.value = '';
      if (!file) return;
      try {
        var item = await processImageFile(file);
        var id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        pendingImages.set(id, item);
        project.cover = 'pending:' + id;
        renderWorkEditor();
        setMessage('Обложка добавлена. Она загрузится на GitHub при публикации.', 'ok');
      } catch (err) {
        setMessage('Не удалось обработать изображение: ' + err.message, 'error');
      }
    });

    galleryInput.addEventListener('input', function () {
      var embedded = (Array.isArray(project.gallery) ? project.gallery : []).filter(isEmbeddedImage);
      var typed = galleryInput.value.split(/\r?\n/).map(function (line) {
        return line.trim();
      }).filter(Boolean);
      project.gallery = embedded.concat(typed);
      renderGalleryPreviews();
    });

    galleryFiles.addEventListener('change', async function () {
      var files = Array.prototype.slice.call(galleryFiles.files || []);
      galleryFiles.value = '';
      if (!files.length) return;
      try {
        for (var i = 0; i < files.length; i += 1) {
          var item = await processImageFile(files[i]);
          var id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          pendingImages.set(id, item);
          if (!Array.isArray(project.gallery)) project.gallery = [];
          project.gallery.push('pending:' + id);
        }
        renderWorkEditor();
        setMessage('Добавлено изображений: ' + files.length + '. Они загрузятся на GitHub при публикации.', 'ok');
      } catch (err) {
        setMessage('Не удалось обработать изображение: ' + err.message, 'error');
      }
    });

    tagsInput.addEventListener('input', function () {
      project.tags = tagsInput.value.split(',').map(function (tag) {
        return tag.trim();
      }).filter(Boolean);
    });

    featuredInput.addEventListener('change', function () {
      if (featuredInput.checked) {
        data.projects.forEach(function (p, index) {
          if (index !== selectedIndex) p.featured = false;
        });
        project.featured = true;
      } else {
        project.featured = false;
      }
      renderWorkList();
    });

    var form = h('form', { class: 'form-grid', id: 'workForm', novalidate: true },
      makeField('workTitle', 'Название', titleInput, { full: true }),
      makeField('workCategory', 'Категория', h('div', {}, categoryInput, categoryList), { hint: 'Например: Видео, Фото или Проект. Категории становятся фильтрами на сайте.' }),
      makeField('workYear', 'Год', yearInput),
      makeField('workShort', 'Короткое описание для карточки', shortInput, { full: true, hint: '1–2 предложения, до 280 символов.' }),
      makeField('workDescription', 'Полное описание', descriptionInput, { full: true, hint: 'Абзацы разделяйте пустой строкой.' }),
      makeField('workCover', 'Обложка', h('div', {},
        h('div', { class: 'inline-row' }, coverInput, coverFile, coverClear),
        h('div', { class: 'inline-row' }, coverPendingNote),
        coverPreview
      ), { full: true, hint: 'Можно указать путь к файлу в assets/ или загрузить изображение — при публикации оно попадёт в assets/uploads/.' }),
      makeField('workGallery', 'Галерея', h('div', {},
        galleryInput,
        h('div', { class: 'inline-row', style: 'margin-top:8px' }, galleryFiles),
        galleryPreviews
      ), { full: true, hint: 'Один путь или URL на строку. Загруженные файлы добавляются в конец галереи.' }),
      makeField('workVideo', 'Видео', videoInput, { full: true, hint: 'Локальный файл: assets/video.mp4. Или ссылка YouTube, Rutube, VK Video (для VK — ссылка video_ext.php).' }),
      makeField('workTags', 'Теги', tagsInput, { full: true, hint: 'Через запятую.' }),
      h('div', { class: 'field field-full' },
        h('div', { class: 'checkbox-row' },
          featuredInput,
          h('label', { for: 'workFeatured' }, 'Показать как избранную работу в hero-блоке')
        )
      )
    );

    form.addEventListener('submit', function (event) {
      event.preventDefault();
    });

    container.appendChild(form);
  }

  /* ---------- Изображения ---------- */

  function processImageFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//i.test(file.type)) {
        reject(new Error('файл не является изображением'));
        return;
      }
      var reader = new FileReader();
      reader.onerror = function () {
        reject(new Error('не удалось открыть файл'));
      };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () {
          reject(new Error('не удалось прочитать изображение'));
        };
        img.onload = function () {
          try {
            var maxSide = 1600;
            var scale = Math.min(1, maxSide / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
            var width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
            var height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
            var canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            var ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('браузер не поддерживает обработку изображений');
            ctx.drawImage(img, 0, 0, width, height);
            var isPng = file.type === 'image/png';
            var dataUrl = isPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.84);
            resolve({
              dataUrl: dataUrl,
              ext: isPng ? 'png' : 'jpg',
              originalName: file.name || 'image'
            });
          } catch (err) {
            reject(err);
          }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* ---------- Черновик, экспорт ---------- */

  function saveDraft(silent) {
    try {
      var materialized = materializeValue(data);
      var ok = storageSet(DRAFT_KEY, JSON.stringify(materialized));
      if (!ok) throw new Error('хранилище браузера переполнено');
      if (!silent) {
        setMessage('Черновик сохранён в этом браузере. Чтобы изменения увидели все, опубликуйте их на GitHub.', 'ok');
      }
      return true;
    } catch (err) {
      var text = 'Не удалось сохранить черновик: ' + (err.message || 'ошибка хранилища') +
        '. Попробуйте опубликовать на GitHub или скачать data/projects.js.';
      setMessage(text, 'error');
      return false;
    }
  }

  function buildProjectsFile(object) {
    return 'window.PORTFOLIO_DATA = ' + JSON.stringify(object, null, 2) + ';\n';
  }

  function downloadProjectsFile() {
    var materialized = materializeValue(data);
    var text = buildProjectsFile(materialized);
    var blob = new Blob([text], { type: 'text/javascript;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = h('a', { href: url, download: 'projects.js' });
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    if (text.length > 1500000) {
      setMessage('Файл projects.js скачан, но он большой из-за встроенных изображений. Для сайта лучше опубликовать работы через GitHub — изображения уедут в assets/uploads/.', 'ok');
    } else {
      setMessage('Файл projects.js скачан. Замените им файл data/projects.js в репозитории.', 'ok');
    }
  }

  /* ---------- GitHub ---------- */

  function loadGhSettings() {
    var result = { owner: '', repo: '', branch: 'main', basePath: '' };
    var raw = storageGet(GH_SETTINGS_KEY);
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          result.owner = typeof parsed.owner === 'string' ? parsed.owner : '';
          result.repo = typeof parsed.repo === 'string' ? parsed.repo : '';
          result.branch = typeof parsed.branch === 'string' && parsed.branch ? parsed.branch : 'main';
          result.basePath = typeof parsed.basePath === 'string' ? parsed.basePath : '';
        }
      } catch (err) {
        /* игнорируем */
      }
    }
    return result;
  }

  function buildSettingsForm() {
    var container = document.getElementById('settingsForm');
    if (!container) return;
    container.innerHTML = '';
    var saved = loadGhSettings();
    var tokenSaved = storageGet(GH_TOKEN_KEY, true) || '';

    var ownerInput = h('input', {
      type: 'text',
      id: 'ghOwner',
      value: saved.owner,
      placeholder: 'username',
      autocomplete: 'off',
      spellcheck: 'false'
    });
    var repoInput = h('input', {
      type: 'text',
      id: 'ghRepo',
      value: saved.repo,
      placeholder: 'portfolio',
      autocomplete: 'off',
      spellcheck: 'false'
    });
    var branchInput = h('input', {
      type: 'text',
      id: 'ghBranch',
      value: saved.branch || 'main',
      placeholder: 'main',
      autocomplete: 'off',
      spellcheck: 'false'
    });
    var baseInput = h('input', {
      type: 'text',
      id: 'ghBase',
      value: saved.basePath,
      placeholder: 'оставьте пустым, если сайт в корне',
      autocomplete: 'off',
      spellcheck: 'false'
    });
    var tokenInput = h('input', {
      type: 'password',
      id: 'ghToken',
      value: tokenSaved,
      placeholder: 'github_pat_…',
      autocomplete: 'off',
      spellcheck: 'false'
    });

    [ownerInput, repoInput, branchInput, baseInput, tokenInput].forEach(function (input) {
      input.addEventListener('input', function () {
        persistGhSettings();
      });
    });

    container.appendChild(makeField('ghOwner', 'Логин или организация GitHub', ownerInput, {}));
    container.appendChild(makeField('ghRepo', 'Репозиторий', repoInput, {}));
    container.appendChild(makeField('ghBranch', 'Ветка', branchInput, {}));
    container.appendChild(makeField('ghBase', 'Папка сайта в репозитории', baseInput, {
      hint: 'Например: portfolio — если index.html лежит в папке portfolio, а не в корне репозитория.'
    }));
    container.appendChild(makeField('ghToken', 'Fine-grained token (Contents: Read and write)', tokenInput, {
      full: true,
      hint: 'Токен хранится только в sessionStorage этой вкладки и не попадает в файлы сайта.'
    }));
  }

  function readGhForm() {
    function val(id) {
      var node = document.getElementById(id);
      return node ? node.value.trim() : '';
    }
    return {
      owner: val('ghOwner'),
      repo: val('ghRepo'),
      branch: val('ghBranch') || 'main',
      basePath: val('ghBase').replace(/^\/+|\/+$/g, ''),
      token: val('ghToken')
    };
  }

  function persistGhSettings() {
    var settings = readGhForm();
    storageSet(GH_SETTINGS_KEY, JSON.stringify({
      owner: settings.owner,
      repo: settings.repo,
      branch: settings.branch,
      basePath: settings.basePath
    }));
    if (settings.token) storageSet(GH_TOKEN_KEY, settings.token, true);
    else storageRemove(GH_TOKEN_KEY, true);
  }

  function validateGhSettings(settings) {
    if (!settings.owner) return 'Укажите логин или организацию GitHub.';
    if (!settings.repo) return 'Укажите название репозитория.';
    if (!settings.token) return 'Укажите fine-grained token с правом Contents: Read and write.';
    return '';
  }

  function enc(value) {
    return encodeURIComponent(value);
  }

  function encodeRepoPath(path) {
    return path.split('/').map(encodeURIComponent).join('/');
  }

  async function ghFetch(path, options) {
    var opts = options || {};
    var headers = {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + opts.token,
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (opts.body) headers['Content-Type'] = 'application/json';
    var response = await fetch('https://api.github.com' + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    var text = await response.text();
    var payload = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch (err) {
      payload = null;
    }
    if (!response.ok) {
      var message = payload && payload.message ? payload.message : 'HTTP ' + response.status;
      var error = new Error(message);
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  function utf8ToBase64(text) {
    var bytes = new TextEncoder().encode(text);
    var binary = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function friendlyGitHubError(error) {
    if (!error) return 'неизвестная ошибка';
    if (error.status === 401) return 'GitHub отклонил токен (401). Проверьте токен и срок его действия.';
    if (error.status === 403) return 'Недостаточно прав (403). Нужно право Contents: Read and write для этого репозитория.';
    if (error.status === 404) return 'Репозиторий не найден (404). Проверьте логин, название и доступ токена к репозиторию.';
    if (error.status === 409) return 'Конфликт версий (409). Обновите страницу и попробуйте ещё раз.';
    if (error.status === 422) return 'GitHub отклонил файл (422): ' + error.message;
    return error.message || String(error);
  }

  function setBusy(button, busy) {
    if (!button) return;
    button.disabled = busy;
    button.classList.toggle('is-busy', busy);
  }

  async function checkRepoAccess() {
    var settings = readGhForm();
    var problem = validateGhSettings(settings);
    if (problem) {
      setMessage(problem, 'error');
      setRepoStatus(problem, 'error');
      return;
    }
    persistGhSettings();
    var button = document.getElementById('checkRepoBtn');
    setBusy(button, true);
    setRepoStatus('Проверяем доступ…', '');
    try {
      var repo = await ghFetch('/repos/' + enc(settings.owner) + '/' + enc(settings.repo), { token: settings.token });
      var text = 'Доступ есть: ' + repo.full_name + ' · ветка по умолчанию: ' + repo.default_branch;
      setRepoStatus(text, 'ok');
      setMessage('Доступ к репозиторию подтверждён. Можно публиковать.', 'ok');
    } catch (err) {
      var msg = friendlyGitHubError(err);
      setRepoStatus(msg, 'error');
      setMessage('Проверка доступа не прошла: ' + msg, 'error');
    } finally {
      setBusy(button, false);
    }
  }

  async function publishToGitHub() {
    var settings = readGhForm();
    var problem = validateGhSettings(settings);
    if (problem) {
      switchTab('settings');
      setMessage(problem, 'error');
      var tokenInput = document.getElementById('ghToken');
      if (tokenInput && !settings.token) tokenInput.focus();
      return;
    }
    persistGhSettings();

    var button = document.getElementById('publishBtn');
    var oldText = button.textContent;
    setBusy(button, true);
    button.textContent = 'Публикуем…';
    try {
      var materialized = materializeValue(data);
      var base = settings.basePath ? settings.basePath + '/' : '';
      var uploadCache = new Map();
      var sequence = 0;
      var repoBase = '/repos/' + enc(settings.owner) + '/' + enc(settings.repo) + '/contents/';

      async function uploadDataUrl(dataUrl) {
        if (uploadCache.has(dataUrl)) return uploadCache.get(dataUrl);
        var match = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/i.exec(dataUrl);
        if (!match) throw new Error('Неподдерживаемый формат встроенного изображения');
        var ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
        var base64 = match[2];
        sequence += 1;
        var name = 'img-' + Date.now().toString(36) + '-' + sequence + '-' + Math.random().toString(36).slice(2, 6) + '.' + ext;
        var repoPath = base + 'assets/uploads/' + name;
        await ghFetch(repoBase + encodeRepoPath(repoPath), {
          method: 'PUT',
          token: settings.token,
          body: {
            message: 'Add portfolio image ' + name,
            content: base64,
            branch: settings.branch
          }
        });
        var sitePath = 'assets/uploads/' + name;
        uploadCache.set(dataUrl, sitePath);
        return sitePath;
      }

      async function publishImageValue(value) {
        if (isEmbeddedImage(value)) return uploadDataUrl(value);
        return typeof value === 'string' ? value : '';
      }

      var projects = Array.isArray(materialized.projects) ? materialized.projects : [];
      var published = { profile: materialized.profile || {}, projects: [] };

      for (var i = 0; i < projects.length; i += 1) {
        setMessage('Загружаем изображения: ' + (i + 1) + ' из ' + projects.length + '…');
        var copy = clone(projects[i]);
        copy.cover = await publishImageValue(copy.cover);
        var gallery = Array.isArray(copy.gallery) ? copy.gallery : [];
        var nextGallery = [];
        for (var j = 0; j < gallery.length; j += 1) {
          nextGallery.push(await publishImageValue(gallery[j]));
        }
        copy.gallery = nextGallery;
        published.projects.push(copy);
      }

      setMessage('Сохраняем data/projects.js на GitHub…');
      var filePath = base + 'data/projects.js';
      var existingSha = null;
      try {
        var info = await ghFetch(repoBase + encodeRepoPath(filePath) + '?ref=' + enc(settings.branch), { token: settings.token });
        if (info && info.sha) existingSha = info.sha;
      } catch (err) {
        if (err.status !== 404) throw err;
      }

      var fileText = buildProjectsFile(published);
      var commitBody = {
        message: 'Update portfolio content',
        content: utf8ToBase64(fileText),
        branch: settings.branch
      };
      if (existingSha) commitBody.sha = existingSha;

      await ghFetch(repoBase + encodeRepoPath(filePath), {
        method: 'PUT',
        token: settings.token,
        body: commitBody
      });

      data = published;
      pendingImages.clear();
      storageRemove(DRAFT_KEY);
      if (selectedIndex >= data.projects.length) selectedIndex = Math.max(0, data.projects.length - 1);
      buildProfileForm();
      renderWorkList();
      renderWorkEditor();

      var ownerLower = settings.owner.toLowerCase();
      var repoLower = settings.repo.toLowerCase();
      var pagesUrl = repoLower === ownerLower + '.github.io'
        ? 'https://' + ownerLower + '.github.io/'
        : 'https://' + ownerLower + '.github.io/' + settings.repo + '/';
      setMessage('Опубликовано! GitHub Pages обновит сайт через 1–2 минуты. Адрес: ' + pagesUrl, 'ok');
      setRepoStatus('Последняя публикация прошла успешно.', 'ok');
    } catch (err) {
      setMessage('Не удалось опубликовать: ' + friendlyGitHubError(err), 'error');
    } finally {
      setBusy(button, false);
      button.textContent = oldText;
    }
  }

  /* ---------- Инициализация ---------- */

  function init() {
    buildProfileForm();
    buildSettingsForm();
    renderWorkList();
    renderWorkEditor();

    document.getElementById('tabProfile').addEventListener('click', function () { switchTab('profile'); });
    document.getElementById('tabWorks').addEventListener('click', function () { switchTab('works'); });
    document.getElementById('tabSettings').addEventListener('click', function () { switchTab('settings'); });

    document.getElementById('saveDraftBtn').addEventListener('click', function () {
      saveDraft(false);
    });
    document.getElementById('publishBtn').addEventListener('click', function () {
      publishToGitHub();
    });
    document.getElementById('addWorkBtn').addEventListener('click', addWork);
    document.getElementById('downloadBtn').addEventListener('click', downloadProjectsFile);
    document.getElementById('checkRepoBtn').addEventListener('click', checkRepoAccess);
    document.getElementById('forgetTokenBtn').addEventListener('click', function () {
      storageRemove(GH_TOKEN_KEY, true);
      var tokenInput = document.getElementById('ghToken');
      if (tokenInput) tokenInput.value = '';
      setRepoStatus('Токен удалён из этой вкладки.', 'ok');
      setMessage('Токен забыт. Его нужно ввести заново для следующей публикации.', 'ok');
    });
    document.getElementById('resetDraftBtn').addEventListener('click', function () {
      if (!window.confirm('Сбросить локальный черновик и вернуть данные из data/projects.js?')) return;
      storageRemove(DRAFT_KEY);
      data = clone(ORIGINAL_DATA);
      if (!data.profile) data.profile = {};
      if (!Array.isArray(data.projects)) data.projects = [];
      pendingImages.clear();
      selectedIndex = 0;
      buildProfileForm();
      renderWorkList();
      renderWorkEditor();
      setMessage('Черновик сброшен. Загружены данные из data/projects.js.', 'ok');
    });

    var openLink = document.getElementById('openSiteLink');
    if (openLink) {
      openLink.addEventListener('click', function () {
        saveDraft(true);
      });
    }

    if (storageGet(DRAFT_KEY)) {
      setMessage('Загружен локальный черновик. Опубликуйте его, чтобы изменения увидели все.', '');
    } else {
      setMessage('Загружены данные из data/projects.js. Можно редактировать.', '');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
