// A sessão vive só no cookie, que o navegador envia sozinho. Nada dela passa por aqui.

export class ErroApi extends Error {
  constructor(status, { codigo, mensagem, campos } = {}) {
    super(mensagem || 'O sistema não respondeu como esperado. Tente de novo em instantes.')
    this.status = status
    this.codigo = codigo
    this.campos = campos ?? {}
  }
}

export async function api(caminho, { metodo = 'GET', corpo, arquivo, signal } = {}) {
  let resposta
  try {
    resposta = await fetch(`/api${caminho}`, {
      method: metodo,
      // O nome do arquivo vai em cabeçalho porque endereços ficam em registros de acesso.
      headers: arquivo ? { 'Content-Type': 'application/octet-stream', 'X-Nome-Arquivo': encodeURIComponent(arquivo.name) }
        : corpo ? { 'Content-Type': 'application/json' } : undefined,
      body: arquivo ?? (corpo ? JSON.stringify(corpo) : undefined),
      signal,
    })
  } catch (erro) {
    if (erro.name === 'AbortError') throw erro
    throw new ErroApi(0, { mensagem: 'Sem conexão com o sistema. Verifique a internet e tente de novo.' })
  }
  if (resposta.status === 204) return null

  // Um intermediário pode responder algo que não é JSON (proxy fora do ar, por exemplo).
  const dados = await resposta.json().catch(() => null)
  if (resposta.ok && dados) return dados

  const erro = new ErroApi(resposta.status, dados?.erro)
  // Senha errada também é 401, mas não significa que havia uma sessão e ela acabou.
  if (erro.status === 401 && erro.codigo !== 'credenciais_invalidas') {
    window.dispatchEvent(new Event('sessao-encerrada'))
  }
  throw erro
}
