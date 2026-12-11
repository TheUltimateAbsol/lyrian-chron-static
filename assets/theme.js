(() => {
  const storageKey = 'lyrian-theme';
  const root = document.documentElement;

  function applyTheme(preference) {
    if (preference === 'light' || preference === 'dark') {
      root.dataset.theme = preference;
    } else {
      delete root.dataset.theme;
    }
  }

  try {
    applyTheme(localStorage.getItem(storageKey));
  } catch {
    // The CSS still follows the system when storage is unavailable.
  }

  document.addEventListener('DOMContentLoaded', () => {
    const picker = document.querySelector('#site-theme');
    if (!picker) return;
    picker.value = root.dataset.theme || 'system';
    picker.closest('label').hidden = false;
    picker.addEventListener('change', () => {
      applyTheme(picker.value);
      try {
        if (picker.value === 'system') localStorage.removeItem(storageKey);
        else localStorage.setItem(storageKey, picker.value);
      } catch {
        // The preference remains applied for the current page.
      }
    });
    window.addEventListener('storage', event => {
      if (event.key !== storageKey && event.key !== null) return;
      applyTheme(event.newValue);
      picker.value = root.dataset.theme || 'system';
    });
  });
})();
