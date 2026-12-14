import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faGoogle } from '@fortawesome/free-brands-svg-icons'
import { useAuth } from '../../context/useAuth'
import api from '../../utils/api'
import { markFreeFunnel, writeFreeUses } from './guestHomeChatConfig'

const formatPhone = (value) => {
  let numbers = value.replace(/\D/g, '')
  if (numbers.startsWith('55')) numbers = numbers.substring(2)
  numbers = numbers.substring(0, 11)
  if (numbers.length <= 10) {
    return numbers.replace(/(\d{2})(\d{4})(\d{0,4})/, (_, ddd, p1, p2) => {
      if (p2) return `(${ddd}) ${p1}-${p2}`
      if (p1) return `(${ddd}) ${p1}`
      if (ddd) return `(${ddd})`
      return numbers
    })
  }
  return numbers.replace(/(\d{2})(\d{5})(\d{0,4})/, (_, ddd, p1, p2) => {
    if (p2) return `(${ddd}) ${p1}-${p2}`
    if (p1) return `(${ddd}) ${p1}`
    if (ddd) return `(${ddd})`
    return numbers
  })
}

export default function ChatInlineRegister({ onSuccess, onGoogle, prefill }) {
  const { login } = useAuth()
  const [form, setForm] = useState({
    nome: '',
    email: '',
    telefone: '',
    password: '',
    confirmPassword: ''
  })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)

  useEffect(() => {
    if (!prefill) return
    setForm((prev) => ({
      ...prev,
      nome: prefill.nome || prev.nome,
      email: prefill.email || prev.email
    }))
  }, [prefill])

  const handleGoogle = () => {
    if (loading || googleLoading) return
    setGoogleLoading(true)
    onGoogle?.()
  }

  const onChange = (event) => {
    const { name, value } = event.target
    setForm((prev) => ({
      ...prev,
      [name]: name === 'telefone' ? formatPhone(value) : value
    }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')

    if (!form.nome.trim() || !form.email.trim() || !form.password) {
      setError('Preencha nome, e-mail e senha.')
      return
    }
    if (form.password.length < 6) {
      setError('A senha deve ter no mínimo 6 caracteres.')
      return
    }
    if (form.password !== form.confirmPassword) {
      setError('As senhas não coincidem.')
      return
    }

    setLoading(true)
    try {
      const phoneDigits = form.telefone.replace(/\D/g, '')
      const payload = {
        nome: form.nome.trim(),
        name: form.nome.trim(),
        email: form.email.trim(),
        password: form.password,
        tipo: 'master',
        telefone: phoneDigits ? (phoneDigits.startsWith('55') ? phoneDigits : `55${phoneDigits}`) : undefined
      }

      try {
        await api.post('/auth/register-master', payload)
      } catch (registerError) {
        const status = registerError.response?.status
        const message = registerError.response?.data?.message || registerError.response?.data?.data?.message
        if (!registerError.response) {
          setError('Não foi possível conectar ao servidor. Tente novamente em instantes.')
          return
        }
        if (status !== 409) {
          setError(message || 'Não foi possível criar a conta.')
          return
        }
      }

      const loginAttempt = await login(payload.email, payload.password)
      if (!loginAttempt.success) {
        setError(loginAttempt.message || 'Conta criada. Entre com seu e-mail e senha para continuar.')
        return
      }

      markFreeFunnel()
      writeFreeUses(0)
      onSuccess?.(loginAttempt.user)
    } catch (err) {
      setError(err.message || 'Erro ao criar a conta. Tente novamente.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <form className="guest-home-chat__panel" onSubmit={handleSubmit}>
      <div className="guest-home-chat__panel-head">
        <span className="guest-home-chat__pill">Plano inicial grátis</span>
        <h3>Crie sua conta e continue conversando</h3>
        <p>Sem cartão. Você ganha 5 interações no chat da NODON.</p>
      </div>

      {onGoogle && !prefill ? (
        <>
          <button
            type="button"
            className="guest-home-chat__google"
            onClick={handleGoogle}
            disabled={loading || googleLoading}
          >
            <FontAwesomeIcon icon={faGoogle} />
            {googleLoading ? 'Abrindo o Google...' : 'Continuar com Google'}
          </button>
          <div className="guest-home-chat__divider">
            <span>ou cadastre com e-mail</span>
          </div>
        </>
      ) : null}

      <div className="guest-home-chat__fields">
        <label>
          <span>Nome</span>
          <input name="nome" value={form.nome} onChange={onChange} autoComplete="name" required />
        </label>
        <label>
          <span>E-mail</span>
          <input type="email" name="email" value={form.email} onChange={onChange} autoComplete="email" required />
        </label>
        <label>
          <span>Telefone</span>
          <input name="telefone" value={form.telefone} onChange={onChange} placeholder="(11) 98765-4321" />
        </label>
        <label>
          <span>Senha</span>
          <input type="password" name="password" value={form.password} onChange={onChange} minLength={6} required />
        </label>
        <label>
          <span>Confirmar senha</span>
          <input type="password" name="confirmPassword" value={form.confirmPassword} onChange={onChange} required />
        </label>
      </div>

      {error ? <p className="guest-home-chat__error">{error}</p> : null}

      <button type="submit" className="guest-home-chat__submit" disabled={loading}>
        {loading ? 'Criando conta...' : 'Entrar de graça'}
      </button>

      <p className="guest-home-chat__login-hint">
        Já tem conta? <Link to="/login">Entrar</Link>
      </p>
    </form>
  )
}
