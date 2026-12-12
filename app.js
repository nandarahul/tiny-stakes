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
    } : {})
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

function chart(paid) {
  let boys = 0
  const values = [.5]
  paid.forEach((t,i) => values.push((boys += Number(t.side === 'boy'))/(i+1)))
  if (!paid.length) values.push(.5)
  const percent = Math.round(values.at(-1)*100)
  $('blue').textContent = 'Boy '+percent+'%'
  $('pink').textContent = (100-percent)+'% Girl'
  $('pot').textContent = '$'+paid.length*10+' pot'
  $('count').textContent = paid.length+' confirmed'
  $('chart').innerHTML = '<path d="M5 10H495 M5 70H495 M5 130H495" stroke="#dae2df" stroke-dasharray="5 5"/>' +
    ['#2879e8','#ec5894'].map((color,i)=>{
      const points = values.map((p,j)=>[5+490*j/(values.length-1),10+120*(i?p:1-p)])
      return `<polyline points="${points.join(' ')}" stroke="${color}" stroke-width="4" stroke-linejoin="round" fill="none" stroke-dasharray="${i?'9 6':'none'}"/><circle cx="495" cy="${points.at(-1)[1]}" r="${i?3:5}" fill="${color}"/>`
    }).join('')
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
  const refund = settled && !paid.some(t=>t.side === phase)
  $('live').textContent = settled ? '● Revealed' : phase === 'open' ? '● Betting open' : '● Betting closed'
  chart(paid)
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
    if (refund && paid.length) receipt.append('No winning picks. Refund all entries. ')
  } else if (!host && phase !== 'open') receipt.append('Betting is closed. Waiting for the reveal. ')
  if (!host && ticket) {
    receipt.append(ticket.name+' · $10 on '+label(ticket.side)+' · '+(settled ?
      ticket.cents ? (refund?'Refund ':'Payout ')+money(ticket.cents) : 'No payout' :
      ticket.status === 'paid' ? 'Confirmed' : 'Pay the host $10 to confirm.'))
  }
  for (const side of sides) $(side).setAttribute('aria-pressed',pick === side)
  $('submit').disabled = !pick
  $('submit').textContent = pick ? 'Bet $10 on '+label(pick) : 'Pick a side'
  $('estimate').textContent = pick ? money(1000*(paid.length+1)/(paid.filter(t=>t.side===pick).length+1)) : '—'
  $('title').textContent = settled ? (refund?'Refunds':'Final payouts') : 'Guest picks'
  $('list').textContent = tickets.length ? '' : 'No picks yet.'
  for (const t of [...tickets].reverse()) {
    const row = document.createElement('div')
    row.className = 'row'
    row.innerHTML = '<span></span><b></b><span class="muted"></span>'
    row.firstChild.textContent = t.name
    row.children[1].className = t.side
    row.children[1].textContent = label(t.side)
    row.lastChild.textContent = settled ? money(t.cents || 0) : t.status === 'paid' ? '$10 paid' : 'Pending'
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
