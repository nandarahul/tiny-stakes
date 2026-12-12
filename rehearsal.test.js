const test = require('node:test')
const assert = require('node:assert/strict')
const pool = require('./test-support/pool')
const fs = require('node:fs')
const path = require('node:path')

test('removing the newest ticket never reassigns a saved guest receipt', async t => {
  const {get,post,bet} = pool(t)
  const first = (await bet(await get(),'Ann')).json()
  const removed = (await post(first,'remove',{id:first.id})).json()
  assert.equal(removed.tickets.length,0)
  const next = (await bet(removed,'Bob','girl',50)).json()
  assert.notEqual(next.id,first.id)
  assert.equal((await post(next,'pay',{id:first.id})).status,409)
  assert.equal((await get(true)).tickets[0].status,'pending')
})

test('80 simultaneous guests, duplicate taps, lock, payment corrections and stale requests', async t => {
  const {get,post,bet} = pool(t)
  const initial = await get()
  const entries = Array.from({length:80},(_,i)=>bet(initial,'Guest '+i,i%2?'boy':'girl',[5,10,20,50][i%4]))
  const responses = await Promise.all([...entries,bet(initial,' Guest   1 '),bet(initial,'GUEST 1')])
  assert.equal(responses.filter(r=>r.status===200).length,80)
  assert.equal(responses.filter(r=>r.status===409).length,2)
  const open = await get(true)
  assert.equal(open.tickets.length,80)
  assert.equal(new Set(open.tickets.map(x=>x.id)).size,80)
  assert.equal((await post(initial,'reset')).status,409)
  const locked = (await post(open,'lock')).json()
  assert.equal(locked.phase,'locked')
  assert.equal((await bet(initial,'Too late')).status,409)
  assert.equal((await post(locked,'reveal',{side:'girl'})).status,409)
  let state = locked
  for (const [i,{id}] of locked.tickets.entries()) {
    const result = await post(state,i%5===0?'remove':'pay',{id})
    assert.equal(result.status,200)
    state = result.json()
  }
  assert.equal(state.tickets.length,64)
  assert.equal((await post(state,'remove',{id:state.tickets[0].id})).status,409)
  const reveals = await Promise.all(['boy','girl'].map(side=>post(state,'reveal',{side})))
  assert.deepEqual(reveals.map(r=>r.status).sort(),[200,409])
  const final = await get()
  assert.ok(final.tickets.every(t=>!('status' in t)))
  assert.equal(final.tickets.reduce((a,t)=>a+(t.cents||0),0),136000)
  const reopened = (await post(final,'reopen')).json()
  assert.equal(reopened.phase,'open')
  assert.ok(reopened.tickets.every(t=>!('cents' in t)))
  const reset = (await post(reopened,'reset')).json()
  assert.notEqual(reset.round,initial.round)
  assert.equal((await bet(initial,'Old tab')).status,409)
  assert.equal((await get()).tickets.length,0)
})

test('real database persists pending, confirmed, locked and final states across restarts',async t=>{
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'rehearsal-'))
  const {restart,get,post,bet} = pool(t,path.join(dir,'pool.sqlite'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const first = (await bet(await get(),'Shower guest','girl',50)).json()
  const paid = (await post(first,'pay',{id:first.id})).json()
  const second = (await bet(paid,'Another guest','boy',20)).json()
  const before = await get(true)
  restart()
  assert.deepEqual(await get(true),before)
  const locked = (await post(before,'lock')).json()
  restart()
  assert.deepEqual(await get(true),locked)
  const ready = (await post(locked,'pay',{id:second.id})).json()
  const revealed = (await post(ready,'reveal',{side:'girl'})).json()
  restart()
  assert.deepEqual(await get(true),revealed)
  assert.equal((await get()).tickets[0].cents,7000)
})

test('guest and host routes, malformed requests and host-only actions',async t=>{
  const {get,post,request} = pool(t)
  for (const path of ['/','/host.html','/style.css','/app.js']) {
    const response = await request(path)
    assert.equal(response.status,200)
    assert.equal(response.headers['cache-control'],'no-store')
    assert.ok(response.body.length>100)
  }
  const state = await get()
  for (const action of ['pay','remove','lock','reveal','reset','reopen','login']) {
    const result = await post(state,action,{id:1,side:'girl'},false)
    assert.equal(result.status,action==='login'?403:409)
  }
  for (const body of ['{','null','X'.repeat(2100)]) {
    const res = await request('/api',{method:'POST',headers:{'Content-Type':'application/json'},body})
    assert.ok([400,409,413].includes(res.status))
  }
  assert.deepEqual(await get(),state)
})

test('20,000 generated settlements conserve every cent, exclude pending entries and respect proportional shares', () => {
  const {settle} = require('./server')
  let seed = 73599
  function draw(n) {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0
    return Math.floor(seed / 2**32 * n)
  }
  for (let i=0;i<10000;i++) {
    const entries = Array.from({length:draw(101)},(_,id)=>({
      id, amount:[5,10,20,50][draw(4)], side:draw(2)?'girl':'boy',status:draw(5)?'paid':'pending'
    }))
    for (const winner of ['boy','girl']) {
      const tickets = entries.map(t=>({...t}))
      settle(tickets,winner)
      const paid = entries.filter(t=>t.status==='paid')
      const cents = paid.reduce((sum,t)=>sum+100*t.amount,0)
      const winning = paid.reduce((sum,t)=>sum+(t.side===winner?t.amount:0),0)
      let total = 0
      for (const ticket of tickets) {
        const payout = ticket.cents ?? 0
        assert.ok(Number.isSafeInteger(payout))
        if (ticket.status==='pending') assert.equal(payout,0)
        else if (!winning) assert.equal(payout,100*ticket.amount)
        else if (ticket.side!==winner) assert.equal(payout,0)
        else {
          assert.ok(payout>=100*ticket.amount)
          assert.ok(Math.abs(payout*winning - cents*ticket.amount)<winning)
        }
        total+=payout
      }
      assert.equal(total,cents)
    }
  }
})

test('new guest submissions do not block paying a specific unchanged pending entry',async t=>{
  const {get,post,bet} = pool(t)
  const first = (await bet(await get(),'A')).json()
  await bet(first,'B')
  const paid = await post(first,'pay',{id:first.id})
  assert.equal(paid.status,200)
  assert.deepEqual(paid.json().tickets.map(t=>t.status),['paid','pending'])
  assert.equal((await post(first,'pay',{id:first.id})).status,409)
  assert.equal((await post(first,'remove',{id:first.id})).status,409)
  assert.equal((await post(first,'reset')).status,409)
})
