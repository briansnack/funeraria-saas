// Monta um PDF de uma página, só com texto, sem depender de biblioteca. Serve para os documentos fictícios da demonstração.
const escapar = (texto) => texto.replace(/[\\()]/g, '\\$&');

export function pdfTeste(titulo, linhas) {
  const texto = [
    `BT /F1 20 Tf 60 760 Td (${escapar(titulo)}) Tj ET`,
    'BT /F1 11 Tf 60 736 Td (DOCUMENTO FICTÍCIO, SÓ PARA TESTE. SEM VALOR LEGAL.) Tj ET',
    '60 722 m 535 722 l S',
    ...linhas.map((linha, i) => `BT /F1 13 Tf 60 ${690 - i * 26} Td (${escapar(linha)}) Tj ET`),
  ].join('\n');
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    // latin1 usa um byte por letra, então o tamanho em caracteres é o tamanho em bytes.
    `<< /Length ${texto.length} >>\nstream\n${texto}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const posicoes = objetos.map((objeto, i) => {
    const posicao = pdf.length;
    pdf += `${i + 1} 0 obj\n${objeto}\nendobj\n`;
    return posicao;
  });
  const indice = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`
    + posicoes.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')
    + `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${indice}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
