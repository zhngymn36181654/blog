(function () {
  'use strict';

  var filters = { category: 'all', year: 'all', month: 'all' };

  var resetBtn = document.getElementById('filter-reset-btn');

  function hasOption(type, value) {
    var container = document.getElementById('select-' + type);
    if (!container) return false;
    return Array.from(container.querySelectorAll('.option-item')).some(function (o) {
      return o.dataset.value === value;
    });
  }

  function itemCategories(item) {
    try { return JSON.parse(item.dataset.categories || '[]'); } catch (_) { return []; }
  }

  function matchesItem(item, f) {
    if (f.category !== 'all' && itemCategories(item).indexOf(f.category) === -1) return false;
    if (f.year !== 'all' && item.dataset.year !== f.year) return false;
    if (f.month !== 'all' && item.dataset.month !== f.month) return false;
    return true;
  }

  function initFromURL() {
    var params = new URLSearchParams(window.location.search);

    ['category', 'year', 'month'].forEach(function (key) {
      var val = params.get(key);
      if (val && hasOption(key, val)) {
        filters[key] = val;
        updateSelectUI(key, val);
      }
    });

    filterPosts();
  }

  function updateSelectUI(type, value) {
    var container = document.getElementById('select-' + type);
    if (!container) return;
    container.querySelectorAll('.option-item').forEach(function (o) {
      var matched = o.dataset.value === value;
      o.classList.toggle('selected', matched);
      if (matched) container.querySelector('.trigger-text').textContent = o.textContent;
    });
  }

  function filterPosts() {
    var items = document.querySelectorAll('.archive-item');
    var visibleCount = 0;

    items.forEach(function (item) {
      var match = matchesItem(item, filters);
      item.style.display = match ? '' : 'none';
      if (match) visibleCount++;
    });

    document.querySelectorAll('.archive-month-block').forEach(function (block) {
      var hasVisible = Array.from(block.querySelectorAll('.archive-item')).some(function (i) {
        return i.style.display !== 'none';
      });
      block.style.display = hasVisible ? '' : 'none';
    });

    var emptyEl = document.querySelector('.archive-empty');
    if (visibleCount === 0) {
      if (!emptyEl) {
        emptyEl = document.createElement('div');
        emptyEl.className = 'archive-empty';
        emptyEl.textContent = '没有找到匹配的文章';
        var content = document.querySelector('.archive-content');
        if (content) content.appendChild(emptyEl);
      }
      emptyEl.style.display = '';
    } else if (emptyEl) {
      emptyEl.style.display = 'none';
    }

    var hasFilter = filters.category !== 'all' || filters.year !== 'all' || filters.month !== 'all';
    if (resetBtn) resetBtn.style.display = hasFilter ? '' : 'none';

    updateDisabledOptions();

    updateURL();
  }

  function updateDisabledOptions() {
    var items = document.querySelectorAll('.archive-item');

    ['category', 'year', 'month'].forEach(function (type) {
      var container = document.getElementById('select-' + type);
      if (!container) return;

      container.querySelectorAll('.option-item').forEach(function (option) {
        var val = option.dataset.value;
        var disabled = false;

        if (val !== 'all') {
          var testFilters = {
            category: filters.category,
            year: filters.year,
            month: filters.month
          };
          testFilters[type] = val;

          disabled = !Array.from(items).some(function (item) {
            return matchesItem(item, testFilters);
          });
        }

        option.classList.toggle('disabled', disabled);
      });
    });
  }

  function updateURL() {
    var params = new URLSearchParams();
    if (filters.category !== 'all') params.set('category', filters.category);
    if (filters.year !== 'all') params.set('year', filters.year);
    if (filters.month !== 'all') params.set('month', filters.month);

    var qs = params.toString();
    var newURL = window.location.pathname + (qs ? '?' + qs : '');
    window.history.replaceState(null, '', newURL);
  }

  function resetFilters() {
    filters = { category: 'all', year: 'all', month: 'all' };
    ['category', 'year', 'month'].forEach(function (key) {
      updateSelectUI(key, 'all');
    });
    filterPosts();
  }

  document.addEventListener('click', function (e) {

    var trigger = e.target.closest('.select-trigger');
    if (trigger) {
      var parent = trigger.parentElement;
      document.querySelectorAll('.custom-select.open').forEach(function (el) {
        if (el !== parent) el.classList.remove('open');
      });
      parent.classList.toggle('open');
      if (parent.classList.contains('open') && window.LiquidGlass) {
        var menu = parent.querySelector('.select-options');
        if (menu) requestAnimationFrame(function () { window.LiquidGlass.refit(menu); });
      }
      e.stopPropagation();
      return;
    }

    var option = e.target.closest('.option-item');
    if (option) {

      if (option.classList.contains('disabled')) return;

      var selectContainer = option.closest('.custom-select');
      var value = option.dataset.value;
      var type = selectContainer.id.replace('select-', '');

      selectContainer.classList.remove('open');
      filters[type] = value;
      updateSelectUI(type, value);
      filterPosts();
      return;
    }

    if (!e.target.closest('.custom-select')) {
      document.querySelectorAll('.custom-select.open').forEach(function (el) { el.classList.remove('open'); });
    }
  });

  if (resetBtn) resetBtn.addEventListener('click', resetFilters);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFromURL);
  } else {
    initFromURL();
  }
})();
