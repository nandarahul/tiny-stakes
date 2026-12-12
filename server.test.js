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
})
