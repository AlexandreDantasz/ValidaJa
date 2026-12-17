import { criarItem } from '@/test-utils/fabricas';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { hostUri: '192.168.0.10:8081' } },
}));

type RespostaFalsa = { ok: boolean; status: number; json: () => Promise<unknown> };
const resposta = (status: number, corpo: unknown = {}): RespostaFalsa => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => corpo,
});

function carregarApi() {
  let modulo!: typeof import('@/services/api');
  jest.isolateModules(() => {
    modulo = require('@/services/api');
  });
  return modulo;
}

const fetchFalso = jest.fn();
beforeEach(() => {
  globalThis.fetch = fetchFalso as unknown as typeof fetch;
  delete process.env.EXPO_PUBLIC_API_URL;
});

describe('urlPermitida (comunicação segura)', () => {
  const { urlPermitida } = carregarApi();

  test('HTTPS é sempre aceito', () => {
    expect(urlPermitida('https://api.exemplo.com/api', false)).toBe(true);
    expect(urlPermitida('https://api.exemplo.com/api', true)).toBe(true);
  });

  test('HTTP só em desenvolvimento e na rede local', () => {
    for (const local of ['http://localhost:3333', 'http://127.0.0.1', 'http://10.0.2.2:3333', 'http://192.168.1.5', 'http://172.20.0.3']) {
      expect(urlPermitida(local, true)).toBe(true);
      expect(urlPermitida(local, false)).toBe(false);
    }
  });

  test('HTTP para host público, endereços disfarçados e outros protocolos são recusados', () => {
    for (const url of [
      'http://api.exemplo.com',
      'http://10.0.0.1.evil.com',
      'http://192.168.0.1.nip.io',
      'http://172.32.0.1',
      'ftp://192.168.0.1',
      'javascript:alert(1)',
      'não é url',
    ]) {
      expect(urlPermitida(url, true)).toBe(false);
    }
  });
});

describe('descobrirUrlBase', () => {
  test('usa EXPO_PUBLIC_API_URL sem barras no fim', () => {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.exemplo.com/api//';
    expect(carregarApi().URL_API).toBe('https://api.exemplo.com/api');
  });

  test('sem variável, usa o IP do Metro na porta 3333', () => {
    expect(carregarApi().URL_API).toBe('http://192.168.0.10:3333/api');
  });
});

describe('cliente da API', () => {
  const credencial = { id: 'conta-1', token: 'segredo' };

  test('envia o token no cabeçalho Authorization e o corpo em JSON', async () => {
    const { api } = carregarApi();
    fetchFalso.mockResolvedValue(resposta(200, { usuario: {}, totalItens: 1, posicao: 1 }));
    const itens = [criarItem()];
    await api.enviarBackup(credencial, itens);

    const [url, opcoes] = fetchFalso.mock.calls[0];
    expect(url).toBe('http://192.168.0.10:3333/api/usuarios/conta-1/itens');
    expect(opcoes.method).toBe('PUT');
    expect(opcoes.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer segredo' });
    expect(JSON.parse(opcoes.body)).toEqual({ itens });
  });

  test('criar conta não manda token; ranking manda só se houver', async () => {
    const { api } = carregarApi();
    fetchFalso.mockResolvedValue(resposta(201, { id: 'x', token: 't' }));
    await api.criarConta('Ana', 'senha-forte');
    expect(fetchFalso.mock.calls[0][1].headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(fetchFalso.mock.calls[0][1].body)).toEqual({ apelido: 'Ana', senha: 'senha-forte' });

    fetchFalso.mockResolvedValue(resposta(200, { jogadores: [] }));
    await api.ranking(10);
    expect(fetchFalso.mock.calls[1][0]).toMatch(/\/ranking\?limite=10$/);
    expect(fetchFalso.mock.calls[1][1].headers).toEqual({});
    await api.ranking(5, 'tk');
    expect(fetchFalso.mock.calls[2][1].headers).toEqual({ Authorization: 'Bearer tk' });
  });

  test('codifica o id na URL', async () => {
    const { api } = carregarApi();
    fetchFalso.mockResolvedValue(resposta(200, { itens: [] }));
    await api.baixarBackup({ id: '../admin', token: 't' });
    expect(fetchFalso.mock.calls[0][0]).toMatch(/\/usuarios\/\.\.%2Fadmin\/itens$/);
    await api.buscarConta(credencial);
    await api.perfil(credencial);
    await api.saude();
    expect(fetchFalso).toHaveBeenCalledTimes(4);
  });

  test('401 vira mensagem de acesso não reconhecido', async () => {
    const { api, ErroApi } = carregarApi();
    fetchFalso.mockResolvedValue(resposta(401, { erro: 'não autorizado' }));
    const erro = await api.baixarBackup(credencial).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroApi);
    expect(erro.status).toBe(401);
    expect(erro.message).toMatch(/não reconheceu o acesso deste aparelho/);
  });

  test('outros erros usam a mensagem do servidor ou o código', async () => {
    const { api } = carregarApi();
    fetchFalso.mockResolvedValue(resposta(400, { erro: 'corpo inválido' }));
    await expect(api.criarConta('a', 'x')).rejects.toThrow('corpo inválido');
    fetchFalso.mockResolvedValue(resposta(422, { erro: 'dados inválidos', detalhes: ['senha deve ter de 8 a 128 caracteres'] }));
    await expect(api.criarConta('a', 'x')).rejects.toThrow(/Confira os campos/);
    fetchFalso.mockResolvedValue({ ok: false, status: 500, json: async () => Promise.reject(new Error('html')) });
    await expect(api.saude()).rejects.toThrow('Erro 500 no servidor.');
  });

  test('falha de rede vira ErroApi com status 0', async () => {
    const { api } = carregarApi();
    fetchFalso.mockRejectedValue(new TypeError('Network request failed'));
    await expect(api.saude()).rejects.toMatchObject({ status: 0, message: expect.stringMatching(/^Sem conexão com o servidor/) });
  });

  test('bloqueia HTTP para servidor público antes de enviar qualquer dado', async () => {
    process.env.EXPO_PUBLIC_API_URL = 'http://api.exemplo.com/api';
    const { api } = carregarApi();
    await expect(api.enviarBackup(credencial, [])).rejects.toThrow(/Conexão insegura bloqueada/);
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});

describe('conta com senha', () => {
  const credencial = { id: 'conta-1', token: 'segredo' };

  test('entrar envia apelido e senha sem token; 401 vira "apelido ou senha incorretos"', async () => {
    const { api } = carregarApi();
    fetchFalso.mockResolvedValue(resposta(200, { id: 'conta-1', apelido: 'Ana', token: 'novo', temSenha: true }));
    const sessao = await api.entrar('Ana', 'minha-senha');
    expect(sessao.token).toBe('novo');
    const [url, opcoes] = fetchFalso.mock.calls[0];
    expect(url).toMatch(/\/api\/sessoes$/);
    expect(opcoes.method).toBe('POST');
    expect(opcoes.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(opcoes.body)).toEqual({ apelido: 'Ana', senha: 'minha-senha' });

    fetchFalso.mockResolvedValue(resposta(401, { erro: 'apelido ou senha incorretos' }));
    await expect(api.entrar('Ana', 'errada')).rejects.toMatchObject({
      status: 401,
      message: 'Apelido ou senha incorretos. Confira e tente de novo.',
    });
  });

  test('429 pede para aguardar; 409 diz que o apelido está em uso', async () => {
    const { api } = carregarApi();
    fetchFalso.mockResolvedValue(resposta(429, { erro: 'muitas tentativas' }));
    await expect(api.entrar('Ana', 'x')).rejects.toMatchObject({ status: 429, message: expect.stringMatching(/Aguarde/) });

    fetchFalso.mockResolvedValue(resposta(409, { erro: 'apelido já está em uso' }));
    await expect(api.criarConta('Ana', 'senha-forte')).rejects.toMatchObject({
      status: 409,
      message: 'Este apelido já está em uso. Escolha outro.',
    });
    await expect(api.trocarApelido(credencial, 'Ana')).rejects.toMatchObject({ status: 409 });
  });

  test('sair usa DELETE com o token e aceita 204 sem corpo', async () => {
    const { api } = carregarApi();
    fetchFalso.mockResolvedValue({ ok: true, status: 204, json: async () => Promise.reject(new Error('vazio')) });
    await expect(api.sair(credencial)).resolves.toEqual({});
    const [url, opcoes] = fetchFalso.mock.calls[0];
    expect(url).toMatch(/\/api\/sessoes\/atual$/);
    expect(opcoes.method).toBe('DELETE');
    expect(opcoes.headers).toEqual({ Authorization: 'Bearer segredo' });
    expect(opcoes.body).toBeUndefined();
  });

  test('definir senha: com senha atual, 401 = senha atual incorreta; sem ela, 401 = acesso', async () => {
    const { api } = carregarApi();
    fetchFalso.mockResolvedValue(resposta(200, { id: 'conta-1', temSenha: true }));
    await api.definirSenha(credencial, { novaSenha: 'nova-senha-1' });
    const [url, opcoes] = fetchFalso.mock.calls[0];
    expect(url).toMatch(/\/usuarios\/conta-1\/senha$/);
    expect(opcoes.method).toBe('PUT');
    expect(JSON.parse(opcoes.body)).toEqual({ novaSenha: 'nova-senha-1' });

    fetchFalso.mockResolvedValue(resposta(401, {}));
    await expect(api.definirSenha(credencial, { senhaAtual: 'x', novaSenha: 'nova-senha-1' })).rejects.toThrow(
      'A senha atual está incorreta.',
    );
    await expect(api.definirSenha(credencial, { novaSenha: 'nova-senha-1' })).rejects.toThrow(
      /não reconheceu o acesso/,
    );
  });

  test('trocar apelido usa PUT com o token', async () => {
    const { api } = carregarApi();
    fetchFalso.mockResolvedValue(resposta(200, { id: 'conta-1', apelido: 'Bia' }));
    await api.trocarApelido(credencial, 'Bia');
    const [url, opcoes] = fetchFalso.mock.calls[0];
    expect(url).toMatch(/\/usuarios\/conta-1\/apelido$/);
    expect(opcoes.headers.Authorization).toBe('Bearer segredo');
    expect(JSON.parse(opcoes.body)).toEqual({ apelido: 'Bia' });
  });

  test('a senha nunca aparece na mensagem de erro', async () => {
    const { api } = carregarApi();
    fetchFalso.mockResolvedValue(resposta(400, { erro: 'senha inválida' }));
    const erro = await api.criarConta('Ana', 'segredo-123').catch((e) => e);
    expect(String(erro.message)).not.toContain('segredo-123');
    fetchFalso.mockRejectedValue(new TypeError('falha'));
    const semRede = await api.entrar('Ana', 'segredo-123').catch((e) => e);
    expect(String(semRede.message)).not.toContain('segredo-123');
  });
});
