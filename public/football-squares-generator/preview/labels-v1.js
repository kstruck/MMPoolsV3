// Only update this sheet. Never persist or transmit a visitor's labels.
const labels = document.getElementById('labels');
function renderLabels() {
  for (const id of ['title', 'across', 'down']) {
    const target = document.getElementById(id + '-text');
    target.textContent = document.getElementById(id).value.trim() || target.dataset.blank;
  }
}
labels.addEventListener('input', renderLabels);
labels.addEventListener('reset', () => setTimeout(renderLabels, 0));
labels.addEventListener('submit', event => event.preventDefault());
window.addEventListener('pageshow', renderLabels);
renderLabels();
