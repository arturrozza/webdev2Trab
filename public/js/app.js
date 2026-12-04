// app.js
// Ponto de entrada da aplicação. Antes de tudo confere se há alguém logado
// (se não houver, o api.js já redireciona pro login), depois liga o render
// ao state, carrega os dados da API e inicializa tarefas e timer.

import { qs } from './utils.js';
import * as api from './api.js';
import { subscribe, onError, initState } from './state.js';
import { render, showError } from './render.js';
import { initTasks } from './tasks.js';
import { initTimer } from './timer.js';

async function init() {
  const usuario = await api.getMe().catch(() => null);
  if (!usuario) return; // api.js já mandou pra tela de login

  qs('#user-name').textContent = usuario.nome;
  qs('#btn-logout').addEventListener('click', async () => {
    await api.logout().catch(() => {});
    location.href = '/';
  });

  initExcluirConta();

  // Sempre que o state mudar, a tela é redesenhada
  subscribe(render);
  onError(showError);

  initTasks();
  initTimer();
  await initState(); // busca tarefas e categorias e dispara o primeiro render
}

init();

// "Excluir conta": abre o diálogo, pede a senha e, se o servidor confirmar,
// volta para a tela de login (a conta e todos os dados já foram apagados).
function initExcluirConta() {
  const dialogo = qs('#dialogo-excluir');
  const form = qs('#form-excluir-conta');
  const erro = qs('#excluir-erro');
  const botaoExcluir = form.querySelector('button[type="submit"]');

  qs('#btn-excluir-conta').addEventListener('click', () => {
    form.reset();
    erro.textContent = '';
    dialogo.showModal();
  });

  qs('#btn-cancelar-exclusao').addEventListener('click', () => dialogo.close());

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    erro.textContent = '';
    botaoExcluir.disabled = true;
    try {
      await api.excluirConta(form.senha.value);
      location.href = '/';
    } catch (err) {
      erro.textContent = err.message;
      botaoExcluir.disabled = false;
    }
  });
}
