import type { Timestamp } from 'firebase/firestore';

export type StatusServidor =
  | 'ativo'
  | 'afastado'
  | 'ferias'
  | 'licenca'
  | 'suspenso'
  | 'inativo';

export type StatusCriterio = 'ativo' | 'inativo';
export type ComportamentoCriterio = 'maior_melhor' | 'menor_melhor';
export type ChaveCriterio =
  | 'penalizacao_percentual'
  | 'chefia_equipe';

export type StatusIntersticio =
  | 'criacao'
  | 'inscricoes_abertas'
  | 'inscricoes_encerradas'
  | 'distribuido';

export type OrigemAlocacao =
  | 'automatica'
  | 'aut_adm'
  | 'aut_chefia'
  | 'aut_bonus'
  | 'manual_fracao'
  | 'ajuste_gestor'
  | 'troca';

export type OrigemInscricao = 'regular' | 'pos_encerramento';

export type TipoHistoricoAjuste =
  | 'distribuicao_inicial'
  | 'atribuicao_fracao'
  | 'realocacao'
  | 'retirada'
  | 'troca_postos';

export interface Unidade {
  id: string;
  nome: string;
  sigla: string;
  ativo: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Equipe {
  id: string;
  nome: string;
  chefe: string;
  subchefe: string;
  ativo: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Posto {
  id: string;
  nome: string;
  descricao: string;
  ativo: boolean;
  isRotina?: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CriterioPrioridade {
  id: string;
  nome: string;
  chave: ChaveCriterio;
  peso: number;
  ordem: number;
  status: StatusCriterio;
  comportamento: ComportamentoCriterio;
  descricao: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Servidor {
  id: string;
  matricula: string;
  nome: string;
  qra: string;
  unidadeId: string;
  unidadeSigla: string;
  equipeId: string;
  equipeNome: string;
  penalizacao: number;
  extrasHistoricas: number;
  status: StatusServidor;
  inicioStatus: string;
  prazoStatus: string;
  isAdm?: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ServidorContato {
  id: string;
  servidorId: string;
  email: string;
  telefone: string;
  emailAnteriorVerificado: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MatriculaLookup {
  id: string;
  servidorId: string;
  matricula: string;
  qra: string;
  unidadeId: string;
  unidadeSigla: string;
  equipeId: string;
  equipeNome: string;
  status: StatusServidor;
  emailHash: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface QraLookup {
  id: string;
  servidorId: string;
  matricula: string;
  qra: string;
  unidadeId: string;
  unidadeSigla: string;
  equipeId: string;
  equipeNome: string;
  status: StatusServidor;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PendenciaCadastro {
  id: string;
  intersticioId: string;
  matricula: string;
  nome: string;
  qra: string;
  unidadeId: string;
  unidadeSigla: string;
  equipeId: string;
  equipeNome: string;
  email: string;
  telefone: string;
  pretensaoHoras: number;
  vagasIds: string[];
  status: 'pendente' | 'aprovado' | 'rejeitado';
  uid: string;
  observacaoGestor: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Intersticio {
  id: string;
  descricao: string;
  dataInicio: string;
  dataFim: string;
  aberturaInscricoes: string;
  fechamentoInscricoes: string;
  status: StatusIntersticio;
  destaqueVagasExtras?: number;
  destaqueMaxIndicacoesPorGestor?: number;
  destaqueFormularioAberto?: boolean;
  admRestringirCotaJusta?: boolean;
  admVagasBonus?: number;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type CargoGestorIndicacao =
  | 'Chefe de Equipe'
  | 'Subchefe'
  | 'Direção'
  | 'Encarregado de Setor';

export type StatusIndicacaoDestaque = 'pendente' | 'aprovado' | 'rejeitado';

export interface IndicacaoDestaque {
  id: string;
  intersticioId: string;
  servidorId: string;
  servidorNome: string;
  servidorQra: string;
  servidorMatricula: string;
  equipeNome: string;
  gestorMatricula: string;
  gestorNome: string;
  gestorQra: string;
  gestorCargo: CargoGestorIndicacao;
  gestorSetor: string;
  justificativa: string;
  status: StatusIndicacaoDestaque;
  uid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface IndicacaoDestaqueResumo {
  id: string;
  intersticioId: string;
  gestorMatriculaKey: string;
  indicadosMatriculas: string[];
  indicadosLabels: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Vaga {
  id: string;
  intersticioId: string;
  data: string;
  postoId: string;
  postoNome: string;
  horaInicial: string;
  quantidadeHoras: number;
  quantidadeVagas: number;
  observacoes: string;
  ativa: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Inscricao {
  id: string;
  intersticioId: string;
  vagaId: string;
  servidorId: string;
  servidorNome: string;
  servidorQra: string;
  servidorMatricula: string;
  unidadeSigla: string;
  equipeNome: string;
  postoId: string;
  postoNome: string;
  data: string;
  horaInicial: string;
  quantidadeHoras: number;
  pretensaoHoras: number;
  prioridadePreferencia: number;
  codigoDesempate?: string;
  origemInscricao?: OrigemInscricao;
  uid: string;
  status: 'inscrito' | 'cancelado';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface InscricaoResumo {
  id: string;
  intersticioId: string;
  servidorId: string;
  vagasIds: string[];
  pretensaoHoras: number;
  codigoDesempate?: string;
  origemInscricao?: OrigemInscricao;
  historicoEdicoes?: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Alocacao {
  id: string;
  intersticioId: string;
  vagaId: string;
  slotIndex: number;
  data: string;
  postoId: string;
  postoNome: string;
  horaInicial: string;
  quantidadeHoras: number;
  servidorId: string;
  servidorNome: string;
  servidorQra: string;
  servidorMatricula: string;
  unidadeSigla: string;
  equipeNome: string;
  origem: OrigemAlocacao;
  pontuacaoCalculada: number;
  observacaoAjuste: string;
  publicada: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface HistoricoAjuste {
  id: string;
  intersticioId: string;
  tipo: TipoHistoricoAjuste;
  resumo: string;
  autorEmail: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AdminRecord {
  id: string;
  email: string;
  nome: string;
  role: 'admin';
  autorizacaoId?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type PapelAcesso = 'administrador' | 'operador' | 'consulta';

export type PermissaoSistema =
  | 'painel'
  | 'intersticios'
  | 'distribuicao'
  | 'calendario'
  | 'inscricao'
  | 'cadastros'
  | 'relatorios'
  | 'controle_acesso';

export interface UsuarioAutorizado {
  id: string;
  email: string;
  uid: string;
  servidorId: string;
  servidorQra: string;
  servidorMatricula: string;
  servidorNome: string;
  papel: PapelAcesso;
  permissoes: PermissaoSistema[];
  ativo: boolean;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface LogAtividade {
  id: string;
  acao: string;
  modulo: string;
  entidadeTipo: string;
  entidadeId: string;
  descricao: string;
  responsavelUid: string;
  responsavelEmail: string;
  responsavelServidorId: string;
  responsavelQra: string;
  responsavelMatricula: string;
  responsavelNome: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type AppSection =
  | 'painel'
  | 'intersticios'
  | 'distribuicao'
  | 'calendario'
  | 'inscricao'
  | 'lista_inscritos'
  | 'cadastros'
  | 'relatorios'
  | 'controle_acesso';

export type CadastroTab =
  | 'servidores'
  | 'grupo_adm'
  | 'pendencias'
  | 'destaque'
  | 'unidades'
  | 'equipes'
  | 'postos'
  | 'criterios';
