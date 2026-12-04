import { Hono } from "hono"
import { type } from "arktype"
import * as usuarios from "../controllers/usuarios"
import { validar } from "../middleware/validar"
import { exigirLogin } from "../middleware/auth"
import { limitarTaxa } from "../middleware/seguranca"

// E-mail sempre em minúsculas e sem espaços nas pontas:
// "Ana@X.com " e "ana@x.com" são a mesma conta.
export const Email = type("string.trim").to("string.lower").to("string.email <= 254")

// Máximo de 128: o hash (argon2) é caro de propósito, então uma "senha"
// de vários MB serviria para travar o servidor.
export const SenhaNova = type("8 <= string <= 128")

const NovoUsuario = type({
    nome: type("string.trim").to("2 <= string <= 80"),
    email: Email,
    senha: SenhaNova,
})

const ConfirmarSenha = type({
    senha: "1 <= string <= 128",
})

export const usuariosRoutes = new Hono()
    // 5 contas por hora por IP: evita criação de contas em massa
    .post("/", limitarTaxa("cadastro", { max: 5, janelaMs: 60 * 60 * 1000 }),
        validar(NovoUsuario), usuarios.create)
    // Excluir a própria conta (pede a senha de novo, por segurança)
    .delete("/me", exigirLogin, limitarTaxa("excluir-conta", { max: 5, janelaMs: 15 * 60 * 1000 }),
        validar(ConfirmarSenha), usuarios.deleteMe)
