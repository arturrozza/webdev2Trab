import type { Context } from "hono"
import { deleteCookie } from "hono/cookie"
import { SQLiteError } from "bun:sqlite"
import { db } from "../database-connect"
import { COOKIE_SESSAO, type UsuarioLogado } from "../middleware/auth"

const ERRO_EMAIL_REPETIDO = { erro: "email já cadastrado" }

export const create = async (c: Context) => {
    const body = c.get("body") // email já vem em minúsculas (schema da rota)

    // email é UNIQUE no banco, mas checar antes permite uma mensagem clara.
    // lower(email) cobre contas antigas, criadas antes da normalização.
    const existe = db.query(`SELECT 1 FROM usuarios WHERE lower(email) = :email`)
        .get({ ":email": body.email })
    if (existe)
        return c.json(ERRO_EMAIL_REPETIDO, 409)

    const password_hash = await Bun.password.hash(body.senha)

    try {
        const usuario = db.query(`
            INSERT INTO usuarios (nome, email, password_hash)
            VALUES (:nome, :email, :password_hash)
            RETURNING id, nome, email
        `).get({ ":nome": body.nome, ":email": body.email, ":password_hash": password_hash })

        return c.json(usuario, 201)
    } catch (e) {
        // Dois cadastros com o mesmo e-mail ao mesmo tempo: os dois passam pela
        // checagem acima, mas o UNIQUE do banco barra o segundo.
        if (e instanceof SQLiteError && e.code === "SQLITE_CONSTRAINT_UNIQUE")
            return c.json(ERRO_EMAIL_REPETIDO, 409)
        throw e
    }
}

// Exclui a conta do usuário logado. ON DELETE CASCADE apaga junto as sessões
// de login, categorias, tarefas e sessões do pomodoro.
export const deleteMe = async (c: Context) => {
    const { id } = c.get("usuario") as UsuarioLogado
    const { senha } = c.get("body")

    const { password_hash } = db.query(`SELECT password_hash FROM usuarios WHERE id = :id`)
        .get({ ":id": id }) as { password_hash: string }

    if (!await Bun.password.verify(senha, password_hash))
        return c.json({ erro: "senha incorreta" }, 403)

    db.query(`DELETE FROM usuarios WHERE id = :id`).run({ ":id": id })
    deleteCookie(c, COOKIE_SESSAO, { path: "/" })
    return c.body(null, 204)
}
