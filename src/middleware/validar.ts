import { type, type Type } from "arktype"
import type { Context, Next } from "hono"

// Valida o corpo JSON da requisição com um schema do arktype.
// Se estiver ok, guarda o resultado já validado em c.get("body").
export function validar(schema: Type) {
    return async (c: Context, next: Next) => {
        // Só aceita JSON de verdade. Um formulário HTML de outro site consegue
        // enviar text/plain com um JSON dentro, mas não consegue mandar
        // application/json sem a permissão do servidor (CORS) — então exigir
        // esse tipo fecha mais uma porta para ataques de CSRF.
        const tipo = c.req.header("content-type") ?? ""
        if (!tipo.toLowerCase().startsWith("application/json"))
            return c.json({ erro: "envie o corpo como application/json" }, 415)

        let body: unknown
        try {
            body = await c.req.json()
        } catch {
            return c.json({ erro: "JSON inválido" }, 400)
        }

        const out = schema(body)
        if (out instanceof type.errors)
            return c.json({ erro: out.summary }, 400)

        c.set("body", out)
        await next()
    }
}
