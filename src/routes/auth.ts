import { Hono } from "hono"
import { type } from "arktype"
import * as auth from "../controllers/auth"
import { validar } from "../middleware/validar"
import { exigirLogin } from "../middleware/auth"
import { limitarTaxa } from "../middleware/seguranca"
import { Email } from "./usuarios"

const Login = type({
    email: Email,
    senha: "1 <= string <= 128",
})

const QUINZE_MIN = 15 * 60 * 1000

export const authRoutes = new Hono()
    .post("/login",
        // Por IP: um computador não fica testando senhas sem parar
        limitarTaxa("login-ip", { max: 20, janelaMs: QUINZE_MIN }),
        validar(Login),
        // Por e-mail: vários computadores não conseguem atacar a mesma conta
        limitarTaxa("login-email", { max: 10, janelaMs: QUINZE_MIN, chave: (c) => c.get("body").email }),
        auth.login)
    .post("/logout", auth.logout)
    .get("/me", exigirLogin, auth.me)
