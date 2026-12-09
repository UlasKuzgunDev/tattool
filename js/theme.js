const STORAGE_KEY = 'tattool.theme';

// Kayıtlı seçim yoksa sistem tercihini kullan. index.html başındaki satır içi betik de aynı kuralı uygular.
export function theme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export function setTheme(value) {
  const v = value === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = v;
  try { localStorage.setItem(STORAGE_KEY, v); } catch { /* yoksay */ }
  window.dispatchEvent(new CustomEvent('themechange', { detail: v }));
}
