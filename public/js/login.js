// login.js
// Tela de login e cadastro. Fica num arquivo separado (e não num <script>
// dentro do HTML) porque a política de segurança (CSP) de produção só
// deixa rodar scripts que vêm de arquivos do próprio site.

const formLogin = document.querySelector("#form-login")
const formCadastro = document.querySelector("#form-cadastro")
const mensagem = document.querySelector("#mensagem")

function mostrar(texto, tipo = "erro") {
  mensagem.textContent = texto
  mensagem.className = `mensagem ${tipo}`
}

function trocarAba(aba) {
  document.querySelectorAll("[data-aba]").forEach((b) =>
    b.setAttribute("aria-selected", String(b.dataset.aba === aba)))
  formLogin.hidden = aba !== "login"
  formCadastro.hidden = aba !== "cadastro"
  mostrar("")
}

document.querySelectorAll("[data-aba]").forEach((b) =>
  b.addEventListener("click", () => trocarAba(b.dataset.aba)))

async function enviar(url, dados) {
  const resposta = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(dados),
  })
  const corpo = await resposta.json().catch(() => ({}))
  return { ok: resposta.ok, corpo }
}

// Se já estiver logado, vai direto pra home
fetch("/auth/me").then((r) => { if (r.ok) location.href = "/home" })

formLogin.addEventListener("submit", async (e) => {
  e.preventDefault()
  const { ok, corpo } = await enviar("/auth/login", {
    email: formLogin.email.value,
    senha: formLogin.senha.value,
  })
  if (ok) return (location.href = "/home")
  mostrar(corpo.erro ?? "erro ao entrar")
})

formCadastro.addEventListener("submit", async (e) => {
  e.preventDefault()
  if (formCadastro.senha.value !== formCadastro.confirmar.value)
    return mostrar("as senhas não conferem")

  const email = formCadastro.email.value
  const { ok, corpo } = await enviar("/usuarios", {
    nome: formCadastro.nome.value,
    email,
    senha: formCadastro.senha.value,
  })
  if (!ok) return mostrar(corpo.erro ?? "erro ao cadastrar")

  formCadastro.reset()
  trocarAba("login")
  formLogin.email.value = email
  formLogin.senha.focus()
  mostrar("conta criada! agora é só entrar.", "ok")
})
