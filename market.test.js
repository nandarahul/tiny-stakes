const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

test('live split separates picks from paid money and clears after reset', () => {
  const elements = {}
  for (const [,id] of fs.readFileSync('index.html','utf8').matchAll(/id="([^"]+)"/g)) {
    elements[id] = {
      classList: {toggle(_,active){ this.active = active }},
      style: {setProperty(key,value){ this[key] = value }}
    }
  }
  const context = {document:{getElementById:id=>elements[id]}, location:{pathname:'/'},
    fetch:()=>new Promise(()=>{}), setInterval(){}}
  vm.runInNewContext(fs.readFileSync('app.js','utf8'), context)
  const boy = { side:'boy' }, girl = { side:'girl' }
  const show = (all, paid) => {
    context.renderMarket(all,paid)
    return ['blue','pink','paidBoy','paidGirl','pot'].map(id=>elements[id].textContent)
  }
  assert.deepEqual(show([boy,boy,girl],[]),['Boy 66.7%','33.3% Girl','Boy —','— Girl','$0 pot'])
  assert.equal(elements.paidBar.classList.active,false)
  assert.deepEqual(show([boy,boy,girl],[girl]),['Boy 66.7%','33.3% Girl','Boy 0%','100% Girl','$10 pot'])
  assert.equal(elements.paidBar.style['--boys'],'0%')
  assert.deepEqual(show([boy,girl],[girl,boy]),['Boy 50%','50% Girl','Boy 50%','50% Girl','$20 pot'])
  assert.equal(elements.paidBar.style['--boys'],'50%')
  assert.deepEqual(show([],[]),['Boy —','— Girl','Boy —','— Girl','$0 pot'])
  assert.equal(elements.picksBar.classList.active,false)
  assert.equal(elements.paymentSummary.hidden,false)
  vm.runInNewContext("state = {phase:'open'}",context)
  assert.deepEqual(show([boy,girl],null).slice(0,2),['Boy 50%','50% Girl'])
  assert.equal(elements.paymentSummary.hidden,true)
  assert.equal(elements.pot.textContent,'$20 projected')
})
