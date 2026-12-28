import { useState } from 'react'

const RAIO = 80
const ponto = (volta, raio) => [Math.sin(volta * 2 * Math.PI) * raio, -Math.cos(volta * 2 * Math.PI) * raio]
const porcento = (parte) => (parte < 0.01 ? '<1%' : `${Math.round(parte * 100)}%`)

// Gráfico de pizza com legenda. Clicar em uma fatia, ou no nome dela, filtra a página por ela.
// A legenda traz todos os números e os botões: ninguém depende da cor nem do mouse.
export default function Pizza({ titulo, fatias, mostrar, escolhida, aoEscolher }) {
  const [ativa, setAtiva] = useState(null)
  const total = fatias.reduce((soma, f) => soma + f.valor, 0)
  let volta = 0
  const partes = fatias.filter((f) => f.valor > 0).map((f) => {
    const inicio = volta
    volta += f.valor / total
    return { ...f, inicio, fim: volta, parte: f.valor / total, meio: (inicio + volta) / 2 }
  })
  const destaque = partes.find((p) => p.nome === ativa)
  const eventos = (nome) => ({
    className: ativa && ativa !== nome ? 'apagada' : undefined,
    onPointerEnter: () => setAtiva(nome),
    onPointerLeave: () => setAtiva(null),
  })

  return (
    <figure className="grafico">
      <figcaption>
        {titulo}
        <span className="fraco">{partes.some((p) => p.filtro === escolhida) ? 'Clique de novo para voltar a ver todos.' : !escolhida && 'Clique em um item para ver só ele.'}</span>
      </figcaption>
      {total === 0 ? <p className="fraco">Sem valor para mostrar.</p> : (
        <div>
          <div className="pizza">
            <svg viewBox="-110 -110 220 220" aria-hidden="true">
              {partes.map((p) => {
                const [x1, y1] = ponto(p.inicio, RAIO)
                const [x2, y2] = ponto(p.fim, RAIO)
                const [x, y] = ponto(p.meio, RAIO + 16)
                return (
                  <g key={p.nome} {...eventos(p.nome)} onClick={p.filtro && (() => aoEscolher(p.filtro))} style={p.filtro && { cursor: 'pointer' }}>
                    {/* Um arco de volta inteira começa e termina no mesmo ponto e não seria desenhado. */}
                    {partes.length === 1 ? <circle r={RAIO} style={{ fill: p.cor }} />
                      : <path d={`M0 0L${x1} ${y1}A${RAIO} ${RAIO} 0 ${p.parte > 0.5 ? 1 : 0} 1 ${x2} ${y2}Z`} style={{ fill: p.cor }} />}
                    {/* Fatia fina não tem espaço para o número, que continua na legenda. */}
                    {p.parte >= 0.06 && <text x={x} y={y}>{porcento(p.parte)}</text>}
                  </g>
                )
              })}
            </svg>
            {destaque && (
              <p className="dica-fatia" aria-hidden="true" style={{ top: `${50 + ponto(destaque.meio, 36)[1] / 2.2}%`, left: `${50 + ponto(destaque.meio, 36)[0] / 2.2}%` }}>
                <strong>{mostrar(destaque.valor)}</strong> {destaque.nome}
              </p>
            )}
          </div>
          <ul>
            {partes.map((p) => (
              <li key={p.nome} {...eventos(p.nome)}>
                <button type="button" disabled={!p.filtro} aria-pressed={p.filtro ? p.filtro === escolhida : undefined} onClick={() => aoEscolher(p.filtro)}>
                  <span className="cor" style={{ background: p.cor }} />
                  <span>{p.nome}<span className="fraco">{mostrar(p.valor)}</span></span>
                  <strong>{porcento(p.parte)}</strong>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </figure>
  )
}
