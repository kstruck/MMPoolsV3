// Fixed practice board. Never read a pool, persist an input or submit a score.
(() => {
  const grid = document.querySelector('.p01-grid');
  const away = document.querySelector('#away');
  const home = document.querySelector('#home');
  const output = document.querySelector('output');
  const print = document.querySelector('#print');

  const cells = Array.from({length: 121}, (_, i) => {
    const row = Math.floor(i / 11) - 1;
    const col = i % 11 - 1;
    const axis = row < 0 || col < 0;
    const cell = document.createElement('div');
    if (axis) {
      cell.className = 'axis';
      if (i !== 0) cell.textContent = String(Math.max(row, col));
    } else if (row === 0 && col === 7) {
      cell.textContent = 'JD';
    } else if ((row + col) % 4 === 0) {
      cell.textContent = 'AK';
    }
    grid.append(cell);
    return {row, col, cell};
  });

  function update() {
    const valid = home.validity.valid && away.validity.valid;
    const row = home.valueAsNumber % 10;
    const col = away.valueAsNumber % 10;
    let winner;
    for (const cell of cells) {
      const hit = valid && row === cell.row && col === cell.col;
      cell.cell.classList.toggle('hit', hit);
      cell.cell.classList.toggle('guide', valid && !hit && (row === cell.row || col === cell.col));
      if (hit) winner = cell.cell.textContent;
    }
    const result = winner === 'JD' ? 'Jordan wins.' : winner === 'AK' ? 'Alex wins.' :
      'Unclaimed square. Check the pool rules.';
    output.textContent = valid ? `Column ${col} · Row ${row} — ${result}` : 'Enter two whole scores from 0 to 199.';
  }
  away.addEventListener('input', update);
  home.addEventListener('input', update);
  document.querySelector('#reset').addEventListener('click', () => {
    away.value = '17';
    home.value = '10';
    update();
  });
  print.addEventListener('click', () => window.print());
  update();
  grid.parentElement.hidden = false;
  document.querySelector('#controls').hidden = false;
  print.hidden = false;
})();
