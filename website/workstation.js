const machine = document.querySelector('[data-workstation]');
const win = machine.querySelector('[data-work-win]');
const workChat = machine.querySelector('[data-context-chat]');
const programs = [...machine.querySelectorAll('[data-program-pane]')];
const launcher = machine.querySelector('.desk-icons');
const lang = document.documentElement.lang;
let chosen = false;
let lastChatButton;

function showProgram(name, userChoice = true) {
  chosen ||= userChoice;
  machine.dataset.programState = name;
  win.hidden = false;
  for (const pane of programs) pane.hidden = pane.dataset.programPane !== name;
  const titles =
    lang === 'ko'
      ? { files: '내 컴퓨터', code: '코드 에디터', notes: '릴리스 메모', terminal: '내장 터미널' }
      : {
          files: 'Computer',
          code: 'Code editor',
          notes: 'Release notes',
          terminal: 'Built-in terminal',
        };
  machine.querySelector('[data-window-title]').textContent = titles[name];
  for (const button of launcher.querySelectorAll('[data-program]'))
    button.setAttribute('aria-pressed', String(button.dataset.program === name));
}
machine.addEventListener('click', (event) => {
  const launch = event.target.closest('[data-program]');
  if (launch) {
    showProgram(launch.dataset.program);
    if (launch.dataset.program === 'notes')
      machine.querySelector('.note-writing textarea').focus({ preventScroll: true });
  }
  if (event.target.closest('[data-minimize]')) {
    chosen = true;
    win.hidden = true;
    const active = launcher.querySelector('[data-program="' + machine.dataset.programState + '"]');
    active.setAttribute('aria-pressed', 'false');
    active.focus({ preventScroll: true });
  }
  if (event.target.closest('[data-maximize]')) win.classList.toggle('maximized');
});
machine.querySelector('.notes-app').addEventListener('input', () => {
  chosen = true;
});
machine.querySelector('.notes-app').addEventListener('change', () => {
  chosen = true;
  const boxes = [...machine.querySelectorAll('.notes-app input[type=checkbox]')];
  machine.querySelector('[data-task-count]').textContent =
    boxes.filter((b) => b.checked).length + ' / ' + boxes.length;
});
const closeChat = (restore = false) => {
  workChat.hidden = true;
  if (lastChatButton) {
    lastChatButton.setAttribute('aria-expanded', 'false');
    if (restore && lastChatButton.isConnected) lastChatButton.focus({ preventScroll: true });
  }
};
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-open-chat]');
  if (!button) return;
  if (!workChat.hidden) {
    closeChat(true);
    return;
  }
  lastChatButton = button;
  button.setAttribute('aria-expanded', 'true');
  workChat.hidden = false;
  workChat.querySelector('input').focus({ preventScroll: true });
});
workChat.querySelector('[data-hide-chat]').addEventListener('click', () => closeChat(true));
workChat.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.stopPropagation();
    closeChat(true);
  }
});
workChat.querySelector('form').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = event.currentTarget.querySelector('input');
  const value = input.value.trim();
  if (!value) return;
  const log = workChat.querySelector('.context-log');
  const msg = document.createElement('p');
  msg.className = 'from-user';
  const label = document.createElement('small');
  label.textContent = lang === 'ko' ? '나' : 'You';
  msg.append(label, document.createTextNode(value));
  log.append(msg);
  input.value = '';
  log.scrollTop = log.scrollHeight;
});
export function mountWorkstation(host, mode) {
  if (!host) return;
  closeChat();
  host.prepend(machine);
  machine.inert = false;
  // A chosen app and its draft travel with the desk, including into the live playground.
  if (!chosen) showProgram(mode === 'tiny' ? 'notes' : 'code', false);
}
export function setWorkstationCovered(covered) {
  machine.inert = covered;
}
for (const scene of document.querySelectorAll('[data-popup-scene]')) {
  const trigger = scene.querySelector('[data-buddy]');
  const card = scene.querySelector('.native-popup');
  trigger.addEventListener('click', () => {
    card.hidden = !card.hidden;
    trigger.setAttribute('aria-expanded', String(!card.hidden));
    scene.classList.toggle('folded', card.hidden);
  });
}

const titleBar = win.querySelector('.win-title');
let drag = null;
function moveWindow(x, y) {
  const area = machine.getBoundingClientRect(),
    size = win.getBoundingClientRect();
  if (!area.width || !area.height) return;
  const top = machine.querySelector('.os-menubar').offsetHeight;
  x = Math.max(0, Math.min(x, area.width - size.width));
  y = Math.max(top, Math.min(y, area.height - size.height));
  win.style.setProperty('--window-x', (100 * x) / area.width + '%');
  win.style.setProperty('--window-y', (100 * y) / area.height + '%');
  win.dataset.moved = '';
  chosen = true;
}
titleBar.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || event.target.closest('button') || win.classList.contains('maximized'))
    return;
  const box = win.getBoundingClientRect();
  drag = { id: event.pointerId, dx: event.clientX - box.left, dy: event.clientY - box.top };
  titleBar.setPointerCapture(event.pointerId);
  titleBar.classList.add('dragging');
});
titleBar.addEventListener('pointermove', (event) => {
  if (!drag || event.pointerId !== drag.id) return;
  const area = machine.getBoundingClientRect();
  moveWindow(event.clientX - area.left - drag.dx, event.clientY - area.top - drag.dy);
});
titleBar.addEventListener('lostpointercapture', () => {
  drag = null;
  titleBar.classList.remove('dragging');
});
titleBar.addEventListener('dblclick', (event) => {
  if (!event.target.closest('button')) win.classList.toggle('maximized');
});
titleBar.addEventListener('keydown', (event) => {
  if (event.target !== titleBar || win.classList.contains('maximized')) return;
  const step = event.shiftKey ? 32 : 8;
  const delta = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  }[event.key];
  if (!delta) return;
  event.preventDefault();
  moveWindow(win.offsetLeft + delta[0], win.offsetTop + delta[1]);
});
