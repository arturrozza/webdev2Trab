// content-script.js
// Roda dentro da aba do FocusFlow (apenas nas URLs definidas em manifest.json).
// Escuta o evento que o timer.js dispara e repassa pro service worker da extensão,
// já que eles rodam em "mundos" JS separados e não podem chamar funções um do outro.

window.addEventListener('focusflow:session-update', (event) => {
  chrome.runtime.sendMessage({
    type: 'session-update',
    isRunning: event.detail.isRunning,
    mode: event.detail.mode,
  });
});
// Avisa a extensão que existe uma aba do FocusFlow aberta. Quando a aba
// fecha, a conexão cai e a extensão libera os sites (ver background.js).
// Se o service worker da extensão "dormir", a conexão também cai: aí
// reconectamos, para a extensão continuar sabendo que a aba está aberta.
function conectar() {
  try {
    const port = chrome.runtime.connect({ name: 'focusflow-app' });
    port.onDisconnect.addListener(() => setTimeout(conectar, 1000));
  } catch {
    // A extensão foi recarregada ou removida: esta aba não fala mais com ela
  }
}

conectar();
