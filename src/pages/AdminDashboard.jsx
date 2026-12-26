import { useCallback, useEffect, useRef, useState } from 'react'
import nodonLogo from '../img/nodon.png'
import './AdminDashboard.css'

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
const CHAVE = 'admin_token'
const ABAS = [['geral', 'Visão geral'], ['clientes', 'Clientes'], ['pagamentos', 'Pagamentos']]
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

const SITUACAO = {
  em_dia: ['Em dia', 'bom'],
  atrasado: ['Renovação atrasada', 'atencao'],
  sem_pagamento: ['Assinou, ainda não pagou', 'atencao'],
  recusado: ['Cartão recusado', 'ruim'],
  encerrado: ['Plano encerrado', 'neutro'],
  equipe: ['Equipe de um cliente', 'neutro'],
  gratis: ['Grátis', 'neutro']
}
const STATUS = {
  paga: ['Paga', 'bom'],
  recusada: ['Não aprovada', 'ruim'],
  processando: ['Em confirmação', 'atencao'],
  estornada: ['Estornada', 'neutro']
}

const dinheiro = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const numero = (n) => Number(n || 0).toLocaleString('pt-BR')
const plural = (n, um, varios) => `${numero(n)} ${n === 1 ? um : varios}`
const data = (d) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '')
const nomeMes = (m) => `${MESES[Number(m.slice(5)) - 1]}/${m.slice(0, 4)}`
const periodo = (ciclo) => (ciclo === 1 ? ' por mês' : ` a cada ${ciclo} meses`)

const Selo = ({ de, valor }) => {
  const [nome, tom] = de[valor] || [valor, 'neutro']
  return <span className={`painel-selo painel-selo--${tom}`}>{nome}</span>
}
const Numero = ({ nome, valor, nota }) => (
  <div>
    <dt>{nome}</dt>
    <dd>{valor}{nota ? <small>{nota}</small> : null}</dd>
  </div>
)

async function pedir(caminho, opcoes) {
  let resposta
  try {
    resposta = await fetch(API + caminho, opcoes)
  } catch {
    throw new Error('Sem conexão com o servidor. Tente de novo.')
  }
  const corpo = await resposta.json().catch(() => ({}))
  if (resposta.ok) return corpo.data ?? corpo
  const erro = new Error(resposta.status >= 500 ? 'O servidor não respondeu. Tente de novo.' : [corpo.message].flat().join(' ') || 'Não deu certo.')
  erro.status = resposta.status
  throw erro
}

function useDados(caminho, sair) {
  const [estado, setEstado] = useState({ dados: null, erro: '', carregando: true })
  const vez = useRef(0)
  const carregar = useCallback(async () => {
    const minha = ++vez.current
    setEstado((e) => ({ ...e, erro: '', carregando: true }))
    try {
      const dados = await pedir(caminho, { headers: { Authorization: `Bearer ${localStorage.getItem(CHAVE)}` } })
      if (minha === vez.current) setEstado({ dados, erro: '', carregando: false })
    } catch (e) {
      if (minha !== vez.current) return
      if (e.status === 401) return sair()
      setEstado((a) => ({ ...a, erro: e.message, carregando: false }))
    }
  }, [caminho, sair])
  useEffect(() => {
    carregar()
    return () => { vez.current++ }
  }, [carregar])
  return { ...estado, carregar }
}

const Aviso = ({ erro, carregar }) => (erro ? (
  <p className="painel-erro" role="alert">{erro} <button type="button" className="painel-link" onClick={carregar}>Tentar de novo</button></p>
) : null)

function Entrada({ aoEntrar }) {
  const [f, setF] = useState({ usuario: '', password: '' })
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  const campo = (nome) => ({ value: f[nome], onChange: (e) => setF({ ...f, [nome]: e.target.value }), required: true })
  const entrar = async (e) => {
    e.preventDefault()
    setEnviando(true)
    setErro('')
    try {
      const r = await pedir('/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) })
      localStorage.setItem(CHAVE, r.access_token)
      aoEntrar()
    } catch (falha) {
      setErro(falha.message)
      setEnviando(false)
    }
  }
  return (
    <main className="painel-entrada">
      <form onSubmit={entrar}>
        <img src={nodonLogo} alt="NODON" />
        <h1>Administração</h1>
        <label>Usuário<input autoComplete="username" autoCapitalize="none" spellCheck="false" {...campo('usuario')} /></label>
        <label>Senha<input type="password" autoComplete="current-password" {...campo('password')} /></label>
        {erro ? <p className="painel-erro" role="alert">{erro}</p> : null}
        <button type="submit" className="painel-botao" disabled={enviando}>{enviando ? 'Entrando...' : 'Entrar'}</button>
      </form>
    </main>
  )
}

function VisaoGeral({ sair, abrir }) {
  const { dados: d, erro, carregando, carregar } = useDados('/admin/resumo', sair)
  if (!d) return erro ? <Aviso erro={erro} carregar={carregar} /> : <p className="painel-suave">Carregando os números...</p>
  const { clientes: c, dinheiro: din, chat } = d
  const maior = Math.max(1, ...d.meses.map((m) => m.recebido))
  const conversao = c.contas ? Math.round((c.jaPagaram / c.contas) * 100) : 0
  return (
    <>
      <Aviso erro={erro} carregar={carregar} />
      <dl className="painel-numeros painel-numeros--destaque">
        <Numero nome="Clientes pagantes" valor={numero(c.pagantes)} nota={c.atrasados ? plural(c.atrasados, 'com renovação atrasada', 'com renovação atrasada') : c.pagantes ? 'Todos em dia' : 'Ninguém assinando ainda'} />
        <Numero nome="Contas criadas" valor={numero(c.contas)} nota={`${numero(c.novasHoje)} hoje, ${numero(c.novas7)} em 7 dias, ${numero(c.novas30)} em 30`} />
        <Numero nome="Recebido neste mês" valor={dinheiro(din.esteMes)} nota={`${dinheiro(din.total)} desde o início`} />
        <Numero nome="Receita por mês" valor={dinheiro(c.receitaMensal)} nota="Trimestral dividido por 3" />
      </dl>
      <dl className="painel-numeros">
        <Numero nome="Viraram clientes" valor={`${conversao}%`} nota={`${numero(c.jaPagaram)} de ${plural(c.contas, 'conta já pagou', 'contas já pagaram')}`} />
        <Numero nome="Contas grátis" valor={numero(c.gratis)} nota="Sem plano ativo" />
        <Numero nome="Cartão recusado" valor={numero(c.recusados)} nota="Perderam o plano na cobrança" />
        <Numero nome="Assinou, não pagou" valor={numero(c.semPagamento)} nota="Plano ativo sem pagamento" />
        <Numero nome="Planos encerrados" valor={numero(c.encerrados)} />
        <Numero nome="A receber em 30 dias" valor={dinheiro(c.previsto30)} nota="Se todas as cobranças passarem" />
      </dl>

      <section className="painel-cartao">
        <h2>Uso do chat <small>nos últimos 30 dias</small></h2>
        <dl className="painel-numeros painel-numeros--dentro">
          <Numero nome="Contas que usaram" valor={numero(chat.usaram30)} nota={`${numero(chat.usaram7)} nos últimos 7 dias`} />
          <Numero nome="Respostas da IA" valor={numero(chat.respostas)} nota="Para quem tem conta" />
          <Numero nome="Perguntas de visitantes" valor={numero(chat.visitantesHoje)} nota="Hoje, sem cadastro" />
        </dl>
      </section>

      <section className="painel-cartao">
        <h2>Mês a mês</h2>
        <div className="painel-rolagem"><table>
          <thead><tr><th>Mês</th><th>Contas novas</th><th>Recebido</th><th>Primeiras compras</th><th>Renovações</th><th>Não aprovadas</th></tr></thead>
          <tbody>{d.meses.map((m) => (
            <tr key={m.mes}>
              <td>{nomeMes(m.mes)}</td>
              <td>{numero(m.contas)}</td>
              <td className="painel-barra">{dinheiro(m.recebido)}<span aria-hidden="true"><i style={{ width: `${(m.recebido / maior) * 100}%` }} /></span></td>
              <td>{numero(m.novas)}</td><td>{numero(m.renovacoes)}</td><td>{numero(m.recusadas)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>

      <div className="painel-dupla">
        <section className="painel-cartao">
          <h2>Próximas cobranças</h2>
          {d.proximas.length ? (
            <div className="painel-rolagem"><table><tbody>{d.proximas.map((p) => (
              <tr key={p.email}>
                <td>{data(p.vencimento)}</td>
                <td><button type="button" className="painel-link" onClick={() => abrir('clientes', p.email)}>{p.nome}</button><br /><span className="painel-suave">{p.plano}</span></td>
                <td>{dinheiro(p.valor)}</td>
              </tr>
            ))}</tbody></table></div>
          ) : <p className="painel-suave">Ninguém para renovar ainda.</p>}
        </section>
        <section className="painel-cartao">
          <h2>Por plano</h2>
          {d.planos.length ? (
            <div className="painel-rolagem"><table>
              <thead><tr><th>Plano</th><th>Pagantes</th><th>Receita por mês</th></tr></thead>
              <tbody>{d.planos.map((p) => <tr key={p.nome}><td>{p.nome}</td><td>{numero(p.pagantes)}</td><td>{dinheiro(p.receitaMensal)}</td></tr>)}</tbody>
            </table></div>
          ) : <p className="painel-suave">Nenhum plano pago ainda.</p>}
        </section>
      </div>
      <button type="button" className="painel-botao painel-botao--claro" onClick={carregar} disabled={carregando}>{carregando ? 'Atualizando...' : 'Atualizar números'}</button>
    </>
  )
}

/** Campo de busca e filtro, iguais nas duas listas. A busca espera a pessoa parar de digitar. */
function useFiltros(rota, buscaInicial, sair) {
  const [digitado, setDigitado] = useState(buscaInicial)
  const [busca, setBusca] = useState(buscaInicial)
  const [situacao, setSituacao] = useState('')
  useEffect(() => {
    const espera = setTimeout(() => setBusca(digitado.trim()), 350)
    return () => clearTimeout(espera)
  }, [digitado])
  const resposta = useDados(`${rota}?${new URLSearchParams({ busca, situacao })}`, sair)
  return { ...resposta, digitado, setDigitado, situacao, setSituacao }
}

const Filtros = ({ lista, dica, opcoes }) => (
  <div className="painel-filtros">
    <input type="search" value={lista.digitado} onChange={(e) => lista.setDigitado(e.target.value)} placeholder={dica} aria-label={dica} />
    <select value={lista.situacao} onChange={(e) => lista.setSituacao(e.target.value)} aria-label="Situação">
      {opcoes.map(([v, nome]) => <option key={v} value={v}>{nome}</option>)}
    </select>
  </div>
)

function Clientes({ buscaInicial, sair, abrir }) {
  const lista = useFiltros('/admin/contas', buscaInicial, sair)
  const { dados } = lista
  return (
    <section className="painel-cartao">
      <h2>Clientes</h2>
      <Filtros lista={lista} dica="Buscar por nome, e-mail ou celular" opcoes={[['', 'Todos'], ['pagantes', 'Pagantes'], ...Object.entries(SITUACAO).map(([v, [nome]]) => [v, nome])]} />
      <Aviso erro={lista.erro} carregar={lista.carregar} />
      {dados ? <p className="painel-suave">{plural(dados.quantidade, 'conta', 'contas')}.{dados.quantidade > dados.lista.length ? ` Mostrando as ${dados.lista.length} mais recentes.` : ''}</p> : <p className="painel-suave">{lista.carregando ? 'Carregando...' : ''}</p>}
      {dados?.lista.length ? (
        <div className="painel-rolagem"><table>
          <thead><tr><th>Cliente</th><th>Situação</th><th>Pagamentos</th><th>Último uso</th></tr></thead>
          <tbody>{dados.lista.map((u) => (
            <tr key={u.id}>
              <td><strong>{u.nome}</strong><br />{u.email}{u.telefone ? <><br />{u.telefone}</> : null}<br /><span className="painel-suave">Desde {data(u.criadoEm)}</span></td>
              <td>
                <Selo de={SITUACAO} valor={u.situacao} />
                {u.plano ? <><br /><span className="painel-suave">{u.plano}, {dinheiro(u.valor)}{periodo(u.ciclo)}{u.vencimento && u.situacao !== 'encerrado' ? <><br />{u.situacao === 'em_dia' ? 'Próxima cobrança' : 'Vencimento'} em {data(u.vencimento)}</> : null}</span></> : null}
              </td>
              <td>{u.ultimoPagamento ? <><button type="button" className="painel-link" onClick={() => abrir('pagamentos', u.email)}>{dinheiro(u.totalPago)}</button><br /><span className="painel-suave">Último em {data(u.ultimoPagamento)}</span></> : <span className="painel-suave">Nunca pagou</span>}</td>
              <td>{u.ultimoUso ? data(u.ultimoUso) : <span className="painel-suave">Nunca usou</span>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : null}
    </section>
  )
}

function Pagamentos({ buscaInicial, sair }) {
  const lista = useFiltros('/admin/pagamentos', buscaInicial, sair)
  const { dados } = lista
  return (
    <section className="painel-cartao">
      <h2>Pagamentos</h2>
      <Filtros lista={lista} dica="Buscar por nome ou e-mail" opcoes={[['', 'Todos'], ...Object.entries(STATUS).map(([v, [nome]]) => [v, nome])]} />
      <Aviso erro={lista.erro} carregar={lista.carregar} />
      {dados ? <p className="painel-suave">{plural(dados.quantidade, 'pagamento', 'pagamentos')}, {dinheiro(dados.recebido)} recebidos.{dados.quantidade > dados.lista.length ? ` Mostrando os ${dados.lista.length} mais recentes.` : ''}</p> : <p className="painel-suave">{lista.carregando ? 'Carregando...' : ''}</p>}
      {dados?.lista.length ? (
        <div className="painel-rolagem"><table>
          <thead><tr><th>Data</th><th>Cliente</th><th>Plano</th><th>Valor</th><th>Situação</th></tr></thead>
          <tbody>{dados.lista.map((p) => (
            <tr key={p.id}>
              <td>{data(p.data)}</td>
              <td><strong>{p.nome}</strong><br />{p.email}</td>
              <td>{p.plano || 'Sem plano'}<br /><span className="painel-suave">{p.renovacao ? 'Renovação' : 'Primeira compra'}</span></td>
              <td>{dinheiro(p.valor)}</td>
              <td><Selo de={STATUS} valor={p.situacao} />{p.pedido ? <><br /><span className="painel-suave painel-pedido">{p.pedido}</span></> : null}</td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : null}
    </section>
  )
}

export default function AdminDashboard() {
  const [dentro, setDentro] = useState(() => Boolean(localStorage.getItem(CHAVE)))
  const [{ aba, busca }, setTela] = useState({ aba: 'geral', busca: '' })
  const sair = useCallback(() => {
    localStorage.removeItem(CHAVE)
    setDentro(false)
  }, [])
  const abrir = (id, email = '') => {
    setTela({ aba: id, busca: email })
    window.scrollTo(0, 0)
  }
  useEffect(() => { document.title = 'Administração | NODON' }, [])
  if (!dentro) return <div className="painel"><Entrada aoEntrar={() => setDentro(true)} /></div>
  return (
    <div className="painel">
      <header className="painel-topo">
        <img src={nodonLogo} alt="NODON" />
        <h1>Administração</h1>
        <button type="button" className="painel-link" onClick={sair}>Sair</button>
      </header>
      <nav className="painel-abas" aria-label="Seções">{ABAS.map(([id, nome]) => (
        <button key={id} type="button" className={aba === id ? 'ativa' : ''} aria-current={aba === id ? 'page' : undefined} onClick={() => abrir(id)}>{nome}</button>
      ))}</nav>
      <main className="painel-corpo">
        {aba === 'geral' ? <VisaoGeral sair={sair} abrir={abrir} /> : null}
        {aba === 'clientes' ? <Clientes buscaInicial={busca} sair={sair} abrir={abrir} /> : null}
        {aba === 'pagamentos' ? <Pagamentos buscaInicial={busca} sair={sair} /> : null}
      </main>
    </div>
  )
}
