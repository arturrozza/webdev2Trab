// Testes da API: rodam com `bun test`, num banco em memória (nada é gravado em disco).
import { beforeEach, describe, expect, test } from "bun:test"

process.env.DB_PATH = ":memory:"
const { app } = await import("../src/app")
const { zerarLimites } = await import("../src/middleware/seguranca")

beforeEach(() => zerarLimites())

type Opcoes = { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> }

async function req(caminho: string, { method = "GET", body, cookie, headers = {} }: Opcoes = {}) {
    const h: Record<string, string> = { ...headers }
    if (body !== undefined) h["content-type"] ??= "application/json"
    if (cookie) h["cookie"] = cookie
    const res = await app.request(caminho, {
        method,
        headers: h,
        body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    })
    const texto = await res.text()
    return { res, status: res.status, json: texto ? JSON.parse(texto) : null }
}

let contador = 0
const emailNovo = () => `pessoa${++contador}@teste.com`

async function criarELogar(email = emailNovo(), senha = "senha-boa-123") {
    await req("/usuarios", { method: "POST", body: { nome: "Teste", email, senha } })
    const { res } = await req("/auth/login", { method: "POST", body: { email, senha } })
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!
    return { email, senha, cookie }
}

describe("cadastro e login", () => {
    test("e-mail é salvo em minúsculas e não repete com outra caixa", async () => {
        const r1 = await req("/usuarios", { method: "POST", body: { nome: "Ana", email: "  Ana@Exemplo.com ", senha: "12345678" } })
        expect(r1.status).toBe(201)
        expect(r1.json.email).toBe("ana@exemplo.com")

        const r2 = await req("/usuarios", { method: "POST", body: { nome: "Ana", email: "ana@EXEMPLO.com", senha: "12345678" } })
        expect(r2.status).toBe(409)
    })

    test("login não diferencia maiúsculas no e-mail", async () => {
        const { email, senha } = await criarELogar()
        const r = await req("/auth/login", { method: "POST", body: { email: email.toUpperCase(), senha } })
        expect(r.status).toBe(200)
    })

    test("senha errada e e-mail inexistente dão a mesma resposta", async () => {
        const { email } = await criarELogar()
        const errada = await req("/auth/login", { method: "POST", body: { email, senha: "outra-senha" } })
        const naoExiste = await req("/auth/login", { method: "POST", body: { email: "ninguem@x.com", senha: "outra-senha" } })
        expect(errada.status).toBe(401)
        expect(naoExiste.status).toBe(401)
        expect(errada.json).toEqual(naoExiste.json)
    })

    test("recusa senha curta, senha gigante e nome gigante", async () => {
        const base = { nome: "Bia", email: emailNovo(), senha: "12345678" }
        expect((await req("/usuarios", { method: "POST", body: { ...base, senha: "1234567" } })).status).toBe(400)
        expect((await req("/usuarios", { method: "POST", body: { ...base, senha: "x".repeat(129) } })).status).toBe(400)
        expect((await req("/usuarios", { method: "POST", body: { ...base, nome: "x".repeat(81) } })).status).toBe(400)
    })

    test("cookie de sessão é httpOnly e SameSite=Lax", async () => {
        const email = emailNovo()
        await req("/usuarios", { method: "POST", body: { nome: "Caio", email, senha: "12345678" } })
        const { res } = await req("/auth/login", { method: "POST", body: { email, senha: "12345678" } })
        const cookie = res.headers.get("set-cookie")!
        expect(cookie).toContain("HttpOnly")
        expect(cookie).toContain("SameSite=Lax")
    })
})

describe("limite de tentativas", () => {
    test("bloqueia o login depois de 10 tentativas no mesmo e-mail", async () => {
        const { email } = await criarELogar()
        zerarLimites()
        for (let i = 0; i < 10; i++)
            expect((await req("/auth/login", { method: "POST", body: { email, senha: "errada" } })).status).toBe(401)

        const r = await req("/auth/login", { method: "POST", body: { email, senha: "errada" } })
        expect(r.status).toBe(429)
        expect(r.res.headers.get("retry-after")).toBeTruthy()
    })

    test("bloqueia o cadastro depois de 5 contas", async () => {
        for (let i = 0; i < 5; i++)
            expect((await req("/usuarios", { method: "POST", body: { nome: "Spam", email: emailNovo(), senha: "12345678" } })).status).toBe(201)
        const r = await req("/usuarios", { method: "POST", body: { nome: "Spam", email: emailNovo(), senha: "12345678" } })
        expect(r.status).toBe(429)
    })
})

describe("proteções contra CSRF e corpos abusivos", () => {
    test("recusa corpo que não seja application/json", async () => {
        const { cookie } = await criarELogar()
        const r = await req("/tarefas", {
            method: "POST", cookie, body: '{"titulo":"x"}', headers: { "content-type": "text/plain" },
        })
        expect(r.status).toBe(415)
    })

    test("recusa escrita vinda de outro site", async () => {
        const { cookie } = await criarELogar()
        const corpo = { method: "POST", cookie, body: { titulo: "x" } }
        expect((await req("/tarefas", { ...corpo, headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403)
        expect((await req("/tarefas", { ...corpo, headers: { origin: "https://site-malicioso.com" } })).status).toBe(403)
        expect((await req("/tarefas", { ...corpo, headers: { "sec-fetch-site": "same-origin", origin: "http://localhost" } })).status).toBe(201)
    })

    test("recusa corpo grande demais", async () => {
        const { cookie } = await criarELogar()
        const r = await req("/tarefas", { method: "POST", cookie, body: { titulo: "x".repeat(20_000) } })
        expect(r.status).toBe(413)
    })

    test("envia cabeçalhos de segurança", async () => {
        const { res } = await req("/status")
        expect(res.headers.get("x-frame-options")).toBe("DENY")
        expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    })
})

describe("dados de cada usuário", () => {
    test("um usuário não enxerga a tarefa do outro", async () => {
        const a = await criarELogar()
        const b = await criarELogar()
        const { json: tarefa } = await req("/tarefas", { method: "POST", cookie: a.cookie, body: { titulo: "secreta" } })

        expect((await req(`/tarefas/${tarefa.id}`, { cookie: b.cookie })).status).toBe(404)
        expect((await req(`/tarefas/${tarefa.id}`, { method: "DELETE", cookie: b.cookie })).status).toBe(404)
        expect((await req(`/tarefas/${tarefa.id}`, { cookie: a.cookie })).status).toBe(200)
    })
})

describe("excluir conta", () => {
    test("exige a senha certa", async () => {
        const { cookie } = await criarELogar()
        const r = await req("/usuarios/me", { method: "DELETE", cookie, body: { senha: "errada" } })
        expect(r.status).toBe(403)
        expect((await req("/auth/me", { cookie })).status).toBe(200)
    })

    test("apaga a conta, os dados e a sessão", async () => {
        const { email, senha, cookie } = await criarELogar()
        await req("/tarefas", { method: "POST", cookie, body: { titulo: "vai sumir" } })

        expect((await req("/usuarios/me", { method: "DELETE", cookie, body: { senha } })).status).toBe(204)
        expect((await req("/auth/me", { cookie })).status).toBe(401)
        expect((await req("/auth/login", { method: "POST", body: { email, senha } })).status).toBe(401)

        // O e-mail fica livre para um novo cadastro
        expect((await req("/usuarios", { method: "POST", body: { nome: "De novo", email, senha } })).status).toBe(201)
    })
})

describe("estatísticas no fuso do usuário", () => {
    test("o último dia do gráfico é o 'hoje' do fuso enviado", async () => {
        const { cookie } = await criarELogar()
        await req("/sessoes", { method: "POST", cookie, body: { modo: "focus", duracao_seg: 1500 } })

        for (const tz of [-180, 0, 540]) {
            const { status, json } = await req(`/sessoes/estatisticas?tz=${tz}`, { cookie })
            expect(status).toBe(200)
            const hojeNoFuso = new Date(Date.now() + tz * 60_000).toISOString().slice(0, 10)
            expect(json.ultimos7Dias).toHaveLength(7)
            expect(json.ultimos7Dias.at(-1).dia).toBe(hojeNoFuso)
            expect(json.hoje.ciclos).toBe(1)
        }
    })

    test("recusa fuso inválido", async () => {
        const { cookie } = await criarELogar()
        for (const tz of ["abc", "9999", "-1000", "1 minutes"])
            expect((await req(`/sessoes/estatisticas?tz=${encodeURIComponent(tz)}`, { cookie })).status).toBe(400)
    })
})
