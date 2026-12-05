import { highlight } from './highlight.js';

const KW = 'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(' ');
const BI = 'print len range int str float list dict set tuple bool input open type isinstance enumerate zip map filter sum min max abs sorted reversed super object Exception ValueError TypeError KeyError RuntimeError'.split(' ');
const BOT = 'aiogram Bot Dispatcher Router Message CallbackQuery types filters F BOT_TOKEN TOKEN os.environ asyncio start_polling send_message answer reply'.split(' ');
const METHODS = 'append extend insert remove pop clear sort reverse index count items keys values get update setdefault join split strip lstrip rstrip lower upper replace startswith endswith find format encode decode answer reply send_message edit_text delete text from_user chat id message_id callback_query data username first_name'.split(' ');

// Чистая функция: список подсказок для префикса. afterDot — после точки (методы/атрибуты).
export function candidates(code, prefix, afterDot) {
  const found = new Map();
  const add = (w, kind) => { if (!found.has(w)) found.set(w, kind); };
  if (afterDot) {
    METHODS.forEach(w => add(w, 'method'));
    for (const m of code.matchAll(/\.([A-Za-z_]\w*)/g)) add(m[1], 'method');
  } else {
    for (const m of code.matchAll(/[A-Za-z_]\w*/g)) add(m[0], 'file');
    KW.forEach(w => add(w, 'keyword')); BI.forEach(w => add(w, 'builtin')); BOT.forEach(w => add(w, 'bot'));
  }
  const p = prefix.toLowerCase();
  const out = [];
  for (const [w, kind] of found) {
    if (w === prefix || !w.toLowerCase().startsWith(p)) continue;
    const exact = w.startsWith(prefix) ? 0 : 1;
    const rank = { file: 0, builtin: 1, bot: 1, method: 1, keyword: 2 }[kind];
    out.push({ w, kind, k: exact * 10 + rank });
  }
  return out.sort((a, b) => a.k - b.k || a.w.length - b.w.length || a.w.localeCompare(b.w)).slice(0, 6);
}

export class Editor {
  constructor(project) {
    const $ = id => document.getElementById(id);
    this.ta = $('ta'); this.hl = $('hl'); this.gut = $('gutter'); this.sc = $('scroller'); this.band = $('errBand');
    this.project = project; this.errLine = 0; this._n = 0;
    let fs = 14;
    try { fs = +localStorage.getItem('risportal.fs') || 14; } catch (e) {}
    this.setFont(fs);
    this.ta.value = project.code;
    this.render();
    this.ac = null;
    this.pop = document.createElement('div'); this.pop.className = 'ac'; this.pop.hidden = true;
    this.ta.parentElement.append(this.pop);
    this.pop.addEventListener('pointerdown', ev => {
      ev.preventDefault();
      const it = ev.target.closest('.ac-i'); if (it) this.accept(+it.dataset.i);
    });
    this.ta.addEventListener('click', () => this.hideAc());
    this.ta.addEventListener('blur', () => this.hideAc());
    this.ta.addEventListener('input', () => {
      project.code = this.ta.value; this.clearError(); this.render();
      if (this._skip) this._skip = false; else this.suggest();
    });
    this.ta.addEventListener('beforeinput', e => {
      if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') { e.preventDefault(); this.newline(); }
    });
    this.ta.addEventListener('keydown', e => {
      if (this.ac) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault(); const n = this.ac.items.length;
          this.ac.sel = (this.ac.sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; this.showAc(); return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); this.accept(this.ac.sel); return; }
        if (e.key === 'Escape') { this.hideAc(); return; }
      }
      if (e.key === 'Tab') { e.preventDefault(); e.shiftKey ? this.dedent() : this.insert('    '); }
    });
    this._pinch();
  }
  get value() { return this.ta.value; }
  get lh() { return parseInt(getComputedStyle(document.documentElement).getPropertyValue('--lh')); }
  insert(t) {
    this.ta.focus();
    if (!document.execCommand('insertText', false, t)) {
      this.ta.setRangeText(t, this.ta.selectionStart, this.ta.selectionEnd, 'end');
      this.ta.dispatchEvent(new Event('input'));
    }
  }
  newline() {
    const v = this.ta.value, p = this.ta.selectionStart;
    const ls = p ? v.lastIndexOf('\n', p - 1) + 1 : 0;
    const line = v.slice(ls, p);
    let ind = line.match(/^[ \t]*/)[0];
    if (/:\s*(#.*)?$/.test(line)) ind += '    ';
    this.insert('\n' + ind);
  }
  dedent() {
    const v = this.ta.value, p = this.ta.selectionStart;
    const ls = p ? v.lastIndexOf('\n', p - 1) + 1 : 0;
    const m = v.slice(ls).match(/^ {1,4}/);
    if (!m) return;
    this.ta.setSelectionRange(ls, ls + m[0].length);
    document.execCommand('delete');
    const np = Math.max(ls, p - m[0].length);
    this.ta.setSelectionRange(np, np);
  }
  render() {
    const code = this.ta.value;
    this.hl.innerHTML = highlight(code) + '\n';
    this._gutter(code.split('\n').length);
  }
  _gutter(n) {
    if (n === this._n && this._e === this.errLine) return;
    this._n = n; this._e = this.errLine;
    let h = '';
    for (let i = 1; i <= n; i++) h += `<i${i === this.errLine ? ' class="err"' : ''}>${i}</i>`;
    this.gut.innerHTML = h;
  }
  setFont(px) {
    this.fs = Math.min(26, Math.max(10, Math.round(px * 10) / 10));
    const r = document.documentElement.style;
    r.setProperty('--fs', this.fs + 'px');
    r.setProperty('--lh', Math.round(this.fs * 1.55) + 'px');
    try { localStorage.setItem('risportal.fs', this.fs); } catch (e) {}
  }
  markError(line) {
    if (!line) return;
    this.errLine = line;
    this.band.hidden = false;
    this.band.style.setProperty('--ln', line);
    this._gutter(this._n);
    this.sc.scrollTo({ top: Math.max(0, (line - 1) * this.lh - 60), behavior: 'smooth' });
  }
  clearError() {
    if (!this.errLine) return;
    this.errLine = 0; this.band.hidden = true; this._gutter(this._n);
  }
  suggest() {
    const v = this.ta.value, p = this.ta.selectionStart;
    if (p !== this.ta.selectionEnd) return this.hideAc();
    const ls = p ? v.lastIndexOf('\n', p - 1) + 1 : 0;
    const before = v.slice(ls, p);
    const m = before.match(/[A-Za-z_]\w*$/);
    if (!m || before.includes('#')) return this.hideAc();
    const afterDot = before[before.length - m[0].length - 1] === '.';
    const own = v.slice(0, p - m[0].length) + v.slice(p); // без слова под курсором
    const items = candidates(own, m[0], afterDot);
    if (!items.length) return this.hideAc();
    this.ac = { items, sel: 0, prefix: m[0], line: v.slice(0, p).split('\n').length - 1, col: before.length - m[0].length };
    this.showAc();
  }
  showAc() {
    const a = this.ac, pop = this.pop;
    pop.innerHTML = a.items.map((it, i) =>
      `<div class="ac-i${i === a.sel ? ' sel' : ''}" data-i="${i}"><span><b>${it.w.slice(0, a.prefix.length)}</b>${it.w.slice(a.prefix.length)}</span><small>${it.kind}</small></div>`).join('');
    pop.hidden = false;
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font:var(--fs) var(--mono)';
    probe.textContent = 'M'.repeat(20); this.ta.parentElement.append(probe);
    const cw = probe.getBoundingClientRect().width / 20; probe.remove();
    const lh = this.lh, sc = this.sc, gw = this.gut.offsetWidth, pw = pop.offsetWidth, ph = pop.offsetHeight;
    const lo = sc.scrollLeft + 4, hi = sc.scrollLeft + sc.clientWidth - gw - pw - 4;
    pop.style.left = Math.max(lo, Math.min(12 + a.col * cw, hi)) + 'px';
    let top = 10 + (a.line + 1) * lh + 2;
    if (top + ph > sc.scrollTop + sc.clientHeight) top = 10 + a.line * lh - ph - 2;
    pop.style.top = Math.max(0, top) + 'px';
  }
  hideAc() { this.ac = null; if (this.pop) this.pop.hidden = true; }
  accept(i) {
    const a = this.ac; if (!a) return;
    const w = a.items[i].w, p = this.ta.selectionStart;
    this.hideAc(); this._skip = true;
    this.ta.setSelectionRange(p - a.prefix.length, p);
    this.insert(w);
  }
  _pinch() {
    let d0 = 0, f0 = 0;
    const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    this.sc.addEventListener('touchstart', e => { if (e.touches.length === 2) { d0 = dist(e.touches); f0 = this.fs; } }, { passive: true });
    this.sc.addEventListener('touchmove', e => {
      if (e.touches.length === 2 && d0) { e.preventDefault(); this.setFont(f0 * dist(e.touches) / d0); }
    }, { passive: false });
    this.sc.addEventListener('touchend', () => { d0 = 0; });
  }
}
