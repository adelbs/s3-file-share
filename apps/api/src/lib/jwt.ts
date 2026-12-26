// JWT HS256. A chave vem de JWT_LOCAL_SECRET (dev) ou do SSM Parameter Store (JWT_SECRET_PARAM, SecureString).
import { SignJWT, jwtVerify } from 'jose'
import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm'

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000

let cached: Uint8Array | null = null

async function key(): Promise<Uint8Array> {
  if (cached) return cached
  let secret = process.env.JWT_LOCAL_SECRET
  if (!secret) {
    const res = await new SSMClient({}).send(new GetParameterCommand({ Name: process.env.JWT_SECRET_PARAM, WithDecryption: true }))
    secret = res.Parameter?.Value
  }
  if (!secret || secret.length < 32) throw new Error('Chave do JWT ausente ou curta demais')
  return (cached = new TextEncoder().encode(secret))
}

export async function signToken(payload: { email: string; sid: string }): Promise<string> {
  return new SignJWT(payload).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('30d').sign(await key())
}

export async function verifyToken(token: string): Promise<{ email: string; sid: string }> {
  const { payload } = await jwtVerify(token, await key(), { algorithms: ['HS256'] })
  if (typeof payload.email !== 'string' || typeof payload.sid !== 'string') throw new Error('Token incompleto')
  return { email: payload.email, sid: payload.sid }
}
