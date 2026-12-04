// background.js (service worker)
// Cérebro da extensão. Guarda:
// - a lista de sites que o usuário cadastrou pra bloquear
// - se o timer do FocusFlow está rodando, e em qual modo
//
// Sempre que uma dessas duas coisas muda, decide se deve ativar
// ou desativar as regras de bloqueio de rede.

const STORAGE_KEY = 'focusflow_ext_state';

// Estado em memória do service worker (também persistido em chrome.storage.local
// pra sobreviver caso o service worker "durma" e acorde de novo).
let extState = {
  blockList: [],     // ex: ["youtube.com", "instagram.com"]
  isRunning: false,
  mode: 'focus',
};

// ---------- Inicialização ----------

chrome.runtime.onInstalled.addListener(() => {
  loadState();
});

// Navegador acabou de abrir: nenhuma aba do FocusFlow está com o timer
// rodando ainda, então não faz sentido continuar bloqueando o que ficou
// salvo de antes (ex.: o navegador fechou no meio de um ciclo de foco).
chrome.runtime.onStartup.addListener(async () => {
  await loadState();
  if (extState.isRunning) {
    extState.isRunning = false;
    await persistState();
    updateBlockingRules();
  }
});

loadState();

async function loadState() {
  const saved = await chrome.storage.local.get(STORAGE_KEY);
  if (saved[STORAGE_KEY]) {
    extState = { ...extState, ...saved[STORAGE_KEY] };
  }
  updateBlockingRules();
}

async function persistState() {
  await chrome.storage.local.set({ [STORAGE_KEY]: extState });
}

// ---------- Mensagens (do content script e do popup) ----------

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'session-update') {
    // Veio do content script, refletindo o estado do timer na página do FocusFlow
    extState.isRunning = message.isRunning;
    extState.mode = message.mode;
    persistState();
    updateBlockingRules();
    sendResponse({ ok: true });
  }

  if (message.type === 'get-state') {
    // O popup pede o estado atual pra desenhar a tela
    sendResponse(extState);
  }

  if (message.type === 'add-site') {
    const domain = normalizeDomain(message.domain);
    if (domain && !extState.blockList.includes(domain)) {
      extState.blockList.push(domain);
      persistState();
      updateBlockingRules();
    }
    sendResponse({ ...extState, invalid: !domain });
  }

  if (message.type === 'remove-site') {
    extState.blockList = extState.blockList.filter((d) => d !== message.domain);
    persistState();
    updateBlockingRules();
    sendResponse(extState);
  }

  // Necessário retornar true quando a resposta é assíncrona (usamos await acima)
  return true;
});

// ---------- Abas do FocusFlow abertas ----------
// Cada aba do app abre uma "porta" (chrome.runtime.connect) com a extensão.
// Quando a aba fecha ou recarrega, a porta cai. Se não sobrar nenhuma aba
// do app aberta, ninguém mais está com o timer rodando: libera os sites.
// Sem isso, fechar a aba no meio do foco deixava os sites bloqueados até
// o usuário abrir o FocusFlow de novo.

const appPorts = new Set();

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'focusflow-app') return;
  appPorts.add(port);

  port.onDisconnect.addListener(() => {
    appPorts.delete(port);
    if (appPorts.size === 0 && extState.isRunning) {
      extState.isRunning = false;
      persistState();
      updateBlockingRules();
    }
  });
});

// ---------- Regras de bloqueio ----------

/**
 * Ativa o bloqueio apenas quando: o timer está rodando E o modo é 'focus'.
 * Em pausas (curta ou longa), os sites voltam a ficar liberados.
 */
async function updateBlockingRules() {
  const shouldBlock = extState.isRunning && extState.mode === 'focus';

  const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
  const existingIds = existingRules.map((rule) => rule.id);

  if (!shouldBlock || extState.blockList.length === 0) {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: existingIds });
    return;
  }

  const newRules = extState.blockList.map((domain, index) => ({
    id: index + 1,
    priority: 1,
    action: {
      type: 'redirect',
      redirect: { extensionPath: `/blocked.html?site=${encodeURIComponent(domain)}` },
    },
    condition: {
      urlFilter: `||${domain}`,
      resourceTypes: ['main_frame'],
    },
  }));

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existingIds,
    addRules: newRules,
  });
}

/**
 * Limpa o domínio digitado pelo usuário — aceita colar de várias formas
 * (com protocolo, com www., com caminho, query string, etc.) e sempre
 * retorna algo como "youtube.com", que é o formato que o urlFilter espera.
 * Se não for um domínio válido, retorna null: um caractere estranho
 * (espaço, "<", "*"...) gerava uma regra inválida, e aí o Chrome recusava
 * TODAS as regras e nenhum site era bloqueado.
 */
function normalizeDomain(raw) {
  if (!raw) return null;

  let value = raw.trim().toLowerCase();
  if (!value) return null;

  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(value)) value = `http://${value}`;

  let hostname;
  try {
    // O próprio navegador separa o domínio do resto (caminho, porta, ?query, #âncora)
    // e converte domínios com acento para o formato aceito (ex.: "xn--...")
    hostname = new URL(value).hostname;
  } catch {
    return null;
  }

  hostname = hostname.replace(/^www\./, '').replace(/\.+$/, '');

  // Só letras, números e hífen, separados por pontos, com pelo menos um ponto
  const DOMINIO = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;
  return DOMINIO.test(hostname) ? hostname : null;
}