// Configurações lidas das variáveis de ambiente, num lugar só.

// Em produção: cookie só via HTTPS, cabeçalhos de segurança completos (CSP, HSTS),
// páginas minificadas e erros sem stack trace. Rode com NODE_ENV=production.
export const PRODUCAO = process.env.NODE_ENV === "production"

export const PORTA = Number(process.env.PORT ?? 3000)

// Caminho do arquivo SQLite. Na hospedagem, aponte para um disco persistente
// (ex.: DB_PATH=/data/focusflow.db), senão o banco some a cada deploy.
export const DB_PATH = process.env.DB_PATH ?? "focusflow.db"

// Atrás de um proxy reverso (Nginx, Fly.io, Railway...), o IP de quem acessa
// chega no cabeçalho X-Forwarded-For. Só ligue isso se houver um proxy na frente;
// sem proxy, qualquer um poderia forjar o cabeçalho e escapar do limite de tentativas.
export const CONFIAR_NO_PROXY = process.env.TRUST_PROXY === "1"
