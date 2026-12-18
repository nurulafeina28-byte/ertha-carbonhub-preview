// Applies the person's saved display settings (text size, day or night screen) before the page draws, so it does not flash.
(function () { try { var d = JSON.parse(localStorage.getItem('ertha-display') || '{}'), h = document.documentElement;
  if (d.text === 'small' || d.text === 'large') h.setAttribute('data-text', d.text); if (d.theme === 'dark') h.classList.add('dark'); } catch (e) {} })();
