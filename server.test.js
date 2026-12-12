const test = require('node:test')
const assert = require('node:assert/strict')
const createMarket = require('./server')

test('shared pool, permissions, payment, lock, settlement and reset', async t => {
  const server = createMarket(':memory:', 'secret')
  t.after(()=>server.emit('close'))
  const url = ''
  function request(url,{method='GET',headers={},body}={}) {
    const req = require('node:stream').Readable.from(body ? [body] : [])
    Object.assign(req,{url,method,headers})
    return new Promise(resolve=>{
      server.emit('request',req,{
        status:200,setHeader(){},
        writeHead(status){ this.status=status },
        end(data){ resolve({status:this.status,ok:this.status===200,json:()=>JSON.parse(data)}) }
      })
    })
  }
  let state = await request(url+'/api').then(r=>r.json())
  async function post(action,data={},host=true,status=200) {
    const res = await request(url+'/api',{method:'POST',
      headers:{'content-type':'application/json',authorization:host?'Bearer secret':''},
      body:JSON.stringify({round:state.round,version:state.version,action,...data})})
    assert.equal(res.status,status)
    if (res.ok) state = await res.json()
  }
  assert.equal((await request(url+'/host.html')).status,200)
  assert.equal((await request(url+'/market.sqlite')).status,404)
  await post('lock',{},false,409)
  for (const name of ['Ann','Bob','Carl','Dan']) {
    await post('bet',{name,side:name==='Dan'?'girl':'boy'},false)
  }
  assert.ok(state.tickets.every(t => !('status' in t)))
  await post('bet',{name:'ann',side:'girl'},false,409)
  await post('lock')
  await post('bet',{name:'Ed',side:'girl'},false,409)
  await post('reveal',{side:'boy'},true,409)
  await post('pay',{id:1},false,409)
  await post('pay',{id:1})
  const guest = (await request('/api')).json()
  assert.ok(guest.tickets.every(t => !('status' in t)))
  const host = (await request('/api',{headers:{authorization:'Bearer secret'}})).json()
  assert.deepEqual(host.tickets.map(t=>t.status),['paid','pending','pending','pending'])
  for (const {id} of state.tickets.slice(1)) await post('pay',{id})
  await post('reveal',{side:'boy'})
  assert.deepEqual(state.tickets.map(t=>t.cents),[1334,1333,1333,undefined])
  await post('reset')
  assert.equal(state.tickets.length,0)
  await post('bet',{name:'Ann',side:'boy'},false)
  await post('pay',{id:state.id})
  await post('lock')
  await post('reveal',{side:'girl'})
  assert.equal(state.tickets[0].cents,1000)
  await post('reset')
  for (const amount of [0, 7, 51, -5, '10', null]) {
    await post('bet',{name:'Invalid',side:'boy',amount},false,409)
  }
  for (const amount of [5,10,20,50]) {
    await post('bet',{name:'Guest '+amount,side:amount === 50 ? 'girl':'boy',amount},false)
    assert.equal(state.tickets.at(-1).amount,amount)
    assert.ok(state.tickets.every(t=>!('status' in t)))
    await post('pay',{id:state.id})
  }
  await post('lock')
  await post('reveal',{side:'boy'})
  assert.deepEqual(state.tickets.map(t=>t.cents),[1214,2429,4857,undefined])
  assert.equal(state.tickets.reduce((s,t)=>s+(t.cents||0),0),8500)
  await post('reset')
  await post('bet',{name:'Refund',side:'girl',amount:50},false)
  await post('pay',{id:state.id})
  await post('lock')
  await post('reveal',{side:'boy'})
  assert.equal(state.tickets[0].cents,5000)
})

test('existing $10 bets survive the database upgrade and restart', () => {
  const fs = require('node:fs')
  const {DatabaseSync} = require('node:sqlite')
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'tiny-'))
  try {
    const file = dir+'/old.sqlite'
    const db = new DatabaseSync(file)
    db.exec(`CREATE TABLE tickets(id INTEGER PRIMARY KEY,round TEXT,name TEXT,side TEXT,status TEXT);
      INSERT INTO tickets VALUES (1,'old','Ann','girl','paid')`)
    db.close()
    createMarket(file,'secret').emit('close')
    createMarket(file,'secret').emit('close')
    const check = new DatabaseSync(file)
    assert.deepEqual(check.prepare('SELECT amount,status FROM tickets').all().map(t=>[t.amount,t.status]),[[10,'paid']])
    check.close()
  } finally {
    fs.rmSync(dir,{recursive:true})
  }
})
