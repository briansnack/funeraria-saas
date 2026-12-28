import express from 'express';
import helmet from 'helmet';
import { criarCifra } from './cifra.js';
import { criarCarteiro } from './email.js';
import { ErroApi, naoEncontrado, tratarErro } from './erros.js';
import { rotasArquivos } from './rotas/arquivos.js';
import { rotasAtendimentos } from './rotas/atendimentos.js';
import { rotasAuth } from './rotas/auth.js';
import { rotasEquipe } from './rotas/equipe.js';
import { rotasSalas } from './rotas/salas.js';
import { rotasValores } from './rotas/valores.js';
import { exigirLogin } from './sessao.js';

const LIMITES = { loginPorIp: 20, loginPorConta: 10, cadastroPorIp: 5, codigoPorIp: 20, codigoPorConta: 5 };

export function criarApp({ config, pool, limites = LIMITES, enviarCodigo = criarCarteiro(config) }) {
  const app = express();
  // Só confia em X-Forwarded-For com configuração explícita; senão o IP seria escolhido pelo cliente.
  app.set('trust proxy', config.proxiesConfiaveis);
  app.set('etag', false);
  app.use(helmet());

  const api = express.Router();
  api.use((req, res, next) => {
    // Respostas têm dados pessoais: nada fica em cache de navegador ou proxy.
    res.set('Cache-Control', 'no-store');
    // Defesa contra CSRF somada ao SameSite: o navegador sempre envia Origin nestas requisições.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin !== config.origemFront) {
      throw new ErroApi(403, 'origem_invalida', 'Origem não permitida.');
    }
    next();
  });
  api.use(express.json({ limit: '50kb' }));

  api.use('/auth', rotasAuth({ config, pool, limites, enviarCodigo }));
  // Daqui para baixo tudo exige login, inclusive rotas que ainda forem criadas.
  api.use(exigirLogin(pool));
  api.use(rotasSalas({ pool }));
  api.use(rotasEquipe({ pool }));
  api.use(rotasValores({ pool }));
  const cifra = criarCifra(config.chaveCifra);
  api.use('/atendimentos', rotasAtendimentos({ pool, cifra }), rotasArquivos({ pool, cifra }));

  app.use('/api', api);
  app.use(() => { throw naoEncontrado(); });
  app.use(tratarErro);
  return app;
}
