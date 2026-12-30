# s3-file-share

Compartilhe diretórios de um bucket S3 por links curtos e temporários, como `share.exemplo.com.br/fotos`.

- O administrador navega pelo bucket, cria pastas, envia arquivos para elas, remove arquivos e pastas vazias e gera links para os diretórios que escolher.
- Cada link define o que o visitante pode fazer: **ver a lista, baixar, enviar, remover**.
- Todo link expira, em no máximo **30 dias**, e pode ser renovado ou expirado antes do prazo.
- O link dá acesso só ao diretório escolhido e às subpastas dele.
- O endereço é sorteado (10 caracteres) ou uma palavra à sua escolha, sem repetição.
- O administrador pode instalar o site como app, no celular e no computador.

## Rodar localmente

Requer Node.js 22.18 ou mais novo. Não precisa de conta na AWS: uma pasta local (`apps/api/data/`) faz o papel do bucket.

```bash
npm install
npm run dev
```

Abra http://localhost:5183 e entre com `admin@example.com`. O código de acesso aparece no terminal.

```bash
npm test
npm run typecheck
```

## Como funciona

| Parte | Tecnologia |
|---|---|
| Site | React, Vite e Tailwind, em S3 + CloudFront |
| API | Uma Lambda em Node.js (TypeScript), com API Gateway HTTP API |
| Links e sessões | Arquivos JSON em um bucket S3 próprio |
| Login | Código de 6 dígitos por e-mail (SES) e sessão de 30 dias (JWT) |

- Os arquivos vão **direto do navegador para o S3**, por URLs assinadas que valem 5 minutos.
- Prazo e permissão são conferidos a cada ação. Uma URL emitida pouco antes de o link expirar ainda vale até o fim dos seus 5 minutos.
- Um envio nunca substitui um arquivo existente, e o tamanho máximo é por arquivo, não por link.
- Um link expirado continua reservando o nome até ser excluído.
- Quem tem o link tem o acesso. Para conteúdo sensível, prefira o endereço sorteado.

## Publicar na AWS

Requer [AWS CLI](https://aws.amazon.com/cli/), [SAM CLI](https://docs.aws.amazon.com/serverless-application-model/), um domínio no Route 53 e um remetente verificado no SES. Com o SES em sandbox, os e-mails dos administradores também precisam estar verificados.

1. Copie `infra/samconfig.example.toml` para `infra/samconfig.toml` e preencha. Esse arquivo fica fora do Git.
2. Prepare a conta e publique pela primeira vez, com um perfil de administrador e o código na `main`, com commit. O `aws login` entra pelo navegador, sem chave permanente no computador, e exige o AWS CLI 2.32 ou mais novo:

   ```bash
   aws login --profile admin
   AWS_PROFILE=admin npm run deploy:setup
   aws logout --profile admin
   ```

   Mostra o que falta, pede confirmação e cria o stack `s3-file-share-base` (bucket de pacotes e teto de permissões), a chave das sessões, o app e o usuário `s3-file-share-deploy`, com a chave dele num perfil deste computador. Pode ser repetido: continua de onde parou.
3. Daqui em diante, publique com `npm run deploy`. Ele usa o perfil `s3-file-share-deploy`, que só altera o que é deste app e não lê os arquivos, os links nem a chave das sessões.

Continuam exigindo o administrador (`AWS_PROFILE=admin`): `npm run deploy:base` (rodar de novo ao mudar `infra/base.yaml`), criar uma API nova e mudar a configuração dos buckets de dados e de arquivos. Permissão nova para a API entra primeiro no teto, em `infra/base.yaml`; sem isso, é negada.

### Usar um bucket que já existe

Informe `FilesBucketName` e `FilesBucketRegion` no `samconfig.toml`, antes do `deploy:setup`, e libere o envio pelo site no CORS do bucket. **O comando abaixo substitui as regras de CORS atuais**; se já houver alguma (`aws s3api get-bucket-cors --bucket MEU-BUCKET`), junte as duas.

```bash
aws s3api put-bucket-cors --bucket MEU-BUCKET --cors-configuration '{"CORSRules":[{"AllowedOrigins":["https://share.exemplo.com.br"],"AllowedMethods":["PUT"],"AllowedHeaders":["content-type","if-none-match"],"MaxAgeSeconds":3600}]}'
```

## Licença

[MIT](LICENSE)
