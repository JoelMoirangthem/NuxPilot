// Draws the marks passed in the address. Labels are text, never markup.
const { origin, items } = JSON.parse(decodeURIComponent(location.hash.slice(1)));
const svg = document.getElementById('marks');
const add = (tag, attrs) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return svg.appendChild(el);
};
const stroke = (tag, attrs) => { add(tag, { ...attrs, class: 'halo' }); add(tag, { ...attrs, class: 'line' }); };

function draw() {
  svg.replaceChildren();
  // Where this window really is, in screen coordinates.
  const ox = window.screenX || origin.x, oy = window.screenY || origin.y;
  for (const { kind = 'ring', rect, label } of items) {
    const x = rect.x - ox, y = rect.y - oy, { w, h } = rect;
    let labelAt = [x + w / 2, y + h + 14];
    if (kind === 'box') stroke('rect', { x: x - 6, y: y - 6, width: w + 12, height: h + 12, rx: 9 });
    else if (kind === 'underline') stroke('path', { d: `M${x} ${y + h + 5}H${x + w}` });
    else if (kind === 'arrow') {
      // Points at the middle of the nearest edge, from below (or above near the bottom edge).
      const down = y + h + 110 > innerHeight ? -1 : 1;
      const tx = x + w / 2, ty = down > 0 ? y + h + 4 : y - 4;
      stroke('path', { d: `M${tx + 46} ${ty + down * 62}L${tx + 8} ${ty + down * 14}` });
      add('path', { class: 'head', d: `M${tx} ${ty}L${tx + 20} ${ty + down * 11}L${tx + 5} ${ty + down * 23}Z` });
      labelAt = [tx + 46, down > 0 ? ty + 68 : ty - 94];
    } else if (kind === 'cursor') {
      add('path', { class: 'agent', d: `M${x} ${y}l0 22l6-6l5 11l5-2l-5-11l9 0Z` });
      labelAt = [x + 30, y + 26];
    } else {
      const r = (Math.max(w, h) + 30) / 2 - 2.5;
      stroke('circle', { cx: x + w / 2, cy: y + h / 2, r });
      labelAt = [x + w / 2, y + h / 2 + r + 10];
    }
    if (label) {
      const bg = add('rect', { class: 'tag', rx: 8, height: 26 });
      const text = add('text', { 'dominant-baseline': 'central' });
      text.textContent = String(label).slice(0, 80);
      const width = text.getComputedTextLength() + 20;
      const lx = Math.max(4, Math.min(labelAt[0] - width / 2, innerWidth - width - 4));
      const ly = labelAt[1] + 30 > innerHeight ? y - 40 : labelAt[1];
      bg.setAttribute('x', lx); bg.setAttribute('y', ly); bg.setAttribute('width', width);
      text.setAttribute('x', lx + 10); text.setAttribute('y', ly + 13);
    }
  }
}
addEventListener('resize', draw);
draw();
// The window manager places the window after it is shown.
setTimeout(draw, 150);
setTimeout(draw, 500);
