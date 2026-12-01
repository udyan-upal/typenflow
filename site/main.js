(() => {
  window.__typenflowReady = true;

  const scenes = [
    {
      key: 'notes',
      title: 'Q3 product review',
      beats: [
        {
          typed: 'Thanks for the update. I’ll send the',
          ghost: ' final deck tomorrow morning.',
        },
        {
          typed: ' Let me know if',
          ghost: ' anything needs another pass.',
        },
      ],
    },
    {
      key: 'mail',
      title: 'Re: Thursday sync',
      beats: [
        {
          typed: 'Hi Maya, Thursday afternoon works',
          ghost: ' well on my end.',
        },
        {
          typed: ' I’ll share the',
          ghost: ' calendar invite right after this.',
        },
      ],
    },
    {
      key: 'slack',
      title: '#release-prep',
      beats: [
        {
          typed: 'Just tested the DMG on macOS 26',
          ghost: ' and accessibility prompts look clean.',
        },
        {
          typed: ' Ready to ship',
          ghost: ' whenever you are.',
        },
      ],
    },
  ];

  const stage = document.getElementById('demo');
  const titleEl = document.getElementById('stage-title');
  const typedEl = document.getElementById('stage-typed');
  const ghostWrap = document.getElementById('stage-ghost');
  const ghostWordsEl = document.getElementById('ghost-words');
  const statusEl = document.getElementById('stage-status');
  const noteEl = document.getElementById('demo-note');
  const acceptBtn = document.getElementById('accept');
  const replayBtn = document.getElementById('replay');
  const tabKbd = document.getElementById('tab-kbd');
  const tabs = Array.from(document.querySelectorAll('.stage-tab'));

  if (
    stage &&
    titleEl &&
    typedEl &&
    ghostWrap &&
    ghostWordsEl &&
    statusEl &&
    noteEl &&
    acceptBtn &&
    replayBtn &&
    tabKbd
  ) {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let sceneIndex = 0;
    let runId = 0;
    let timerId = 0;
    let canAcceptManually = false;
    let manualResolve = null;

    const clearTimer = () => {
      if (timerId) {
        window.clearTimeout(timerId);
        timerId = 0;
      }
    };

    const wait = (ms, id) =>
      new Promise((resolve) => {
        clearTimer();
        timerId = window.setTimeout(() => {
          timerId = 0;
          resolve(id === runId);
        }, ms);
      });

    const waitForAcceptOrTimeout = (ms, id) =>
      new Promise((resolve) => {
        clearTimer();
        canAcceptManually = true;
        acceptBtn.disabled = false;
        let settled = false;

        const finish = (manual) => {
          if (settled) return;
          settled = true;
          canAcceptManually = false;
          manualResolve = null;
          clearTimer();
          resolve({ ok: id === runId, manual });
        };

        manualResolve = () => finish(true);
        timerId = window.setTimeout(() => finish(false), ms);
      });

    const setActiveTab = (key) => {
      for (const tab of tabs) {
        const active = tab.dataset.context === key;
        tab.classList.toggle('is-active', active);
        tab.setAttribute('aria-selected', String(active));
      }
    };

    const flashTabKey = () => {
      tabKbd.classList.add('is-pressed');
      window.setTimeout(() => tabKbd.classList.remove('is-pressed'), 180);
    };

    const showStaticScene = (index) => {
      runId += 1;
      clearTimer();
      const scene = scenes[index];
      setActiveTab(scene.key);
      titleEl.textContent = scene.title;
      typedEl.textContent = scene.beats[0].typed;
      ghostWordsEl.textContent = scene.beats[0].ghost;
      ghostWrap.classList.remove('is-accepted');
      ghostWrap.classList.add('is-visible');
      stage.classList.remove('is-typing');
      statusEl.textContent = 'Suggestion ready';
      noteEl.textContent = 'Click Accept or press Tab';
      acceptBtn.disabled = false;
      canAcceptManually = true;
    };

    const runSceneLoop = async (startIndex) => {
      const id = ++runId;
      let idx = startIndex;

      while (id === runId) {
        const scene = scenes[idx];
        setActiveTab(scene.key);
        titleEl.textContent = scene.title;
        typedEl.textContent = '';
        ghostWordsEl.textContent = '';
        ghostWrap.classList.remove('is-visible', 'is-accepted');
        acceptBtn.disabled = true;
        canAcceptManually = false;

        let committed = '';

        for (let b = 0; b < scene.beats.length; b++) {
          const beat = scene.beats[b];
          stage.classList.add('is-typing');
          statusEl.textContent = 'Typing';
          noteEl.textContent = 'On-device suggestion';

          for (let c = 0; c < beat.typed.length; c++) {
            committed += beat.typed[c];
            typedEl.textContent = committed;
            const ch = beat.typed[c];
            const delay = ch === ' ' ? 58 : ch === ',' || ch === '.' ? 95 : 42 + ((c * 17) % 28);
            if (!(await wait(delay, id))) return;
          }

          stage.classList.remove('is-typing');
          if (!(await wait(340, id))) return;

          ghostWordsEl.textContent = beat.ghost;
          ghostWrap.classList.remove('is-accepted');
          ghostWrap.classList.add('is-visible');
          statusEl.textContent = 'Suggestion ready';
          noteEl.textContent = 'Press Tab to accept';

          const result = await waitForAcceptOrTimeout(1450, id);
          if (!result.ok) return;

          flashTabKey();
          acceptBtn.disabled = true;
          ghostWrap.classList.add('is-accepted');
          statusEl.textContent = 'Accepted';
          noteEl.textContent = result.manual
            ? 'Accepted with Tab'
            : 'Tab turns the suggestion into your text';

          if (!(await wait(360, id))) return;

          committed += beat.ghost;
          typedEl.textContent = committed;
          ghostWrap.classList.remove('is-visible', 'is-accepted');
          ghostWordsEl.textContent = '';

          if (b < scene.beats.length - 1) {
            if (!(await wait(420, id))) return;
          }
        }

        if (!(await wait(2200, id))) return;
        idx = (idx + 1) % scenes.length;
        sceneIndex = idx;
      }
    };

    const triggerAccept = () => {
      if (!canAcceptManually) return;
      if (manualResolve) {
        manualResolve();
        return;
      }
      if (prefersReducedMotion) {
        flashTabKey();
        ghostWrap.classList.add('is-accepted');
        acceptBtn.disabled = true;
        canAcceptManually = false;
        statusEl.textContent = 'Accepted';
        noteEl.textContent = 'Accepted. In the app, Tab turns the suggestion into your text.';
      }
    };

    acceptBtn.addEventListener('click', triggerAccept);

    stage.addEventListener('keydown', (event) => {
      if (event.key === 'Tab' && canAcceptManually) {
        event.preventDefault();
        triggerAccept();
      }
    });

    replayBtn.addEventListener('click', () => {
      if (prefersReducedMotion) {
        showStaticScene(sceneIndex);
      } else {
        runSceneLoop(sceneIndex);
      }
    });

    for (let i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener('click', () => {
        sceneIndex = i;
        if (prefersReducedMotion) {
          showStaticScene(sceneIndex);
        } else {
          runSceneLoop(sceneIndex);
        }
      });
    }

    if (prefersReducedMotion) {
      showStaticScene(0);
    } else {
      runSceneLoop(0);
    }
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
