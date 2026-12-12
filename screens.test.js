const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const pool = require('./test-support/pool')

// Run the served browser script against the real API with a minimal DOM.
// This checks event handlers and displayed data, not CSS or browser layout.
class Element {
  children = []
  text = ''
  value = ''
  style = {setProperty(){}}
  classList = {toggle(){}}
  setAttribute(name,value) { this[name]=String(value) }
  set textContent(value) { this.text=String(value); this.children=[] }
  get textContent() { return this.text+this.children.map(c=>c.textContent??c).join('') }
  set innerHTML(html) {
    this.textContent = html.replace(/<[^>]*>/g,'')
    if (html.startsWith('<span>')) this.append(new Element(),new Element(),new Element())
  }
  get firstChild(){ return this.children[0] }
  get lastChild(){ return this.children.at(-1) }
  append(...items){
    for (const item of items) {
      if (typeof item==='object') item.remove=()=>this.children.splice(this.children.indexOf(item),1)
      this.children.push(item)
    }
  }
  replaceChildren(){ this.textContent='' }
  scrollIntoView(){}
}
const tick = () => new Promise(resolve=>setImmediate(resolve))
async function screen(api,host=false,storage=new Map()) {
  const pathname = host?'/host.html':'/'
  const html = (await api.request(pathname)).body
  const elements = {}
  for (const [,tag,id] of html.matchAll(/(<[^>]*?\bid="([^"]+)"[^>]*>)/g)) {
    assert.ok(!elements[id],id+' must be unique')
    elements[id] = new Element()
    elements[id].hidden = tag.includes(' hidden')
  }
  let poll, offline=false
  const context = {
    document:{getElementById:id=>elements[id],querySelector:()=>new Element(),createElement:()=>new Element()},
    location:{pathname},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,String(v))},
    confirm:()=>true,setInterval(fn){poll=fn},
    fetch(...args){if(offline) throw Error('Network unavailable'); return api.request(...args)}
  }
  vm.runInNewContext((await api.request('/app.js')).body,context)
  await tick()
  assert.equal(elements.error.hidden,true,elements.error.textContent)
  return {el:elements, poll:()=>poll(),offline:v=>{offline=v},
    async submit(id){ elements[id].onsubmit({preventDefault(){}}); await tick() },
    async press(parent,label){
      const btn = elements[parent].children.flatMap(c=>[c,...(c.children||[])]).find(c=>c.textContent===label)
      assert.ok(btn,'missing '+label)
      btn.onclick()
      await tick()
    }}
}

test('two guest screens and a host complete a mixed-stake reveal, reload, reconnect and reset',async t=>{
  const api=pool(t)
  const storage=new Map()
  const a=await screen(api,false,storage), b=await screen(api), h=await screen(api,true)
  assert.equal(a.el.stake10['aria-pressed'],'true')
  assert.equal(a.el.bet.hidden,false)
  assert.equal(h.el.bet.hidden,true)
  h.el.key.value='wrong'
  await h.submit('login')
  assert.equal(h.el.controls.hidden,true)
  h.el.key.value='test-host'
  await h.submit('login')
  assert.equal(h.el.controls.hidden,false)
  a.el.name.value='Anna'
  a.el.boy.onclick()
  a.el.stake50.onclick()
  assert.equal(a.el.submit.textContent,'Bet $50 on Boy')
  await Promise.all([a.submit('bet'),a.submit('bet')])
  assert.equal((await api.get()).tickets.length,1)
  assert.match(a.el.receipt.textContent,/Anna · \$50 on Boy/)
  await b.poll()
  b.el.name.value='Bo'
  b.el.girl.onclick()
  b.el.stake5.onclick()
  assert.equal(b.el.estimate.textContent,'$55.00')
  assert.equal(b.el.profit.textContent,'+$50.00')
  await b.submit('bet')
  await h.poll()
  assert.equal(h.el.pot.textContent,'$0 pot')
  await h.press('list','Mark paid')
  assert.equal(h.el.pot.textContent,'$5 pot')
  await a.poll()
  assert.match(a.el.list.textContent,/Bo · \$5/)
  assert.doesNotMatch(a.el.list.textContent,/Paid|Pending/)
  assert.equal(a.el.paymentSummary.hidden,true)
  assert.equal(a.el.blue.textContent,'Boy 90.9%')
  await h.press('controls','Close betting')
  assert.doesNotMatch(h.el.controls.textContent,/Reveal Boy/)
  await h.press('list','Mark paid')
  await h.press('controls','Reveal Boy')
  assert.equal(h.el.pot.textContent,'$55 pot')
  const refreshed=await screen(api,false,storage)
  assert.match(refreshed.el.receipt.textContent,/Payout \$55.00/)
  b.offline(true)
  await b.poll()
  assert.equal(b.el.live.textContent,'Offline')
  b.offline(false)
  await b.poll()
  assert.match(b.el.receipt.textContent,/No payout/)
  await h.press('controls','New pool')
  await a.poll()
  assert.equal(a.el.receipt.textContent,'')
  assert.equal(a.el.stake10['aria-pressed'],'true')
  assert.equal(a.el.bet.hidden,false)
})

test('late offline poll cannot override a successful bet, removed guest can pick again', async t=>{
  const api=pool(t)
  const guest=await screen(api)
  const normal=api.request
  let disconnect
  api.request=()=>new Promise((_,reject)=>{disconnect=reject})
  const delayed=guest.poll()
  api.request=normal
  guest.el.name.value='A'
  guest.el.girl.onclick()
  guest.el.stake20.onclick()
  await guest.submit('bet')
  disconnect(Error('Network unavailable'))
  await delayed
  assert.match(guest.el.live.textContent,/Betting open/)
  assert.equal(guest.el.saving.hidden,true)
  const state=await api.get()
  await api.post(state,'remove',{id:state.tickets[0].id})
  await api.bet(state,'B')
  await guest.poll()
  assert.equal(guest.el.receipt.textContent,'')
  assert.equal(guest.el.bet.hidden,false)
  guest.offline(true)
  await guest.submit('bet')
  assert.equal(guest.el.error.hidden,false)
  assert.equal(guest.el.saving.hidden,true)
  guest.offline(false)
  await guest.submit('bet')
  assert.equal(guest.el.error.hidden,true)
  assert.match(guest.el.receipt.textContent,/A · \$20 on Girl/)
})

test('host polling recovers from an expired host key without showing a false empty paid pool',async t=>{
  const api=pool(t)
  const host=await screen(api,true)
  host.el.key.value='test-host'
  await host.submit('login')
  const normal=api.request
  api.request=path=>normal(path,{headers:{authorization:'Bearer expired'}})
  await host.poll()
  assert.equal(host.el.controls.hidden,true)
  assert.equal(host.el.login.hidden,false)
  assert.equal(host.el.paymentSummary.hidden,true)
  assert.match(host.el.error.textContent,/Sign in again/)
  api.request=normal
  host.el.key.value='test-host'
  await host.submit('login')
  assert.equal(host.el.controls.hidden,false)
  assert.equal(host.el.error.hidden,true)
})
