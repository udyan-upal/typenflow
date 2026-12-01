(() => {
  window.__typenflowReady = true;

  const ghost = document.getElementById('ghost');
  const accept = document.getElementById('accept');
  const reset = document.getElementById('reset');
  const note = document.getElementById('demo-note');

  if (ghost && accept && reset && note) {
    const defaultNote = note.textContent;

    accept.addEventListener('click', () => {
      ghost.classList.add('accepted');
      accept.disabled = true;
      reset.hidden = false;
      note.textContent = 'Accepted. In the app, Tab turns the suggestion into your text.';
    });

    reset.addEventListener('click', () => {
      ghost.classList.remove('accepted');
      accept.disabled = false;
      reset.hidden = true;
      note.textContent = defaultNote;
    });
  }

  const items = Array.from(document.querySelectorAll('.reveal'));

  if (!('IntersectionObserver' in window)) {
    for (const item of items) item.classList.add('is-visible');
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
  );

  for (const item of items) observer.observe(item);
})();
