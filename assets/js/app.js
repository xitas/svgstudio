'use strict';

// Connects the page's controls to the modules behind them.
const App = (() => {
  const themeButtons = [...document.querySelectorAll('[data-theme-choice]')];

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
