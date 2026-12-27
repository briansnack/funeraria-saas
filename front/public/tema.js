// Arquivo à parte e bloqueante: roda antes da primeira pintura, para a tela não piscar no tema errado.
// O navegador guarda só "claro" ou "escuro"; nenhum dado pessoal.
var tema
try {
  tema = localStorage.getItem('tema')
} catch {
  // Armazenamento bloqueado: segue a preferência do sistema.
}
if (tema !== 'claro' && tema !== 'escuro') {
  tema = matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro'
}
document.documentElement.dataset.tema = tema
