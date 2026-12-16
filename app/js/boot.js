/* Roda antes de desenhar a página: tema salvo e proteção contra ser aberto dentro de outro site. */
(function () {
  // Clickjacking: o app não aparece dentro de iframes de outros sites.
  if (window.self !== window.top) {
    try { window.top.location.replace(window.self.location.href); } catch (e) { /* bloqueado */ }
    document.documentElement.style.display = 'none';
    return;
  }
  try {
    var m = localStorage.getItem('gt-tema');
    if (m === 'light' || m === 'dark') document.documentElement.dataset.theme = m;
  } catch (e) { /* sem armazenamento */ }
})();
