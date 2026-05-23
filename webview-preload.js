const { ipcRenderer } = require('electron');

let lastMid = 0;
document.addEventListener('mousedown', (e) => {
  if (e.button !== 1) return;
  e.preventDefault();
  const now = Date.now();
  if (now - lastMid < 400) {
    ipcRenderer.sendToHost('middle-dblclick');
    lastMid = 0;
  } else {
    lastMid = now;
  }
}, true);

document.addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  e.stopPropagation();
  ipcRenderer.sendToHost('ctrl-wheel', e.deltaY);
}, true);
