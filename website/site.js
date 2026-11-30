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

const tabs = [...document.querySelectorAll('.switches a')];
const panels = [...document.querySelectorAll('.view')];
const choose = (index) => {
  tabs.forEach((tab, i) => {
    tab.setAttribute('aria-selected', String(i === index));
    tab.tabIndex = i === index ? 0 : -1;
    panels[i].hidden = i !== index;
  });
};
document.querySelector('.switches').setAttribute('role', 'tablist');
tabs.forEach((tab, i) => {
  tab.setAttribute('role', 'tab');
  tab.setAttribute('aria-controls', panels[i].id);
  panels[i].setAttribute('role', 'tabpanel');
  panels[i].setAttribute('aria-labelledby', tab.id);
  tab.addEventListener('click', (event) => {
    event.preventDefault();
    choose(i);
  });
  tab.addEventListener('keydown', (event) => {
    const next = {
      ArrowRight: (i + 1) % tabs.length,
      ArrowLeft: (i + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    choose(next);
    tabs[next].focus();
  });
});
choose(
  Math.max(
    0,
    panels.findIndex((panel) => '#' + panel.id === location.hash),
  ),
);
