(function () {
  'use strict';

  var STORAGE_DRAFT = 'portfolio_draft_v1';
  var STORAGE_VOTER = 'portfolio_voter_id';
  var STORAGE_MY_VOTES = 'portfolio_my_votes_v1';
  var STORAGE_LOCAL_RATINGS = 'portfolio_local_ratings_v1';
  var STORAGE_LOCAL_COMMENTS = 'portfolio_local_comments_v1';

  var state = {
    data: null,
    filter: 'Все',
    stats: new Map(),
    userVotes: new Map(),
    comments: [],
    currentProjectId: null,
    ratingPending: false,
    store: null,
    voterId: '',
    homeScroll: 0,
    pendingScroll: null,
    commentsError: ''
  };

  var currentView = 'home';
  var toastTimer = null;

  function storageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch (err) {
      return false;
    }
  }

  function storageRemove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (err) {
      /* локальное хранилище недоступно */
    }
  }

  function loadData() {
    var raw = storageGet(STORAGE_DRAFT);
    if (raw) {
      try {
        var draft = JSON.parse(raw);
        if (draft && draft.profile && Array.isArray(draft.projects)) {
          return draft;
        }
      } catch (err) {
        /* повреждённый черновик игнорируем */
      }
    }
    return window.PORTFOLIO_DATA;
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function loadUserVotes() {
    var map = new Map();
    try {
      var raw = storageGet(STORAGE_MY_VOTES);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          Object.keys(parsed).forEach(function (key) {
            var n = Number(parsed[key]);
            if (n >= 1 && n <= 5) map.set(key, n);
          });
        }
      }
    } catch (err) {
      /* игнорируем */
    }
    return map;
  }

  function saveUserVotes() {
    var obj = {};
    state.userVotes.forEach(function (value, key) {
      obj[key] = value;
    });
    storageSet(STORAGE_MY_VOTES, JSON.stringify(obj));
  }

  function getVoterId() {
    if (state.voterId) return state.voterId;
    var id = storageGet(STORAGE_VOTER);
    if (!id || id.length < 8) {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        id = window.crypto.randomUUID();
      } else {
        id = 'v-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
      }
      storageSet(STORAGE_VOTER, id);
    }
    state.voterId = id;
    return id;
  }

  function safeUrl(value, fallback) {
    if (typeof value !== 'string') return fallback || '';
    var v = value.trim();
    if (!v) return fallback || '';
    if (/^(assets\/|\.\/|\.\.\/)/.test(v)) return v;
    if (/^https?:\/\//i.test(v)) return v;
    if (/^data:(image|video)\//i.test(v)) return v;
    return fallback || '';
  }

  function safeExternalUrl(value) {
    if (typeof value !== 'string') return '';
    var v = value.trim();
    if (/^https?:\/\//i.test(v) || /^mailto:/i.test(v) || /^tel:/i.test(v)) return v;
    return '';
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
      child.forEach(function (item) {
        appendChildren(node, item);
      });
      return;
    }
    if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
  }

  function plural(n, forms) {
    var abs = Math.abs(n) % 100;
    var last = abs % 10;
    if (abs > 10 && abs < 20) return forms[2];
    if (last > 1 && last < 5) return forms[1];
    if (last === 1) return forms[0];
    return forms[2];
  }

  function formatDate(value) {
    var date = new Date(value);
    if (isNaN(date.getTime())) return '';
    try {
      return date.toLocaleString('ru-RU', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (err) {
      return date.toLocaleString();
    }
  }

  function starString(value) {
    var rounded = Math.max(0, Math.min(5, Math.round(Number(value) || 0)));
    return '★'.repeat(rounded) + '☆'.repeat(5 - rounded);
  }

  function showToast(message) {
    var toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.classList.remove('is-visible');
    }, 3400);
  }

  /* ---------- Хранилище оценок и комментариев ---------- */

  function isCloudConfigured(cfg) {
    if (!cfg) return false;
    var url = typeof cfg.url === 'string' ? cfg.url.trim() : '';
    var key = typeof cfg.anonKey === 'string' ? cfg.anonKey.trim() : '';
    return /^https:\/\/[^\s]+$/i.test(url) && key.length > 20;
  }

  function createCloudStore(cfg) {
    var base = cfg.url.trim().replace(/\/+$/, '');
    var key = cfg.anonKey.trim();

    async function request(path, options) {
      var opts = options || {};
      var headers = {
        apikey: key,
        Authorization: 'Bearer ' + key,
        Accept: 'application/json'
      };
      if (opts.body) headers['Content-Type'] = 'application/json';
      var response = await fetch(base + path, {
        method: opts.method || 'GET',
        headers: headers,
        body: opts.body
      });
      var text = await response.text();
      var payload = null;
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch (err) {
          payload = null;
        }
      }
      if (!response.ok) {
        var detail = payload && (payload.message || payload.hint || payload.details);
        throw new Error(detail ? String(detail) : 'HTTP ' + response.status);
      }
      return payload;
    }

    return {
      mode: 'cloud',
      getStats: async function () {
        var rows = await request('/rest/v1/ratings?select=project_id,stars');
        var groups = new Map();
        (Array.isArray(rows) ? rows : []).forEach(function (row) {
          var pid = row && row.project_id;
          var stars = Number(row && row.stars);
          if (!pid || !isFinite(stars) || stars < 1 || stars > 5) return;
          if (!groups.has(pid)) groups.set(pid, { sum: 0, count: 0 });
          var g = groups.get(pid);
          g.sum += stars;
          g.count += 1;
        });
        var result = new Map();
        groups.forEach(function (g, pid) {
          result.set(pid, { average: Math.round((g.sum / g.count) * 100) / 100, count: g.count });
        });
        return result;
      },
      rate: async function (projectId, stars) {
        var res = await request('/rest/v1/rpc/rate_project', {
          method: 'POST',
          body: JSON.stringify({
            p_project_id: projectId,
            p_voter_id: getVoterId(),
            p_stars: stars
          })
        });
        var row = Array.isArray(res) ? res[0] : res;
        if (row && row.avg_stars !== undefined && row.avg_stars !== null) {
          return {
            average: Number(row.avg_stars) || 0,
            count: Number(row.ratings_count) || 0
          };
        }
        var stats = await this.getStats();
        return stats.get(projectId) || { average: 0, count: 0 };
      },
      getComments: async function (projectId) {
        var path = '/rest/v1/comments?select=id,project_id,author,text,created_at' +
          '&project_id=eq.' + encodeURIComponent(projectId) +
          '&order=created_at.desc&limit=100';
        var rows = await request(path);
        return Array.isArray(rows) ? rows : [];
      },
      addComment: async function (projectId, author, text) {
        var res = await request('/rest/v1/rpc/add_comment', {
          method: 'POST',
          body: JSON.stringify({
            p_project_id: projectId,
            p_author: author,
            p_text: text
          })
        });
        var row = Array.isArray(res) ? res[0] : res;
        if (!row) throw new Error('Сервер не вернул комментарий');
        return row;
      }
    };
  }

  function createDemoStore() {
    var memory = { ratings: null, comments: null };

    function readRatings() {
      if (memory.ratings) return memory.ratings;
      try {
        var raw = storageGet(STORAGE_LOCAL_RATINGS);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            memory.ratings = parsed;
            return parsed;
          }
        }
      } catch (err) {
        /* игнорируем */
      }
      memory.ratings = {};
      return memory.ratings;
    }

    function writeRatings(value) {
      memory.ratings = value;
      storageSet(STORAGE_LOCAL_RATINGS, JSON.stringify(value));
    }

    function readComments() {
      if (memory.comments) return memory.comments;
      try {
        var raw = storageGet(STORAGE_LOCAL_COMMENTS);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            memory.comments = parsed;
            return parsed;
          }
        }
      } catch (err) {
        /* игнорируем */
      }
      memory.comments = {};
      return memory.comments;
    }

    function writeComments(value) {
      memory.comments = value;
      storageSet(STORAGE_LOCAL_COMMENTS, JSON.stringify(value));
    }

    return {
      mode: 'demo',
      getStats: async function () {
        var ratings = readRatings();
        var result = new Map();
        Object.keys(ratings).forEach(function (pid) {
          var voters = ratings[pid];
          if (!voters || typeof voters !== 'object') return;
          var values = Object.keys(voters).map(function (k) {
            return Number(voters[k]);
          }).filter(function (n) {
            return isFinite(n) && n >= 1 && n <= 5;
          });
          if (!values.length) return;
          var sum = values.reduce(function (a, b) { return a + b; }, 0);
          result.set(pid, {
            average: Math.round((sum / values.length) * 100) / 100,
            count: values.length
          });
        });
        return result;
      },
      rate: async function (projectId, stars) {
        var ratings = readRatings();
        var voters = ratings[projectId] && typeof ratings[projectId] === 'object' ? ratings[projectId] : {};
        voters[getVoterId()] = stars;
        ratings[projectId] = voters;
        writeRatings(ratings);
        var values = Object.keys(voters).map(function (k) { return Number(voters[k]); })
          .filter(function (n) { return isFinite(n) && n >= 1 && n <= 5; });
        var sum = values.reduce(function (a, b) { return a + b; }, 0);
        return {
          average: Math.round((sum / values.length) * 100) / 100,
          count: values.length
        };
      },
      getComments: async function (projectId) {
        var all = readComments();
        var list = Array.isArray(all[projectId]) ? all[projectId] : [];
        return list.slice().sort(function (a, b) {
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        });
      },
      addComment: async function (projectId, author, text) {
        var all = readComments();
        var list = Array.isArray(all[projectId]) ? all[projectId] : [];
        var comment = {
          id: 'local-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
          project_id: projectId,
          author: author,
          text: text,
          created_at: new Date().toISOString()
        };
        all[projectId] = [comment].concat(list);
        writeComments(all);
        return comment;
      }
    };
  }

  async function initStore() {
    var cfg = window.PORTFOLIO_CONFIG && window.PORTFOLIO_CONFIG.supabase;
    var store = isCloudConfigured(cfg) ? createCloudStore(cfg) : createDemoStore();
    if (store.mode === 'cloud') {
      try {
        var stats = await store.getStats();
        state.stats = stats;
      } catch (err) {
        store = createDemoStore();
        showToast('Supabase недоступен — включён локальный демо-режим.');
      }
    } else {
      state.stats = await store.getStats();
    }
    state.store = store;
    var banner = document.getElementById('demoBanner');
    if (banner) banner.hidden = store.mode !== 'demo';
  }

  /* ---------- Профиль и главная ---------- */

  function applyProfile() {
    var profile = state.data.profile || {};
    document.querySelectorAll('[data-bind]').forEach(function (node) {
      var key = node.getAttribute('data-bind');
      var value = profile[key];
      node.textContent = value === undefined || value === null ? '' : String(value);
    });

    document.title = (profile.name || 'Портфолио') + ' — портфолио';
    var meta = document.querySelector('meta[name="description"]');
    if (meta && profile.tagline) meta.setAttribute('content', profile.tagline);

    var emailLink = document.getElementById('contactEmail');
    var email = typeof profile.email === 'string' ? profile.email.trim() : '';
    if (emailLink) {
      if (email) {
        emailLink.textContent = email;
        emailLink.href = 'mailto:' + email;
        emailLink.hidden = false;
      } else {
        emailLink.hidden = true;
      }
    }

    var links = document.getElementById('contactLinks');
    if (links) {
      links.innerHTML = '';
      var socials = [
        { label: 'Telegram ↗', value: profile.telegram },
        { label: 'GitHub ↗', value: profile.github }
      ];
      socials.forEach(function (item) {
        var url = safeExternalUrl(item.value);
        if (!url) return;
        links.appendChild(h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, item.label));
      });
      if (email) {
        links.appendChild(h('a', { href: 'mailto:' + email }, 'Написать письмо'));
      }
    }
  }

  function renderHeroFeature() {
    var container = document.getElementById('heroFeature');
    if (!container) return;
    var projects = state.data.projects || [];
    var featured = projects.find(function (p) { return p.featured; }) || projects[0];
    container.innerHTML = '';
    if (!featured) {
      container.hidden = true;
      return;
    }
    container.hidden = false;
    container.appendChild(
      h('a', { class: 'hero-feature-link', href: '#/work/' + encodeURIComponent(featured.id) },
        h('img', {
          class: 'hero-feature-cover',
          src: safeUrl(featured.cover, 'assets/placeholder.svg'),
          alt: '',
          loading: 'eager'
        }),
        h('div', { class: 'hero-feature-meta' },
          h('span', {}, 'Избранное'),
          h('span', {}, [featured.category, featured.year].filter(Boolean).join(' · '))
        ),
        h('h2', { class: 'hero-feature-title' }, featured.title || 'Без названия'),
        h('div', { class: 'hero-feature-bottom' },
          renderRatingInline(featured.id),
          h('span', { class: 'card-link' }, 'Открыть →')
        )
      )
    );
  }

  function renderRatingInline(projectId) {
    var stats = state.stats.get(projectId);
    if (!stats || !stats.count) {
      return h('span', { class: 'rating-inline' },
        h('span', { class: 'stars-mini is-empty', 'aria-hidden': 'true' }, '☆☆☆☆☆'),
        h('span', { class: 'rating-count' }, 'Оценить')
      );
    }
    var avg = Number(stats.average);
    var label = 'Средняя оценка ' + avg.toFixed(1) + ' из 5, оценок: ' + stats.count;
    return h('span', { class: 'rating-inline', 'aria-label': label },
      h('span', { class: 'stars-mini', 'aria-hidden': 'true' }, starString(avg)),
      h('span', {}, avg.toFixed(1)),
      h('span', { class: 'rating-count' }, '· ' + stats.count)
    );
  }

  function getCategories() {
    var projects = state.data.projects || [];
    var cats = ['Все'];
    projects.forEach(function (p) {
      if (p.category && cats.indexOf(p.category) === -1) cats.push(p.category);
    });
    return cats;
  }

  function renderFilters() {
    var container = document.getElementById('filters');
    if (!container) return;
    var projects = state.data.projects || [];
    container.innerHTML = '';
    getCategories().forEach(function (cat) {
      var count = cat === 'Все' ? projects.length : projects.filter(function (p) {
        return p.category === cat;
      }).length;
      var btn = h('button', {
        type: 'button',
        class: 'filter-btn',
        'aria-pressed': state.filter === cat ? 'true' : 'false'
      }, cat + ' · ' + count);
      btn.addEventListener('click', function () {
        state.filter = cat;
        renderFilters();
        renderWorks();
      });
      container.appendChild(btn);
    });
  }

  function getVisibleProjects() {
    var projects = state.data.projects || [];
    if (state.filter === 'Все') return projects;
    return projects.filter(function (p) { return p.category === state.filter; });
  }

  function renderWorks() {
    var grid = document.getElementById('worksGrid');
    var empty = document.getElementById('worksEmpty');
    if (!grid) return;
    var allProjects = state.data.projects || [];
    var visible = getVisibleProjects();
    var sizes = ['wide', 'narrow', 'third', 'third', 'third', 'full', 'wide', 'narrow'];
    grid.innerHTML = '';
    visible.forEach(function (project, visibleIndex) {
      var originalIndex = allProjects.findIndex(function (p) { return p.id === project.id; });
      var number = String((originalIndex === -1 ? visibleIndex : originalIndex) + 1).padStart(2, '0');
      var size;
      if (visible.length === 1) size = 'full';
      else if (visible.length === 2) size = visibleIndex === 0 ? 'wide' : 'narrow';
      else if (visible.length === 3) size = 'third';
      else size = sizes[visibleIndex % sizes.length];
      var card = h('a', {
        class: 'work-card size-' + size,
        href: '#/work/' + encodeURIComponent(project.id),
        'aria-label': 'Открыть работу: ' + (project.title || 'Без названия')
      },
        h('div', { class: 'work-cover-wrap' },
          h('img', {
            class: 'work-cover',
            src: safeUrl(project.cover, 'assets/placeholder.svg'),
            alt: '',
            loading: 'lazy'
          }),
          h('span', { class: 'work-index' }, number),
          project.featured ? h('span', { class: 'work-flag' }, 'Избранное') : null
        ),
        h('div', { class: 'work-body' },
          h('div', { class: 'work-meta' },
            h('span', { class: 'work-cat' }, project.category || 'Работа'),
            h('span', {}, project.year || '')
          ),
          h('h3', { class: 'work-title' }, project.title || 'Без названия'),
          h('p', { class: 'work-short' }, project.short || ''),
          h('div', { class: 'work-foot' },
            renderRatingInline(project.id),
            h('span', { class: 'card-link' }, 'Смотреть →')
          )
        )
      );
      grid.appendChild(card);
    });
    if (empty) empty.hidden = visible.length !== 0;
  }

  /* ---------- Страница работы ---------- */

  function getVideoEmbed(url) {
    if (!url || typeof url !== 'string') return null;
    var u = url.trim();
    if (!u) return null;

    var yt = u.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/i);
    if (yt) {
      return { type: 'iframe', src: 'https://www.youtube.com/embed/' + yt[1], title: 'Видео на YouTube' };
    }

    var rt = u.match(/rutube\.ru\/(?:video|play\/embed)\/([a-f0-9]{16,})/i);
    if (rt) {
      return { type: 'iframe', src: 'https://rutube.ru/play/embed/' + rt[1], title: 'Видео на Rutube' };
    }

    if (/(?:vk\.com|vkvideo\.ru)\/video_ext\.php\?/i.test(u) && /^https?:\/\//i.test(u)) {
      return { type: 'iframe', src: u, title: 'Видео во ВКонтакте' };
    }

    if (/\.(mp4|webm|ogg|ogv|mov|m4v)(?:[?#].*)?$/i.test(u)) {
      return { type: 'video', src: safeUrl(u) };
    }

    if (/^https?:\/\//i.test(u) && /(?:^|\/\/)(?:[^/]*\.)?(?:vk\.com|vkvideo\.ru)\/video/i.test(u)) {
      return { type: 'link', src: u };
    }

    return null;
  }

  function buildMedia(project) {
    var wrap = h('div', { class: 'detail-media' });
    var video = project.video ? getVideoEmbed(project.video) : null;

    if (video) {
      if (video.type === 'video' && video.src) {
        var v = h('video', {
          class: 'detail-video',
          controls: true,
          preload: 'metadata',
          playsinline: true,
          poster: safeUrl(project.cover, 'assets/placeholder.svg')
        }, 'Ваш браузер не поддерживает встроенное видео.');
        v.src = video.src;
        wrap.appendChild(h('div', { class: 'detail-video-frame' }, v));
      } else if (video.type === 'iframe') {
        wrap.appendChild(h('div', { class: 'detail-video-frame' },
          h('iframe', {
            class: 'detail-iframe',
            src: video.src,
            title: video.title || 'Видео',
            loading: 'lazy',
            allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
            allowfullscreen: true,
            referrerpolicy: 'strict-origin-when-cross-origin'
          })
        ));
      } else if (video.type === 'link') {
        wrap.appendChild(h('div', { class: 'video-fallback' },
          h('span', { class: 'video-fallback-label' }, 'Видео'),
          h('p', {}, 'Этот ролик открывается по ссылке — встроить его без кода нельзя.'),
          h('a', {
            class: 'btn btn-dark',
            href: safeExternalUrl(video.src),
            target: '_blank',
            rel: 'noopener noreferrer'
          }, 'Открыть видео ↗')
        ));
      }
    }

    var gallery = [];
    if (!video) {
      gallery.push(project.cover);
    }
    (Array.isArray(project.gallery) ? project.gallery : []).forEach(function (src) {
      gallery.push(src);
    });

    var seen = {};
    var images = gallery.map(function (src) { return safeUrl(src, ''); }).filter(function (src) {
      if (!src || seen[src]) return false;
      seen[src] = true;
      return true;
    });

    if (images.length) {
      var galleryEl = h('div', { class: 'detail-gallery' + (images.length === 1 ? ' single' : '') });
      images.forEach(function (src, index) {
        galleryEl.appendChild(
          h('figure', {},
            h('img', {
              src: src,
              alt: (project.title || 'Работа') + ' — изображение ' + (index + 1),
              loading: 'lazy'
            })
          )
        );
      });
      wrap.appendChild(galleryEl);
    }

    return wrap;
  }

  function buildRatingBox(project) {
    var summary = h('p', { class: 'rating-summary', id: 'ratingSummary' });
    var hint = h('p', { class: 'rating-hint', id: 'ratingHint' });
    var starsWrap = h('div', {
      class: 'star-input',
      id: 'starInput',
      role: 'group',
      'aria-label': 'Оценить работу от 1 до 5 звёзд'
    });

    for (var i = 1; i <= 5; i += 1) {
      (function (value) {
        var btn = h('button', {
          type: 'button',
          class: 'star-btn',
          dataset: { value: String(value) },
          'aria-label': 'Оценить на ' + value + ' из 5',
          'aria-pressed': 'false'
        }, '★');
        btn.addEventListener('click', function () {
          submitRating(project.id, value);
        });
        btn.addEventListener('mouseenter', function () {
          previewStars(value);
        });
        btn.addEventListener('mouseleave', function () {
          previewStars(0);
        });
        btn.addEventListener('focus', function () {
          previewStars(value);
        });
        btn.addEventListener('blur', function () {
          previewStars(0);
        });
        starsWrap.appendChild(btn);
      })(i);
    }

    starsWrap.addEventListener('keydown', function (event) {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      var buttons = Array.prototype.slice.call(starsWrap.querySelectorAll('.star-btn'));
      var index = buttons.indexOf(document.activeElement);
      if (index === -1) return;
      event.preventDefault();
      var next = event.key === 'ArrowRight' ? Math.min(buttons.length - 1, index + 1) : Math.max(0, index - 1);
      buttons[next].focus();
    });

    var box = h('section', { class: 'rating-box', 'aria-labelledby': 'ratingTitle' },
      h('div', { class: 'rating-copy' },
        h('h3', { id: 'ratingTitle' }, 'Оценка работы'),
        summary
      ),
      h('div', { class: 'rating-control' },
        starsWrap,
        hint
      )
    );

    box._ratingRefs = { summary: summary, hint: hint, starsWrap: starsWrap };
    return box;
  }

  function previewStars(value) {
    var box = document.querySelector('.rating-box');
    if (!box || !box._ratingRefs) return;
    var buttons = box._ratingRefs.starsWrap.querySelectorAll('.star-btn');
    buttons.forEach(function (btn) {
      var v = Number(btn.dataset.value);
      btn.classList.toggle('is-preview', value > 0 && v <= value);
    });
  }

  function updateRatingUI(projectId, pendingMessage) {
    var box = document.querySelector('.rating-box');
    if (!box || !box._ratingRefs) return;
    var refs = box._ratingRefs;
    var stats = state.stats.get(projectId);
    var myVote = state.userVotes.get(projectId) || 0;

    refs.summary.innerHTML = '';
    if (stats && stats.count) {
      var avg = Number(stats.average);
      refs.summary.appendChild(h('span', { class: 'rating-average' }, avg.toFixed(1)));
      refs.summary.appendChild(h('span', { class: 'rating-stars', 'aria-hidden': 'true' }, starString(avg)));
      refs.summary.appendChild(h('span', {}, stats.count + ' ' + plural(stats.count, ['оценка', 'оценки', 'оценок'])));
    } else {
      refs.summary.appendChild(h('span', {}, 'Пока нет оценок — станьте первым.'));
    }

    refs.starsWrap.querySelectorAll('.star-btn').forEach(function (btn) {
      var v = Number(btn.dataset.value);
      btn.classList.toggle('is-active', myVote > 0 && v <= myVote);
      btn.setAttribute('aria-pressed', myVote === v ? 'true' : 'false');
      btn.disabled = state.ratingPending;
    });

    if (pendingMessage) {
      refs.hint.textContent = pendingMessage;
    } else if (myVote) {
      refs.hint.textContent = 'Ваша оценка: ' + myVote + ' из 5. Можно изменить.';
    } else {
      refs.hint.textContent = 'Нажмите на звезду, чтобы оценить.';
    }
  }

  async function submitRating(projectId, stars) {
    if (state.ratingPending) return;
    if (!state.store) return;
    state.ratingPending = true;
    updateRatingUI(projectId, 'Отправляем оценку…');
    try {
      var result = await state.store.rate(projectId, stars);
      if (result && isFinite(result.average) && result.count) {
        state.stats.set(projectId, { average: Number(result.average), count: Number(result.count) });
      }
      state.userVotes.set(projectId, stars);
      saveUserVotes();
      state.ratingPending = false;
      updateRatingUI(projectId);
      renderHeroFeature();
      renderWorks();
      showToast('Спасибо! Ваша оценка учтена.');
    } catch (err) {
      state.ratingPending = false;
      updateRatingUI(projectId, 'Не удалось отправить оценку. Попробуйте ещё раз.');
      showToast('Ошибка: ' + (err && err.message ? err.message : 'не удалось сохранить оценку'));
    }
  }

  function buildCommentsSection(project) {
    var nameInput = h('input', {
      type: 'text',
      id: 'commentName',
      name: 'name',
      maxlength: '40',
      autocomplete: 'name',
      placeholder: 'Как вас представить?',
      required: true
    });
    var textArea = h('textarea', {
      id: 'commentText',
      name: 'text',
      maxlength: '600',
      placeholder: 'Что думаете о работе?',
      required: true
    });
    var honeypot = h('input', {
      type: 'text',
      id: 'commentWebsite',
      name: 'website',
      tabindex: '-1',
      autocomplete: 'off'
    });
    var errorBox = h('p', { class: 'form-error', id: 'commentError', role: 'alert', hidden: true });
    var submitBtn = h('button', { type: 'submit', class: 'btn btn-dark', id: 'commentSubmit' }, 'Отправить комментарий');
    var form = h('form', { class: 'comment-form', id: 'commentForm', novalidate: true },
      h('div', { class: 'field' },
        h('label', { for: 'commentName' }, 'Имя'),
        nameInput
      ),
      h('div', { class: 'field' },
        h('label', { for: 'commentText' }, 'Комментарий'),
        textArea
      ),
      h('div', { class: 'hp-field', 'aria-hidden': 'true' },
        h('label', { for: 'commentWebsite' }, 'Сайт'),
        honeypot
      ),
      errorBox,
      h('div', { class: 'form-actions' },
        submitBtn,
        h('p', { class: 'form-note' }, state.store.mode === 'demo'
          ? 'Демо-режим: комментарий сохранится только в вашем браузере.'
          : 'Комментарий появится сразу после отправки.')
      )
    );

    var countEl = h('span', { class: 'comments-count', id: 'commentsCount' }, '');
    var listEl = h('div', { class: 'comments-list', id: 'commentsList' });
    var emptyEl = h('div', { class: 'comments-empty', id: 'commentsEmpty' }, 'Комментариев пока нет. Будьте первым.');
    emptyEl.hidden = true;

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      errorBox.hidden = true;
      errorBox.textContent = '';

      if (honeypot.value.trim()) {
        form.reset();
        return;
      }

      var author = nameInput.value.trim().replace(/\s+/g, ' ');
      var text = textArea.value.trim();
      if (author.length < 2 || author.length > 40) {
        showFormError('Укажите имя — от 2 до 40 символов.');
        nameInput.focus();
        return;
      }
      if (text.length < 3 || text.length > 600) {
        showFormError('Напишите комментарий — от 3 до 600 символов.');
        textArea.focus();
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Отправляем…';
      try {
        var comment = await state.store.addComment(project.id, author, text);
        state.comments = [comment].concat(state.comments.filter(function (c) {
          return String(c.id) !== String(comment.id);
        }));
        state.commentsError = '';
        form.reset();
        renderComments();
        showToast(state.store.mode === 'demo' ? 'Комментарий сохранён локально (демо-режим).' : 'Комментарий опубликован.');
      } catch (err) {
        showFormError('Не удалось отправить комментарий: ' + (err && err.message ? err.message : 'попробуйте ещё раз.'));
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Отправить комментарий';
      }
    });

    function showFormError(message) {
      errorBox.textContent = message;
      errorBox.hidden = false;
    }

    var section = h('section', { class: 'comments-section', 'aria-labelledby': 'commentsTitle' },
      h('div', { class: 'comments-head' },
        h('h3', { id: 'commentsTitle' }, 'Комментарии'),
        countEl
      ),
      form,
      listEl,
      emptyEl
    );

    section._commentsRefs = { countEl: countEl, listEl: listEl, emptyEl: emptyEl, errorBox: errorBox };
    return section;
  }

  function renderComments() {
    var section = document.querySelector('.comments-section');
    if (!section || !section._commentsRefs) return;
    var refs = section._commentsRefs;
    var list = Array.isArray(state.comments) ? state.comments : [];

    refs.listEl.innerHTML = '';
    refs.countEl.textContent = list.length + ' ' + plural(list.length, ['комментарий', 'комментария', 'комментариев']);

    if (state.commentsError) {
      refs.emptyEl.hidden = false;
      refs.emptyEl.textContent = state.commentsError;
      return;
    }

    if (!list.length) {
      refs.emptyEl.hidden = false;
      refs.emptyEl.textContent = state.store && state.store.mode === 'demo'
        ? 'Комментариев пока нет. В демо-режиме ваш комментарий увидите только вы.'
        : 'Комментариев пока нет. Будьте первым.';
      return;
    }

    refs.emptyEl.hidden = true;
    list.forEach(function (item) {
      var author = String(item.author || 'Гость').trim() || 'Гость';
      var initial = author.charAt(0).toUpperCase();
      var text = String(item.text || '');
      var dateText = formatDate(item.created_at);
      refs.listEl.appendChild(
        h('article', { class: 'comment' },
          h('div', { class: 'comment-avatar', 'aria-hidden': 'true' }, initial),
          h('div', { class: 'comment-body' },
            h('div', { class: 'comment-meta' },
              h('span', { class: 'comment-author' }, author),
              dateText ? h('time', { class: 'comment-date', datetime: String(item.created_at || '') }, dateText) : null
            ),
            h('p', { class: 'comment-text' }, text)
          )
        )
      );
    });
  }

  function openWork(project) {
    if (currentView === 'home') {
      state.homeScroll = window.scrollY;
    }
    currentView = 'work';
    state.currentProjectId = project.id;
    state.comments = [];
    state.commentsError = '';
    state.ratingPending = false;

    var homeView = document.getElementById('homeView');
    var workView = document.getElementById('workView');
    if (!workView || !homeView) return;

    var profile = state.data.profile || {};
    document.title = (project.title || 'Работа') + ' — ' + (profile.name || 'Портфолио');

    var ratingBox = buildRatingBox(project);
    var commentsSection = buildCommentsSection(project);

    var article = h('article', { class: 'detail-inner' },
      h('a', { class: 'back-link', href: '#/' }, '← Все работы'),
      h('header', { class: 'detail-header' },
        h('div', { class: 'detail-top' },
          h('span', { class: 'detail-category' }, project.category || 'Работа'),
          project.year ? h('span', { class: 'detail-year' }, project.year) : null
        ),
        h('h1', { class: 'detail-title' }, project.title || 'Без названия'),
        project.short ? h('p', { class: 'detail-summary' }, project.short) : null
      ),
      buildMedia(project),
      h('div', { class: 'detail-body' },
        h('div', { class: 'detail-description' }, project.description || project.short || ''),
        h('aside', { class: 'detail-aside' },
          Array.isArray(project.tags) && project.tags.length
            ? h('div', {},
                h('h2', {}, 'Теги'),
                h('ul', { class: 'tag-list' }, project.tags.map(function (tag) {
                  return h('li', {}, String(tag));
                }))
              )
            : null,
          h('div', {},
            h('h2', {}, 'Как оценить'),
            h('p', { class: 'form-note' }, 'Поставьте от 1 до 5 звёзд и оставьте комментарий — так автору виднее, что работает.')
          )
        )
      ),
      ratingBox,
      commentsSection
    );

    workView.innerHTML = '';
    workView.appendChild(article);
    homeView.hidden = true;
    workView.hidden = false;
    document.body.classList.add('is-detail-open');
    window.scrollTo(0, 0);
    updateRatingUI(project.id);
    renderComments();
    loadComments(project.id);
  }

  async function loadComments(projectId) {
    if (!state.store) return;
    try {
      var comments = await state.store.getComments(projectId);
      if (state.currentProjectId !== projectId) return;
      state.comments = Array.isArray(comments) ? comments : [];
      state.commentsError = '';
      renderComments();
    } catch (err) {
      if (state.currentProjectId !== projectId) return;
      state.comments = [];
      state.commentsError = 'Не удалось загрузить комментарии. Обновите страницу чуть позже.';
      renderComments();
    }
  }

  function showHome() {
    var homeView = document.getElementById('homeView');
    var workView = document.getElementById('workView');
    if (!homeView || !workView) return;
    var wasWork = currentView === 'work';
    currentView = 'home';
    state.currentProjectId = null;
    workView.hidden = true;
    workView.innerHTML = '';
    homeView.hidden = false;
    document.body.classList.remove('is-detail-open');
    var profile = state.data.profile || {};
    document.title = (profile.name || 'Портфолио') + ' — портфолио';

    var target = state.pendingScroll;
    state.pendingScroll = null;
    if (target) {
      if (target === 'top') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        window.requestAnimationFrame(function () {
          var node = document.getElementById(target);
          if (node) node.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
    } else if (wasWork && state.homeScroll) {
      window.requestAnimationFrame(function () {
        window.scrollTo(0, state.homeScroll);
      });
    }
  }

  function parseRoute() {
    var hash = window.location.hash || '#/';
    var match = hash.match(/^#\/work\/(.+)$/);
    if (match) {
      var id;
      try {
        id = decodeURIComponent(match[1]);
      } catch (err) {
        id = match[1];
      }
      return { view: 'work', id: id };
    }
    return { view: 'home' };
  }

  function handleRoute() {
    var route = parseRoute();
    if (route.view === 'work') {
      var projects = state.data.projects || [];
      var project = projects.find(function (p) { return p.id === route.id; });
      if (!project) {
        showHome();
        showToast('Работа не найдена — возможно, ссылка устарела.');
        if (window.location.hash !== '#/') {
          window.history.replaceState(null, '', '#/');
        }
        return;
      }
      openWork(project);
    } else {
      showHome();
    }
  }

  function bindScrollLinks() {
    document.addEventListener('click', function (event) {
      var link = event.target.closest ? event.target.closest('[data-scroll]') : null;
      if (!link) return;
      var target = link.getAttribute('data-scroll');
      event.preventDefault();
      if (currentView === 'home') {
        if (target === 'top') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          var node = document.getElementById(target);
          if (node) node.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } else {
        state.pendingScroll = target;
        if (window.location.hash === '#/' || window.location.hash === '') {
          handleRoute();
        } else {
          window.location.hash = '#/';
        }
      }
    });
  }

  async function init() {
    state.data = clone(loadData());
    state.userVotes = loadUserVotes();
    applyProfile();
    await initStore();
    state.userVotes = loadUserVotes();
    renderHeroFeature();
    renderFilters();
    renderWorks();
    bindScrollLinks();
    window.addEventListener('hashchange', handleRoute);
    handleRoute();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
