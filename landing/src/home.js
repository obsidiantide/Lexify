import { Component } from "preact";
import { renderTemplate } from "./template.js";

export class Home extends Component {
  constructor(props) {
    super(props);
    this.clock = { current: null }; this.cells = { current: null };
    const C = { b: '#3F6FE0', g: '#1F8A5B', v: '#8A5BE0', k: '#15110D', a: '#F0A02B', w: '#FFFFFF', lb: '#C9D9FA', lg: '#BFE3CB', lv: '#DCCBF7', la: '#FAD796' };
    // col, row, shape, colour, label
    const T = [[0,0,'s','lb',''],[0,2,'q','b',''],[0,4,'s','k','9'],[1,1,'s','g',''],[1,3,'c','la',''],[2,0,'c','v','7.0'],[2,2,'s','w','A'],[2,4,'s','lv',''],[3,1,'d','a',''],[3,3,'s','b','6.5'],[4,0,'s','lg',''],[4,2,'q','k',''],[4,4,'c','g',''],[5,1,'s','la','B'],[5,3,'s','w',''],[9,0,'s','b',''],[9,2,'c','lv',''],[9,4,'s','a','7.5'],[10,1,'q','g',''],[10,3,'s','k',''],[11,0,'s','w','C'],[11,2,'s','v',''],[11,4,'d','lb',''],[12,1,'c','a',''],[12,3,'s','lg','8'],[13,0,'q','lv',''],[13,2,'s','k','5.5'],[13,4,'s','b',''],[14,1,'s','la',''],[14,3,'c','v',''],[6,0,'s','lb',''],[8,4,'c','lg',''],[7,4,'s','v','']];
    const dark = { b: 1, g: 1, v: 1, k: 1 };
    this.state = { tiles: T.map(([c, r, s, f, label]) => ({ c, r, s, label, fill: C[f], ink: dark[f] ? '#FFFFFF' : '#15110D', pc: -1, pr: -1 })), cube: 0, w: 0, tab: 0, slide: 0, plan: 1 };
  }
  componentDidMount() {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const run = () => { this.stop(); if (mq.matches) return; this.iv = [setInterval(() => this.step(), 1300), setInterval(() => this.setState((s) => ({ w: (s.w + 1) % 6 })), 2000)]; };
    run(); mq.addEventListener('change', run); this.off = () => mq.removeEventListener('change', run);
    this.stopClock = this.runClock(this.clock.current, mq); this.stopCells = this.runCells(this.cells.current, mq);
  }
  componentWillUnmount() { this.stop(); this.off && this.off(); this.stopClock && this.stopClock(); this.stopCells && this.stopCells(); }
  stop() { (this.iv || []).forEach(clearInterval); this.iv = []; }
  step() {
    this.setState((s) => {
      const tiles = s.tiles.map((t) => ({ ...t })), key = (c, r) => c + ':' + r, used = new Set(tiles.map((t) => key(t.c, t.r)));
      const free = (c, r) => c >= 0 && c < 15 && r >= 0 && r < 5 && !(c > 5 && c < 9 && r > 0 && r < 4) && !used.has(key(c, r));
      let moved = 0;
      for (const i of tiles.map((_, i) => i).sort(() => Math.random() - 0.5)) {
        const t = tiles[i], o = [[0, 1], [0, -1], [0, 1], [0, -1], [1, 0], [-1, 0]].map(([x, y]) => [t.c + x, t.r + y]).filter(([c, r]) => free(c, r) && !(c === t.pc && r === t.pr));
        if (!o.length) continue;
        const [c, r] = o[Math.floor(Math.random() * o.length)];
        used.add(key(c, r)); t.pc = t.c; t.pr = t.r; t.c = c; t.r = r;
        if (++moved === 6) break;
      }
      return { tiles, cube: (s.cube + 1) % 6 };
    });
  }
  runClock(cv, mq) {
    if (!cv) return null;
    const x = cv.getContext('2d'), R = 410, cols = ['#3F6FE0', '#1F8A5B', '#8A5BE0', '#F0A02B', '#15110D', '#FAD796', '#C9D9FA'], B = [];
    let sd = 7; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 64; i++) B.push({ x: (rnd() - 0.5) * 480, y: (rnd() - 0.5) * 480, vx: 0, vy: 0, a: rnd() * 6, w: 0, r: 25 + rnd() * 15, s: i % 4, c: cols[i % 7] });
    let t = 0, raf = 0, m = null;
    const hand = (ang, len) => { const ux = Math.sin(ang), uy = -Math.cos(ang); for (const b of B) { const p = Math.max(0, Math.min(len, b.x * ux + b.y * uy)), dx = b.x - ux * p, dy = b.y - uy * p, d = Math.hypot(dx, dy) || 1, o = b.r + 9 - d; if (o > 0) { b.x += dx / d * o; b.y += dy / d * o; b.vx += dx / d * Math.min(1.2, o * 0.2); b.vy += dy / d * Math.min(1.2, o * 0.2); b.w += 0.004; } } };
    const sim = (spin) => {
      for (const b of B) { b.vy += 0.3; b.vx *= 0.985; b.vy *= 0.985; b.w *= 0.96; b.x += b.vx; b.y += b.vy; b.a += b.w; }
      for (let k = 0; k < 4; k++) {
        for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) { const p = B[i], q = B[j], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1, o = (p.r + q.r - d) / 2; if (o > 0) { const nx = dx / d, ny = dy / d, v = (q.vx - p.vx) * nx + (q.vy - p.vy) * ny; p.x -= nx * o; p.y -= ny * o; q.x += nx * o; q.y += ny * o; if (v < 0) { p.vx += nx * v / 2; p.vy += ny * v / 2; q.vx -= nx * v / 2; q.vy -= ny * v / 2; } } }
        for (const b of B) { const d = Math.hypot(b.x, b.y), o = d + b.r - R; if (o > 0) { const nx = b.x / d, ny = b.y / d, v = b.vx * nx + b.vy * ny; b.x -= nx * o; b.y -= ny * o; if (v > 0) { b.vx -= nx * v; b.vy -= ny * v; } } }
      }
      if (spin) { t += 1 / 60; hand(t * 0.5, 330); hand(t * 0.09 + 2, 220); if (m) for (const b of B) { const dx = b.x - m.x, dy = b.y - m.y, d = Math.hypot(dx, dy) || 1; if (d < b.r + 55) { b.vx += dx / d; b.vy += dy / d; } } }
    };
    const draw = () => {
      x.setTransform(1, 0, 0, 1, 450, 450); x.clearRect(-450, -450, 900, 900);
      x.fillStyle = '#FFFFFF'; x.beginPath(); x.arc(0, 0, 440, 0, 7); x.fill();
      x.fillStyle = '#15110D'; x.font = '600 44px Onest, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      for (let i = 1; i <= 12; i++) x.fillText(i, Math.sin(i * Math.PI / 6) * 372, -Math.cos(i * Math.PI / 6) * 372);
      for (const b of B) { x.save(); x.translate(b.x, b.y); x.rotate(b.a); x.fillStyle = b.c; x.beginPath(); const r = b.r; if (b.s === 0) x.arc(0, 0, r, 0, 7); else if (b.s === 1) x.roundRect(-r * 0.86, -r * 0.86, r * 1.72, r * 1.72, r * 0.3); else if (b.s === 2) { x.moveTo(-r * 0.8, r * 0.8); x.lineTo(-r * 0.8, -r * 0.8); x.arc(-r * 0.8, r * 0.8, r * 1.6, -Math.PI / 2, 0); x.closePath(); } else { const q = r * 0.58; x.rect(-r * 0.86, -r * 0.86, q, r * 1.72); x.rect(-r * 0.86, r * 0.86 - q, r * 1.72, q); } x.fill(); x.restore(); }
      x.lineCap = 'round'; x.strokeStyle = '#15110D';
      [[t * 0.5, 330, 14], [t * 0.09 + 2, 220, 20]].forEach(([a, l, w]) => { x.lineWidth = w; x.beginPath(); x.moveTo(0, 0); x.lineTo(Math.sin(a) * l, -Math.cos(a) * l); x.stroke(); });
      x.fillStyle = '#F0A02B'; x.beginPath(); x.arc(0, 0, 22, 0, 7); x.fill();
    };
    for (let i = 0; i < 260; i++) sim(false); draw();
    let vis = true; const io = new IntersectionObserver((e) => { vis = e[0].isIntersecting; }); io.observe(cv);
    const mv = (e) => { const b = cv.getBoundingClientRect(); m = { x: (e.clientX - b.left) / b.width * 900 - 450, y: (e.clientY - b.top) / b.height * 900 - 450 }; }, lv = () => { m = null; };
    cv.addEventListener('pointermove', mv); cv.addEventListener('pointerleave', lv);
    const loop = () => { raf = requestAnimationFrame(loop); if (vis && !mq.matches) { sim(true); draw(); } }; loop();
    return () => { cancelAnimationFrame(raf); io.disconnect(); cv.removeEventListener('pointermove', mv); cv.removeEventListener('pointerleave', lv); };
  }
  runCells(cv, mq) {
    if (!cv) return null;
    const x = cv.getContext('2d'), S = 30; let raf = 0, last = -1e9, vis = true, m = null;
    const draw = (t) => {
      const w = cv.clientWidth, h = cv.clientHeight; if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      x.fillStyle = '#15110D'; x.fillRect(0, 0, w, h);
      for (let i = 0; i * S < w; i++) for (let j = 0; j * S < h; j++) {
        const cx = i * S + S / 2, cy = j * S + S / 2;
        let d = Math.sin(i * 0.33 + t * 0.5) + Math.sin(j * 0.41 - t * 0.37) + Math.sin((i + j) * 0.22 + t * 0.28);
        if (m) d += Math.max(0, 2 - Math.hypot(cx - m.x, cy - m.y) / 70);
        if (d > 1.15) { x.fillStyle = d > 1.9 ? '#F0A02B' : '#8A5A18'; x.fillRect(cx - S / 2 + 1.5, cy - S / 2 + 1.5, S - 3, S - 3); }
        else if (d > 0.3) { x.fillStyle = '#B8741A'; x.fillRect(cx - 6, cy - 1, 12, 2); x.fillRect(cx - 1, cy - 6, 2, 12); }
        else { x.fillStyle = '#5A4C3C'; x.fillRect(cx - 1.5, cy - 1.5, 3, 3); }
      }
    };
    const io = new IntersectionObserver((e) => { vis = e[0].isIntersecting; }); io.observe(cv);
    const host = cv.parentElement, mv = (e) => { const b = cv.getBoundingClientRect(); m = { x: (e.clientX - b.left) * cv.width / b.width, y: (e.clientY - b.top) * cv.height / b.height }; }, lv = () => { m = null; };
    host.addEventListener('pointermove', mv); host.addEventListener('pointerleave', lv);
    const loop = (n) => { raf = requestAnimationFrame(loop); if (vis && !mq.matches && n - last > 60) { last = n; draw(n / 1000); } }; draw(3); raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); io.disconnect(); host.removeEventListener('pointermove', mv); host.removeEventListener('pointerleave', lv); };
  }
  values() {
    const s = this.state;
    const star = []; for (let k = 0; k < 48; k++) { const a = k / 48 * Math.PI * 2, x = Math.cos(a), y = Math.sin(a); star.push((50 + 50 * Math.sign(x) * Math.abs(x) ** 3).toFixed(1) + '% ' + (50 + 50 * Math.sign(y) * Math.abs(y) ** 3).toFixed(1) + '%'); }
    const D = { s: 'border-radius: 15%', c: 'border-radius: 50%', q: 'border-radius: 14% 86% 14% 0 / 14% 86% 0 0', d: 'clip-path: polygon(' + star.join(', ') + ')' };
    const at = (c, r) => 'transform: translate(calc(var(--c) * ' + c + '), calc(var(--c) * ' + r + '))';
    const path = [[7, 2], [7, 2], [7, 1], [8, 1], [8, 2], [7, 2]][s.cube];
    const data = [
      ['Overall', 6.5, '#F0A02B', [5.5, 6, 6, 6, 6.5], 'Plan a Task 2 essay', '20 minutes, Writing', 'Writing is holding your overall band back. Two essays a week will move it fastest.', ['Write two essays', 'One full Listening test', 'Record Speaking Part 2'], '70 min', 'Light diagnostic, all four skills'],
      ['Reading', 7, '#3F6FE0', [6, 6, 6.5, 6.5, 7], 'True, False, Not Given drill', '15 minutes, Reading', 'True / False / Not Given costs you the most points. Practise spotting paraphrase.', ['Not Given drill', 'One timed passage', 'Review wrong answers'], '60 min', '3 passages, 40 questions'],
      ['Listening', 7, '#1F8A5B', [6, 6.5, 6.5, 7, 7], 'Section 4 lecture', '10 minutes, Listening', 'Section 4 is your weakest. Train with one academic lecture a day.', ['Two lectures', 'Spelling traps list', 'One full test'], '30 min', '4 sections, 40 questions'],
      ['Writing', 5.5, '#F0A02B', [5, 5, 5, 5.5, 5.5], 'Paragraph planning', '12 minutes, lesson', 'Coherence is your lowest criterion. Plan each paragraph around one clear idea.', ['Paragraph planning lesson', 'Task 2 essay', 'Rewrite with corrections'], '60 min', 'Task 1 and Task 2'],
      ['Speaking', 6.5, '#8A5BE0', [6, 6, 6, 6.5, 6.5], 'Part 2 long turn', '5 minutes, recording', 'Fluency is strong. Add less common vocabulary to lift Lexical Resource.', ['Record Part 2', 'Ten new collocations', 'Listen back once'], '14 min', 'Parts 1, 2 and 3']
    ];
    const [name, band, col, wk, next, meta, tip, todo, time, format] = data[s.tab];
    const d = { name, band: band.toFixed(1), gap: band >= 7 ? 'Target reached' : (7 - band).toFixed(1) + ' to go', bar: 'height: 12px; border-radius: 9px; transition: width .6s; background: ' + col + '; width: ' + Math.min(100, band / 7 * 100) + '%',
      weeks: wk.map((v, i) => ({ v: v.toFixed(1), n: 'W' + (i + 1), s: 'width: 100%; border-radius: 10px; transition: height .5s; height: ' + (v - 4) * 40 + 'px; background: ' + (i === 4 ? col : '#DAD5CB') })), next, meta, tip, time, format,
      todo: todo.map((t, i) => ({ t, s: 'flex: none; width: 20px; height: 20px; box-sizing: border-box; border-radius: 7px; border: 2px solid ' + (i ? '#8B8378' : col) + '; background: ' + (i ? 'transparent' : col) })) };
    const tabs = {}; for (let i = 0; i < 5; i++) tabs['t' + i] = { p: s.tab === i ? 'true' : 'false', go: () => this.setState({ tab: i }), s: 'min-width: 52px; min-height: 52px; border: 0; border-radius: 14px; cursor: pointer; font-family: inherit; font-size: 16px; font-weight: 500; display: flex; align-items: center; justify-content: flex-start; gap: 12px; padding: 0 15px; ' + (s.tab === i ? 'background: #F0A02B; color: #15110D' : 'background: transparent; color: #FFFFFF') };
    const sl = {}; for (let i = 0; i < 5; i++) sl['s' + i] = s.slide === i;
    const PL = [['1 week', 9, 7, 'week'], ['1 month', 24, 30, 'month'], ['3 months', 54, 90, 'quarter'], ['1 year', 146, 365, 'custom&days=365']];
    const pl = PL[s.plan];
    return {
      clock: this.clock, cells: this.cells, ...tabs, ...sl, d,
      tiles: s.tiles.map((t) => ({ ...t, sh: 'background: ' + t.fill + '; color: ' + t.ink + '; ' + D[t.s], pos: at(t.c, t.r) })), cube: at(path[0], path[1]) + '; z-index: 2',
      word: ['diagnostic', 'essays', 'speaking', 'mock tests', 'feedback', 'study plan'][s.w],
      slideNo: s.slide + 1, prev: () => this.setState({ slide: (s.slide + 4) % 5 }), next: () => this.setState({ slide: (s.slide + 1) % 5 }),
      plans: PL.map((p, i) => ({ label: p[0], p: i === s.plan ? 'true' : 'false', go: () => this.setState({ plan: i }), s: 'font-family: inherit; font-size: 17px; font-weight: 600; min-height: 50px; padding: 0 20px; border: 0; border-radius: 14px; cursor: pointer; ' + (i === s.plan ? 'background: #15110D; color: #FFFFFF' : 'background: #F0EEEA; color: #15110D') })),
      note: [{ key: 'n' + s.plan, label: pl[0] + ', all four skills', price: pl[1], per: (pl[1] / pl[2]).toFixed(2), cta: 'Get ' + pl[0], href: 'https://lexify-eight.vercel.app/en/buy/ielts-academic?plan=' + pl[3] }]
    };
  }

  render() {
    return renderTemplate(this.props.template, this.values());
  }
}
