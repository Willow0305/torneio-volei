/* Roda antes de desenhar a página: tema salvo e proteção contra ser aberto dentro de outro site. */
(function () {
  // Clickjacking: o app não aparece dentro de iframes de outros sites.
  if (window.self !== window.top) {
    try { window.top.location.replace(window.self.location.href); } catch (e) { /* bloqueado */ }
    document.documentElement.style.display = 'none';
    return;
  }
  // O texto "Sobre" vem visível no HTML (para o Google e para quem está sem JavaScript). Enquanto o app
  // carrega, fica escondido, para não piscar na tela inicial.
  document.documentElement.classList.add('abrindo');
  try {
    var m = localStorage.getItem('gt-tema');
    if (m === 'light' || m === 'dark') document.documentElement.dataset.theme = m;
  } catch (e) { /* sem armazenamento */ }
})();
