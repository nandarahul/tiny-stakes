const $ = id => document.getElementById(id)
const host = location.pathname === '/host.html'
const money = cents => '$' + (cents/100).toFixed(2)
const label = side => side === 'boy' ? 'Boy' : 'Girl'
const sides = ['boy','girl']
let stake = 10
let state, key, pick, busy = false, mine
let polling = false, actionNumber = 0
$('login').hidden = !host
$('share').onclick = async () => {
  const url = location.origin + '/'
  try {
    if (navigator.share) await navigator.share({title:'Tiny Stakes',text:'Boy or girl? Make your pick for Shreya and Paresh’s baby shower!',url})
    else {
      await navigator.clipboard.writeText(url)
      $('share').textContent = 'Link copied'
    }
  } catch (e) {
    if (e.name !== 'AbortError') prompt('Copy the guest link',url)
  }
}

async function sync(action, data = {}) {
  if (busy || (!action && polling)) return
  if (action) {
    actionNumber++
    busy = true
    $('error').hidden = true
    document.querySelector('main').inert = true
    $('saving').hidden = false
  } else polling = true
  const requestNumber = actionNumber
  const hostKey = action === 'login' ? $('key').value.trim() : key
  try {
    const options = action ? {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action,round:state?.round,version:state?.version,...data})
    } : {headers:{}}
    if (hostKey) options.headers.Authorization = 'Bearer '+hostKey
    if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) options.signal = AbortSignal.timeout(12000)
    const response = await fetch('/api',options)
    const result = await response.json()
    // Ignore polls started before a submission or host login.
    if (requestNumber !== actionNumber) return
    if (response.status === 403 && key) {
      key = state = undefined
      $('controls').hidden = $('paymentSummary').hidden = true
      $('list').textContent = ''
      $('login').hidden = false
      $('error').textContent = result.error
      $('error').hidden = false
      return
    }
    if (!response.ok) throw Error(result.error)
    if (action === 'login') {
      key = hostKey
      $('key').value = ''
    }
    if (action === 'bet') {
      mine = result.id
      try { localStorage.setItem('ticket-'+result.round,mine) } catch {}
    }
    if (!action && (busy || result.version < state?.version)) return
    if (state?.round !== result.round) {
      stake = 10
      pick = mine = undefined
      try { mine = Number(localStorage.getItem('ticket-'+result.round)) } catch {}
    }
    if (action || state?.version !== result.version || $('live').textContent === 'Offline') {
      state = result
      render()
    }
  } catch (e) {
    if (requestNumber !== actionNumber) return
    if (!action) $('live').textContent = 'Offline'
    else {
      $('error').textContent = e.message + ' Check the current pool before trying again.'
      $('error').hidden = false
      $('error').scrollIntoView({block:'nearest'})
    }
  } finally {
    if (action) {
      busy = false
      document.querySelector('main').inert = false
      $('saving').hidden = true
    } else polling = false
  }
}

function sumStakes(entries) {
  return entries.reduce((sum,t) => sum + t.amount, 0)
}

function showSplit(entries, barId, left, right) {
  const total = sumStakes(entries)
  const boys = sumStakes(entries.filter(t => t.side === 'boy'))
  const percent = total ? Math.round(1000 * boys / total) : 0
  const boyShare = total ? percent / 10 + '%' : '—'
  const girlShare = total ? (1000 - percent) / 10 + '%' : '—'
  $(left).textContent = 'Boy ' + boyShare
  $(right).textContent = girlShare + ' Girl'
  if (barId === 'picksBar') {
    $('boyQuote').textContent = boyShare
    $('girlQuote').textContent = girlShare
  }
  const bar = $(barId)
  bar.classList.toggle('active', total > 0)
  bar.style.setProperty('--boys', (total ? 100 * boys / total : 0) + '%')
  return [boys, total - boys]
}

let recentOnly = false

// Calculate cumulative shares before slicing so a shorter view keeps the same odds.
function pickHistory(tickets, recent) {
  let boys = 0, total = 0
  const shares = tickets.map(ticket => {
    total += ticket.amount
    if (ticket.side === 'boy') boys += ticket.amount
    return boys / total
  })
  return recent ? shares.slice(-10) : shares
}

function renderHistory(tickets) {
  const n = tickets.length
  if (n <= 10) recentOnly = false
  $('recent').disabled = n <= 10
  $('recent').setAttribute('aria-pressed', recentOnly)
  $('all').setAttribute('aria-pressed', !recentOnly)
  $('history').hidden = !n
  $('emptyChart').hidden = !!n
  if (!n) return
  const values = pickHistory(tickets, recentOnly)
  $('start').textContent = n === 1 ? '' : 'Pick ' + (n - values.length + 1)
  $('end').textContent = 'Pick ' + n
  $('trend').innerHTML = '<path d="M0 6H500 M0 80H500 M0 154H500" stroke="#dfe4e5" stroke-dasharray="4 4"/>' +
    ['#2879e8','#df4989'].map((color, side) => {
      const points = values.map((share,i) => [
        values.length === 1 ? 494 : 6 + 488*i/(values.length-1),
        6 + 148*(side ? share : 1-share)
      ])
      const y = points.at(-1)[1]
      return `<polyline points="${points.join(' ')}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke" stroke-dasharray="${side?'6 4':'none'}"/>
        <circle cx="494" cy="${y}" r="${side?3:5}" fill="${color}"/>`
    }).join('')
}

for (const range of ['recent','all']) $(range).onclick = () => {
  if (!state) return
  recentOnly = range === 'recent'
  renderHistory(state.tickets)
}
document.querySelector('nav a').onclick = () => { $('rules').open = true }

function renderMarket(tickets, paid) {
  const [boys, girls] = showSplit(tickets, 'picksBar', 'blue', 'pink')
  renderHistory(tickets)
  const picks = n => n + (n === 1 ? ' pick' : ' picks')
  $('count').textContent = picks(tickets.length)
  $('boyCount').textContent = '$' + boys + ' on Boy'
  $('girlCount').textContent = '$' + girls + ' on Girl'
  $('paymentSummary').hidden = !paid
  if (!paid) {
    const final = sides.includes(state.phase)
    $('pot').textContent = '$' + (boys + girls) + (final ? ' pot' : ' projected')
    return
  }
  const [paidBoys, paidGirls] = showSplit(paid, 'paidBar', 'paidBoy', 'paidGirl')
  const pending = tickets.length - paid.length
  $('pot').textContent = '$' + (paidBoys + paidGirls) + ' pot'
  $('confirmed').textContent = paid.length + ' confirmed'
  $('boyAmount').textContent = '$' + paidBoys
  $('girlAmount').textContent = '$' + paidGirls
  $('paymentNote').textContent = pending
    ? pending + ' pending. Only paid entries count toward payouts.'
    : 'Only paid entries count toward payouts.'
}

function button(parent,text,action,data,question) {
  const el = document.createElement('button')
  el.textContent = text
  el.onclick = () => {
    if (!question || confirm(question)) sync(action,data)
  }
  parent.append(el)
}

function projectedPayout(tickets, side, amount = 10) {
  const sameSide = sumStakes(tickets.filter(t => t.side === side))
  return Math.round(100 * amount * (sumStakes(tickets) + amount) / (sameSide + amount))
}

function render() {
  const {phase,tickets} = state
  const paid = tickets.filter(t=>t.status === 'paid')
  const pending = tickets.length-paid.length
  const settled = sides.includes(phase)
  const refund = settled && !tickets.some(t=>t.side === phase)
  $('live').textContent = settled ? '● Revealed' : phase === 'open' ? '● Betting open' : '● Betting closed'
  renderMarket(tickets, key ? paid : null)
  const ticket = tickets.find(t=>t.id === mine)
  $('bet').hidden = host || phase !== 'open' || !!ticket
  const controls = $('controls')
  controls.hidden = !key
  $('login').hidden = !host || !!key
  if (key) {
    controls.innerHTML = '<h2>Host controls</h2>'+pending+' awaiting payment<br>'
    if (phase === 'open') button(controls,'Close betting','lock')
    else {
      if (!settled && !pending) for (const side of sides)
        button(controls,'Reveal '+label(side),'reveal',{side},'Announce '+label(side)+' to everyone?')
      if (pending) controls.append('Confirm or remove pending entries below before revealing. ')
      button(controls,'Reopen','reopen',{},'Clear any result and accept new bets?')
    }
    button(controls,'New pool','reset',{},'Archive all entries and start over? You cannot restore them here.')
  }
  const receipt = $('receipt')
  receipt.replaceChildren()
  if (settled) {
    receipt.innerHTML = '<h2>It’s a '+label(phase)+'!</h2><p>Congratulations, Shreya and Paresh!</p>'
    if (refund && tickets.length) receipt.append('No winning picks. Refund all entries. ')
  } else if (!host && phase !== 'open') receipt.append('Betting is closed. Waiting for the reveal. ')
  if (!host && ticket) {
    receipt.append(ticket.name+' · $'+ticket.amount+' on '+label(ticket.side)+' · '+(settled ?
      ticket.cents ? (refund?'Refund ':'Payout ')+money(ticket.cents) : 'No payout' :
      'Pick recorded. Check with the host about payment.'))
  }
  for (const side of sides) $(side).setAttribute('aria-pressed',pick === side)
  for (const amount of amounts) $('stake'+amount).setAttribute('aria-pressed',stake === amount)
  $('submit').disabled = !pick
  $('submit').textContent = pick ? 'Bet $'+stake+' on '+label(pick) : 'Pick a side'
  const payout = projectedPayout(tickets, pick, stake)
  $('estimate').textContent = pick ? money(payout) : '—'
  $('profit').textContent = pick ? '+'+money(payout-stake*100) : '—'
  $('title').textContent = settled ? (refund?'Refunds':'Final payouts') : 'Guest picks'
  $('list').textContent = tickets.length ? '' : 'No picks yet.'
  for (const t of [...tickets].reverse()) {
    const row = document.createElement('div')
    row.className = 'row'
    row.innerHTML = '<span></span><b></b><span class="muted"></span>'
    row.firstChild.textContent = t.name + ' · $' + t.amount
    row.children[1].className = t.side
    row.children[1].textContent = label(t.side)
    if (!settled && !key) row.lastChild.remove()
    else row.lastChild.textContent = settled ? money(t.cents || 0) : t.status === 'paid' ? 'Paid' : 'Pending'
    if (key && t.status === 'pending') {
      button(row,'Mark paid','pay',{id:t.id},'Received $'+t.amount+' from '+t.name+' for '+label(t.side)+'?')
      button(row,'Remove','remove',{id:t.id},'Remove '+t.name+'?')
    }
    $('list').append(row)
  }
}

const amounts = [5,10,20,50]
for (const amount of amounts) $('stake'+amount).onclick = () => {
  stake = amount
  render()
}
for (const side of sides) $(side).onclick = () => { pick = side; render() }
$('bet').onsubmit = e => {
  e.preventDefault()
  if (pick) sync('bet',{side:pick,amount:stake,name:$('name').value})
}
$('login').onsubmit = e => { e.preventDefault(); sync('login') }
sync()
setInterval(()=>sync(),2500)
