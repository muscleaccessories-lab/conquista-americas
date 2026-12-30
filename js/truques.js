// Truques do dono da sala: uma brincadeira com amigos, aberta por um código.
// Aqui fica só o resumo do código (PBKDF2), nunca o código. É uma porta de tela, não segurança:
// quem é dono da sala roda a partida no próprio aparelho e sempre poderia mexer nela.

const SALT = 'conquista-truques-v1';
const ROUNDS = 600000;
const DIGEST = '2f797b8225eaf7748e3962f3cc5930b2ebd75af0d708b3d37a10c5341b04cb38';

// Maiúsculas, acentos, espaços e hífens não importam.
export const cleanCode = (text) => String(text || '').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');

export async function checkCode(text) {
  const { subtle } = globalThis.crypto;
  const enc = new TextEncoder();
  const key = await subtle.importKey('raw', enc.encode(cleanCode(text)), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(SALT), iterations: ROUNDS }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('') === DIGEST;
}
