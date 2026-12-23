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
  'use strict';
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
    this.ctx = this.cv.getContext('2d');

    var self = this;
    this.img = new Image();
    this.img.onload = function () { self.ready = true; self.resize(); self.fit(); self.emit(); };
    this.img.onerror = function () { if (self.opts.onError) self.opts.onError(); };
    this.img.src = opts.src;

    this._onResize = function () { self.resize(); self.draw(); };
    window.addEventListener('resize', this._onResize);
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
    var s = Math.min(this.w / this.img.naturalWidth, this.h / this.img.naturalHeight) * 0.96;
    this.scale = s;
    this.ox = (this.w - this.img.naturalWidth * s) / 2;
    this.oy = (this.h - this.img.naturalHeight * s) / 2;
    this.minScale = s * 0.5;
    this.draw();
  };

  Editor.prototype.toImg = function (x, y) { return [(x - this.ox) / this.scale, (y - this.oy) / this.scale]; };
  Editor.prototype.toScr = function (p) { return [p[0] * this.scale + this.ox, p[1] * this.scale + this.oy]; };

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
    var best = -1, bd = r || (this.points.length < BMWing.N ? 9 : HIT);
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
      if (h >= 0) {
        self.snapshot();
        var sp = self.toScr(self.points[h]);
        self.drag = { i: h, dx: sp[0] - p[0], dy: sp[1] - p[1] };
        self.sel = h; self.draw(); self.showLoupe(sp[0], sp[1]);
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
        var sx = p[0] + self.drag.dx, sy = p[1] + self.drag.dy;
        self.points[self.drag.i] = self.clampImg(self.toImg(sx, sy));
        self.draw(); self.showLoupe(sx, sy);
        self.emit();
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
        if (!t.moved) self.history.pop();
        self.drag = null; self.hideLoupe(); self.emit(); return;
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
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); self.undo(); return; }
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
    if (h >= 0) { this.sel = h; this.draw(); return; }
    if (this.points.length < BMWing.N && inside) {
      this.snapshot();
      this.points.push(ip);
      this.sel = this.points.length - 1;
      this.draw(); this.emit();
    }
  };

  Editor.prototype.undo = function () {
    if (!this.history.length) return;
    this.points = JSON.parse(this.history.pop());
    this.sel = Math.min(this.sel, this.points.length - 1);
    this.draw(); this.emit();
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
    this.history = []; this.sel = -1; this.draw(); this.emit();
  };
  Editor.prototype.zoom = function (k) { this.zoomAt(this.w / 2, this.h / 2, this.scale * k); };
  Editor.prototype.startCalibration = function (done) { this.calib = { pts: [], done: done }; this.draw(); };
  Editor.prototype.cancelCalibration = function () { this.calib = null; this.draw(); };

  Editor.prototype.showLoupe = function (sx, sy) {
    var L = this.loupe, size = 132, z = Math.max(3, 6 / this.scale) * this.scale;   // лупа: не менше 3× від екрана
    var dpr = this.dpr;
    L.width = size * dpr; L.height = size * dpr;
    L.style.width = size + 'px'; L.style.height = size + 'px';
    // Лупу ставимо в кут, протилежний пальцю, щоб він її не закривав.
    L.style.left = (sx < this.w / 2 ? this.w - size - 8 : 8) + 'px';
    L.style.top = '8px';
    L.style.display = 'block';
    var c = L.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, size, size);
    c.save();
    c.beginPath(); c.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2); c.clip();
    c.fillStyle = '#fff'; c.fillRect(0, 0, size, size);
    var ip = this.toImg(sx, sy);
    c.imageSmoothingEnabled = false;
    c.drawImage(this.img, size / 2 - ip[0] * z, size / 2 - ip[1] * z, this.img.naturalWidth * z, this.img.naturalHeight * z);
    c.strokeStyle = 'rgba(220,0,0,.9)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(size / 2, 6); c.lineTo(size / 2, size / 2 - 6); c.moveTo(size / 2, size / 2 + 6); c.lineTo(size / 2, size - 6);
    c.moveTo(6, size / 2); c.lineTo(size / 2 - 6, size / 2); c.moveTo(size / 2 + 6, size / 2); c.lineTo(size - 6, size / 2); c.stroke();
    c.restore();
    c.strokeStyle = '#8a5a00'; c.lineWidth = 3;
    c.beginPath(); c.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2); c.stroke();
  };
  Editor.prototype.hideLoupe = function () { this.loupe.style.display = 'none'; };

  Editor.prototype.draw = function () {
    if (!this.ready) return;
    var c = this.ctx, self = this;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = '#20201d'; c.fillRect(0, 0, this.w, this.h);
    c.imageSmoothingEnabled = this.scale < 2;
    c.drawImage(this.img, this.ox, this.oy, this.img.naturalWidth * this.scale, this.img.naturalHeight * this.scale);

    var P = this.points, S = function (i) { return self.toScr(P[i - 1]); }, H = function () { for (var j = 0; j < arguments.length; j++) if (!P[arguments[j] - 1]) return false; return true; };
    function line(a, b, color, width, dash) {
      c.save(); c.strokeStyle = color; c.lineWidth = width; c.setLineDash(dash || []);
      c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); c.restore();
    }
    // Побудова: відрізки кубітального індексу
    if (P.length >= 2 && H(1, 2)) line(S(1), S(2), '#00c2ff', 3);
    if (P.length >= 4 && H(2, 4)) line(S(2), S(4), '#ffd400', 3);
    // Побудова дискоїдального зміщення
    var res = this.showDs && P.length === BMWing.N ? BMWing.compute(P) : null;
    if (res && res._ds) {
      var f = this.toScr(res._ds.from), t = this.toScr(res._ds.to), u = res._ds.u;
      var ext = 0.25;
      line([f[0] - (t[0] - f[0]) * ext, f[1] - (t[1] - f[1]) * ext], [t[0] + (t[0] - f[0]) * ext, t[1] + (t[1] - f[1]) * ext], 'rgba(255,255,255,.75)', 1.5, [6, 4]);
      var p3 = S(3), L = 2000;
      line([p3[0] + u[1] * L, p3[1] - u[0] * L], [p3[0] - u[1] * L, p3[1] + u[0] * L], 'rgba(255,90,90,.85)', 1.5, [6, 4]);
      line(p3, S(5), res.ds_sign > 0 ? '#3ddc84' : (res.ds_sign < 0 ? '#ff5a5a' : '#fff'), 2);
    }
    // Точки: дрібні, сталого розміру на екрані за будь-якого наближення; хрестик показує, куди саме стала точка.
    var scr = [];
    for (var i = 0; i < P.length; i++) scr.push(P[i] ? this.toScr(P[i]) : null);
    for (i = 0; i < P.length; i++) {
      if (!scr[i]) continue;
      var s = scr[i], on = i === this.sel, bad = this.bad.indexOf(i) >= 0;
      if (bad) { c.beginPath(); c.arc(s[0], s[1], 10, 0, Math.PI * 2); c.lineWidth = 2; c.strokeStyle = 'rgba(255,45,32,.9)'; c.stroke(); }
      c.beginPath(); c.arc(s[0], s[1], on ? 6 : 3.6, 0, Math.PI * 2);
      c.fillStyle = on ? '#0a84ff' : bad ? '#ff2d20' : '#ffd60a'; c.fill();
      c.lineWidth = 1.2; c.strokeStyle = '#000'; c.stroke();
      if (on) {
        c.strokeStyle = '#fff'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(s[0] - 3, s[1]); c.lineTo(s[0] + 3, s[1]); c.moveTo(s[0], s[1] - 3); c.lineTo(s[0], s[1] + 3); c.stroke();
      }
    }
    if (this.showNums) {
      // Підписи розкладаємо так, щоб не накладались один на одний і на точки.
      c.font = '600 11px system-ui, sans-serif'; c.textBaseline = 'top'; c.textAlign = 'left';
      var boxes = [], hit = function (b) { var n = 0; boxes.forEach(function (o) { var w = Math.min(b[2], o[2]) - Math.max(b[0], o[0]), t = Math.min(b[3], o[3]) - Math.max(b[1], o[1]); if (w > 0 && t > 0) n += w * t; }); return n; };
      scr.forEach(function (p) { if (p) boxes.push([p[0] - 5, p[1] - 5, p[0] + 5, p[1] + 5]); });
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
    if (h >= 0) { this.sel = h; this.draw(); return; }
    if (this.points.length < BMWing.N && inside) {
      this.snapshot();
      this.points.push(ip);
      this.sel = this.points.length - 1;
      this.draw(); this.emit();
    }
  };

  Editor.prototype.undo = function () {
    if (!this.history.length) return;
    this.points = JSON.parse(this.history.pop());
    this.sel = Math.min(this.sel, this.points.length - 1);
    this.draw(); this.emit();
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
    this.history = []; this.sel = -1; this.draw(); this.emit();
  };
  Editor.prototype.zoom = function (k) { this.zoomAt(this.w / 2, this.h / 2, this.scale * k); };
  Editor.prototype.startCalibration = function (done) { this.calib = { pts: [], done: done }; this.draw(); };
  Editor.prototype.cancelCalibration = function () { this.calib = null; this.draw(); };

  Editor.prototype.showLoupe = function (sx, sy) {
    var L = this.loupe, size = 132, z = Math.max(3, 6 / this.scale) * this.scale;   // лупа: не менше 3× від екрана
    var dpr = this.dpr;
    L.width = size * dpr; L.height = size * dpr;
    L.style.width = size + 'px'; L.style.height = size + 'px';
    // Лупу ставимо в кут, протилежний пальцю, щоб він її не закривав.
    L.style.left = (sx < this.w / 2 ? this.w - size - 8 : 8) + 'px';
    L.style.top = '8px';
    L.style.display = 'block';
    var c = L.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, size, size);
    c.save();
    c.beginPath(); c.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2); c.clip();
    c.fillStyle = '#fff'; c.fillRect(0, 0, size, size);
    var ip = this.toImg(sx, sy);
    c.imageSmoothingEnabled = false;
    c.drawImage(this.img, size / 2 - ip[0] * z, size / 2 - ip[1] * z, this.img.naturalWidth * z, this.img.naturalHeight * z);
    c.strokeStyle = 'rgba(220,0,0,.9)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(size / 2, 6); c.lineTo(size / 2, size / 2 - 6); c.moveTo(size / 2, size / 2 + 6); c.lineTo(size / 2, size - 6);
    c.moveTo(6, size / 2); c.lineTo(size / 2 - 6, size / 2); c.moveTo(size / 2 + 6, size / 2); c.lineTo(size - 6, size / 2); c.stroke();
    c.restore();
    c.strokeStyle = '#8a5a00'; c.lineWidth = 3;
    c.beginPath(); c.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2); c.stroke();
  };
  Editor.prototype.hideLoupe = function () { this.loupe.style.display = 'none'; };

  Editor.prototype.draw = function () {
    if (!this.ready) return;
    var c = this.ctx, self = this;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = '#20201d'; c.fillRect(0, 0, this.w, this.h);
    c.imageSmoothingEnabled = this.scale < 2;
    c.drawImage(this.img, this.ox, this.oy, this.img.naturalWidth * this.scale, this.img.naturalHeight * this.scale);

    var P = this.points, S = function (i) { return self.toScr(P[i - 1]); }, H = function () { for (var j = 0; j < arguments.length; j++) if (!P[arguments[j] - 1]) return false; return true; };
    function line(a, b, color, width, dash) {
      c.save(); c.strokeStyle = color; c.lineWidth = width; c.setLineDash(dash || []);
      c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); c.restore();
    }
    // Побудова: відрізки кубітального індексу
    if (P.length >= 2 && H(1, 2)) line(S(1), S(2), '#00c2ff', 3);
    if (P.length >= 4 && H(2, 4)) line(S(2), S(4), '#ffd400', 3);
    // Побудова дискоїдального зміщення
    var res = this.showDs && P.length === BMWing.N ? BMWing.compute(P) : null;
    if (res && res._ds) {
      var f = this.toScr(res._ds.from), t = this.toScr(res._ds.to), u = res._ds.u;
      var ext = 0.25;
      line([f[0] - (t[0] - f[0]) * ext, f[1] - (t[1] - f[1]) * ext], [t[0] + (t[0] - f[0]) * ext, t[1] + (t[1] - f[1]) * ext], 'rgba(255,255,255,.75)', 1.5, [6, 4]);
      var p3 = S(3), L = 2000;
      line([p3[0] + u[1] * L, p3[1] - u[0] * L], [p3[0] - u[1] * L, p3[1] + u[0] * L], 'rgba(255,90,90,.85)', 1.5, [6, 4]);
      line(p3, S(5), res.ds_sign > 0 ? '#3ddc84' : (res.ds_sign < 0 ? '#ff5a5a' : '#fff'), 2);
    }
    // Точки
    c.font = 'bold 12px system-ui, sans-serif'; c.textBaseline = 'middle'; c.textAlign = 'center';
    for (var i = 0; i < P.length; i++) {
      if (!P[i]) continue;
      var s = this.toScr(P[i]), on = i === this.sel;
      c.beginPath(); c.arc(s[0], s[1], on ? 7 : 5, 0, Math.PI * 2);
      c.fillStyle = on ? '#ff3b30' : '#ffcc00'; c.fill();
      c.lineWidth = 1.5; c.strokeStyle = '#000'; c.stroke();
      // хрестик у центрі: видно, куди саме стала точка
      c.strokeStyle = '#000'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(s[0] - 2, s[1]); c.lineTo(s[0] + 2, s[1]); c.moveTo(s[0], s[1] - 2); c.lineTo(s[0], s[1] + 2); c.stroke();
      var lx = s[0] + 11, ly = s[1] - 11;
      c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.85)'; c.strokeText(String(i + 1), lx, ly);
      c.fillStyle = '#fff'; c.fillText(String(i + 1), lx, ly);
    }
    if (this.calib) {
      this.calib.pts.forEach(function (p) {
        var s = self.toScr(p);
        c.strokeStyle = '#00e5ff'; c.lineWidth = 2;
        c.beginPath(); c.moveTo(s[0] - 10, s[1]); c.lineTo(s[0] + 10, s[1]); c.moveTo(s[0], s[1] - 10); c.lineTo(s[0], s[1] + 10); c.stroke();
      });
    }
  };

  Editor.prototype.setNums = function (v) { this.showNums = !!v; this.draw(); };

  Editor.prototype.destroy = function () {
    window.removeEventListener('resize', this._onResize);
    this.host.innerHTML = '';
  };

  root.BMEditor = Editor;
})(this);
