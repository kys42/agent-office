for (const stage of document.querySelectorAll('[data-branch-floor]')) {
  const pause = stage.querySelector('[data-motion]');
  function motion(stopped) {
    stage.toggleAttribute('data-paused', stopped);
    pause.setAttribute('aria-pressed', String(stopped));
    pause.textContent =
      (stopped ? '▷  ' : 'Ⅱ  ') + (stopped ? pause.dataset.play : pause.dataset.pause);
  }
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  motion(preference.matches);
  preference.addEventListener('change', () => {
    stage.removeAttribute('data-allow-motion');
    motion(preference.matches);
  });
  pause.addEventListener('click', () => {
    const resume = stage.hasAttribute('data-paused');
    stage.toggleAttribute('data-allow-motion', resume);
    motion(!resume);
  });
  const seats = [...stage.querySelectorAll('.branch-seat')];
  seats.forEach((seat, i) =>
    seat.addEventListener('click', () => {
      for (const pet of seats) pet.setAttribute('aria-pressed', String(pet === seat));
      for (const [field, key] of Object.entries({
        name: 'name',
        provider: 'provider',
        line: 'detail',
        status: 'status',
        branch: 'branch',
      })) {
        stage.querySelector('[data-pet-' + field + ']').textContent = seat.dataset[key];
      }
      const deck = stage.querySelector('.branch-deck');
      const bubble = stage.querySelector('.branch-bubble');
      const x =
        seat.getBoundingClientRect().left +
        seat.clientWidth / 2 -
        deck.getBoundingClientRect().left;
      deck.style.setProperty('--speaker', 2 + ((i + 0.5) * 96) / seats.length + '%');
      deck.style.setProperty(
        '--tail',
        Math.max(6, Math.min(bubble.clientWidth - 17, x - bubble.offsetLeft - 5)) + 'px',
      );
    }),
  );
}
