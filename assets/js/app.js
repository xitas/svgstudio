'use strict';

// Connects the page's controls to the modules behind them.
const App = (() => {
  const PUBLIC_URL = 'https://xitas.github.io/svgstudio/';

  // Another site could lay its own page over this one to catch clicks. GitHub
  // Pages can't send the header that forbids that, and a policy in the page
  // can't say it either, so inside a frame the app does not start.
  if (window.top !== window.self) {
    refuseFrame();
    return {};
  }

  const themeButtons = [...document.querySelectorAll('[data-theme-choice]')];

  function refuseFrame() {
    const message = document.createElement('p');
    message.textContent = 'SVGStudio can’t run inside another page.';
    const link = document.createElement('a');
    link.textContent = 'Open SVGStudio in its own tab';
    const { protocol, href } = window.location;
    link.href = protocol === 'file:' ? PUBLIC_URL : href.replace(/#[^]*$/, '');
    link.target = '_blank';
    link.rel = 'noopener';
    const box = document.createElement('main');
    box.className = 'framed';
    box.append(message, link);
    document.body.replaceChildren(box);
  }

  function showTheme() {
    for (const button of themeButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.themeChoice === Theme.current()));
    }
  }

  for (const button of themeButtons) {
    button.addEventListener('click', () => {
      Theme.choose(button.dataset.themeChoice);
      showTheme();
    });
  }
  showTheme();
  return {};
})();
