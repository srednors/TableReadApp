import { getCurrentWindow } from '@tauri-apps/api/window';
import { attachDesktopEvents } from './rendererHost';

async function start() {
  await attachDesktopEvents();
  await import('./desktopApi');

  document.addEventListener('mousedown', (event) => {
    const target = event.target;
    if (!(target instanceof Element) || event.button !== 0 ||
        !target.closest('.titlebar-drag') ||
        target.closest('.titlebar-no-drag, button, input, textarea, a, select')) return;
    const mainWindow = getCurrentWindow();
    const operation = event.detail === 2 ? mainWindow.toggleMaximize() : mainWindow.startDragging();
    void operation.catch(console.warn);
  });

  await import('../renderer/main');
}

void start().catch((error) => {
  console.error(error);
  document.getElementById('root')!.textContent = 'TableRead could not start its desktop services.';
});
