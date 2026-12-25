import { useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import { Link } from 'react-router-dom'
import api from '../../utils/api'
import { mapPlanosCheckout } from '../../utils/checkoutPlans'
import { getCicloFromPlano } from '../../utils/planoCiclo'
import { trackConversion, trackEvent, trackPlanSelection } from '../../utils/gtag'
import { aceitaCupom, CUPOM_PADRAO } from '../../utils/cupomPadrao'
import { useAuth } from '../../context/useAuth'
import { clearFreeFunnel } from './guestHomeChatConfig'

const PAGARME_PUBLIC_KEY = import.meta.env.VITE_PAGARME_PUBLIC_KEY || ''

const ESTADOS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'
]

const formatMoney = (valor) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(valor) || 0)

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

const formatCpf = (value) => {
  const numbers = value.replace(/\D/g, '').slice(0, 11)
  return numbers.replace(/(\d{3})(\d{3})(\d{3})(\d{0,2})/, (_, p1, p2, p3, p4) => {
    if (p4) return `${p1}.${p2}.${p3}-${p4}`
    if (p3) return `${p1}.${p2}.${p3}`
    if (p2) return `${p1}.${p2}`
    return p1
  })
}

const formatCardNumber = (value) => value.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 ')
const formatExpiry = (value) => value.replace(/\D/g, '').slice(0, 4).replace(/(\d{2})(?=\d)/g, '$1/')

async function tokenizeCardPagarMe({ number, holder_name, holder_document, exp_month, exp_year, cvv, billing_address }) {
  if (!PAGARME_PUBLIC_KEY) {
    throw new Error('Chave pública da Pagar.me não configurada.')
  }
  const url = `https://api.pagar.me/core/v5/tokens?appId=${encodeURIComponent(PAGARME_PUBLIC_KEY)}`
  const body = {
    card: {
      number: number.replace(/\D/g, ''),
      holder_name,
      holder_document: (holder_document || '').replace(/\D/g, ''),
      exp_month: String(exp_month || '01').padStart(2, '0'),
      exp_year: String(exp_year || '00').length === 2 ? String(exp_year) : String(exp_year || '').slice(-2),
      cvv: String(cvv || '')
    },
    type: 'card',
    billing_address
  }
  const response = await axios.post(url, body, {
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' }
  })
  const token = response.data?.id
  if (!token) throw new Error(response.data?.message || 'Token do cartão não retornado.')
  return {
    token,
    lastFourDigits: response.data?.card?.last_four_digits != null ? String(response.data.card.last_four_digits) : null,
    brand: response.data?.card?.brand || null
  }
}

const emptyForm = (user, inicial) => ({
  nome: user?.nome || user?.name || inicial?.nome || '',
  email: user?.email || inicial?.email || '',
  telefone: user?.telefone || user?.phone || formatPhone(inicial?.telefone || ''),
  cpf: '',
  password: '',
  cep: '',
  rua: '',
  numero: '',
  complemento: '',
  bairro: '',
  cidade: '',
  estado: '',
  numeroCartao: '',
  nomeCartao: '',
  validade: '',
  cvv: ''
})

const STEPS = [
  { id: 'plan', label: 'Plano' },
  { id: 'you', label: 'Seus dados' },
  { id: 'address', label: 'Endereço' },
  { id: 'payment', label: 'Pagamento' }
]

const applyDiscount = (value, discount) =>
  discount > 0 ? Math.max(0, value - (value * discount) / 100) : value

/**
 * Única forma de assinar: dentro do chat (home e plataforma) e no Perfil.
 * `inicial`: plano, cupom e dados que vieram de uma página de venda.
 */
export default function ChatInlineCheckout({ onSuccess, context = 'chat', inicial = null, onConversar }) {
  const { user, login } = useAuth()
  const [plans, setPlans] = useState([])
  const [loadingPlans, setLoadingPlans] = useState(true)
  const [selectedPlan, setSelectedPlan] = useState(null)
  const [form, setForm] = useState(() => emptyForm(user, inicial))
  const [couponOpen, setCouponOpen] = useState(false)
  const [couponCode, setCouponCode] = useState('')
  const [appliedCoupon, setAppliedCoupon] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState('')
  // intro → plan → you → address → payment
  const [step, setStep] = useState(inicial ? 'plan' : 'intro')
  const [cepLoading, setCepLoading] = useState(false)
  const [addressFound, setAddressFound] = useState(false)
  const firstFieldRef = useRef(null)
  const numeroRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const response = await api.get('/planos')
        const lista = response.data?.data || response.data || []
        const mapped = mapPlanosCheckout(Array.isArray(lista) ? lista : [], { origemSaude: true })
        if (!cancelled) {
          setPlans(mapped)
          const escolhido = inicial && mapped.find((p) => p.id === inicial.planoId || p.id === inicial.plano || p.name === inicial.plano)
          setSelectedPlan(escolhido || mapped.find((p) => p.featured) || mapped[0] || null)
        }
      } catch {
        if (!cancelled) setPlans([])
      } finally {
        if (!cancelled) setLoadingPlans(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const apply = async () => {
      // Cupom do link (parceiros) primeiro; se não valer, o padrão
      for (const nome of [inicial?.cupom, CUPOM_PADRAO].filter(Boolean)) {
        try {
          const response = await api.get(`/cupons/name/${encodeURIComponent(nome)}`)
          const cupom = response.data?.data || response.data
          if (cancelled) return
          if (cupom?.active) {
            setAppliedCoupon(cupom)
            return
          }
        } catch {
          /* cupom opcional */
        }
      }
    }
    apply()
    return () => {
      cancelled = true
    }
  }, [])

  // Ao trocar de etapa, foca o primeiro campo para a pessoa seguir digitando
  useEffect(() => {
    setError('')
    const t = setTimeout(() => firstFieldRef.current?.focus({ preventScroll: true }), 60)
    return () => clearTimeout(t)
  }, [step])

  const discount = parseFloat(appliedCoupon?.discountValue) || 0
  const descontoDo = (plan) => (aceitaCupom(plan) ? discount : 0)
  const price = useMemo(
    () => applyDiscount(parseFloat(selectedPlan?.price) || 0, descontoDo(selectedPlan)),
    [selectedPlan, discount]
  )
  const cicloInfo = selectedPlan ? getCicloFromPlano(selectedPlan) : { periodoCurto: '/mês' }
  const stepIndex = STEPS.findIndex((s) => s.id === step)
  const firstName = (user?.nome || user?.name || '').split(' ')[0]

  const onChange = (event) => {
    const { name, value } = event.target
    setForm((prev) => {
      if (name === 'telefone') return { ...prev, telefone: formatPhone(value) }
      if (name === 'cpf') return { ...prev, cpf: formatCpf(value) }
      if (name === 'numeroCartao') return { ...prev, numeroCartao: formatCardNumber(value) }
      if (name === 'validade') return { ...prev, validade: formatExpiry(value) }
      if (name === 'cep') return { ...prev, cep: value.replace(/\D/g, '').slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2') }
      return { ...prev, [name]: value }
    })
  }

  const lookupCep = async (raw) => {
    const cep = (raw ?? form.cep).replace(/\D/g, '')
    if (cep.length !== 8) return
    setCepLoading(true)
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`)
      const data = await res.json()
      if (data.erro) {
        setAddressFound(true)
        return
      }
      setForm((prev) => ({
        ...prev,
        rua: data.logradouro || prev.rua,
        bairro: data.bairro || prev.bairro,
        cidade: data.localidade || prev.cidade,
        estado: data.uf || prev.estado
      }))
      setAddressFound(true)
    } catch {
      setAddressFound(true)
    } finally {
      setCepLoading(false)
    }
  }

  // Endereço apareceu: leva o cursor para o número, que o CEP não traz
  useEffect(() => {
    if (step !== 'address' || !addressFound || cepLoading) return
    const t = setTimeout(() => {
      const target = form.rua ? numeroRef.current : null
      target?.focus({ preventScroll: true })
    }, 60)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addressFound, cepLoading, step])

  const onCepChange = (event) => {
    onChange(event)
    const digits = event.target.value.replace(/\D/g, '')
    if (digits.length === 8) lookupCep(digits)
  }

  const applyCoupon = async () => {
    setError('')
    if (!couponCode.trim()) return
    try {
      const response = await api.get(`/cupons/name/${couponCode.trim().toUpperCase()}`)
      const cupom = response.data?.data || response.data
      if (!cupom?.active) {
        setError('Esse cupom não está ativo.')
        return
      }
      setAppliedCoupon(cupom)
      setCouponOpen(false)
    } catch {
      setError('Não encontramos esse cupom.')
    }
  }

  const validateStep = (id) => {
    if (id === 'plan' && !selectedPlan) return 'Escolha um plano para continuar.'
    if (id === 'you') {
      if (!form.nome.trim() || !form.email.trim()) return 'Confira seu nome e e-mail.'
      if (form.telefone.replace(/\D/g, '').length < 10) return 'Informe um telefone com DDD.'
      if (form.cpf.replace(/\D/g, '').length !== 11) return 'Informe um CPF válido.'
      if (!user && form.password.length < 6) return 'Crie uma senha com pelo menos 6 caracteres.'
    }
    if (id === 'address') {
      if (form.cep.replace(/\D/g, '').length !== 8) return 'Informe seu CEP.'
      if (!form.rua || !form.numero || !form.bairro || !form.cidade || !form.estado) {
        return 'Complete o endereço (rua, número, bairro, cidade e UF).'
      }
    }
    if (id === 'payment') {
      if (form.numeroCartao.replace(/\D/g, '').length < 13) return 'Confira o número do cartão.'
      if (!form.nomeCartao.trim()) return 'Informe o nome impresso no cartão.'
      if (form.validade.length !== 5) return 'Informe a validade no formato MM/AA.'
      if (form.cvv.length < 3) return 'Informe o código de segurança (CVV).'
    }
    return ''
  }

  const goNext = (event) => {
    event?.preventDefault()
    // Endereço em dois tempos: primeiro só o CEP, depois o resto já preenchido
    if (step === 'address' && !addressFound) {
      if (form.cep.replace(/\D/g, '').length !== 8) {
        setError('Informe seu CEP.')
        return
      }
      setError('')
      lookupCep()
      return
    }
    const message = validateStep(step)
    if (message) {
      setError(message)
      return
    }
    const next = STEPS[stepIndex + 1]
    if (next) setStep(next.id)
  }

  const goBack = () => {
    const prev = STEPS[stepIndex - 1]
    setStep(prev ? prev.id : 'intro')
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    for (const s of STEPS) {
      const message = validateStep(s.id)
      if (message) {
        setStep(s.id)
        setTimeout(() => setError(message), 0)
        return
      }
    }

    setLoading(true)
    setStatus('Preparando sua assinatura...')
    try {
      if (!user) setStatus('Criando sua conta...')
      const cobranca = {
        cpf: form.cpf.replace(/\D/g, ''),
        phone: (() => {
          let phone = form.telefone.replace(/\D/g, '')
          if (!phone.startsWith('55')) phone = `55${phone}`
          return phone
        })(),
        postalCode: form.cep.replace(/\D/g, ''),
        address: form.rua,
        addressNumber: form.numero,
        complement: form.complemento || '',
        province: form.bairro,
        city: form.cidade,
        state: form.estado
      }
      // Com conta, o servidor usa a da sessão. Sem conta, a compra cria uma.
      const cadastro = user
        ? await api.post('/assinaturas/meu-cadastro', cobranca)
        : await api.post('/assinaturas/customer', {
          name: form.nome.trim(),
          email: form.email.trim(),
          password: form.password,
          ...cobranca
        })
      const userId = cadastro.data?.data?.userId || cadastro.data?.data?.data?.userId || cadastro.data?.userId

      if (!userId) throw new Error('Não foi possível identificar o usuário para o pagamento.')

      setStatus('Confirmando o pagamento...')
      const [expiryMonth, expiryYear] = (form.validade || '/').split('/')
      const billing_address = {
        country: 'BR',
        state: form.estado.trim().toUpperCase().slice(0, 2),
        city: form.cidade.trim(),
        zip_code: form.cep.replace(/\D/g, ''),
        line_1: [form.rua.trim(), form.numero.trim()].filter(Boolean).join(', '),
        ...(form.complemento?.trim() && { line_2: form.complemento.trim() })
      }

      const { token, lastFourDigits, brand } = await tokenizeCardPagarMe({
        number: form.numeroCartao,
        holder_name: form.nomeCartao,
        holder_document: form.cpf,
        exp_month: expiryMonth || '01',
        exp_year: expiryYear,
        cvv: form.cvv,
        billing_address
      })

      const response = await api.post('/assinaturas/checkout', {
        userId,
        planoId: selectedPlan.id,
        billingType: 'CREDIT_CARD',
        creditCardToken: token,
        ...(lastFourDigits && { creditCardNumber: lastFourDigits }),
        ...(brand && { creditCardBrand: brand }),
        ...(appliedCoupon && aceitaCupom(selectedPlan) ? { couponName: appliedCoupon.name } : {})
      })

      const outerData = response.data?.data
      const innerData = outerData?.data
      const responseData = innerData || outerData || response.data
      const assinatura = responseData?.assinatura || innerData?.assinatura
      const pagamento = responseData?.pagamento || innerData?.pagamento
      const paymentStatus = pagamento?.status || (assinatura?.status === 'ACTIVE' ? 'CONFIRMED' : null)

      if (!(assinatura?.status === 'ACTIVE' || paymentStatus === 'CONFIRMED' || response.status === 201)) {
        throw new Error(response.data?.message || 'Pagamento ainda não confirmado. Tente novamente.')
      }

      trackConversion('purchase', price, 'BRL')
      trackEvent('purchase', {
        transaction_id: assinatura?.id,
        value: price,
        currency: 'BRL',
        items: [{ item_name: selectedPlan.name, item_id: selectedPlan.id, price: selectedPlan.price, quantity: 1 }]
      })

      const entrou = user ? true : (await login(form.email.trim(), form.password)).success
      clearFreeFunnel()
      onSuccess?.(selectedPlan, { precisaEntrar: !entrou })
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Não deu certo desta vez. Confira os dados e tente de novo.')
    } finally {
      setLoading(false)
      setStatus('')
    }
  }

  const priceLine = (plan) => (
    <>
      {plan.oldPrice || descontoDo(plan) > 0 ? (
        <s className="gc-co__old">{formatMoney(plan.oldPrice || plan.price)}</s>
      ) : null}
      <strong>{formatMoney(applyDiscount(plan.price, descontoDo(plan)))}</strong>
      <small>{getCicloFromPlano(plan).periodoCurto}</small>
    </>
  )

  // ── Etapa 0: aviso suave + plano recomendado ──────────────────────────────
  if (step === 'intro') {
    return (
      <div className="guest-home-chat__panel gc-co gc-co--intro">
        {context === 'perfil' ? (
          <>
            <span className="guest-home-chat__pill">Plano grátis</span>
            <h3>{firstName ? `${firstName}, libere a NODON completa` : 'Libere a NODON completa'}</h3>
            <p className="gc-co__lead">
              Você está no plano grátis, com um limite de perguntas por dia. Escolha um plano para
              estudar sem limite. Leva uns 2 minutos.
            </p>
          </>
        ) : (
          <>
            <span className="guest-home-chat__pill">Planos da NODON</span>
            <h3>{firstName ? `${firstName}, que bom que você gostou!` : 'Que bom que você gostou!'}</h3>
            <p className="gc-co__lead">
              Para continuar estudando com a NODON sem limite,
              é só escolher um plano. Leva uns 2 minutos.
            </p>
          </>
        )}

        {loadingPlans ? (
          <p className="guest-home-chat__muted">Buscando o melhor plano para você...</p>
        ) : selectedPlan ? (
          <div className="gc-co__highlight">
            <div className="gc-co__highlight-top">
              <div>
                <span className="gc-co__eyebrow">{selectedPlan.badge || 'Recomendado'}</span>
                <h4>{selectedPlan.name}</h4>
              </div>
              <div className="gc-co__price">{priceLine(selectedPlan)}</div>
            </div>
            <ul className="gc-co__features">
              {selectedPlan.features.slice(0, 3).map((feature) => (
                <li key={feature}>{feature}</li>
              ))}
            </ul>
            {appliedCoupon && descontoDo(selectedPlan) > 0 ? (
              <p className="gc-co__note">Desconto de {discount}% já aplicado (cupom {appliedCoupon.name}).</p>
            ) : null}
          </div>
        ) : null}

        <button type="button" className="guest-home-chat__submit" onClick={() => setStep('plan')} disabled={loadingPlans}>
          Quero continuar
        </button>
        <p className="gc-co__fine">Sem fidelidade. Cancele quando quiser.</p>
      </div>
    )
  }

  const isLast = step === 'payment'

  return (
    <form className="guest-home-chat__panel gc-co" onSubmit={isLast ? handleSubmit : goNext} noValidate>
      <div className="gc-co__progress" aria-label={`Etapa ${stepIndex + 1} de ${STEPS.length}`}>
        <div className="gc-co__progress-bar">
          <span style={{ width: `${((stepIndex + 1) / STEPS.length) * 100}%` }} />
        </div>
        <span className="gc-co__progress-label">
          Etapa {stepIndex + 1} de {STEPS.length} · {STEPS[stepIndex].label}
        </span>
      </div>

      {step === 'plan' ? (
        <>
          <h3>Qual plano combina com você?</h3>
          {loadingPlans ? <p className="guest-home-chat__muted">Buscando os planos...</p> : null}
          <div className="gc-co__plan-list" role="radiogroup">
            {plans.map((plan, index) => {
              const selected = selectedPlan?.id === plan.id
              return (
                <button
                  key={plan.id}
                  ref={index === 0 ? firstFieldRef : undefined}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`gc-co__plan ${selected ? 'is-selected' : ''}`}
                  onClick={() => { setSelectedPlan(plan); trackPlanSelection(plan.name, plan.id, plan.price) }}
                >
                  <span className="gc-co__radio" aria-hidden="true" />
                  <span className="gc-co__plan-info">
                    <strong>
                      {plan.name}
                      {plan.badge ? <em>{plan.badge}</em> : null}
                    </strong>
                    {plan.ciclo > 1 ? (
                      <small>Sai por {formatMoney(applyDiscount(plan.price, descontoDo(plan)) / plan.ciclo)} por mês</small>
                    ) : plan.patients ? (
                      <small>{plan.patients}</small>
                    ) : null}
                  </span>
                  <span className="gc-co__price">{priceLine(plan)}</span>
                </button>
              )
            })}
          </div>

          {appliedCoupon && discount > 0 ? (
            <p className="gc-co__note">Cupom {appliedCoupon.name}: {discount}% de desconto no {plans.filter(aceitaCupom).map((p) => p.name).join(' e ')}, já no preço acima. O Mensal não tem cupom.</p>
          ) : null}
          {couponOpen ? (
            <div className="guest-home-chat__coupon">
              <input
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                placeholder="Digite seu cupom"
                aria-label="Cupom de desconto"
              />
              <button type="button" onClick={applyCoupon}>Aplicar</button>
            </div>
          ) : (
            <button type="button" className="gc-co__link" onClick={() => setCouponOpen(true)}>
              Tem outro cupom?
            </button>
          )}
        </>
      ) : null}

      {step === 'you' ? (
        <>
          <h3>Agora, alguns dados seus</h3>
          <p className="gc-co__lead">
            Usamos para criar sua conta e emitir a cobrança no seu nome.
            {!user ? <> Já tem conta? <Link to="/login">Entre aqui</Link>.</> : null}
          </p>
          <div className="guest-home-chat__fields">
            {!user?.nome && !user?.name ? (
              <label className="full"><span>Nome completo</span><input ref={firstFieldRef} name="nome" value={form.nome} onChange={onChange} autoComplete="name" /></label>
            ) : null}
            {!user?.email ? (
              <label className="full"><span>E-mail</span><input type="email" name="email" value={form.email} onChange={onChange} autoComplete="email" /></label>
            ) : null}
            <label className="full">
              <span>CPF</span>
              <input
                ref={user?.nome || user?.name ? firstFieldRef : undefined}
                name="cpf"
                value={form.cpf}
                onChange={onChange}
                inputMode="numeric"
                placeholder="000.000.000-00"
              />
            </label>
            <label className="full">
              <span>Celular com DDD</span>
              <input name="telefone" value={form.telefone} onChange={onChange} inputMode="tel" autoComplete="tel" placeholder="(11) 98765-4321" />
            </label>
            {!user ? (
              <label className="full"><span>Crie uma senha</span><input type="password" name="password" value={form.password} onChange={onChange} autoComplete="new-password" /></label>
            ) : null}
          </div>
        </>
      ) : null}

      {step === 'address' ? (
        <>
          <h3>Qual o seu endereço?</h3>
          <p className="gc-co__lead">Digite o CEP que a gente completa o resto.</p>
          <div className="guest-home-chat__fields">
            <label className="full">
              <span>CEP</span>
              <input
                ref={firstFieldRef}
                name="cep"
                value={form.cep}
                onChange={onCepChange}
                inputMode="numeric"
                autoComplete="postal-code"
                placeholder="00000-000"
              />
            </label>
            {cepLoading ? <p className="guest-home-chat__muted full">Buscando endereço...</p> : null}
            {addressFound && !cepLoading ? (
              <>
                <label className="full"><span>Rua</span><input name="rua" value={form.rua} onChange={onChange} autoComplete="address-line1" /></label>
                <label><span>Número</span><input ref={numeroRef} name="numero" value={form.numero} onChange={onChange} inputMode="numeric" /></label>
                <label><span>Complemento</span><input name="complemento" value={form.complemento} onChange={onChange} placeholder="Opcional" /></label>
                <label><span>Bairro</span><input name="bairro" value={form.bairro} onChange={onChange} /></label>
                <label><span>Cidade</span><input name="cidade" value={form.cidade} onChange={onChange} autoComplete="address-level2" /></label>
                <label>
                  <span>UF</span>
                  <select name="estado" value={form.estado} onChange={onChange}>
                    <option value="">—</option>
                    {ESTADOS.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
                  </select>
                </label>
              </>
            ) : null}
          </div>
        </>
      ) : null}

      {step === 'payment' ? (
        <>
          <h3>Por último, o pagamento</h3>
          <div className="gc-co__summary">
            <span>{selectedPlan?.name}</span>
            <span>
              <strong>{formatMoney(price)}</strong>
              {cicloInfo.periodoCurto}
            </span>
          </div>
          <div className="guest-home-chat__fields">
            <label className="full">
              <span>Número do cartão</span>
              <input ref={firstFieldRef} name="numeroCartao" value={form.numeroCartao} onChange={onChange} inputMode="numeric" autoComplete="cc-number" placeholder="0000 0000 0000 0000" />
            </label>
            <label className="full">
              <span>Nome impresso no cartão</span>
              <input name="nomeCartao" value={form.nomeCartao} onChange={onChange} autoComplete="cc-name" />
            </label>
            <label><span>Validade</span><input name="validade" value={form.validade} onChange={onChange} inputMode="numeric" autoComplete="cc-exp" placeholder="MM/AA" /></label>
            <label><span>CVV</span><input name="cvv" value={form.cvv} onChange={(e) => setForm((p) => ({ ...p, cvv: e.target.value.replace(/\D/g, '').slice(0, 4) }))} inputMode="numeric" autoComplete="cc-csc" placeholder="123" /></label>
          </div>
          <p className="gc-co__fine">Pagamento seguro. Sem fidelidade, cancele quando quiser.</p>
        </>
      ) : null}

      {status ? <p className="guest-home-chat__muted">{status}</p> : null}
      {error ? <p className="guest-home-chat__error">{error}</p> : null}

      <div className="gc-co__actions">
        {step === 'plan' && inicial ? (
          onConversar ? (
            <button type="button" className="gc-co__back" onClick={onConversar}>
              Conversar antes
            </button>
          ) : null
        ) : (
          <button type="button" className="gc-co__back" onClick={goBack} disabled={loading}>
            Voltar
          </button>
        )}
        <button type="submit" className="guest-home-chat__submit" disabled={loading || cepLoading}>
          {isLast
            ? loading
              ? 'Finalizando...'
              : `Assinar por ${formatMoney(price)}`
            : 'Continuar'}
        </button>
      </div>
    </form>
  )
}
