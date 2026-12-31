/*
 * Редактор 19 точок крила на canvas.
 *
 * Однаково працює мишею, пальцем і стилусом (Pointer Events):
 *   дотик / клік по фото    - поставити наступну точку;
 *   потягнути точку         - перемістити (зʼявляється лупа, бо палець закриває місце);
 *   потягнути фото          - зсунути; два пальці або коліщатко - збільшити;
 *   стрілки клавіатури      - зсунути вибрану точку на 1 піксель фото (Shift - на 10).
 * Координати точок зберігаються в пікселях оригіналу фото, вісь y донизу.
 */
(function (root) {
  /* Спільний вигляд точки (1.29.0) для редакторів крила й хоботка: тонке кільце з порожньою серединою,
     темний обідок і світле кільце, тож місце під точкою видно і на світлому склі, і на темному хоботку.
     kind: '' звичайна, 'sel' вибрана (більша, блакитна, з хрестиком із проміжком), 'bad' сумнівна (червона). */
  /* 1.50.4 (Євген: «головні точки виділити жовтим»): точки, з яких рахуються індекси - яскраво-фіолетові (1.50.6: жовтий зливався з білим), решта білі, розмір той самий.
     Кубітальний 1, 2, 4; гантельний 1, 4, 3, 6; дискоїдальне зміщення 3, 5, 7, 19 (wing.js). Індекси з нуля. */
  root.BM_KEY = [0, 1, 2, 3, 4, 5, 6, 18];
  /* 1.50.7 (Євген: «більш кислотний колір», фіолетовий губився): головні точки салатові (#aaff00) і трохи більші за білі,
     темний обідок - зовні, колір він не зменшує. Вибрана точка - блакитна, без кільця (кільце затуляло місце навколо точки). */
  root.BM_LIME = '#5aff00';   // 1.50.8: колір головних точок - лише тут (запасний варіант Євгена: '#e6ff00')
  root.BMDot = function (c, x, y, r, idx, bad, sel) {
    var key = idx != null && root.BM_KEY.indexOf(idx) >= 0, rr = r,   // 1.50.8: той самий розмір, що й білі проколи
      rim = Math.max(0.6, r * 0.55);
    c.save(); c.fillStyle = 'rgba(0,0,0,.8)'; c.beginPath(); c.arc(x, y, rr + rim, 0, Math.PI * 2); c.fill();
    c.fillStyle = sel ? '#4fc3ff' : bad ? '#ff453a' : key ? root.BM_LIME : '#ffffff'; c.beginPath(); c.arc(x, y, rr, 0, Math.PI * 2); c.fill(); c.restore();
  };
  root.BMMark = function (c, x, y, kind, sz, idx) {
    /* 1.41.0: одна точка на весь сайт - «прокол голкою»: біла крапка 1,3 px екрана з ледь помітним темним обідком,
       сумнівна - червона того самого розміру, вибрана - тонке блакитне кільце навколо. Розмір не залежить від збільшення. */
    root.BMDot(c, x, y, kind === 'sel' ? 1.3 : 2.2, idx, kind === 'bad', kind === 'sel');
  };
  root.BMPin = function (c, x, y, bad, k, idx) {
    root.BMDot(c, x, y, 1.3 * (k || 1), idx, bad);
  };
  /* Чорно-біла копія фото лише для показу; виміри й точки рахуються з оригіналу. Кешується на самому зображенні. */
  root.BMGray = function (img) {
    if (img._bmGray) return img._bmGray;
    var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    var x = cv.getContext('2d'); x.drawImage(img, 0, 0);
    try { var d = x.getImageData(0, 0, w, h), a = d.data; for (var i = 0; i < a.length; i += 4) { var g = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2]; a[i] = a[i + 1] = a[i + 2] = g; } x.putImageData(d, 0, 0); } catch (e) { return img; }
    img._bmGray = cv; return cv;
  };
  'use strict';
  // 1.50.9 (Євген погодив): радіус точки в CSS-пікселях - у спокої більша (колір видно), під час перетягування - «прокол», щоб не закривати перетин.
  var DOT_REST = 2.2, DOT_DRAG = 1.3;
  var TAP_SLOP = 8, HIT = 22, MAX_SCALE = 40;

  function Editor(host, opts) {
    this.host = host;
    this.opts = opts || {};
    this.points = (opts.points || []).map(function (p) { return p ? [p[0], p[1]] : null; }); // null: точка поза кадром
    this.history = [];
    this.editable = opts.editable !== false;
    this.sel = -1;
    this.ptrs = {};
    this.calib = null;
    this.pxPerMm = opts.pxPerMm || null;
    this.showNums = opts.showNums !== false; // номери точок: перемикач у панелі, розкладаються без накладання
    this.bad = opts.bad || [];               // сумнівні точки (індекси з 0): червоні з кільцем
    this.showDs = !!opts.ds;                 // побудова дискоїдального зміщення лише коли ДЗ увімкнено

    host.classList.add('ed');
    this.cv = document.createElement('canvas');
    this.cv.className = 'ed-canvas';
    this.cv.setAttribute('tabindex', '0');
    this.cv.setAttribute('aria-label', 'Фото крила для розмітки точок');
    this.loupe = document.createElement('canvas');
    this.loupe.className = 'ed-loupe';
    host.appendChild(this.cv);
    host.appendChild(this.loupe);
    // 1.50.4 (Євген: «як на картах у RPG-іграх - де я приблизно по крилу»): мінікарта - усе крило дрібно, рамка видимої частини
    // і вибрана точка. Видно під час перетягування і коли крило збільшене. Тап по мінікарті переносить туди вигляд.
    if (/[?&]bmtest\b/.test(location.search)) window.__ed = this;   // лише для тестів
    this.mini = document.createElement('canvas');
    this.mini.className = 'ed-mini';
    host.appendChild(this.mini);
    var selfM = this;
    this.mini.addEventListener('pointerdown', function (e) {
      e.preventDefault(); e.stopPropagation(); if (!selfM.ready || !selfM._miniK) return;
      var r = selfM.mini.getBoundingClientRect(), ix = (e.clientX - r.left) / selfM._miniK, iy = (e.clientY - r.top) / selfM._miniK;
      selfM.ox = selfM.w / 2 - ix * selfM.scale; selfM.oy = selfM.h / 2 - iy * selfM.scale; selfM.draw();
    });
    this.ctx = this.cv.getContext('2d');

    var self = this;
    this.img = new Image();
    this.img.onload = function () { self.ready = true; self.resize(); self.fit(); self.emit(); };
    this.img.onerror = function () { if (self.opts.onError) self.opts.onError(); };
    this.img.src = opts.src;

    this._onResize = function () { self.resize(); self.draw(); };
    window.addEventListener('resize', this._onResize);
    // 1.45.1: розмір місця під крилом міняється й без зміни вікна (кнопки, підказка) - стежимо за самим місцем.
    if (window.ResizeObserver) { this._ro = new ResizeObserver(function () { if (!self.ready) return; var r = self.host.getBoundingClientRect(); if (Math.abs(r.width - self.w) > 1 || Math.abs(r.height - self.h) > 1) { self.resize(); self.draw(); } }); this._ro.observe(this.host); }
    this.bind();
  }

  Editor.prototype.emit = function () { if (this.opts.onChange) this.opts.onChange(this.points.slice(), this); };

  Editor.prototype.resize = function () {
    var r = this.host.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.cv.width = Math.round(this.w * dpr); this.cv.height = Math.round(this.h * dpr);
    this.cv.style.width = this.w + 'px'; this.cv.style.height = this.h + 'px';
    this.dpr = dpr;
  };

  Editor.prototype.fit = function () {
    if (!this.ready) return;
    var vd = this.vdim(), s = Math.min(this.w / vd[0], this.h / vd[1]) * 0.96, self0 = this;
    this.scale = s;
    this.ox = (this.w - vd[0] * s) / 2;
    this.oy = (this.h - vd[1] * s) / 2;
    // fitPts (сайт 1.41.0, вікно перевірки): вписуємо саме крило - рамку точок із полями, а не все фото.
    var P = this.points.filter(Boolean).map(function (p) { return self0.fwd(p[0], p[1]); });
    // 1.50.9: фото - це вже вирізане крило (не набагато більше за рамку точок) - показуємо його цілим, з коренем.
    var bbw = P.length >= 3 ? Math.max.apply(null, P.map(function (p) { return p[0]; })) - Math.min.apply(null, P.map(function (p) { return p[0]; })) : 0;
    if (this.opts.fitPts && P.length >= 3 && vd[0] > bbw * 2.2) {
      var xs = P.map(function (p) { return p[0]; }), ys = P.map(function (p) { return p[1]; }), x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
      var pd = Math.max(x1 - x0, y1 - y0) * 0.3, bw = x1 - x0 + 2 * pd, bh = y1 - y0 + 2 * pd;
      s = Math.min(this.w / bw, this.h / bh); this.scale = s; this.ox = this.w / 2 - (x0 + x1) / 2 * s; this.oy = this.h / 2 - (y0 + y1) / 2 * s;
    }
    this.minScale = s * 0.5; this.fitScale = s;
    this.draw();
  };

  /* 1.50.8 (Євген: «перевернути крило»): поворот на 90° і дзеркало - лише вигляд. Точки зберігаються в координатах фото,
     тож індекси й збережені координати від повороту не змінюються. fwd: фото → вигляд (без масштабу), inv - назад. */
  Editor.prototype.vdim = function () { var W = this.img.naturalWidth, H = this.img.naturalHeight; return (this.rot || 0) % 2 ? [H, W] : [W, H]; };
  Editor.prototype.fwd = function (x, y) { var W = this.img.naturalWidth, H = this.img.naturalHeight, r = this.rot || 0;
    if (this.flip) x = W - x;
    for (var i = 0; i < r; i++) { var t = x; x = H - y; y = t; t = W; W = H; H = t; }
    return [x, y]; };
  Editor.prototype.inv = function (x, y) { var d = this.vdim(), W = d[0], H = d[1], r = this.rot || 0;
    for (var i = 0; i < r; i++) { var t = y; y = W - x; x = t; t = W; W = H; H = t; }
    if (this.flip) x = W - x;
    return [x, y]; };
  Editor.prototype.affine = function () { var o = this.fwd(0, 0), a = this.fwd(1, 0), b = this.fwd(0, 1); return [a[0] - o[0], a[1] - o[1], b[0] - o[0], b[1] - o[1], o[0], o[1]]; };
  Editor.prototype.turn = function (flip) {
    if (!this.ready) return; var c = this.toImg(this.w / 2, this.h / 2);
    if (flip) this.flip = !this.flip; else this.rot = ((this.rot || 0) + 1) % 4;
    var v = this.fwd(c[0], c[1]); this.ox = this.w / 2 - v[0] * this.scale; this.oy = this.h / 2 - v[1] * this.scale; this.draw();
  };
  Editor.prototype.toImg = function (x, y) { return this.inv((x - this.ox) / this.scale, (y - this.oy) / this.scale); };
  /* 1.44.0 (Євген, 29.12: «точки не точно»): координата точки - центр пікселя (так рахує auto.js: піксель i - це i,
     див. (p + 0.5) * f - 0.5), а полотно малює піксель i від i до i + 1. Раніше точки малювались на пів пікселя вліво-вгору,
     і на сильно збільшеному крилі це було помітно. toScr / ptImg - для точок, toImg - для полотна (масштаб, лупа). */
  var HP = 0.5;
  Editor.prototype.toScr = function (p) { var v = this.fwd(p[0] + HP, p[1] + HP); return [v[0] * this.scale + this.ox, v[1] * this.scale + this.oy]; };
  Editor.prototype.ptImg = function (x, y) { var q = this.toImg(x, y); return [q[0] - HP, q[1] - HP]; };

  Editor.prototype.local = function (e) {
    var r = this.cv.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  /*
   * Радіус влучання в точку. Поки точки ще ставляться, він малий: при малому
   * збільшенні сусідні точки (1 і 2) бувають ближче за палець, і дотик поруч
   * має ставити НОВУ точку, а не вибирати стару.
   */
  Editor.prototype.hit = function (x, y, r) {
    var best = -1, bd = r || (this.points.length < BMWing.N ? 9 : this.opts.pin ? 30 : HIT);   // 1.44.0: у вікні перевірки зона дотику велика, прокол малий
    for (var i = 0; i < this.points.length; i++) {
      if (!this.points[i]) continue;
      var s = this.toScr(this.points[i]);
      var dd = Math.sqrt((s[0] - x) * (s[0] - x) + (s[1] - y) * (s[1] - y));
      if (dd < bd) { bd = dd; best = i; }
    }
    return best;
  };

  Editor.prototype.clampImg = function (p) {
    return [Math.max(0, Math.min(this.img.naturalWidth, p[0])), Math.max(0, Math.min(this.img.naturalHeight, p[1]))];
  };

  Editor.prototype.zoomAt = function (x, y, ns) {
    ns = Math.max(this.minScale || 0.01, Math.min(MAX_SCALE, ns));
    var ip = this.toImg(x, y);
    this.scale = ns;
    this.ox = x - ip[0] * ns; this.oy = y - ip[1] * ns;
    this.draw();
  };

  Editor.prototype.snapshot = function () {
    this.redoStack = [];   // 1.44.0: новий крок скасовує «Повторити»
    this.history.push(JSON.stringify(this.points));
    if (this.history.length > 100) this.history.shift();
  };

  Editor.prototype.bind = function () {
    var self = this, cv = this.cv;

    cv.addEventListener('pointerdown', function (e) {
      if (!self.ready) return;
      cv.focus({ preventScroll: true });
      try { cv.setPointerCapture(e.pointerId); } catch (x) {}
      var p = self.local(e);
      self.ptrs[e.pointerId] = { x: p[0], y: p[1], sx: p[0], sy: p[1], moved: false };
      var ids = Object.keys(self.ptrs);
      if (ids.length === 2) {
        var a = self.ptrs[ids[0]], b = self.ptrs[ids[1]];
        self.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: self.scale,
                       m: self.toImg((a.x + b.x) / 2, (a.y + b.y) / 2) };
        self.drag = null; self.hideLoupe();
        return;
      }
      if (ids.length > 2) return;
      var h = (self.editable && !self.calib) ? self.hit(p[0], p[1]) : -1;
      // 1.50.8 (Євген: «закріпити точку»): точку, яку людина вже поставила, випадковий дотик не зрушить - спершу торкнутися (стане блакитною), потім вести.
      if (h >= 0 && self.opts.pin && self.fixed && self.fixed[h] && self.sel !== h) { self.sel = h; self.draw(); if (self.opts.onSel) self.opts.onSel(h); self.pan = { ox: self.ox, oy: self.oy }; return; }
      if (h >= 0) {
        self.snapshot();
        var sp = self.toScr(self.points[h]);
        // 1.45.1: пальцем точка йде вдвічі повільніше за палець - палець відходить і не закриває її, а зсув точніший.
        self.drag = { i: h, dx: sp[0] - p[0], dy: sp[1] - p[1], touch: e.pointerType === 'touch', sx: sp[0], sy: sp[1], px: p[0], py: p[1], orig: self.points[h].slice() };
        self.sel = h; self.draw(); self.showLoupe(sp[0], sp[1]); if (self.opts.onSel) self.opts.onSel(h);
      } else {
        self.pan = { ox: self.ox, oy: self.oy };
      }
    });

    cv.addEventListener('pointermove', function (e) {
      var t = self.ptrs[e.pointerId];
      if (!t) return;
      var p = self.local(e);
      t.x = p[0]; t.y = p[1];
      if (Math.abs(t.x - t.sx) > TAP_SLOP || Math.abs(t.y - t.sy) > TAP_SLOP) t.moved = true;
      var ids = Object.keys(self.ptrs);
      if (self.pinch && ids.length >= 2) {
        var a = self.ptrs[ids[0]], b = self.ptrs[ids[1]];
        var ns = Math.max(self.minScale, Math.min(MAX_SCALE, self.pinch.s * Math.hypot(a.x - b.x, a.y - b.y) / self.pinch.d));
        var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        self.scale = ns; self.ox = mx - self.pinch.m[0] * ns; self.oy = my - self.pinch.m[1] * ns;
        self.draw();
      } else if (self.drag) {
        var D = self.drag, k = D.touch ? 0.5 : 1, sx = D.sx + (p[0] - D.px) * k, sy = D.sy + (p[1] - D.py) * k;
        self.points[self.drag.i] = self.clampImg(self.ptImg(sx, sy));
        self.draw(); self.showLoupe(sx, sy);
        if (!self.opts.pin) self.emit();   // 1.44.0: у вікні перевірки розрахунок крила - після відпускання точки
      } else if (self.pan && t.moved) {
        self.ox = self.pan.ox + (t.x - t.sx); self.oy = self.pan.oy + (t.y - t.sy);
        self.draw();
      }
    });

    function end(e) {
      var t = self.ptrs[e.pointerId];
      if (!t) return;
      delete self.ptrs[e.pointerId];
      var wasPinch = !!self.pinch;
      if (Object.keys(self.ptrs).length < 2) self.pinch = null;
      if (self.drag) {
        if (!t.moved) self.history.pop(); else { (self.fixed = self.fixed || {})[self.drag.i] = 1; }
        // 1.50.8: відпустили - точка лишається вибраною (блакитна), щоб довести; «Закріпити», вибір іншої точки чи дотик у порожнє закріплюють її.
        self.drag = null; self.hideLoupe(); self.draw(); self.emit(); return;
      }
      self.pan = null;
      if (wasPinch || t.moved || e.type === 'pointercancel') return;
      self.tap(t.x, t.y);
    }
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);

    cv.addEventListener('wheel', function (e) {
      e.preventDefault();
      var p = self.local(e);
      self.zoomAt(p[0], p[1], self.scale * Math.pow(1.0015, -e.deltaY));
    }, { passive: false });

    cv.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'Z' && e.shiftKey))) { e.preventDefault(); self.redo(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); self.undo(); return; }
      if (e.key === 'Escape' && self.sel >= 0) { e.preventDefault(); e.stopPropagation(); self.sel = -1; self.draw(); return; }   // 1.50.8: Esc лише знімає вибір
      if (self.sel < 0 || !self.editable) return;
      var k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!k) return;
      e.preventDefault();
      var step = e.shiftKey ? 10 : 1;
      self.snapshot();
      var q = self.points[self.sel];
      if (!q) return;
      self.points[self.sel] = self.clampImg([q[0] + k[0] * step, q[1] + k[1] * step]);
      self.draw(); self.emit();
    });
  };

  Editor.prototype.tap = function (x, y) {
    var ip = this.toImg(x, y);
    var inside = ip[0] >= 0 && ip[1] >= 0 && ip[0] <= this.img.naturalWidth && ip[1] <= this.img.naturalHeight;
    if (this.calib) {
      if (!inside) return;
      this.calib.pts.push(ip);
      this.draw();
      if (this.calib.pts.length === 2) {
        var c = this.calib; this.calib = null;
        var px = Math.hypot(c.pts[0][0] - c.pts[1][0], c.pts[0][1] - c.pts[1][1]);
        this.draw();
        c.done(px);
      }
      return;
    }
    if (!this.editable) return;
    var h = this.hit(x, y);
    if (h >= 0) { this.sel = h; this.draw(); if (this.opts.onSel) this.opts.onSel(h); return; }
    var pp = [ip[0] - HP, ip[1] - HP];
    // 1.50.8: дотик у порожнє місце лише знімає вибір (раніше переносив туди вибрану точку - вона «стрибала» від випадкового дотику).
    if (this.opts.pin && this.points.length === BMWing.N) { if (this.sel >= 0) { this.sel = -1; this.draw(); } return; }
    if (this.points.length < BMWing.N && inside) {
      this.snapshot();
      this.points.push(pp);
      this.sel = this.points.length - 1;
      this.draw(); this.emit();
    }
  };

  Editor.prototype.undo = function () {
    if (!this.history.length) return;
    var was = this.points; (this.redoStack = this.redoStack || []).push(JSON.stringify(was));
    this.points = JSON.parse(this.history.pop());
    this.sel = Math.min(this.sel, this.points.length - 1);
    this.flashDiff(was); this.draw(); this.emit();
  };
  /* 1.44.0: «Повторити» і коротке підсвічування точки, що повернулась. */
  Editor.prototype.redo = function () {
    if (!this.redoStack || !this.redoStack.length) return;
    var was = this.points; this.history.push(JSON.stringify(was));
    this.points = JSON.parse(this.redoStack.pop());
    this.flashDiff(was); this.draw(); this.emit();
  };
  Editor.prototype.resetTo = function (pts) { this.snapshot(); this.fixed = {}; this.sel = -1; var was = this.points; this.points = (pts || []).map(function (p) { return p ? [p[0], p[1]] : null; }); this.flashDiff(was); this.draw(); this.emit(); };
  Editor.prototype.resetOne = function (i, p) { if (i < 0 || !p) return; this.snapshot(); var was = this.points.map(function (q) { return q && q.slice(); }); this.points[i] = [p[0], p[1]]; if (this.fixed) delete this.fixed[i]; this.flashDiff(was); this.draw(); this.emit(); };
  Editor.prototype.pinSel = function () { if (this.sel >= 0) { (this.fixed = this.fixed || {})[this.sel] = 1; this.sel = -1; this.draw(); } };
  Editor.prototype.canUndo = function () { return this.history.length > 0; };
  Editor.prototype.canRedo = function () { return !!(this.redoStack && this.redoStack.length); };
  Editor.prototype.flashDiff = function (was) {
    var self = this, ch = [];
    this.points.forEach(function (p, i) { var q = was[i]; if (!p !== !q || (p && (Math.abs(p[0] - q[0]) > 0.01 || Math.abs(p[1] - q[1]) > 0.01))) ch.push(i); });
    if (!ch.length) return; this.flash = ch; if (ch.length === 1) this.sel = ch[0];
    clearTimeout(this._ft); this._ft = setTimeout(function () { self.flash = null; self.draw(); }, 700);
  };
  Editor.prototype.removeLast = function () {
    if (!this.points.length) return;
    this.snapshot(); this.points.pop(); this.sel = this.points.length - 1; this.draw(); this.emit();
  };
  Editor.prototype.clear = function () {
    if (!this.points.length) return;
    this.snapshot(); this.points = []; this.sel = -1; this.draw(); this.emit();
  };
  Editor.prototype.setPoints = function (pts) {
    this.points = (pts || []).map(function (p) { return p ? [p[0], p[1]] : null; });
    this.history = []; this.sel = -1; this.fixed = {}; this.draw(); this.emit();
  };
  Editor.prototype.zoom = function (k) { this.zoomAt(this.w / 2, this.h / 2, this.scale * k); };
  Editor.prototype.startCalibration = function (done) { this.calib = { pts: [], done: done }; this.draw(); };
  Editor.prototype.cancelCalibration = function () { this.calib = null; this.draw(); };

  /* 1.45.1 (Євген, 30.12): у лупі видно, де ти на крилі - сусідні точки з номерами, де точка була до зсуву (порожнє кільце)
     і менше збільшення, щоб лишався орієнтир. Лупа в куті, протилежному пальцю. */
  Editor.prototype.showLoupe = function (sx, sy) {
    var L = this.loupe, size = this.w < 600 ? 168 : 140;
    // Збільшення таке, щоб найближча сусідня точка була в лупі (~55 пікс. від центру): видно, куди веде точка.
    var cp = this.sel >= 0 && this.points[this.sel], dn = Infinity;
    if (cp) for (var n = 0; n < this.points.length; n++) { var pn = this.points[n]; if (pn && n !== this.sel) dn = Math.min(dn, Math.hypot(pn[0] - cp[0], pn[1] - cp[1])); }
    var z = Math.max(this.scale * 1.3, Math.min(this.scale * 4, 12, dn === Infinity ? this.scale * 2.5 : 55 / Math.max(dn, 1)));
    var dpr = this.dpr, self = this;
    L.width = size * dpr; L.height = size * dpr;
    L.style.width = size + 'px'; L.style.height = size + 'px';
    var left = sx < this.w / 2 ? this.w - size - 8 : 8, low = sy < size + 40 && this.h > 2 * size + 40;
    L.style.left = left + 'px'; L.style.top = (low ? this.h - size - 8 : 8) + 'px';
    this._loupeAt = { left: left, low: low, size: size };
    L.style.display = 'block';
    var c = L.getContext('2d'), m = size / 2;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, size, size);
    c.save();
    c.beginPath(); c.arc(m, m, m - 2, 0, Math.PI * 2); c.clip();
    c.fillStyle = '#000'; c.fillRect(0, 0, size, size);
    var ip = this.toImg(sx, sy), src = this._pinImg || this.img;
    var fip = this.fwd(ip[0], ip[1]), me = this, T = function (q) { var v = me.fwd(q[0] + 0.5, q[1] + 0.5); return [m + (v[0] - fip[0]) * z, m + (v[1] - fip[1]) * z]; };   // точки - центри пікселів
    c.imageSmoothingEnabled = z < 4;
    var A2 = this.affine(); c.save(); c.translate(m, m); c.scale(z, z); c.translate(-fip[0], -fip[1]); c.transform(A2[0], A2[1], A2[2], A2[3], A2[4], A2[5]); c.drawImage(src, 0, 0); c.restore();
    // Сусідні точки з номерами - орієнтир.
    c.font = '600 11px system-ui, sans-serif'; c.textBaseline = 'middle'; c.textAlign = 'left';
    for (var k = 0; k < this.points.length; k++) { var q = this.points[k]; if (!q || k === this.sel) continue; var t = T(q);
      if (t[0] < -20 || t[1] < -20 || t[0] > size + 20 || t[1] > size + 20) continue;
      root.BMDot(c, t[0], t[1], 2, k);
      c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(t[0] + 4, t[1] - 7, k >= 9 ? 16 : 10, 14); c.fillStyle = '#fff'; c.fillText(String(k + 1), t[0] + 5, t[1]); }
    // Де точка була до зсуву.
    if (this.drag && this.drag.orig) { var o = T(this.drag.orig); c.strokeStyle = 'rgba(255,214,10,.95)'; c.lineWidth = 1.5; c.beginPath(); c.arc(o[0], o[1], 5, 0, 7); c.stroke();
    }   // 1.50.4: без лінії від старого місця до пальця - лише кружечок, де точка була
    c.strokeStyle = 'rgba(79,195,255,.95)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(m, 6); c.lineTo(m, m - 5); c.moveTo(m, m + 5); c.lineTo(m, size - 6);
    c.moveTo(6, m); c.lineTo(m - 5, m); c.moveTo(m + 5, m); c.lineTo(size - 6, m); c.stroke();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(m, m, 1.3, 0, 7); c.fill();
    if (this.sel >= 0) { c.font = '700 12px system-ui, sans-serif'; var lb = 'Точка ' + (this.sel + 1), lw = c.measureText(lb).width + 10;
      c.fillStyle = 'rgba(0,0,0,.7)'; c.fillRect(m - lw / 2, 10, lw, 17); c.fillStyle = '#4fc3ff'; c.textAlign = 'center'; c.fillText(lb, m, 18.5); }
    c.restore();
    c.strokeStyle = '#4fc3ff'; c.lineWidth = 3;
    c.beginPath(); c.arc(m, m, m - 2, 0, Math.PI * 2); c.stroke();
  };
  Editor.prototype.hideLoupe = function () { this.loupe.style.display = 'none'; this._loupeAt = null; this.drawMini(); };
  /* Мінікарта: поруч із лупою (той самий бік екрана, під або над нею), а без лупи - у кутку, протилежному від вибраної точки. */
  Editor.prototype.drawMini = function () {
    var M = this.mini; if (!M || !this.ready || !this.img) return;
    var zoomed = this.scale > (this.fitScale || this.scale) * 1.25, show = !!this.drag || zoomed;
    if (!show || this.calib) { M.style.display = 'none'; return; }
    var iw = this.img.naturalWidth, ih = this.img.naturalHeight, mw = this.w < 600 ? 120 : 150, k = mw / iw, mh = Math.round(ih * k), dpr = this.dpr;
    if (mh > mw) { k = mw / ih; mh = mw; mw = Math.round(iw * k); }   // високий знімок (скельце): мінікарта не вища за ширину
    this._miniK = k;
    M.width = mw * dpr; M.height = mh * dpr; M.style.width = mw + 'px'; M.style.height = mh + 'px';
    var La = this._loupeAt, x, y;
    if (La) { x = La.left + (La.size - mw) / 2; y = La.low ? this.h - La.size - 16 - mh : 8 + La.size + 8; }
    else { var sp = this.sel >= 0 && this.points[this.sel] ? this.toScr(this.points[this.sel]) : [0, this.h]; x = sp[0] < this.w / 2 ? this.w - mw - 8 : 8; y = sp[1] < this.h / 2 ? this.h - mh - 8 : 8; }
    M.style.left = Math.max(4, Math.min(this.w - mw - 4, x)) + 'px'; M.style.top = Math.max(4, y) + 'px'; M.style.display = 'block';
    var c = M.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.drawImage(this._pinImg || this.img, 0, 0, mw, mh);
    c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(0, 0, mw, mh);
    for (var i = 0; i < this.points.length; i++) { var q = this.points[i]; if (!q) continue;
      c.fillStyle = i === this.sel ? '#4fc3ff' : root.BM_KEY.indexOf(i) >= 0 ? root.BM_LIME : '#fff';
      c.beginPath(); c.arc(q[0] * k, q[1] * k, i === this.sel ? 2.4 : 1.2, 0, 7); c.fill(); }
    // рамка видимої частини
    var cs = [this.toImg(0, 0), this.toImg(this.w, 0), this.toImg(0, this.h), this.toImg(this.w, this.h)], xs = cs.map(function (q) { return q[0]; }), ys = cs.map(function (q) { return q[1]; });
    var ax = Math.max(0, Math.min.apply(null, xs) * k), ay = Math.max(0, Math.min.apply(null, ys) * k), bx = Math.min(mw, Math.max.apply(null, xs) * k), by = Math.min(mh, Math.max.apply(null, ys) * k);
    c.strokeStyle = '#ffd60a'; c.lineWidth = 1.5; c.strokeRect(ax, ay, bx - ax, by - ay);
    if (this.sel >= 0 && this.points[this.sel]) { var s0 = this.points[this.sel]; c.strokeStyle = '#4fc3ff'; c.lineWidth = 1; c.beginPath(); c.arc(s0[0] * k, s0[1] * k, 5, 0, 7); c.stroke(); }
  };

  Editor.prototype.draw = function () {
    if (!this.ready) return;
    if (this.sel !== this._lastSel) { this._lastSel = this.sel; if (this.opts.onSelChange) this.opts.onSelChange(this.sel); }   // 1.50.8: кнопка «Закріпити»
    if (this.mini) { var selfD = this; if (!this._miniRaf) this._miniRaf = requestAnimationFrame(function () { selfD._miniRaf = 0; selfD.drawMini(); }); }
    var c = this.ctx, self = this;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    var pin = !!this.opts.pin;
    c.fillStyle = pin ? '#000' : '#20201d'; c.fillRect(0, 0, this.w, this.h);
    c.imageSmoothingEnabled = pin || this.scale < 2;
    // pin (1.41.0): крило на чорному тлі, сіре й трохи притемнене, щоб жилки й білі проколи було добре видно.
    // 1.44.0: сіре притемнене крило готуємо один раз, а не на кожен рух пальця (на телефоні фільтр на кожен кадр гальмував).
    var src = this.gray ? root.BMGray(this.img) : this.img;
    if (pin) { if (!this._pinImg) { var pc = document.createElement('canvas'); pc.width = this.img.naturalWidth; pc.height = this.img.naturalHeight; var px = pc.getContext('2d'); px.filter = 'grayscale(1) brightness(0.62) contrast(1.2)'; px.drawImage(this.img, 0, 0); this._pinImg = pc; } src = this._pinImg; }
    var A = this.affine(); c.save(); c.translate(this.ox, this.oy); c.scale(this.scale, this.scale); c.transform(A[0], A[1], A[2], A[3], A[4], A[5]); c.drawImage(src, 0, 0); c.restore();
    if (pin) {
      if (this.hidePts) return;
      // Точки - як укол голкою: біла цятка ~2 пікс., без ліній і номерів. Вибрана - з тонким кільцем навколо (центр лишається відкритим).
      for (var k = 0; k < this.points.length; k++) { var q = this.points[k]; if (!q) continue; var sq = this.toScr(q), bd = this.bad.indexOf(k) >= 0;
        root.BMDot(c, sq[0], sq[1], k === this.sel && this.drag ? DOT_DRAG : DOT_REST, k, bd, k === this.sel);
        if (this.flash && this.flash.indexOf(k) >= 0) { c.strokeStyle = '#ffd60a'; c.lineWidth = 2; c.beginPath(); c.arc(sq[0], sq[1], 11, 0, 7); c.stroke(); }
        if (k === this.sel) {
          if (this.editable) { c.font = '600 12px system-ui, sans-serif'; c.textBaseline = 'middle'; c.textAlign = 'left'; var lt = String(k + 1), lw = c.measureText(lt).width + 8;
            c.fillStyle = 'rgba(0,0,0,.7)'; c.fillRect(sq[0] + 10, sq[1] - 9, lw, 18); c.fillStyle = '#4fc3ff'; c.fillText(lt, sq[0] + 14, sq[1]); } } }
      return;
    }

    var P = this.points, S = function (i) { return self.toScr(P[i - 1]); }, H = function () { for (var j = 0; j < arguments.length; j++) if (!P[arguments[j] - 1]) return false; return true; };
    function line(a, b, color, width, dash) {
      c.save(); c.strokeStyle = color; c.lineWidth = width; c.setLineDash(dash || []);
      c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); c.restore();
    }
    // Побудова: відрізки кубітального індексу
    if (!this.hidePts && P.length >= 2 && H(1, 2)) line(S(1), S(2), 'rgba(0,194,255,.75)', 1.5);
    if (!this.hidePts && P.length >= 4 && H(2, 4)) line(S(2), S(4), 'rgba(255,212,0,.75)', 1.5);
    // Побудова дискоїдального зміщення
    var res = !this.hidePts && this.showDs && P.length === BMWing.N ? BMWing.compute(P) : null;
    if (res && res._ds) {
      var f = this.toScr(res._ds.from), t = this.toScr(res._ds.to), u = res._ds.u;
      var ext = 0.25;
      line([f[0] - (t[0] - f[0]) * ext, f[1] - (t[1] - f[1]) * ext], [t[0] + (t[0] - f[0]) * ext, t[1] + (t[1] - f[1]) * ext], 'rgba(255,255,255,.75)', 1.5, [6, 4]);
      var p3 = S(3), L = 2000;
      line([p3[0] + u[1] * L, p3[1] - u[0] * L], [p3[0] - u[1] * L, p3[1] + u[0] * L], 'rgba(255,90,90,.85)', 1.5, [6, 4]);
      line(p3, S(5), res.ds_sign > 0 ? '#3ddc84' : (res.ds_sign < 0 ? '#ff5a5a' : '#fff'), 2);
    }
    // Точки (1.29.0): порожнє кільце, крізь яке видно місце під точкою; світле кільце з темним обідком видно на будь-якому тлі.
    var scr = [];
    for (var i = 0; i < P.length; i++) scr.push(P[i] ? this.toScr(P[i]) : null);
    if (this.hidePts) return;
    // Крило вписане дрібно (телефон): кільця менші, щоб не злипалися; при наближенні - звичайні.
    var md = Infinity;
    for (i = 0; i < scr.length; i++) for (var j = i + 1; j < scr.length; j++) if (scr[i] && scr[j]) md = Math.min(md, Math.hypot(scr[i][0] - scr[j][0], scr[i][1] - scr[j][1]));
    var sz = md === Infinity ? 1 : Math.max(0.55, Math.min(1, md / 22));
    for (i = 0; i < P.length; i++) {
      if (!scr[i]) continue;
      var s = scr[i], on = i === this.sel, bad = this.bad.indexOf(i) >= 0;
      root.BMMark(c, s[0], s[1], on ? 'sel' : bad ? 'bad' : '', on ? Math.max(sz, 0.8) : sz, i);
    }
    if (this.showNums) {
      // Підписи розкладаємо так, щоб не накладались один на одний і на точки.
      c.font = '600 11px system-ui, sans-serif'; c.textBaseline = 'top'; c.textAlign = 'left';
      var boxes = [], hit = function (b) { var n = 0; boxes.forEach(function (o) { var w = Math.min(b[2], o[2]) - Math.max(b[0], o[0]), t = Math.min(b[3], o[3]) - Math.max(b[1], o[1]); if (w > 0 && t > 0) n += w * t; }); return n; };
      scr.forEach(function (p) { if (p) boxes.push([p[0] - 8, p[1] - 8, p[0] + 8, p[1] + 8]); });
      for (i = 0; i < scr.length; i++) {
        var p = scr[i]; if (!p) continue;
        var t = String(i + 1), w = c.measureText(t).width + 6, h = 14, best = null, bs = Infinity;
        [[7, -h - 3], [7, 3], [-w - 7, -h - 3], [-w - 7, 3], [-w / 2, -h - 9], [-w / 2, 9], [10, -h / 2], [-w - 10, -h / 2], [14, -h - 12], [-w - 14, h]].some(function (o) {
          var b = [p[0] + o[0], p[1] + o[1], p[0] + o[0] + w, p[1] + o[1] + h], sc = hit(b); if (sc < bs) { bs = sc; best = b; } return sc === 0;
        });
        boxes.push(best);
        c.fillStyle = 'rgba(0,0,0,.62)'; c.fillRect(best[0], best[1], w, h);
        c.fillStyle = '#fff'; c.fillText(t, best[0] + 3, best[1] + 1.5);
      }
      c.textBaseline = 'middle'; c.textAlign = 'center';
    }
    if (this.calib) {
      this.calib.pts.forEach(function (p) {
        var s = self.toScr(p);
        c.strokeStyle = '#00e5ff'; c.lineWidth = 2;
        c.beginPath(); c.moveTo(s[0] - 10, s[1]); c.lineTo(s[0] + 10, s[1]); c.moveTo(s[0], s[1] - 10); c.lineTo(s[0], s[1] + 10); c.stroke();
      });
    }
  };

  Editor.prototype.setEditable = function (v) { this.editable = !!v; if (!v) { this.sel = -1; this.drag = null; this.hideLoupe(); } this.draw(); };
  Editor.prototype.select = function (i) { this.sel = i; this.draw(); };
  Editor.prototype.setNums = function (v) { this.showNums = !!v; this.draw(); };
  Editor.prototype.setGray = function (v) { this.gray = !!v; this.draw(); };
  Editor.prototype.setHide = function (v) { this.hidePts = !!v; this.draw(); };

  Editor.prototype.destroy = function () {
    window.removeEventListener('resize', this._onResize);
    if (this._ro) this._ro.disconnect();
    this.host.innerHTML = '';
  };

  root.BMEditor = Editor;
})(this);
