const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

test('live split separates picks from paid money and clears after reset', () => {
  const elements = {}
  for (const [,id] of fs.readFileSync('index.html','utf8').matchAll(/id="([^"]+)"/g)) {
    elements[id] = {
      setAttribute(){}, classList: {toggle(_,active){ this.active = active }},
      style: {setProperty(key,value){ this[key] = value }}
    }
  }
  const context = {document:{querySelector:()=>({}),getElementById:id=>elements[id]}, location:{pathname:'/'},
    fetch:()=>new Promise(()=>{}), setInterval(){}}
  vm.runInNewContext(fs.readFileSync('app.js','utf8'), context)
  const boy = { side:'boy', amount:10 }, girl = { side:'girl', amount:10 }
  assert.deepEqual([...context.pickHistory([girl,boy,boy],false)],[0,0.5,2/3])
  assert.equal(context.projectedPayout([], 'boy'),1000)
  assert.equal(context.projectedPayout([boy,boy,girl], 'girl'),2000)
  assert.equal(context.projectedPayout([girl,girl], 'boy'),3000)
  const recent = context.pickHistory([girl,...Array(10).fill(boy)],true)
  assert.equal(recent.length,10)
  assert.equal(recent[0],0.5)
  assert.equal(recent.at(-1),10/11)
  const show = (all, paid) => {
    context.renderMarket(all,paid)
    return ['blue','pink','paidBoy','paidGirl','pot'].map(id=>elements[id].textContent)
  }
  assert.deepEqual(show([boy,boy,girl],[]),['Boy 66.7%','33.3% Girl','Boy —','— Girl','$0 pot'])
  assert.equal(elements.boyQuote.textContent,'66.7%')
  assert.equal(elements.girlQuote.textContent,'33.3%')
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
  const large = {side:'girl',amount:50}
  assert.deepEqual(show([boy,large],null).slice(0,2),['Boy 16.7%','83.3% Girl'])
  assert.equal(elements.pot.textContent,'$60 projected')
  assert.equal(context.pickHistory([boy,large],false).at(-1),1/6)
  assert.equal(context.projectedPayout([boy,large],'boy',20),5333)
  assert.equal(context.projectedPayout([boy,large],'girl',5),591)
})
