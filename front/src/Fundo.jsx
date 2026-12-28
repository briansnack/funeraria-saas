// Pontos de luz que sobem pelas laterais: [posição em % da largura, tamanho em px, duração em s, atraso em s, desvio em px].
// O atraso negativo faz cada um já começar no meio do caminho.
const PONTOS = [
  [3, 3, 26, -4, 24], [7, 2, 34, -20, -18], [11, 4, 30, -12, 20], [15, 2, 24, -17, -14], [18, 3, 36, -30, 16],
  [82, 3, 32, -8, -20], [86, 2, 25, -15, 16], [89, 4, 35, -26, -24], [93, 2, 28, -2, 18], [97, 3, 31, -21, -16],
]

// Os arcos do ícone, enormes e quase apagados, com a mesma luz da tela de entrada. Só decoração.
// Só se movem opacidade e posição: o navegador anima isso sem redesenhar a página.
export default function Fundo() {
  return (
    <div className="fundo" aria-hidden="true">
      <div className="clarao" />
      <div className="clarao frio" />
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
        {[660, 705, 750, 795].map((r, i) => (
          <path key={r} style={{ opacity: 1 - i * 0.2 }} d={`M${800 - r} 900V500a${r} ${r} 0 0 1 ${2 * r} 0V900`} />
        ))}
      </svg>
      {PONTOS.map(([x, tamanho, duracao, atraso, desvio]) => (
        <i key={x} style={{ left: `${x}%`, width: tamanho, height: tamanho, '--desvio': `${desvio}px`, animationDuration: `${duracao}s`, animationDelay: `${atraso}s` }} />
      ))}
    </div>
  )
}
