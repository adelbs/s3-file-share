// Código de acesso por e-mail (AWS SES). Em dev, aparece no terminal.
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2'

let client: SESv2Client | null = null

export async function sendOtp(to: string, code: string): Promise<void> {
  if (process.env.LOCAL_DATA_DIR) {
    console.log(`\n[EMAIL] Para: ${to}\n[EMAIL] Código: ${code}\n`)
    return
  }
  client ??= new SESv2Client({})
  await client.send(new SendEmailCommand({
    FromEmailAddress: process.env.SES_FROM,
    Destination: { ToAddresses: [to] },
    Content: {
      Simple: {
        Subject: { Data: `${code} é seu código de acesso`, Charset: 'UTF-8' },
        Body: { Text: { Data: `Seu código de acesso ao compartilhamento de arquivos: ${code}\n\nEle expira em 10 minutos. Se não foi você, ignore este e-mail.`, Charset: 'UTF-8' } },
      },
    },
  }))
}
