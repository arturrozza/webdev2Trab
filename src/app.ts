import { Hono } from "hono"
import { bodyLimit } from "hono/body-limit"
import { routes } from "./routes"
import { bloquearOutrosSites, cabecalhosSeguranca, limitarTaxa } from "./middleware/seguranca"

// A API (Hono) com todas as camadas de segurança. Fica separada do index.ts
// para os testes poderem usar o app sem subir um servidor de verdade.
export const app = new Hono()

app.use(cabecalhosSeguranca)
app.use(bloquearOutrosSites)
// Nenhum corpo legítimo da API passa de alguns KB
app.use(bodyLimit({
    maxSize: 16 * 1024,
    onError: (c) => c.json({ erro: "corpo da requisição grande demais" }, 413),
}))
// Limite geral por IP, bem folgado: só segura quem martela o servidor
app.use(limitarTaxa("geral", { max: 300, janelaMs: 60 * 1000 }))

app.route("/", routes)

// Erro inesperado: registra no log do servidor, mas não mostra detalhes
// (stack trace, SQL...) para quem fez a requisição
app.onError((err, c) => {
    console.error(err)
    return c.json({ erro: "erro interno do servidor" }, 500)
})
