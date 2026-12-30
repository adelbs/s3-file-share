# s3-file-share

Compartilha diretórios de um bucket S3 por links curtos e temporários. Instalação, publicação e funcionamento: [README](README.md).

## Comandos

```bash
npm run dev        # API em :3021 e site em :5183, sem AWS; o código de login sai no terminal
npm test           # scripts de publicação e API
npm run typecheck
npm run build
```

`npm run deploy*` mexe na conta da AWS: só a pedido.

## Regras que não podem ser quebradas

- **A raiz do link vem sempre do link salvo.** O visitante só informa caminho relativo, e todo caminho de fora passa por `lib/paths.ts` antes de virar chave do S3.
- **Prazo e permissão são conferidos pela API a cada ação** (`openLink`), não só na tela.
- O bucket inteiro nunca é compartilhado, e o visitante não vê o caminho completo do diretório.
- Todo link expira, em no máximo 30 dias.
- Toda rota em `/admin` exige login. Rota nova entra no teste que confere isso.
- A resposta do login não depende do e-mail: mesmo 200 ao pedir código, mesmo 401 em toda recusa.
- Um envio não substitui arquivo existente, e o tamanho vai na assinatura. Download sai sempre como anexo.
- Alteração nos JSON do sistema usa escrita condicional (`updateJson`). A função passada a ela pode rodar mais de uma vez: sem efeitos externos.
- Nada da conta no Git: domínio, e-mails, buckets e IDs ficam em `infra/samconfig.toml`, ignorado.
- Permissão nova da API entra primeiro no teto, em `infra/base.yaml`; só no template, ela é negada.

## Onde fica

| Assunto | Arquivo |
|---|---|
| Rotas | `apps/api/src/router.ts` |
| Login e sessões | `apps/api/src/handlers/auth.ts`, `apps/api/src/lib/auth.ts` |
| Links: regras e validação | `apps/api/src/lib/links.ts` |
| Caminhos | `apps/api/src/lib/paths.ts` |
| Arquivos e URLs assinadas | `apps/api/src/lib/files.ts` |
| Dados do sistema em JSON | `apps/api/src/lib/storage.ts` |
| Tela do administrador | `apps/web/src/views/AdminView.tsx` |
| Tela do visitante | `apps/web/src/views/ShareView.tsx` |
| Instalação como app (só do administrador) | `apps/web/src/lib/install.ts`, `apps/web/public/manifest.json` |
| Cores e estilos comuns | `apps/web/src/index.css` |
| Infraestrutura | `infra/template.yaml` (app), `infra/base.yaml` (teto e pacotes) |
| Testes | `apps/api/tests/`, `tests/` (publicação) |

## Convenções

- Textos, comentários e commits em português; nomes no código em inglês.
- Comportamento, teste e README mudam no mesmo commit.
- Sem dependência nova sem necessidade clara.
