// Only the shortcut needs JavaScript. Browser Print also works without it.
const printButton = document.getElementById('print');
printButton.addEventListener('click', () => window.print());
printButton.hidden = false;
