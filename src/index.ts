import { app } from "./app"
import { PORTA, PRODUCAO } from "./config"
import { servirPaginas } from "./paginas"

import paginaLogin from "../public/index.html"
import paginaHome from "../public/home.html"
import paginaPrivacidade from "../public/privacidade.html"

const paginas = {
    "/": paginaLogin,
    "/home": paginaHome,
    "/privacidade": paginaPrivacidade,
}

// Em desenvolvimento, o Bun serve as páginas HTML direto (com recarregamento
// automático), igual ao exemplo da aula. Só que assim elas não passam pelo Hono
// e ficam sem os cabeçalhos de segurança. Em produção, as páginas são
// empacotadas uma vez ao iniciar e servidas pelo próprio Hono, com os cabeçalhos.
if (PRODUCAO) await servirPaginas(app, paginas)

app.notFound((c) => c.json({ erro: "não encontrado" }, 404))

const server = Bun.serve({
    port: PORTA,
    development: !PRODUCAO, // em dev, o Bun mostra erros com stack trace; em produção, não
    routes: PRODUCAO ? undefined : paginas,
    fetch: app.fetch,
})

console.log(`Servidor rodando em ${server.url} (${PRODUCAO ? "produção" : "desenvolvimento"})`)
