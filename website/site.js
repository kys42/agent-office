const cinema = document.querySelector('#cinema');
const video = cinema.querySelector('video');
document.querySelector('[data-film]').addEventListener('click', (event) => {
  if (!cinema.showModal || event.metaKey || event.ctrlKey) return;
  event.preventDefault();
  video.src ||= video.dataset.src;
  cinema.showModal();
  video.play().catch(() => {});
});
cinema.querySelector('button').addEventListener('click', () => cinema.close());
cinema.addEventListener('click', (event) => {
  if (event.target === cinema) cinema.close();
});
cinema.addEventListener('close', () => video.pause());

for (const group of document.querySelectorAll('[data-tabs]')) {
  const list = group.querySelector('[data-tablist]');
  const tabs = [...list.querySelectorAll('a')];
  const panels = tabs.map((tab) => document.getElementById(tab.hash.slice(1)));
  list.setAttribute('role', 'tablist');
  function choose(index, animate = false) {
    tabs.forEach((tab, i) => {
      const active = i === index;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      panels[i].hidden = !active;
      panels[i].classList.toggle('entering', active && animate);
    });
  }
  tabs.forEach((tab, i) => {
    const panel = panels[i];
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tab.id);
    panel.tabIndex = 0;
    tab.addEventListener('click', (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      choose(i, true);
      history.replaceState(null, '', tab.hash);
    });
    tab.addEventListener('keydown', (event) => {
      const next = {
        ArrowLeft: (i + tabs.length - 1) % tabs.length,
        ArrowRight: (i + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      choose(next, true);
      history.replaceState(null, '', tabs[next].hash);
      tabs[next].focus();
    });
  });
  const fromHash = () => tabs.findIndex((tab) => tab.hash === location.hash);
  choose(Math.max(0, fromHash()));
  window.addEventListener('hashchange', () => {
    const i = fromHash();
    if (i >= 0) choose(i);
  });
}

const lightbox = document.querySelector('#image-view');
const enlarged = lightbox.querySelector('img');
const caption = lightbox.querySelector('strong');
for (const link of document.querySelectorAll('[data-enlarge]')) {
  link.addEventListener('click', (event) => {
    if (!lightbox.showModal || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    const source = link.closest('[data-panel]').querySelector('img');
    caption.textContent = link.getAttribute('aria-label');
    enlarged.alt = source.alt;
    enlarged.src = link.href;
    const resize = () =>
      enlarged.style.setProperty(
        '--natural-width',
        Math.min(1480, enlarged.naturalWidth / 1.45) + 'px',
      );
    enlarged.onload = resize;
    if (enlarged.complete) resize();
    lightbox.showModal();
    lightbox.querySelector('.zoom-canvas').scrollTo(0, 0);
  });
}
lightbox.querySelector('button').addEventListener('click', () => lightbox.close());
lightbox.addEventListener('click', (event) => {
  if (event.target === lightbox) lightbox.close();
});

const playground = document.querySelector('#playground');
const deskMount = playground.querySelector('.native-desk');
for (const link of document.querySelectorAll('[data-play-dock]')) {
  link.addEventListener('click', (event) => {
    if (!playground.showModal || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    const frame = document.createElement('iframe');
    frame.title = playground.querySelector('strong').textContent;
    frame.src = link.href;
    const demoPath = new URL(link.href).pathname;
    frame.addEventListener('load', () => {
      if (frame.contentWindow.location.pathname !== demoPath) playground.close();
    });
    deskMount.replaceChildren(frame);
    playground.showModal();
  });
}
playground.querySelector('button').addEventListener('click', () => playground.close());
playground.addEventListener('click', (event) => {
  if (event.target === playground) playground.close();
});
playground.addEventListener('close', () => deskMount.replaceChildren());
