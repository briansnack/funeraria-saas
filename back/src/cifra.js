import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// Formato: versao.iv.etiqueta.cifrado (base64url). A versão indica a chave usada: para trocar,
// inclua a chave nova como v2, passe a cifrar com ela e mantenha a v1 para ler o que já existe.
const ATUAL = 'v1';

export function criarCifra(chave) {
  const chaves = { v1: chave };

  // O contexto { funerariaId, id, campo } é autenticado junto (AAD): um valor copiado para outra
  // empresa, outro registro ou outra coluna não decifra.
  const aad = (versao, { funerariaId, id, campo }) => Buffer.from(JSON.stringify([versao, funerariaId, id, campo]));

  function fechar(bytes, contexto) {
    const iv = randomBytes(12); // Novo a cada valor: repetir IV com a mesma chave quebra o GCM.
    const cifra = createCipheriv('aes-256-gcm', chaves[ATUAL], iv).setAAD(aad(ATUAL, contexto));
    const cifrado = Buffer.concat([cifra.update(bytes), cifra.final()]);
    return [iv, cifra.getAuthTag(), cifrado];
  }

  function abrir(versao, iv, etiqueta, cifrado, contexto) {
    // authTagLength recusa etiqueta encurtada, que seria mais fácil de forjar.
    const decifra = createDecipheriv('aes-256-gcm', chaves[versao], iv, { authTagLength: 16 })
      .setAAD(aad(versao, contexto)).setAuthTag(etiqueta);
    return Buffer.concat([decifra.update(cifrado), decifra.final()]);
  }

  return {
    cifrar(texto, contexto) {
      return [ATUAL, ...fechar(Buffer.from(texto, 'utf8'), contexto).map((parte) => parte.toString('base64url'))].join('.');
    },
    decifrar(valor, contexto) {
      const [versao, ...partes] = valor.split('.');
      const [iv, etiqueta, cifrado] = partes.map((parte) => Buffer.from(parte, 'base64url'));
      return abrir(versao, iv, etiqueta, cifrado, contexto).toString('utf8');
    },
    // Arquivos ficam em binário, porque base64 ocuparia um terço a mais:
    // 1 byte com o número da versão, 12 do iv, 16 da etiqueta e o conteúdo cifrado.
    cifrarBytes: (bytes, contexto) => Buffer.concat([Buffer.from([Number(ATUAL.slice(1))]), ...fechar(bytes, contexto)]),
    decifrarBytes: (valor, contexto) =>
      abrir(`v${valor[0]}`, valor.subarray(1, 13), valor.subarray(13, 29), valor.subarray(29), contexto),
  };
}
