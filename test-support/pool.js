// Exercise Node's HTTP client and server parsers without binding a TCP port.
// Each call gets a separate connection to the same database.
const http = require('node:http')
const {duplexPair} = require('node:stream')
const createMarket = require('../server')

module.exports = function pool(t, file = ':memory:') {
  let server = createMarket(file,'test-host')
  t.after(() => server.emit('close'))
  const restart = () => {
    server.emit('close')
    server = createMarket(file,'test-host')
  }
  function request(path = '/api', options = {}) {
    const [client,peer] = duplexPair()
    server.emit('connection',peer)
    return new Promise((resolve,reject) => {
      const req = http.request({
        path, method:options.method || 'GET', createConnection:()=>client,
        headers:{...options.headers,Connection:'close'}
      }, res => {
        let body = ''
        res.setEncoding('utf8')
        res.on('error',reject)
        res.on('data',chunk=>{body+=chunk})
        res.on('end',()=>resolve({
          status:res.statusCode, ok:res.statusCode===200, body,
          headers:res.headers, json:()=>JSON.parse(body)
        }))
      })
      req.on('error',reject)
      req.end(options.body)
    })
  }
  const get = async (host=false) => (await request('/api',{headers:host ? {Authorization:'Bearer test-host'} : {}})).json()
  const post = (state, action, data={}, host=true) => request('/api',{
    method:'POST',
    headers:{'Content-Type':'application/json',Authorization:host?'Bearer test-host':'Bearer guest'},
    body:JSON.stringify({round:state.round,version:state.version,action,...data})
  })
  const bet = (state,name,side='boy',amount=10) => post(state,'bet',{name,side,amount},false)
  return {get,post,bet,request,restart}
}
