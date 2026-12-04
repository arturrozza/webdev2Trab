import type { Context, MiddlewareHandler } from "hono"
import { getConnInfo } from "hono/bun"
import { secureHeaders } from "hono/secure-headers"
import { CONFIAR_NO_PROXY, PRODUCAO } from "../config"

// ---------- IP de quem fez a requisição ----------

export function ipDoCliente(c: Context): string {
    if (CONFIAR_NO_PROXY) {
        // O proxy acrescenta o IP real no FIM da lista; o começo pode ter sido
        // forjado pelo próprio cliente, por isso pegamos o último.
        const ips = c.req.header("x-forwarded-for")?.split(",")
        const ultimo = ips?.at(-1)?.trim()
        if (ultimo) return ultimo
    }
    try {
        return getConnInfo(c).remote.address ?? "desconhecido"
    } catch {
        return "desconhecido" // ex.: requisições feitas em testes, sem servidor
    }
}

// ---------- Limite de tentativas (rate limit) ----------
// Janela fixa em memória: conta as requisições de cada chave (IP) e recusa
// com 429 quando passa do máximo. Simples e suficiente para um servidor só;
// com várias instâncias, o contador teria que ir para um lugar compartilhado (ex.: Redis).

type Contador = { total: number; reiniciaEm: number }
const contadores = new Map<string, Contador>()

// Limpa contadores vencidos a cada minuto para a memória não crescer sem fim
setInterval(() => {
    const agora = Date.now()
    for (const [chave, cont] of contadores)
        if (cont.reiniciaEm <= agora) contadores.delete(chave)
}, 60_000).unref()

type OpcoesLimite = {
    max: number
    janelaMs: number
    // Por padrão a chave é o IP; o login também limita por e-mail.
    chave?: (c: Context) => string | undefined
}

export function limitarTaxa(nome: string, { max, janelaMs, chave = ipDoCliente }: OpcoesLimite): MiddlewareHandler {
    return async (c, next) => {
        const id = chave(c)
        if (id === undefined) return next()

        const k = `${nome}:${id}`
        const agora = Date.now()
        let cont = contadores.get(k)
        if (!cont || cont.reiniciaEm <= agora) {
            cont = { total: 0, reiniciaEm: agora + janelaMs }
            contadores.set(k, cont)
        }
        cont.total += 1

        if (cont.total > max) {
            const segundos = Math.ceil((cont.reiniciaEm - agora) / 1000)
            c.header("Retry-After", String(segundos))
            const minutos = Math.ceil(segundos / 60)
            return c.json({ erro: `muitas tentativas, tente de novo em ${minutos} min` }, 429)
        }
        await next()
    }
}

/** Só para os testes: zera todos os contadores. */
export function zerarLimites() {
    contadores.clear()
}

// ---------- Bloqueio de requisições vindas de outros sites (CSRF) ----------
// O cookie já é SameSite=Lax, que impede o navegador de enviá-lo num POST
// vindo de outro site. Esta é uma segunda camada: navegadores modernos
// informam de onde a requisição partiu (Sec-Fetch-Site / Origin), e
// recusamos qualquer escrita que não tenha saído do próprio FocusFlow.
// Clientes fora do navegador (curl, testes) não mandam esses cabeçalhos e passam.

const METODOS_SEGUROS = new Set(["GET", "HEAD", "OPTIONS"])

export const bloquearOutrosSites: MiddlewareHandler = async (c, next) => {
    if (METODOS_SEGUROS.has(c.req.method)) return next()

    const site = c.req.header("sec-fetch-site")
    if (site && site !== "same-origin" && site !== "none")
        return c.json({ erro: "requisição de outro site recusada" }, 403)

    const origem = c.req.header("origin")
    if (origem) {
        let hostOrigem: string | undefined
        try { hostOrigem = new URL(origem).host } catch { /* origem inválida */ }
        if (hostOrigem !== new URL(c.req.url).host)
            return c.json({ erro: "requisição de outro site recusada" }, 403)
    }

    await next()
}

// ---------- Cabeçalhos de segurança ----------
// - frame-ancestors / X-Frame-Options: ninguém pode abrir o app dentro de um
//   iframe (clickjacking).
// - CSP: o navegador só executa scripts vindos do próprio site. Mesmo que
//   algum texto escape do escapeHtml, um <script> injetado não roda.
// - HSTS: depois da primeira visita, o navegador só usa HTTPS.
// CSP e HSTS ficam só em produção: no modo dev o Bun injeta o recarregamento
// automático (HMR) e o servidor roda em http://localhost.

const CSP = {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    // 'unsafe-inline' só para estilos: render.js usa style="--cat: #cor"
    styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    fontSrc: ["'self'", "https://fonts.gstatic.com"],
    imgSrc: ["'self'", "data:"],
    connectSrc: ["'self'"],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
}

export const cabecalhosSeguranca = secureHeaders({
    xFrameOptions: "DENY",
    referrerPolicy: "same-origin",
    strictTransportSecurity: PRODUCAO ? "max-age=31536000; includeSubDomains" : false,
    contentSecurityPolicy: PRODUCAO ? CSP : undefined,
})
