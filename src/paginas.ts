import type { Hono } from "hono"
import type { HTMLBundle } from "bun"

// Empacota as páginas HTML (com seus JS e CSS) usando o bundler do Bun,
// em memória, e registra rotas no Hono para servi-las. Os arquivos gerados
// ficam em /assets/ com um hash no nome (ex.: chunk-a85wcdw9.css), então
// podem ficar em cache no navegador "para sempre": se mudarem, o nome muda.

export async function servirPaginas(app: Hono, paginas: Record<string, HTMLBundle>) {
    const rotas = Object.entries(paginas)

    const resultado = await Bun.build({
        entrypoints: rotas.map(([, bundle]) => bundle.index),
        minify: true,
        publicPath: "/assets/",
    })
    if (!resultado.success) {
        console.error(resultado.logs)
        throw new Error("falha ao empacotar as páginas")
    }

    const nomeArquivo = (caminho: string) => caminho.replace(/^.*[\\/]/, "")

    // Os .html gerados têm o mesmo nome dos originais (index.html, home.html...)
    const htmls = new Map<string, Blob>()
    const assets = new Map<string, Blob>()
    for (const saida of resultado.outputs) {
        const nome = nomeArquivo(saida.path)
        if (nome.endsWith(".html")) htmls.set(nome, saida)
        else assets.set(nome, saida)
    }

    for (const [rota, bundle] of rotas) {
        const html = htmls.get(nomeArquivo(bundle.index))
        if (!html) throw new Error(`página não gerada: ${bundle.index}`)
        const texto = await html.text()
        app.get(rota, (c) => {
            c.header("Cache-Control", "no-cache")
            return c.html(texto)
        })
    }

    app.get("/assets/:arquivo", (c) => {
        const arquivo = assets.get(c.req.param("arquivo"))
        if (!arquivo) return c.notFound()
        return c.body(arquivo.stream(), 200, {
            "Content-Type": arquivo.type,
            "Cache-Control": "public, max-age=31536000, immutable",
        })
    })
}
