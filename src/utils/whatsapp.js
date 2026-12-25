import api from './api'

// Conexão da conta com o chat da NODON no WhatsApp.
// A pessoa recebe o link /conectar-whatsapp#c=<código> na conversa e confirma logada.
const CODIGO_KEY = 'nodon_whatsapp_codigo'
const VALIDADE_MS = 24 * 60 * 60 * 1000

// Roda antes do analytics: o código sai da URL e não vai para ferramentas externas.
// Fica guardado para sobreviver ao cadastro e ao login com Google.
export const capturarCodigoWhatsApp = () => {
  if (window.location.pathname !== '/conectar-whatsapp') return
  const codigo = new URLSearchParams(window.location.hash.slice(1)).get('c')
  if (!codigo) return
  localStorage.setItem(CODIGO_KEY, JSON.stringify({ codigo, em: Date.now() }))
  window.history.replaceState(null, '', window.location.pathname)
}

export const lerCodigoWhatsApp = () => {
  try {
    const { codigo, em } = JSON.parse(localStorage.getItem(CODIGO_KEY) || '{}')
    if (codigo && Date.now() - em < VALIDADE_MS) return codigo
  } catch {
    /* valor inválido: trata como sem código */
  }
  return null
}

export const limparCodigoWhatsApp = () => localStorage.removeItem(CODIGO_KEY)

const lerConexao = (response) => response.data?.data || response.data || {}

export const buscarConexaoWhatsApp = (config) => api.get('/whatsapp/conexao', config).then(lerConexao)
export const conectarWhatsApp = (codigo) => api.post('/whatsapp/conexao', { codigo }).then(lerConexao)
export const desconectarWhatsApp = () => api.delete('/whatsapp/conexao').then(lerConexao)
export const consultarCodigoWhatsApp = (codigo) =>
  api.post('/whatsapp/conexao/consultar', { codigo }).then((r) => r.data?.data || r.data || {})

export const linkWhatsApp = (numero, texto) =>
  `https://wa.me/${numero}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`
