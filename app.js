const $ = id => document.getElementById(id)
const host = location.pathname === '/host.html'
const money = cents => '$' + (cents/100).toFixed(2)
const label = side => side === 'boy' ? 'Boy' : 'Girl'
const sides = ['boy','girl']
let state, key, pick, busy = false, mine
$('login').hidden = !host
$('share').onclick = async () => {
  const url = location.origin + '/'
  try {
    if (navigator.share) await navigator.share({title:'Tiny Stakes',text:'Boy or girl? Make your $10 pick for Shreya and Paresh’s baby shower!',url})
    else {
      await navigator.clipboard.writeText(url)
      $('share').textContent = 'Link copied'
    }
  } catch (e) {
    if (e.name !== 'AbortError') prompt('Copy the guest link',url)
  }
}

async function sync(action, data = {}) {
  if (busy) return
  if (action) {
    busy = true
    $('error').hidden = true
  }
  try {
    const response = await fetch('/api', action ? {
      method:'POST', headers:{'Content-Type':'application/json',Authorization:'Bearer '+(key || $('key').value)},
      body:JSON.stringify({action,round:state?.round,version:state?.version,...data})
    } : key ? {headers:{Authorization:"Bearer "+key}} : {})
    const result = await response.json()
    if (!response.ok) throw Error(result.error)
    if (action === 'login') {
      key = $('key').value
      $('key').value = ''
    }
    if (action === 'bet') {
      mine = result.id
      try { localStorage.setItem('ticket-'+result.round,mine) } catch {}
    }
    if (!action && (busy || result.version < state?.version)) return
    if (state?.round !== result.round) {
      pick = mine = undefined
      try { mine = Number(localStorage.getItem('ticket-'+result.round)) } catch {}
    }
    if (action || state?.version !== result.version || $('live').textContent === 'Offline') {
      state = result
      render()
    }
  } catch (e) {
    if (!action) $('live').textContent = 'Offline'
    else {
      $('error').textContent = e.message + ' Check the current pool before trying again.'
      $('error').hidden = false
      $('error').scrollIntoView({block:'nearest'})
    }
  } finally {
    if (action) busy = false
  }
}

function showSplit(entries, barId, left, right) {
  const total = entries.length
  const boys = entries.filter(t => t.side === 'boy').length
  const percent = total ? Math.round(1000 * boys / total) : 0
  $(left).textContent = total ? 'Boy ' + percent / 10 + '%' : 'Boy —'
  $(right).textContent = total ? (1000 - percent) / 10 + '% Girl' : '— Girl'
  const bar = $(barId)
  bar.classList.toggle('active', total > 0)
  bar.style.setProperty('--boys', (total ? 100 * boys / total : 0) + '%')
  return [boys, total - boys]
}

function renderMarket(tickets, paid) {
  const [boys, girls] = showSplit(tickets, 'picksBar', 'blue', 'pink')
  const picks = n => n + (n === 1 ? ' pick' : ' picks')
  $('count').textContent = picks(tickets.length)
  $('boyCount').textContent = picks(boys)
  $('girlCount').textContent = picks(girls)
  $('paymentSummary').hidden = !paid
  if (!paid) {
    const final = sides.includes(state.phase)
    $('pot').textContent = '$' + tickets.length * 10 + (final ? ' pot' : ' projected')
    return
  }
  const [paidBoys, paidGirls] = showSplit(paid, 'paidBar', 'paidBoy', 'paidGirl')
  const pending = tickets.length - paid.length
  $('pot').textContent = '$' + paid.length * 10 + ' pot'
  $('confirmed').textContent = paid.length + ' confirmed'
  $('boyAmount').textContent = '$' + paidBoys * 10
  $('girlAmount').textContent = '$' + paidGirls * 10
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
    receipt.append(ticket.name+' · $10 on '+label(ticket.side)+' · '+(settled ?
      ticket.cents ? (refund?'Refund ':'Payout ')+money(ticket.cents) : 'No payout' :
      'Pick recorded. Check with the host about payment.'))
  }
  for (const side of sides) $(side).setAttribute('aria-pressed',pick === side)
  $('submit').disabled = !pick
  $('submit').textContent = pick ? 'Bet $10 on '+label(pick) : 'Pick a side'
  $('estimate').textContent = pick ? money(1000*(tickets.length+1)/(tickets.filter(t=>t.side===pick).length+1)) : '—'
  $('title').textContent = settled ? (refund?'Refunds':'Final payouts') : 'Guest picks'
  $('list').textContent = tickets.length ? '' : 'No picks yet.'
  for (const t of [...tickets].reverse()) {
    const row = document.createElement('div')
    row.className = 'row'
    row.innerHTML = '<span></span><b></b><span class="muted"></span>'
    row.firstChild.textContent = t.name
    row.children[1].className = t.side
    row.children[1].textContent = label(t.side)
    if (!settled && !key) row.lastChild.remove()
    else row.lastChild.textContent = settled ? money(t.cents || 0) : t.status === 'paid' ? '$10 paid' : 'Pending'
    if (key && t.status === 'pending') {
      button(row,'Mark paid','pay',{id:t.id},'Received $10 from '+t.name+' for '+label(t.side)+'?')
      button(row,'Remove','remove',{id:t.id},'Remove '+t.name+'?')
    }
    $('list').append(row)
  }
}

for (const side of sides) $(side).onclick = () => { pick = side; render() }
$('bet').onsubmit = e => {
  e.preventDefault()
  if (pick) sync('bet',{side:pick,name:$('name').value})
}
$('login').onsubmit = e => { e.preventDefault(); sync('login') }
sync()
setInterval(()=>sync(),2500)
